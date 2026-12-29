import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const src = path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.min.mjs');
const destDir = path.join(process.cwd(), 'public');

if (!existsSync(src)) {
  console.warn('[pagebench] pdf.worker.min.mjs not found, run npm install first');
} else {
  mkdirSync(destDir, { recursive: true });
  copyFileSync(src, path.join(destDir, 'pdf.worker.min.mjs'));
}
