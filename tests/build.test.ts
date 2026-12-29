import { PDFDocument, PDFArray, PDFDict, PDFName, PDFString, type PDFRef } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { buildPdf } from '../lib/pdf/build';

const has = (doc: PDFDocument, key: string, value?: string) =>
  doc.context
    .enumerateIndirectObjects()
    .filter(([, o]) => o instanceof PDFDict && (value ? String(o.get(PDFName.of(key))) === value : o.has(PDFName.of(key)))).length;

const exportPages = async (bytes: Uint8Array, indices: number[]) => {
  const src = await PDFDocument.load(bytes);
  const { bytes: out } = await buildPdf(indices.map((index) => ({ srcId: 'a', index, rotation: 0 })), async () => src);
  return PDFDocument.load(out, { updateMetadata: false });
};

// Ten pages, each linking to the next one.
async function linkedPdf() {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 10; i++) doc.addPage([300, 300]);
  const pages = doc.getPages();
  pages.forEach((page, i) => {
    const link = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [10, 10, 100, 40],
      P: page.ref,
      Dest: [pages[(i + 1) % 10].ref, 'Fit'],
    });
    page.node.set(PDFName.of('Annots'), doc.context.obj([doc.context.register(link)]));
  });
  return doc.save();
}

const linkTarget = (doc: PDFDocument, page: number) =>
  ((doc.getPage(page).node.Annots() as PDFArray).lookup(0, PDFDict).lookup(PDFName.of('Dest'), PDFArray).get(0) as PDFRef);

describe('buildPdf', () => {
  it('leaves no trace of deleted pages, even when a kept page links to them', async () => {
    const doc = await exportPages(await linkedPdf(), [4]);
    expect(doc.getPageCount()).toBe(1);
    expect(has(doc, 'Type', '/Page')).toBe(1);
  });

  it('keeps links between kept pages working, in any order', async () => {
    const doc = await exportPages(await linkedPdf(), [1, 0]);
    expect(has(doc, 'Type', '/Page')).toBe(2);
    expect(linkTarget(doc, 1)).toBe(doc.getPage(0).ref);
  });

  it('can export the same page twice', async () => {
    const doc = await exportPages(await linkedPdf(), [0, 0]);
    expect(doc.getPageCount()).toBe(2);
    expect(has(doc, 'Type', '/Page')).toBe(2);
  });

  it('drops the form values typed on deleted pages', async () => {
    const src = await PDFDocument.create();
    for (let i = 0; i < 3; i++) {
      const field = src.getForm().createTextField(`root.f${i}`);
      field.setText(`value ${i}`);
      field.addToPage(src.addPage([300, 300]), { x: 10, y: 10, width: 200, height: 30 });
    }
    const doc = await exportPages(await src.save(), [0]);
    expect(has(doc, 'Subtype', '/Widget')).toBe(1);
    expect(has(doc, 'V')).toBe(1);
  });
});

it('pdf-lib still words its encryption error the way export.worker.ts expects', async () => {
  const src = await PDFDocument.create();
  src.addPage();
  src.context.trailerInfo.Encrypt = src.context.register(src.context.obj({ Filter: 'Standard', O: PDFString.of('x') }));
  const bytes = await src.save({ useObjectStreams: false });
  await expect(PDFDocument.load(bytes)).rejects.toThrow('is encrypted');
});
