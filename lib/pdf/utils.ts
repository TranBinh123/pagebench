import type { DocModel, Rotation } from './types';

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const normalizeRotation = (deg: number): Rotation => ((((deg % 360) + 360) % 360) as Rotation);

export const baseName = (name: string) => name.replace(/\.pdf$/i, '');

// Edited files get their own name, so the download is not mistaken for the original next to it.
export const exportBaseName = (doc: DocModel) =>
  doc.loadedPages && doc.loadedPages !== doc.pages ? `${baseName(doc.name)}-edited` : baseName(doc.name);

export const ensurePdfName = (name: string) => (/\.pdf$/i.test(name) ? name : `${name}.pdf`);

export const stripExt = (name: string, ext: 'pdf' | 'zip') => name.replace(new RegExp(`\\.${ext}$`, 'i'), '');

// Makes a user-typed name safe on Windows, macOS and Linux; falls back when nothing usable is left.
export function sanitizeFileName(input: string, fallback: string): string {
  const cleaned = input
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .slice(0, 120)
    .trim();
  if (!cleaned) return fallback;
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned) ? `_${cleaned}` : cleaned;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

export async function readFileBytes(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}

export function isPdfHeader(bytes: Uint8Array): boolean {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(1024, bytes.length)));
  return head.includes('%PDF-');
}

export type ImageKind = 'jpeg' | 'png' | 'gif' | 'bmp' | 'webp' | 'avif';

export const ascii = (b: Uint8Array, offset: number, length: number) =>
  String.fromCharCode(...b.subarray(offset, offset + length));

// Identifies supported raster formats by magic bytes, not by file extension.
export function sniffImage(b: Uint8Array): ImageKind | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (ascii(b, 0, 4) === 'GIF8') return 'gif';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  if (ascii(b, 4, 4) === 'ftyp' && ['avif', 'avis'].includes(ascii(b, 8, 4))) return 'avif';
  if (b.length > 18 && b[0] === 0x42 && b[1] === 0x4d && [12, 40, 52, 56, 64, 108, 124].includes(b[14])) return 'bmp';
  return null;
}

// Heuristic: encrypted PDFs declare /Encrypt in the trailer near the end of the file.
export function looksEncrypted(bytes: Uint8Array): boolean {
  const tail = new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 8192)));
  return tail.includes('/Encrypt');
}

export interface RangeResult {
  indices: number[];
  error: null | 'invalid' | 'outOfRange';
}

// Parses "1-3,5,7-10" (1-based) into sorted unique 0-based indices.
export function parseRange(input: string, max: number): RangeResult {
  const text = input.replace(/\s+/g, '');
  const indices = new Set<number>();
  for (const token of text.split(',')) {
    if (!token) continue;
    const m = /^(\d+)(?:-(\d+))?$/.exec(token);
    if (!m) return { indices: [], error: 'invalid' };
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < a) return { indices: [], error: 'invalid' };
    if (b > max) return { indices: [], error: 'outOfRange' };
    for (let i = a; i <= b; i++) indices.add(i - 1);
  }
  return { indices: [...indices].sort((x, y) => x - y), error: null };
}

// Formats sorted 0-based indices as a compact 1-based range string.
export function formatRange(indices: number[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < indices.length) {
    let j = i;
    while (j + 1 < indices.length && indices[j + 1] === indices[j] + 1) j++;
    parts.push(j > i ? `${indices[i] + 1}-${indices[j] + 1}` : `${indices[i] + 1}`);
    i = j + 1;
  }
  return parts.join(',');
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
