import { describe, expect, it } from 'vitest';
import { deletePages } from '../lib/pdf/delete';
import type { DocModel } from '../lib/pdf/types';
import { exportBaseName, formatRange, parseRange, sanitizeFileName } from '../lib/pdf/utils';

const pages = [0, 1, 2].map((index) => ({ id: `p${index}`, srcId: 's', index, rotation: 0 as const }));
const doc: DocModel = { id: 'd', name: 'report.pdf', pages, loadedPages: pages };

describe('exportBaseName', () => {
  it('keeps the name of an untouched file and marks an edited one', () => {
    expect(exportBaseName(doc)).toBe('report');
    expect(exportBaseName(deletePages(doc, new Set(['p1']))!)).toBe('report-edited');
  });
});

describe('deletePages', () => {
  it('refuses to remove every page', () => {
    expect(deletePages(doc, new Set(['p0', 'p1', 'p2']))).toBeNull();
  });
});

describe('page ranges', () => {
  it('parses, sorts and formats', () => {
    expect(parseRange('5,1-3', 10)).toEqual({ indices: [0, 1, 2, 4], error: null });
    expect(formatRange([0, 1, 2, 4])).toBe('1-3,5');
  });
  it('rejects bad input', () => {
    expect(parseRange('3-1', 10).error).toBe('invalid');
    expect(parseRange('1-11', 10).error).toBe('outOfRange');
  });
});

it('sanitizeFileName handles forbidden characters and reserved names', () => {
  expect(sanitizeFileName('a/b:c', 'x')).toBe('a b c');
  expect(sanitizeFileName('con', 'x')).toBe('_con');
  expect(sanitizeFileName('...', 'x')).toBe('x');
});
