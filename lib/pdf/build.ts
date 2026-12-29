import { PDFDocument, degrees, type PDFPage } from 'pdf-lib';
import { copyPages } from './copy-pages';
import { recompressImages, type CompressCache, type CompressStats } from './compress';
import type { ExportJob, ExportQuality } from './types';

type PageSpec = ExportJob['pages'][number];

export interface BuildOptions {
  quality?: ExportQuality;
  cache?: CompressCache;
  onCopy?: (fraction: number) => void;
  onImages?: (fraction: number) => void;
}

// Copies each source once so shared fonts and images are stored once, then orders pages and optionally shrinks images.
export async function buildPdf(
  pages: PageSpec[],
  load: (srcId: string) => Promise<PDFDocument>,
  options: BuildOptions = {},
): Promise<{ bytes: Uint8Array; stats: CompressStats }> {
  const out = await PDFDocument.create();

  const positions = new Map<string, number[]>();
  pages.forEach((p, pos) => {
    const list = positions.get(p.srcId);
    if (list) list.push(pos);
    else positions.set(p.srcId, [pos]);
  });

  const copied: PDFPage[] = new Array(pages.length);
  let done = 0;
  for (const [srcId, list] of positions) {
    const src = await load(srcId);
    const result = await copyPages(out, src, list.map((pos) => pages[pos].index));
    result.forEach((page, k) => {
      copied[list[k]] = page;
    });
    done += list.length;
    options.onCopy?.(done / pages.length);
  }

  copied.forEach((page, pos) => {
    const extra = pages[pos].rotation;
    if (extra) page.setRotation(degrees((page.getRotation().angle + extra) % 360));
    out.addPage(page);
  });

  let stats: CompressStats = { images: 0, optimized: 0, saved: 0 };
  if (options.quality && options.quality !== 'original') {
    stats = await recompressImages(out, options.quality, options.cache ?? new WeakMap(), (f) => options.onImages?.(f));
  }
  return { bytes: await out.save(), stats };
}
