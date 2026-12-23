import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 5178);
const HOSTNAME = process.env.HOSTNAME || '0.0.0.0';
const PUBLIC_DIR = process.env.PUBLIC_DIR
  ? path.resolve(process.env.PUBLIC_DIR)
  : path.resolve(__dirname, '..', 'dist');

function resolveDataDir() {
  return process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(process.cwd(), 'data');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

// Per-file write queue for safe concurrent JSON persistence
const writeQueues = new Map();

function withFileLock(filePath, fn) {
  const prev = writeQueues.get(filePath) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  writeQueues.set(
    filePath,
    next.finally(() => {
      if (writeQueues.get(filePath) === next) {
        writeQueues.delete(filePath);
      }
    }),
  );
  return next;
}

async function readJsonFile(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJsonFileAtomic(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmp, filePath);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store',
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('JSON 格式错误'));
      }
    });
    req.on('error', reject);
  });
}

function safeId(raw) {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
}

function extractApiPath(pathname) {
  const idx = pathname.indexOf('/api/');
  if (idx >= 0) return pathname.slice(idx);
  return null;
}

/**
 * 服务端大模型调用入口（由部署者通过环境变量配置，或接入平台 runtimeServices.chatCompletion）。
 * 未配置密钥时返回 { fallback: true }，前端自动回退到本地演示模式。
 */
async function callModelOnServer({ systemPrompt, userPrompt, maxTokens = 6000 }) {
  const apiKey = (
    process.env.DEEPSEEK_API_KEY ||
    process.env.AI_API_KEY ||
    process.env.OPENAI_API_KEY ||
    ''
  ).trim();
  if (!apiKey) {
    return { fallback: true, content: '' };
  }

  const baseUrl = (
    process.env.DEEPSEEK_BASE_URL ||
    process.env.AI_BASE_URL ||
    'https://api.deepseek.com/v1'
  ).replace(/\/$/, '');
  const model = process.env.DEEPSEEK_MODEL || process.env.AI_MODEL || 'deepseek-chat';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`模型服务返回 ${response.status}: ${errText.slice(0, 160)}`);
    }
    const payload = await response.json();
    const content = payload?.choices?.[0]?.message?.content || '';
    return { fallback: false, content };
  } finally {
    clearTimeout(timeout);
  }
}

