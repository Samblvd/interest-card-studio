'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { Readable } = require('node:stream');
const { prompts, parseCard, validCard } = require('./generation.cjs');

const writeQueues = new Map();

function withFileLock(filePath, fn) {
  const prev = writeQueues.get(filePath) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  writeQueues.set(filePath, next);
  const release = () => {
    if (writeQueues.get(filePath) === next) writeQueues.delete(filePath);
  };
  next.then(release, release);
  return next;
}

async function readJsonFile(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return fallback;
  }
}

async function writeJsonFileAtomic(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmp, filePath);
}

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

async function readJsonBody(request, maxBytes = 2 * 1024 * 1024) {
  const text = await request.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw Object.assign(new Error('请求内容过大'), { status: 413 });
  }
  try {
    return text.trim() ? JSON.parse(text) : {};
  } catch {
    throw Object.assign(new Error('请求 JSON 格式不正确'), { status: 400 });
  }
}

function safeId(raw) {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
}

function getStorageRoot(context) {
  const scopeRoot = context?.dataScope?.dataRoot;
  if (scopeRoot) return path.join(scopeRoot, 'interest-cards');
  if (!process.env.RDFZ_APPLICATION_TOKEN) {
    return process.env.DATA_DIR
      ? path.resolve(process.env.DATA_DIR)
      : path.resolve(process.cwd(), 'data');
  }
  return null;
}

function getActorInfo(context) {
  if (context?.student) {
    return {
      authenticated: true,
      role: 'student',
      id: context.student.studentId,
      name: context.student.name || '同学',
      className: context.student.className || '科学营',
      kind: context.student.kind || 'student',
    };
  }
  if (context?.teacher) {
    return {
      authenticated: true,
      role: 'teacher',
      id: context.teacher.userId,
      name: '老师',
      className: context.teacher.classes?.[0]?.name || '教师视图',
      kind: 'teacher',
    };
  }
  return {
    authenticated: false,
    role: 'anonymous',
    id: null,
    name: '',
    className: '',
    kind: 'anonymous',
  };
}

async function callPlatformOrEnvModel({ request, runtimeServices, systemPrompt, userPrompt }) {
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  // 1. 优先使用 rdfz.ai 平台宿主 IPC 模型代理（无需配置供应商 Key）
  if (runtimeServices && typeof runtimeServices.chatCompletion === 'function') {
    const result = await runtimeServices.chatCompletion({
      messages,
      thinking: 'disabled',
      maxTokens: 8192,
      timeoutMs: 110_000,
      signal: request.signal,
    });
    const content = typeof result?.content === 'string' ? result.content.trim() : '';
    if (!content) {
      throw Object.assign(new Error('模型返回了空内容，请重试'), { status: 502 });
    }
    return content;
  }

  // 2. 仅本地开发脱离平台运行时，读取环境变量中的模型密钥
  if (process.env.RDFZ_APPLICATION_TOKEN) throw Error('application_capability_denied');
  const apiKey = (
    process.env.DEEPSEEK_API_KEY ||
    process.env.AI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    ''
  ).trim();
  if (!apiKey) {
    throw Object.assign(
      new Error('当前本地环境未接入 rdfz.ai 平台模型，也未配置 DEEPSEEK_API_KEY 环境变量'),
      { status: 503 },
    );
  }
  const baseUrl = (
    process.env.DEEPSEEK_BASE_URL ||
    process.env.AI_BASE_URL ||
    'https://api.deepseek.com/v1'
  ).replace(/\/$/, '');
  const model = process.env.DEEPSEEK_MODEL || process.env.AI_MODEL || 'deepseek-chat';

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, max_tokens: 8192, messages }),
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(110000)]),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw Object.assign(Error('provider_failed'), { status: res.status });
  }
  const data = await res.json();
  return String(data?.choices?.[0]?.message?.content || '').trim();
}

