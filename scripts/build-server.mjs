import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-server');

// Only the public ESM entry starts the service when imported by Node.
await fs.mkdir(outDir, { recursive: true });
await fs.rm(path.join(outDir, 'server.cjs'), { force: true });
await fs.copyFile(path.join(rootDir, 'sdk', 'server.cjs'), path.join(outDir, 'rdfz-sdk.cjs'));
for (const file of ['app.cjs', 'generation.cjs', 'server.mjs']) {
  await fs.copyFile(path.join(rootDir, 'server', file), path.join(outDir, file));
}
console.log('Built dist-server/server.mjs and runtime modules');
