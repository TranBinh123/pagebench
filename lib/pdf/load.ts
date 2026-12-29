import type { DocModel } from './types';
import type { ImagePageSize } from './image';
import { openPdfjsDoc } from './render';
import { deleteSource, putSource } from './sources';
import { isPdfHeader, looksEncrypted, readFileBytes, sniffImage, uid } from './utils';

export class PdfLoadError extends Error {
  constructor(public code: 'notPdf' | 'corrupt' | 'encrypted') {
    super(code);
  }
}

// PDFs are used as they are; images are wrapped into a one-page PDF first.
export async function loadDocument(file: File, imagePageSize: ImagePageSize = 'a4'): Promise<DocModel> {
  const raw = await readFileBytes(file);
  const kind = sniffImage(raw);
  const isImage = kind !== null || (!isPdfHeader(raw) && file.type.startsWith('image/'));

  let bytes = raw;
  let name = file.name;
  if (isImage) {
    try {
      const { imageToPdf } = await import('./image');
      bytes = await imageToPdf(file, raw, kind, imagePageSize);
    } catch {
      throw new PdfLoadError('corrupt');
    }
    name = `${file.name.replace(/\.[^./\\]+$/, '')}.pdf`;
  } else {
    if (!isPdfHeader(raw)) throw new PdfLoadError('notPdf');
    if (looksEncrypted(raw)) throw new PdfLoadError('encrypted');
  }

  const srcId = uid();
  putSource(srcId, bytes);

  let pageCount: number;
  try {
    pageCount = (await openPdfjsDoc(srcId)).numPages;
  } catch (error) {
    deleteSource(srcId);
    throw new PdfLoadError((error as { name?: string })?.name === 'PasswordException' ? 'encrypted' : 'corrupt');
  }
  if (pageCount < 1) throw new PdfLoadError('corrupt');

  const pages = Array.from({ length: pageCount }, (_, index) => ({ id: uid(), srcId, index, rotation: 0 as const }));
  return { id: uid(), name, pages, loadedPages: pages };
}