async function handleApplicationApi(input) {
  const { request, context, pathSegments, runtimeServices } = input;
  const method = request.method || 'GET';
  const segs = Array.isArray(pathSegments) ? pathSegments : [];
  const subPath = '/' + segs.join('/');

  try {
    // 1. 匿名只读健康检查（零写盘、零数据锁）
    if (subPath === '/api/health' && method === 'GET') {
      return json({ ok: true });
    }

    const hosted = Boolean(process.env.RDFZ_APPLICATION_TOKEN);
    const actor = getActorInfo(context);
    const storageRoot = getStorageRoot(context);
    if (subPath === '/api/session' && method === 'GET') {
      return json({
        ...actor, hosted, school: context?.dataScope?.schoolId, classId: context?.dataScope?.classId,
        dataMode: context?.dataScope?.mode || (hosted ? 'pending' : 'standalone'),
      });
    }
    if (hosted && (!actor.authenticated || !storageRoot)) {
      return json({ error: '请先通过课件入口登录。', needLogin: true }, 401);
    }
    if (method === 'POST' && input.security?.isTrustedOrigin === false) {
      return json({ error: '请在课件内操作。' }, 403);
    }

    if (subPath === '/api/ai/generate' && method === 'POST') {
      const inputPrompts = prompts(await readJsonBody(request));
      if (!inputPrompts) return json({ error: '请检查想法或当前版本。' }, 400);
      try {
        const content = await callPlatformOrEnvModel({ request, runtimeServices, ...inputPrompts });
        const card = parseCard(content);
        if (!card) return json({ error: '这次网页不完整或含外部依赖，请重试或缩小改动。' }, 422);
        return json(card);
      } catch (error) {
        if (/capability_denied|model_access|forbidden/i.test(error?.message) || error?.status === 503) {
          return json({ error: '模型服务未开启或暂不可用，请联系老师。' }, 503);
        }
        if (error?.status === 429) return json({ error: '同时创作的人较多，请稍后再试。' }, 429);
        if (/timeout|timed out/i.test(String(error?.name) + error?.message)) {
          return json({ error: '生成超时，请尝试更小的改动。' }, 504);
        }
        return json({ error: 'AI 暂时没有完成创作，请稍后重试。' }, 502);
      }
    }

    // 4. 全班展厅列表与发布
    if (subPath === '/api/gallery' && method === 'GET') {
      if (!storageRoot) return json({ cards: [] });
      const cards = await readJsonFile(path.join(storageRoot, 'gallery.json'), []);
      return json({ cards: Array.isArray(cards) ? cards : [] });
    }

    if (subPath === '/api/gallery' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body.title || !validCard(body.html)) {
        return json({ error: '缺少作品标题或网页内容' }, 400);
      }
      const galleryFile = path.join(storageRoot, 'gallery.json');
      const card = {
        id: safeId(body.id) || `gal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: String(body.title).slice(0, 40),
        icon: String(body.icon || '✨').slice(0, 8),
        description: String(body.description || '').slice(0, 120),
        authorName: actor.authenticated ? actor.name : String(body.authorName || '同学').slice(0, 24),
        authorId: actor.id || undefined,
        html: String(body.html),
        likes: 0,
        plays: 0,
        publishedAt: Date.now(),
      };
      const updated = await withFileLock(galleryFile, async () => {
        const list = await readJsonFile(galleryFile, []);
        const existing = list.find((c) => c.id === card.id);
        if (existing) {
          if (hosted && existing.authorId !== actor.id) throw Object.assign(Error('forbidden'), { status: 403 });
          card.likes = Number(existing.likes || 0);
          card.plays = Number(existing.plays || 0);
        }
        const next = [card, ...list.filter((c) => c.id !== card.id)].slice(0, 120);
        await writeJsonFileAtomic(galleryFile, next);
        return next;
      });
      return json({ card, cards: updated });
    }

    const galleryAction = subPath.match(/^\/api\/gallery\/([^/]+)\/(like|play)$/);
    if (galleryAction && method === 'POST') {
      if (!storageRoot) return json({ cards: [] });
      const targetId = safeId(galleryAction[1]);
      const action = galleryAction[2];
      const body = await readJsonBody(request);
      const galleryFile = path.join(storageRoot, 'gallery.json');
      const updated = await withFileLock(galleryFile, async () => {
        const list = await readJsonFile(galleryFile, []);
        const next = list.map((c) => {
          if (c.id !== targetId) return c;
          if (action === 'play') return { ...c, plays: Number(c.plays || 0) + 1 };
          const delta = body.delta === -1 ? -1 : 1;
          return { ...c, likes: Math.max(0, Number(c.likes || 0) + delta) };
        });
        await writeJsonFileAtomic(galleryFile, next);
        return next;
      });
      return json({ cards: updated });
    }

    // 5. 兴趣卡排行榜与投票微数据库
    const cardDbMatch = subPath.match(/^\/api\/cards\/([^/]+)\/(db|scores|votes)$/);
    if (cardDbMatch) {
      const cardId = safeId(cardDbMatch[1]);
      const sub = cardDbMatch[2];
      if (!storageRoot) {
        if (sub === 'db') return json({ leaderboard: [], votes: {} });
        return json({ error: '请先登录后再提交互动数据', needLogin: true }, 401);
      }
      const dbFile = path.join(storageRoot, 'cards', `${cardId}.json`);

      if (sub === 'db' && method === 'GET') {
        const db = await readJsonFile(dbFile, { leaderboard: [], votes: {} });
        return json(db);
      }

      if (sub === 'scores' && method === 'POST') {
        const body = await readJsonBody(request);
        const leaderboard = await withFileLock(dbFile, async () => {
          const db = await readJsonFile(dbFile, { leaderboard: [], votes: {} });
          const entry = {
            id: `sc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            playerName: actor.authenticated ? actor.name : String(body.playerName || '同学').slice(0, 24),
            score: Number(body.score || 0),
            group: body.group ? String(body.group).slice(0, 24) : undefined,
            label: body.label ? String(body.label).slice(0, 24) : undefined,
            createdAt: Date.now(),
          };
          db.leaderboard = Array.isArray(db.leaderboard) ? db.leaderboard : [];
          db.leaderboard.push(entry);
          db.leaderboard.sort((a, b) => b.score - a.score || a.createdAt - b.createdAt);
          db.leaderboard = db.leaderboard.slice(0, 50);
          await writeJsonFileAtomic(dbFile, db);
          return db.leaderboard;
        });
        return json({ leaderboard });
      }

      if (sub === 'votes' && method === 'POST') {
        const body = await readJsonBody(request);
        const option = String(body.option || '').trim().slice(0, 40);
        const votes = await withFileLock(dbFile, async () => {
          const db = await readJsonFile(dbFile, { leaderboard: [], votes: {} });
          db.votes = db.votes && typeof db.votes === 'object' ? db.votes : {};
          if (option) db.votes[option] = Number(db.votes[option] || 0) + 1;
          await writeJsonFileAtomic(dbFile, db);
          return db.votes;
        });
        return json({ votes });
      }
    }

    return json({ error: 'API 未找到' }, 404);
  } catch (err) {
    const status = err && typeof err.status === 'number' ? err.status : 500;
    const message = status === 403 ? '不能修改他人的作品。' : status < 500 ? '请检查提交的内容。' : '服务暂时不可用。';
    return json({ error: message }, status);
  }
}