async function handleApi(req, res, apiPath) {
  const method = req.method || 'GET';
  const dataDir = resolveDataDir();

  // 1. 匿名健康检查（不抢任何数据锁）
  if (apiPath === '/api/health' && method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      aiConfigured: Boolean(
        process.env.DEEPSEEK_API_KEY || process.env.AI_API_KEY || process.env.OPENAI_API_KEY,
      ),
    });
  }

  // 2. 服务端 AI 兴趣卡生成接口
  if (apiPath === '/api/ai/generate' && method === 'POST') {
    const body = await readJsonBody(req);
    const systemPrompt = String(body.systemPrompt || '');
    const userPrompt = String(body.userPrompt || body.prompt || '');
    if (!userPrompt.trim()) {
      return sendJson(res, 400, { error: '请输入创作想法' });
    }
    const result = await callModelOnServer({
      systemPrompt:
        systemPrompt ||
        '你是帮初中生制作单文件 HTML 互动兴趣卡的助手。只输出一个包含完整 CSS/JS、零外网依赖的单文件 HTML 代码块。',
      userPrompt,
    });
    return sendJson(res, 200, result);
  }

  // 3. 全班展厅列表与发布
  const galleryFile = path.join(dataDir, 'gallery.json');
  if (apiPath === '/api/gallery' && method === 'GET') {
    const list = await readJsonFile(galleryFile, []);
    return sendJson(res, 200, { cards: Array.isArray(list) ? list : [] });
  }

  if (apiPath === '/api/gallery' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!body || !body.title || !body.html) {
      return sendJson(res, 400, { error: '缺少作品标题或网页内容' });
    }
    const card = {
      id: safeId(body.id) || `gal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: body.projectId ? String(body.projectId) : undefined,
      title: String(body.title).slice(0, 40),
      icon: String(body.icon || '✨').slice(0, 8),
      description: String(body.description || '').slice(0, 120),
      authorName: String(body.authorName || '同学').slice(0, 24),
      themeId: String(body.themeId || 'free'),
      html: String(body.html),
      likes: Number(body.likes || 0),
      plays: Number(body.plays || 0),
      publishedAt: Date.now(),
    };
    const updated = await withFileLock(galleryFile, async () => {
      const list = await readJsonFile(galleryFile, []);
      const existing = list.find((c) => c.id === card.id);
      if (existing) {
        card.likes = existing.likes || 0;
        card.plays = existing.plays || 0;
      }
      const next = [card, ...list.filter((c) => c.id !== card.id)].slice(0, 120);
      await writeJsonFileAtomic(galleryFile, next);
      return next;
    });
    return sendJson(res, 200, { card, cards: updated });
  }

  const galleryAction = apiPath.match(/^\/api\/gallery\/([^/]+)\/(like|play)$/);
  if (galleryAction && method === 'POST') {
    const targetId = safeId(galleryAction[1]);
    const action = galleryAction[2];
    const body = await readJsonBody(req);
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
    return sendJson(res, 200, { cards: updated });
  }

  // 4. 兴趣卡排行榜与投票微数据库
  const cardDbMatch = apiPath.match(/^\/api\/cards\/([^/]+)\/(db|scores|votes)$/);
  if (cardDbMatch) {
    const cardId = safeId(cardDbMatch[1]);
    const sub = cardDbMatch[2];
    const dbFile = path.join(dataDir, 'cards', `${cardId}.json`);

    if (sub === 'db' && method === 'GET') {
      const db = await readJsonFile(dbFile, { leaderboard: [], votes: {} });
      return sendJson(res, 200, db);
    }

    if (sub === 'scores' && method === 'POST') {
      const body = await readJsonBody(req);
      const leaderboard = await withFileLock(dbFile, async () => {
        const db = await readJsonFile(dbFile, { leaderboard: [], votes: {} });
        const entry = {
          id: `sc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          playerName: String(body.playerName || '同学').slice(0, 24),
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
      return sendJson(res, 200, { leaderboard });
    }

    if (sub === 'votes' && method === 'POST') {
      const body = await readJsonBody(req);
      const option = String(body.option || '').trim().slice(0, 40);
      const votes = await withFileLock(dbFile, async () => {
        const db = await readJsonFile(dbFile, { leaderboard: [], votes: {} });
        db.votes = db.votes && typeof db.votes === 'object' ? db.votes : {};
        if (option) db.votes[option] = Number(db.votes[option] || 0) + 1;
        await writeJsonFileAtomic(dbFile, db);
        return db.votes;
      });
      return sendJson(res, 200, { votes });
    }
  }

  // 5. 科学营共享思路库（期末报告 / PPT 思路）
  const notesFile = path.join(dataDir, 'notes.json');
  if (apiPath === '/api/notes' && method === 'GET') {
    const notes = await readJsonFile(notesFile, []);
    return sendJson(res, 200, { notes: Array.isArray(notes) ? notes : [] });
  }

  if (apiPath === '/api/notes' && method === 'POST') {
    const body = await readJsonBody(req);
    if (!body.title || !body.content) {
      return sendJson(res, 400, { error: '标题和内容不能为空' });
    }
    const note = {
      id: safeId(body.id) || `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: String(body.title).slice(0, 40),
      content: String(body.content).slice(0, 3000),
      source: 'student-input',
      updatedAt: Date.now(),
    };
    const notes = await withFileLock(notesFile, async () => {
      const list = await readJsonFile(notesFile, []);
      const next = [note, ...list.filter((n) => n.id !== note.id)].slice(0, 100);
      await writeJsonFileAtomic(notesFile, next);
      return next;
    });
    return sendJson(res, 200, { note, notes });
  }

  return sendJson(res, 404, { error: 'API 未找到' });
}

async function serveStatic(res, pathname) {
  let cleanPath = decodeURIComponent(pathname.split('?')[0]);
  if (cleanPath === '/' || !cleanPath) cleanPath = '/index.html';
  const rel = cleanPath.replace(/^\/+/, '');
  const candidate = path.resolve(PUBLIC_DIR, rel);

  if (candidate.startsWith(PUBLIC_DIR)) {
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile()) {
        const ext = path.extname(candidate).toLowerCase();
        const content = await fs.readFile(candidate);
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        res.end(content);
        return;
      }
    } catch {
      // fall through to index.html
    }
  }

  try {
    const indexHtml = await fs.readFile(path.join(PUBLIC_DIR, 'index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(indexHtml);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Frontend build not found. Please run pnpm run build first.');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const apiPath = extractApiPath(url.pathname);
    if (apiPath) {
      await handleApi(req, res, apiPath);
      return;
    }
    await serveStatic(res, url.pathname);
  } catch (err) {
    const message = err instanceof Error ? err.message : '服务器内部错误';
    sendJson(res, 500, { error: message });
  }
});

server.listen(PORT, HOSTNAME, () => {
  console.log(`Interest Card Studio server listening on http://${HOSTNAME}:${PORT}`);
});
