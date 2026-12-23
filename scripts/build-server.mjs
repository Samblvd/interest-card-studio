import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(rootDir, 'dist-server');
await fs.mkdir(outDir, { recursive: true });
for (const obsolete of ['server.cjs', 'rdfz-sdk.cjs']) {
  await fs.rm(path.join(outDir, obsolete), { force: true });
}
for (const file of ['app.cjs', 'generation.cjs', 'server.mjs', 'subdomain-model.mjs']) {
  await fs.copyFile(path.join(rootDir, 'server', file), path.join(outDir, file));
}
console.log('Built independent subdomain service');
