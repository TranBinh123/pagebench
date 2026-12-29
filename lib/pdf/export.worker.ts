import { PDFDocument } from 'pdf-lib';
import JSZip from 'jszip';
import { buildPdf } from './build';
import type { CompressCache, CompressStats } from './compress';
import type { ExportJob, ExportQuality } from './types';

interface Request {
  jobs: ExportJob[];
  sources: Record<string, ArrayBuffer>;
  zip: boolean;
  quality: ExportQuality;
}

type Stage = 'build' | 'images' | 'zip';

const ctx = self as unknown as {
  postMessage: (message: unknown) => void;
  onmessage: ((event: MessageEvent<Request>) => void) | null;
};

function uniqueName(name: string, used: Set<string>) {
  let result = name;
  let n = 2;
  while (used.has(result.toLowerCase())) result = name.replace(/\.pdf$/i, ` (${n++}).pdf`);
  used.add(result.toLowerCase());
  return result;
}

ctx.onmessage = async (event) => {
  const { jobs, sources, zip, quality } = event.data;
  try {
    const total = jobs.reduce((n, job) => n + job.pages.length, 0) || 1;
    const buildShare = zip ? 0.85 : 0.97;
    const copyShare = quality === 'original' ? 1 : 0.35;
    const report = (units: number, stage: Stage) =>
      ctx.postMessage({ type: 'progress', value: (units / total) * buildShare, stage });

    const cache: CompressCache = new WeakMap();
    const stats: CompressStats = { images: 0, optimized: 0, saved: 0 };
    const docs = new Map<string, Promise<PDFDocument>>();
    const load = (id: string) => {
      let promise = docs.get(id);
      if (!promise) {
        promise = PDFDocument.load(sources[id], { updateMetadata: false });
        docs.set(id, promise);
      }
      return promise;
    };

    const outputs: { name: string; bytes: Uint8Array }[] = [];
    let base = 0;
    for (const job of jobs) {
      const weight = job.pages.length;
      const built = await buildPdf(job.pages, load, {
        quality,
        cache,
        onCopy: (f) => report(base + weight * copyShare * f, 'build'),
        onImages: (f) => report(base + weight * (copyShare + (1 - copyShare) * f), 'images'),
      });
      base += weight;
      stats.images += built.stats.images;
      stats.optimized += built.stats.optimized;
      stats.saved += built.stats.saved;
      outputs.push({ name: job.name, bytes: built.bytes });
    }

    if (!zip) {
      ctx.postMessage({
        type: 'done',
        blob: new Blob([outputs[0].bytes as BlobPart], { type: 'application/pdf' }),
        stats,
      });
      return;
    }

    const archive = new JSZip();
    const used = new Set<string>();
    for (const out of outputs) archive.file(uniqueName(out.name, used), out.bytes);
    const blob = await archive.generateAsync({ type: 'blob', compression: 'STORE' }, (meta) =>
      ctx.postMessage({ type: 'progress', value: 0.85 + (meta.percent / 100) * 0.15, stage: 'zip' }),
    );
    ctx.postMessage({ type: 'done', blob, stats });
  } catch (error) {
    const message = (error as Error)?.message ?? 'Unknown error';
    ctx.postMessage({
      type: 'error',
      // pdf-lib sets no name on its errors and `instanceof` fails for them, so the message is the only marker.
      code: message.includes('is encrypted') ? 'encrypted' : 'generic',
      message,
    });
  }
};
