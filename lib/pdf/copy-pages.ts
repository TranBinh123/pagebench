import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNull,
  PDFObjectCopier,
  PDFPage,
  PDFRef,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib';

function annotationRefs(page: PDFPage): PDFRef[] {
  const annots = page.node.lookup(PDFName.of('Annots'));
  return annots instanceof PDFArray ? annots.asArray().filter((o): o is PDFRef => o instanceof PDFRef) : [];
}

// Replaces PDFDocument.copyPages, which follows links and form fields into pages that were not requested
// and so leaves their full content hidden in the output. Here a reference to a page that is left out becomes
// null, and a reference to a kept page points at its copy, so links between kept pages still work.
export async function copyPages(out: PDFDocument, src: PDFDocument, indices: number[]): Promise<PDFPage[]> {
  await src.flush();
  const srcPages = src.getPages();
  const copier = PDFObjectCopier.for(src.context, out.context);
  // Private in pdf-lib's types: the copier's map from source object to its copy, filled in here ahead of time.
  const mapped = (copier as unknown as { traversedObjects: Map<PDFObject, PDFObject> }).traversedObjects;

  const kept = new Set(indices);
  const keptAnnots = new Set([...kept].flatMap((i) => annotationRefs(srcPages[i])));
  const dropped: PDFRef[] = [];
  srcPages.forEach((page, i) => {
    if (kept.has(i)) {
      mapped.set(page.ref, out.context.nextRef());
      return;
    }
    mapped.set(page.ref, PDFNull);
    dropped.push(...annotationRefs(page).filter((ref) => !keptAnnots.has(ref)));
  });
  for (const ref of dropped) mapped.set(ref, PDFNull);

  // A form field keeps its typed value in a parent node; drop that too once none of its boxes are left.
  for (const ref of dropped) {
    let node = src.context.lookup(ref);
    while (node instanceof PDFDict) {
      const parent = node.get(PDFName.of('Parent'));
      if (!(parent instanceof PDFRef) || mapped.has(parent)) break;
      node = src.context.lookup(parent);
      const kids = node instanceof PDFDict ? node.lookup(PDFName.of('Kids')) : undefined;
      if (!(kids instanceof PDFArray) || kids.asArray().some((kid) => mapped.get(kid) !== PDFNull)) break;
      mapped.set(parent, PDFNull);
    }
  }

  const used = new Set<number>();
  return indices.map((i) => {
    const node = copier.copy(srcPages[i].node);
    // Links point at the first copy when the same page is exported more than once.
    const ref = used.has(i) ? out.context.nextRef() : (mapped.get(srcPages[i].ref) as PDFRef);
    used.add(i);
    out.context.assign(ref, node);
    return PDFPage.of(node, ref, out);
  });
}
