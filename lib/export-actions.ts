import { ExportError, runExport } from '@/lib/export-client';
import type { ExportQuality } from '@/lib/pdf/types';
import { baseName, downloadBlob, ensurePdfName, exportBaseName, formatBytes, sanitizeFileName, stripExt } from '@/lib/pdf/utils';
import { useWorkspace } from '@/lib/store/workspace';

export interface ExportOptions {
  zip: boolean;
  fileName: string;
  docNames?: Record<string, string>;
  /** Documents to include (ZIP mode). Omitted = all documents. */
  docIds?: string[];
  quality: ExportQuality;
}

export async function exportWorkspace({ zip, fileName, docNames = {}, docIds, quality }: ExportOptions) {
  const state = useWorkspace.getState();
  if (state.busy) return;
  if (state.documents.length === 0) {
    state.pushNotice('error.nothingToExport');
    return;
  }

  const chosen = docIds ? state.documents.filter((d) => docIds.includes(d.id)) : state.documents;
  if (chosen.length === 0) {
    state.pushNotice('error.nothingToExport');
    return;
  }

  const perDoc = chosen.map((doc) => ({
    name: ensurePdfName(sanitizeFileName(stripExt(docNames[doc.id] ?? exportBaseName(doc), 'pdf'), baseName(doc.name) || 'document')),
    pages: doc.pages.map(({ srcId, index, rotation }) => ({ srcId, index, rotation })),
  }));
  const ext = zip ? 'zip' : 'pdf';
  const outName = `${sanitizeFileName(stripExt(fileName, ext), 'pagebench')}.${ext}`;
  const jobs = zip ? perDoc : [{ name: outName, pages: perDoc.flatMap((job) => job.pages) }];
  const baseKey = zip ? 'progress.zip' : 'progress.export';

  state.setBusy({ key: baseKey, progress: 0 });
  try {
    const { blob, stats } = await runExport(jobs, zip, quality, (progress, stage) =>
      useWorkspace.getState().setBusy({ key: stage === 'images' ? 'progress.optimize' : baseKey, progress }),
    );
    downloadBlob(blob, outName);
    const done = useWorkspace.getState();
    if (stats.optimized > 0) {
      done.pushNotice('export.done', {
        name: outName,
        size: formatBytes(blob.size),
        n: stats.optimized,
        saved: formatBytes(stats.saved),
      });
    } else {
      done.pushNotice('export.doneSimple', { name: outName, size: formatBytes(blob.size) });
    }
  } catch (error) {
    if (error instanceof ExportError && error.code === 'encrypted') {
      useWorkspace.getState().pushNotice('error.exportEncrypted');
    } else {
      useWorkspace.getState().pushNotice('error.export', { msg: (error as Error).message });
    }
  } finally {
    useWorkspace.getState().setBusy(null);
  }
}
