import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-server');

await fs.mkdir(outDir, { recursive: true });
await fs.copyFile(path.join(rootDir, 'sdk', 'server.cjs'), path.join(outDir, 'rdfz-sdk.cjs'));
await fs.copyFile(path.join(rootDir, 'server', 'app.cjs'), path.join(outDir, 'server.cjs'));
await fs.copyFile(path.join(rootDir, 'server', 'generation.cjs'), path.join(outDir, 'generation.cjs'));
console.log('Built dist-server/server.cjs, generation.cjs and rdfz-sdk.cjs');
