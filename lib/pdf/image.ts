import { PDFDocument, type PDFImage } from 'pdf-lib';
import { ascii, type ImageKind } from './utils';

export type ImagePageSize = 'a4' | 'fit';

const A4_W = 595.28;
const A4_H = 841.89;
const A4_MARGIN = 24;
const MAX_CANVAS_SIDE = 6000;

// Reads the EXIF orientation tag (1 when absent); pdf-lib ignores it, browsers do not.
function jpegOrientation(b: Uint8Array): number {
  let p = 2;
  while (p + 4 < b.length) {
    if (b[p] !== 0xff) return 1;
    const marker = b[p + 1];
    if (marker === 0xda || marker === 0xd9) return 1;
    const len = b[p + 2] * 256 + b[p + 3];
    if (marker === 0xe1 && ascii(b, p + 4, 4) === 'Exif') {
      const t = p + 10;
      const little = b[t] === 0x49;
      const u16 = (o: number) => (little ? b[o] + b[o + 1] * 256 : b[o] * 256 + b[o + 1]);
      const u32 = (o: number) =>
        little
          ? b[o] + b[o + 1] * 256 + b[o + 2] * 65536 + b[o + 3] * 16777216
          : b[o] * 16777216 + b[o + 1] * 65536 + b[o + 2] * 256 + b[o + 3];
      const ifd = t + u32(t + 4);
      const count = u16(ifd);
      if (!(ifd + 2 + count * 12 <= b.length)) return 1;
      for (let i = 0; i < count; i++) {
        const entry = ifd + 2 + i * 12;
        if (u16(entry) === 0x0112) return u16(entry + 8);
      }
      return 1;
    }
    p += 2 + len;
  }
  return 1;
}

// Decodes with the browser (EXIF applied), flattens transparency onto white and re-encodes as JPEG.
async function rasterizeToJpeg(file: File): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, MAX_CANVAS_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image encode failed'))), 'image/jpeg', 0.92),
    );
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    bitmap.close();
  }
}

// Builds a one-page PDF around the image so it flows through the same pipeline as any other source.
export async function imageToPdf(
  file: File,
  bytes: Uint8Array,
  kind: ImageKind | null,
  pageSize: ImagePageSize,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  let image: PDFImage | null = null;

  try {
    if (kind === 'png') image = await pdf.embedPng(bytes);
    else if (kind === 'jpeg' && jpegOrientation(bytes) === 1) image = await pdf.embedJpg(bytes);
  } catch {
    image = null;
  }
  if (!image) image = await pdf.embedJpg(await rasterizeToJpeg(file));

  const { width, height } = image;
  if (pageSize === 'fit') {
    const k = A4_H / Math.max(width, height);
    const page = pdf.addPage([width * k, height * k]);
    page.drawImage(image, { x: 0, y: 0, width: width * k, height: height * k });
  } else {
    const landscape = width > height;
    const pw = landscape ? A4_H : A4_W;
    const ph = landscape ? A4_W : A4_H;
    const k = Math.min((pw - 2 * A4_MARGIN) / width, (ph - 2 * A4_MARGIN) / height);
    const dw = width * k;
    const dh = height * k;
    const page = pdf.addPage([pw, ph]);
    page.drawImage(image, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
  }
  return pdf.save();
}
