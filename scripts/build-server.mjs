import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-server');

await fs.mkdir(outDir, { recursive: true });
await fs.copyFile(path.join(rootDir, 'server', 'index.mjs'), path.join(outDir, 'server.mjs'));
console.log('Built dist-server/server.mjs');
