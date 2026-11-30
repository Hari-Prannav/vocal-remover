import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(
  root,
  'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm',
);
const destDir = resolve(root, 'public/ort');
const dest = resolve(destDir, 'ort-wasm-simd-threaded.jsep.wasm');

mkdirSync(destDir, { recursive: true });
copyFileSync(src, dest);
console.log('Copied ort-wasm-simd-threaded.jsep.wasm to public/ort/');
