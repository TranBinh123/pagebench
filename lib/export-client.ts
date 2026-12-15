import type { CompressStats } from '@/lib/pdf/compress';
import { getSource } from '@/lib/pdf/sources';
import type { ExportJob, ExportQuality } from '@/lib/pdf/types';

export class ExportError extends Error {
  constructor(public code: 'encrypted' | 'generic', message: string) {
    super(message);
  }
}

export type ExportStage = 'build' | 'images' | 'zip';

export interface ExportResult {
  blob: Blob;
  stats: CompressStats;
}

export function runExport(
  jobs: ExportJob[],
  zip: boolean,
  quality: ExportQuality,
  onProgress: (value: number, stage: ExportStage) => void,
): Promise<ExportResult> {
  const ids = new Set(jobs.flatMap((job) => job.pages.map((p) => p.srcId)));
  const sources: Record<string, ArrayBuffer> = {};
  const transfer: ArrayBuffer[] = [];
  ids.forEach((id) => {
    const copy = getSource(id).slice().buffer as ArrayBuffer;
    sources[id] = copy;
    transfer.push(copy);
  });

  const worker = new Worker(new URL('./pdf/export.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<ExportResult>((resolve, reject) => {
    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data;
      if (msg.type === 'progress') {
        onProgress(msg.value, msg.stage);
      } else if (msg.type === 'done') {
        worker.terminate();
        resolve({ blob: msg.blob as Blob, stats: msg.stats as CompressStats });
      } else if (msg.type === 'error') {
        worker.terminate();
        reject(new ExportError(msg.code, msg.message));
      }
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new ExportError('generic', event.message));
    };
    worker.postMessage({ jobs, sources, zip, quality }, transfer);
  });
}
