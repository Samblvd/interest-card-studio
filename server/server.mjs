import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';
import app from './app.cjs';
import { chatCompletion, chatCompletionStream } from './subdomain-model.mjs';

// The existing business handler uses this flag to enable its ownership checks.
// It is not a credential. This entry never calls app.startServer or loads an SDK.
process.env.RDFZ_APPLICATION_TOKEN = 'subdomain-business-guards';

const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const dataRoot = path.resolve(process.env.DATA_DIR || './data');
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function header(req, name) {
  const value = req.headers[name];
  return typeof value === 'string' ? value : '';
}
function decoded(value) {
  try { return decodeURIComponent(value); } catch { return value; }
}
function storageIdentity(kind, id) {
  return createHash('sha256').update(JSON.stringify([kind, id])).digest('hex');
}
function identity(req) {
  const suppliedRole = header(req, 'x-rdfz-user-role');
  const local = !suppliedRole;
  const modeHeader = header(req, 'x-rdfz-mode');
  const mode = ['standalone', 'class', 'shared'].includes(modeHeader) ? modeHeader : local ? 'standalone' : 'class';
  const className = decoded(header(req, 'x-rdfz-class-name'));
  const scope = {
    dataRoot,
    mode,
    schoolId: header(req, 'x-rdfz-school-id') || undefined,
    classId: header(req, 'x-rdfz-class-id') || undefined,
  };
  const context = { dataScope: scope };
  const rawId = header(req, 'x-rdfz-user-id');
  const name = decoded(header(req, 'x-rdfz-user-name'));
  if (local) {
    context.student = { studentId: 'local_player', name: '本地玩家', kind: 'student', className: '本地开发' };
  } else if (rawId && (suppliedRole === 'teacher' || suppliedRole === 'author')) {
    context.teacher = {
      userId: storageIdentity(suppliedRole, rawId),
      classes: [{ id: scope.classId, name: className || '教师视图' }],
    };
  } else if (rawId && (suppliedRole === 'student' || suppliedRole === 'guest')) {
    const kind = suppliedRole === 'guest' || header(req, 'x-rdfz-user-kind') === 'guest' ? 'guest' : 'student';
    context.student = {
      studentId: storageIdentity(kind, rawId),
      name: name || (kind === 'guest' ? '访客' : '同学'),
      kind,
      className,
      studentNumber: header(req, 'x-rdfz-student-number'),
      group: header(req, 'x-rdfz-user-group'),
    };
  }
  return { local, context };
}
function trustedOrigin(req, url) {
  const origin = header(req, 'origin');
  if (!origin) return header(req, 'sec-fetch-site') !== 'cross-site';
  return origin === url.origin;
}
async function send(res, response, head = false) {
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (head) {
    await response.body?.cancel();
  } else if (response.body) {
    for await (const chunk of Readable.fromWeb(response.body)) {
      if (res.destroyed) break;
      if (!res.write(chunk)) {
        await new Promise((resolve) => {
          function finish() {
            res.off('drain', finish);
            res.off('close', finish);
            resolve();
          }
          res.once('drain', finish);
          res.once('close', finish);
        });
      }
    }
  }
  res.end();
}

const server = http.createServer(async (req, res) => {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableFinished) controller.abort();
  });
  try {
    const protocol = header(req, 'x-forwarded-proto').split(',')[0].trim() === 'https' ? 'https' : 'http';
    const host = header(req, 'x-forwarded-host').split(',')[0].trim() || header(req, 'host') || 'localhost';
    const url = new URL(req.url || '/', `${protocol}://${host}`);
    if (url.pathname.startsWith('/api/')) {
      const { local, context } = identity(req);
      const method = req.method || 'GET';
      const request = new Request(url, {
        method,
        headers: new Headers(Object.entries(req.headers).flatMap(([key, value]) => value === undefined ? [] : [[key, Array.isArray(value) ? value.join(', ') : value]])),
        signal: controller.signal,
        ...(['GET', 'HEAD'].includes(method) ? {} : { body: Readable.toWeb(req), duplex: 'half' }),
      });
      let response = await app.handleApplicationApi({
        request,
        context,
        pathSegments: url.pathname.slice(1).split('/'),
        security: { isTrustedOrigin: trustedOrigin(req, url) },
        runtimeServices: { chatCompletion, chatCompletionStream },
      });
      if (local && url.pathname === '/api/session' && method === 'GET') {
        response = Response.json({ ...await response.json(), hosted: false }, {
          headers: { 'Cache-Control': 'private, no-store' },
        });
      }
      await send(res, response, method === 'HEAD');
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      await send(res, new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } }));
      return;
    }
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch {
      await send(res, new Response('Bad path', { status: 400 }));
      return;
    }
    if (rel.includes('\0') || rel.split('/').some((part) => part.startsWith('.'))) {
      await send(res, new Response('Not found', { status: 404 }));
      return;
    }
    const target = path.resolve(publicDir, rel === '/' ? 'index.html' : rel.replace(/^\/+/, ''));
    if (!target.startsWith(publicDir + path.sep)) {
      await send(res, new Response('Not found', { status: 404 }));
      return;
    }
    let body;
    try { body = await fs.readFile(target); } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'EISDIR') {
        await send(res, new Response('Not found', { status: 404 }));
        return;
      }
      throw error;
    }
    res.writeHead(200, {
      'Content-Type': mime[path.extname(target).toLowerCase()] || 'application/octet-stream',
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    if (res.headersSent) res.destroy();
    else await send(res, Response.json({ error: '服务暂时不可用。' }, { status: 500 }));
  }
});
server.listen(Number(process.env.PORT || 5178), process.env.HOST || '0.0.0.0');