// 平台宿主模式（rdfz.ai 自动注入 RDFZ_APPLICATION_TOKEN）
module.exports = { handleApplicationApi, startServer };
if (require.main === module) startServer();

function startServer() {
  if (process.env.RDFZ_APPLICATION_TOKEN) {
    const { startLessonApplication } = require('./rdfz-sdk.cjs');
    return startLessonApplication(handleApplicationApi);
  }

  // 本地独立启动模式（方便开发者在自己电脑上 `pnpm start` 测试）
  const PORT = Number(process.env.PORT || 5178);
  const HOSTNAME = process.env.HOST || '127.0.0.1';
  const PUBLIC_DIR = path.resolve(__dirname, '..', 'dist');
  const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.webp': 'image/webp',
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const apiIdx = url.pathname.indexOf('/api/');
      if (apiIdx >= 0) {
        const apiRel = url.pathname.slice(apiIdx + 1);
        const controller = new AbortController();
        res.on('close', () => { if (!res.writableFinished) controller.abort(); });
        const request = new Request(url, {
          signal: controller.signal,
          method: req.method,
          headers: new Headers(req.headers),
          body: ['GET', 'HEAD'].includes(req.method || 'GET') ? undefined : Readable.toWeb(req),
          duplex: 'half',
        });
        const response = await handleApplicationApi({
          request,
          context: { opusRootDir: process.cwd() },
          security: { isTrustedOrigin: !req.headers.origin || req.headers.origin === url.origin },
          pathSegments: apiRel.split('/'),
          runtimeServices: null,
        });
        res.writeHead(response.status, Object.fromEntries(response.headers));
        if (response.body) {
          for await (const chunk of Readable.fromWeb(response.body)) res.write(chunk);
        }
        res.end();
        return;
      }

      const rel = decodeURIComponent(url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, ''));
      const candidate = path.resolve(PUBLIC_DIR, rel);
      let target = path.join(PUBLIC_DIR, 'index.html');
      if (candidate.startsWith(PUBLIC_DIR + path.sep)) {
        try {
          const stat = await fs.stat(candidate);
          if (stat.isFile()) target = candidate;
        } catch {}
      }
      const ext = path.extname(target).toLowerCase();
      const buf = await fs.readFile(target);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(buf);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Internal error' }));
    }
  });

  server.listen(PORT, HOSTNAME, () => {
    console.log(`Interest Card Studio local server on http://${HOSTNAME}:${PORT}`);
  });
}
