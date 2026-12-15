import { PDFArray, PDFBool, PDFName, PDFNumber, PDFRawStream, PDFRef, type PDFDocument } from 'pdf-lib';
import type { ExportQuality } from './types';

type Active = Exclude<ExportQuality, 'original'>;

const PRESETS: Record<Active, { dpi: number; jpeg: number }> = {
  balanced: { dpi: 200, jpeg: 0.85 },
  small: { dpi: 150, jpeg: 0.75 },
};

const MIN_BYTES = 40_000; // icons and logos are not worth touching
const LIGHT_BPP = 2.2; // JPEGs already this compact are left alone unless they must be resized
const MIN_GAIN = 0.9; // a re-encode is kept only when it is at least 10% smaller

export interface CompressStats {
  images: number;
  optimized: number;
  saved: number;
}

interface Result {
  bytes: Uint8Array;
  width: number;
  height: number;
  gray: boolean;
}

export type CompressCache = WeakMap<Uint8Array, Map<number, Result | null>>;

const nameOf = (o: unknown) => (o instanceof PDFName ? o.asString() : null);
const numOf = (o: unknown) => (o instanceof PDFNumber ? o.asNumber() : null);

function isDct(filter: unknown): boolean {
  const f = filter instanceof PDFArray && filter.size() === 1 ? filter.lookup(0) : filter;
  return nameOf(f) === '/DCTDecode' || nameOf(f) === '/DCT';
}

function colorComponents(cs: unknown): number | null {
  const n = nameOf(cs);
  if (n === '/DeviceRGB') return 3;
  if (n === '/DeviceGray') return 1;
  if (cs instanceof PDFArray && cs.size() === 2 && nameOf(cs.lookup(0)) === '/ICCBased') {
    const profile = cs.lookup(1);
    const comps = profile instanceof PDFRawStream ? numOf(profile.dict.lookup(PDFName.of('N'))) : null;
    return comps === 1 || comps === 3 ? comps : null;
  }
  return null;
}

// Only plain 8-bit RGB/gray JPEGs without masks or decode tricks are safe to re-encode.
function inspect(stream: PDFRawStream): { width: number; height: number; gray: boolean } | null {
  const d = stream.dict;
  if (stream.contents.length < MIN_BYTES) return null;
  if (!isDct(d.lookup(PDFName.of('Filter')))) return null;
  for (const key of ['Decode', 'DecodeParms', 'Mask']) if (d.has(PDFName.of(key))) return null;
  if (d.lookup(PDFName.of('ImageMask')) === PDFBool.True) return null;
  const bpc = numOf(d.lookup(PDFName.of('BitsPerComponent')));
  if (bpc !== null && bpc !== 8) return null;
  const width = numOf(d.lookup(PDFName.of('Width')));
  const height = numOf(d.lookup(PDFName.of('Height')));
  const comps = colorComponents(d.lookup(PDFName.of('ColorSpace')));
  if (!width || !height || comps === null) return null;
  return { width, height, gray: comps === 1 };
}

// Halves repeatedly while the target is less than half the size, so downscaling stays sharp and alias-free.
function drawScaled(bitmap: ImageBitmap, tw: number, th: number): OffscreenCanvas {
  let source: ImageBitmap | OffscreenCanvas = bitmap;
  let w = bitmap.width;
  let h = bitmap.height;
  const draw = (nw: number, nh: number) => {
    const canvas = new OffscreenCanvas(nw, nh);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, nw, nh);
    return canvas;
  };
  while (w > tw * 2 || h > th * 2) {
    const nw = Math.max(tw, Math.ceil(w / 2));
    const nh = Math.max(th, Math.ceil(h / 2));
    source = draw(nw, nh);
    w = nw;
    h = nh;
  }
  return draw(tw, th);
}

async function reencode(
  bytes: Uint8Array,
  info: { width: number; height: number; gray: boolean },
  capPx: number,
  jpegQuality: number,
): Promise<Result | null> {
  const longSide = Math.max(info.width, info.height);
  const scale = longSide > capPx * 1.05 ? capPx / longSide : 1;
  const bitsPerPixel = (bytes.length * 8) / (info.width * info.height);
  if (scale === 1 && bitsPerPixel <= LIGHT_BPP) return null;

  // 'none' keeps raw pixel values and layout, exactly as a PDF viewer reads the JPEG.
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/jpeg' }), {
    imageOrientation: 'none',
    colorSpaceConversion: 'none',
  });
  try {
    if (bitmap.width !== info.width || bitmap.height !== info.height) return null;
    const width = Math.max(1, Math.round(info.width * scale));
    const height = Math.max(1, Math.round(info.height * scale));
    const blob = await drawScaled(bitmap, width, height).convertToBlob({ type: 'image/jpeg', quality: jpegQuality });
    const out = new Uint8Array(await blob.arrayBuffer());
    return out.length < bytes.length * MIN_GAIN ? { bytes: out, width, height, gray: info.gray } : null;
  } finally {
    bitmap.close();
  }
}

// Shrinks oversized JPEG images in place to the chosen dpi, measured against the largest page of the output.
export async function recompressImages(
  doc: PDFDocument,
  quality: Active,
  cache: CompressCache,
  onProgress: (fraction: number) => void,
): Promise<CompressStats> {
  const stats: CompressStats = { images: 0, optimized: 0, saved: 0 };
  if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return stats;

  const preset = PRESETS[quality];
  const longestPt = Math.max(1, ...doc.getPages().map((p) => Math.max(p.getWidth(), p.getHeight())));
  const capPx = Math.round((preset.dpi * longestPt) / 72);

  const images: [PDFRef, PDFRawStream][] = [];
  const maskRefs = new Set<PDFRef>();
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || nameOf(obj.dict.get(PDFName.of('Subtype'))) !== '/Image') continue;
    images.push([ref, obj]);
    for (const key of ['SMask', 'Mask']) {
      const target = obj.dict.get(PDFName.of(key));
      if (target instanceof PDFRef) maskRefs.add(target);
    }
  }

  const todo = images.filter(([ref, stream]) => !maskRefs.has(ref) && inspect(stream) !== null);
  stats.images = todo.length;

  for (let i = 0; i < todo.length; i++) {
    const [ref, stream] = todo[i];
    const info = inspect(stream)!;
    let perCap = cache.get(stream.contents);
    if (!perCap) {
      perCap = new Map();
      cache.set(stream.contents, perCap);
    }
    let result = perCap.get(capPx);
    if (result === undefined) {
      result = await reencode(stream.contents, info, capPx, preset.jpeg).catch(() => null);
      perCap.set(capPx, result);
    }
    if (result) {
      const dict = stream.dict.clone(doc.context);
      dict.set(PDFName.of('Width'), PDFNumber.of(result.width));
      dict.set(PDFName.of('Height'), PDFNumber.of(result.height));
      dict.set(PDFName.of('Length'), PDFNumber.of(result.bytes.length));
      if (result.gray) dict.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
      doc.context.assign(ref, PDFRawStream.of(dict, result.bytes));
      stats.optimized++;
      stats.saved += stream.contents.length - result.bytes.length;
    }
    onProgress((i + 1) / todo.length);
  }
  return stats;
}
