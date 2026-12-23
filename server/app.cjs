'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { Readable } = require('node:stream');
const { prompts, inspectCard, validCard } = require('./generation.cjs');

const writeQueues = new Map();
const activeGenerations = new Set();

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

async function readTextFile(filePath, fallback = '') {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return fallback;
  }
}

async function writeTextFileAtomic(filePath, content) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  await fs.writeFile(tmp, content, 'utf8');
  await fs.rename(tmp, filePath);
}

async function writeJsonFileAtomic(filePath, data) {
  await writeTextFileAtomic(filePath, JSON.stringify(data, null, 2));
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

function getLocalModelConfig() {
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
  return { apiKey, baseUrl, model };
}

function extractChunkText(chunk) {
  if (typeof chunk === 'string') return chunk;
  if (chunk && typeof chunk === 'object') {
    if (typeof chunk.content === 'string') return chunk.content;
    if (typeof chunk.text === 'string') return chunk.text;
    if (typeof chunk.delta === 'string') return chunk.delta;
  }
  return '';
}

async function callPlatformOrEnvModel({ request, runtimeServices, systemPrompt, userPrompt }) {
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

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

  if (process.env.RDFZ_APPLICATION_TOKEN) throw Error('application_capability_denied');
  const { apiKey, baseUrl, model } = getLocalModelConfig();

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

async function* streamPlatformOrEnvModel({ request, runtimeServices, systemPrompt, userPrompt }) {
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  // 1. 优先使用平台原生 IPC 流式接口
  if (runtimeServices && typeof runtimeServices.chatCompletionStream === 'function') {
    for await (const rawChunk of runtimeServices.chatCompletionStream({
      messages,
      thinking: 'disabled',
      maxTokens: 8192,
      timeoutMs: 110_000,
      signal: request.signal,
    })) {
      const piece = extractChunkText(rawChunk);
      if (piece) yield piece;
    }
    return;
  }

  // 2. 平台未提供流式（例如测试 mock），回退到非流式
  if (runtimeServices && typeof runtimeServices.chatCompletion === 'function') {
    const content = await callPlatformOrEnvModel({ request, runtimeServices, systemPrompt, userPrompt });
    if (content) yield content;
    return;
  }

  // 3. 本地开发流式调用 OpenAI 兼容接口
  if (process.env.RDFZ_APPLICATION_TOKEN) throw Error('application_capability_denied');
  const { apiKey, baseUrl, model } = getLocalModelConfig();

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, max_tokens: 8192, stream: true, messages }),
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(110000)]),
  });
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    throw Object.assign(Error('provider_failed'), { status: res.status || 502 });
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx = buffer.indexOf('\n');
      while (idx !== -1) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (line.startsWith('data:')) {
          const payload = line.slice(5).trim();
          if (payload && payload !== '[DONE]') {
            try {
              const parsed = JSON.parse(payload);
              const delta = parsed?.choices?.[0]?.delta?.content;
              if (typeof delta === 'string' && delta) yield delta;
            } catch {}
          }
        }
        idx = buffer.indexOf('\n');
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function mapModelError(error) {
  if (/capability_denied|model_access|forbidden/i.test(String(error?.message)) || error?.status === 503) {
    return { status: 503, error: '模型服务未开启或暂不可用，请联系老师。' };
  }
  if (error?.status === 429) {
    return { status: 429, error: '同时创作的人较多，请稍后再试。' };
  }
  if (/timeout|timed out/i.test(String(error?.name) + String(error?.message))) {
    return { status: 504, error: '生成超时，请尝试更小的改动。' };
  }
  return { status: 502, error: 'AI 暂时没有完成创作，请稍后重试。' };
}

function mapInspectFailure(reason) {
  if (reason === 'truncated') {
    return '作品代码偏长导致输出被截断。可以让 AI「先精简整理代码结构」，或把这次改动拆小一点再试。';
  }
  return '这次网页不完整或含外部依赖，请重试或缩小改动。';
}

function extractStreamingProgress(buffer) {
  const docIdx = buffer.search(/<!doctype\s+html>/i);
  const fenceIdx = buffer.indexOf('```');
  const cut = docIdx >= 0 ? (fenceIdx >= 0 ? Math.min(docIdx, fenceIdx) : docIdx) : fenceIdx;
  const rawPreview = (cut >= 0 ? buffer.slice(0, cut) : buffer)
    .replace(/^(?:[-*•]\s*)?(?:本次变化|本次改动|改动说明|变化)[：:]\s*/gm, '')
    .trim()
    .slice(0, 140);

  let stage = 'thinking';
  if (docIdx >= 0) {
    stage = 'writing_code';
  } else if (rawPreview.length > 0) {
    stage = 'writing_summary';
  }
  return { stage, chars: buffer.length, summaryPreview: rawPreview };
}

// --- Classroom summary & student workspace helpers ---

async function updateClassroomSummary(storageRoot, actor, updater) {
  if (!storageRoot || actor.role === 'teacher') return;
  const studentKey = safeId(actor.id || 'local_player');
  const summaryFile = path.join(storageRoot, 'classroom-summary.json');
  await withFileLock(summaryFile, async () => {
    const map = await readJsonFile(summaryFile, {});
    const prev = map[studentKey] || {
      studentId: studentKey,
      studentName: actor.name || '本地玩家',
      className: actor.className || '科学营',
      projectCount: 0,
      currentTitle: '',
      currentVersionCount: 0,
      totalVersions: 0,
      totalGenerations: 0,
      consecutiveErrors: 0,
      lastPrompt: '',
      lastError: '',
      lastStatus: 'idle',
      lastActiveAt: Date.now(),
      publishedCount: 0,
      publishedCardIds: [],
    };
    const next = updater({
      ...prev,
      studentName: actor.name || prev.studentName || '同学',
      className: actor.className || prev.className || '科学营',
    });
    map[studentKey] = { ...next, lastActiveAt: Date.now() };
    await writeJsonFileAtomic(summaryFile, map);
  });
}

function sanitizeProjects(rawProjects) {
  if (!Array.isArray(rawProjects)) return null;
  const projects = [];
  for (const p of rawProjects.slice(0, 20)) {
    if (!p || typeof p.id !== 'string' || !p.id) continue;
    const versions = [];
    if (Array.isArray(p.versions)) {
      for (const v of p.versions.slice(-60)) {
        if (
          !v ||
          typeof v.id !== 'string' ||
          typeof v.html !== 'string' ||
          typeof v.title !== 'string' ||
          typeof v.prompt !== 'string' ||
          typeof v.summary !== 'string' ||
          v.html.length > 300000
        ) {
          continue;
        }
        versions.push({
          id: v.id.slice(0, 64),
          ...(typeof v.parentId === 'string' && v.parentId ? { parentId: v.parentId.slice(0, 64) } : {}),
          title: v.title.slice(0, 60),
          summary: v.summary.slice(0, 240),
          ...(Array.isArray(v.nextSteps)
            ? {
                nextSteps: v.nextSteps
                  .filter((s) => typeof s === 'string' && s.trim())
                  .slice(0, 3)
                  .map((s) => s.trim().slice(0, 36)),
              }
            : {}),
          html: v.html,
          prompt: v.prompt.slice(0, 6000),
          ...(typeof v.createdAt === 'number' ? { createdAt: v.createdAt } : {}),
          ...(v.starred ? { starred: true } : {}),
        });
      }
    }
    const activeVersionId =
      typeof p.activeVersionId === 'string' && versions.some((v) => v.id === p.activeVersionId)
        ? p.activeVersionId
        : versions[versions.length - 1]?.id;
    const publishedMeta =
      p.publishedMeta && typeof p.publishedMeta === 'object'
        ? {
            title: String(p.publishedMeta.title || '').slice(0, 40),
            icon: String(p.publishedMeta.icon || '✨').slice(0, 8),
            description: String(p.publishedMeta.description || '').slice(0, 120),
          }
        : undefined;
    projects.push({
      id: p.id.slice(0, 64),
      draft: typeof p.draft === 'string' ? p.draft.slice(0, 6000) : '',
      versions,
      ...(activeVersionId ? { activeVersionId } : {}),
      ...(typeof p.publishedGalleryId === 'string' && p.publishedGalleryId
        ? { publishedGalleryId: safeId(p.publishedGalleryId) }
        : {}),
      ...(publishedMeta ? { publishedMeta } : {}),
    });
  }
  return projects;
}

// --- Split Gallery helpers (with seamless legacy gallery.json migration) ---

function galleryIndexPath(storageRoot) {
  return path.join(storageRoot, 'gallery-index.json');
}

function galleryLegacyPath(storageRoot) {
  return path.join(storageRoot, 'gallery.json');
}

function galleryHtmlPath(storageRoot, cardId) {
  return path.join(storageRoot, 'gallery-cards', `${safeId(cardId)}.html`);
}

function galleryFeedbackPath(storageRoot, cardId) {
  return path.join(storageRoot, 'gallery-feedback', `${safeId(cardId)}.json`);
}

function normalizeGalleryMeta(item) {
  const likedBy = Array.isArray(item.likedBy) ? item.likedBy.filter((x) => typeof x === 'string') : [];
  const likes = likedBy.length > 0 ? likedBy.length : Math.max(0, Number(item.likes || 0));
  return {
    id: safeId(item.id),
    title: String(item.title || '我的兴趣卡').slice(0, 40),
    icon: String(item.icon || '✨').slice(0, 8),
    description: String(item.description || '').slice(0, 120),
    authorName: String(item.authorName || '同学').slice(0, 24),
    authorId: item.authorId ? String(item.authorId) : undefined,
    versionNumber: typeof item.versionNumber === 'number' ? item.versionNumber : undefined,
    likes,
    likedBy,
    plays: Math.max(0, Number(item.plays || 0)),
    feedbackCount: Math.max(0, Number(item.feedbackCount || 0)),
    publishedAt: Number(item.publishedAt || Date.now()),
  };
}

function toPublicGalleryCard(meta, viewerId) {
  const likedByMe = Boolean(viewerId && Array.isArray(meta.likedBy) && meta.likedBy.includes(viewerId));
  return {
    id: meta.id,
    title: meta.title,
    icon: meta.icon,
    description: meta.description,
    authorName: meta.authorName,
    authorId: meta.authorId,
    versionNumber: meta.versionNumber,
    likes: meta.likes,
    likedByMe,
    plays: meta.plays,
    feedbackCount: meta.feedbackCount || 0,
    publishedAt: meta.publishedAt,
  };
}

async function readGalleryIndex(storageRoot) {
  const indexFile = galleryIndexPath(storageRoot);
  const existing = await readJsonFile(indexFile, null);
  if (Array.isArray(existing)) {
    return existing.map(normalizeGalleryMeta);
  }
  const legacy = await readJsonFile(galleryLegacyPath(storageRoot), []);
  if (!Array.isArray(legacy) || legacy.length === 0) return [];
  return legacy.map(normalizeGalleryMeta);
}

async function readGalleryHtml(storageRoot, cardId) {
  const html = await readTextFile(galleryHtmlPath(storageRoot, cardId), '');
  if (html) return html;
  const legacy = await readJsonFile(galleryLegacyPath(storageRoot), []);
  if (Array.isArray(legacy)) {
    const found = legacy.find((c) => safeId(c?.id) === safeId(cardId));
    if (found && typeof found.html === 'string') return found.html;
  }
  return '';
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
    const viewerKey = actor.id || 'local_player';

    if (subPath === '/api/session' && method === 'GET') {
      return json({
        ...actor,
        hosted,
        school: context?.dataScope?.schoolId,
        classId: context?.dataScope?.classId,
        dataMode: context?.dataScope?.mode || (hosted ? 'pending' : 'standalone'),
      });
    }
    if (hosted && (!actor.authenticated || !storageRoot)) {
      return json({ error: '请先通过课件入口登录。', needLogin: true }, 401);
    }
    if ((method === 'POST' || method === 'DELETE') && input.security?.isTrustedOrigin === false) {
      return json({ error: '请在课件内操作。' }, 403);
    }

    // 2. 学生工作台云端持久化 & 我的作品收到的同学建议
    if (subPath === '/api/workspace' && method === 'GET') {
      if (!storageRoot) return json({ projects: [], feedbackByCard: {} });
      const studentFile = path.join(storageRoot, 'students', `${safeId(viewerKey)}.json`);
      const record = await readJsonFile(studentFile, null);
      const projects = Array.isArray(record?.projects) ? record.projects : [];

      const feedbackByCard = {};
      const cardIds = new Set();
      for (const p of projects) {
        if (p.publishedGalleryId) cardIds.add(safeId(p.publishedGalleryId));
      }
      if (actor.id) {
        const index = await readGalleryIndex(storageRoot);
        for (const c of index) {
          if (c.authorId === actor.id) cardIds.add(c.id);
        }
      }
      for (const cid of cardIds) {
        const list = await readJsonFile(galleryFeedbackPath(storageRoot, cid), []);
        if (Array.isArray(list) && list.length) feedbackByCard[cid] = list;
      }

      return json({
        projects,
        updatedAt: record?.updatedAt || 0,
        feedbackByCard,
      });
    }

    if (subPath === '/api/workspace' && method === 'POST') {
      if (!storageRoot) return json({ ok: false }, 400);
      const body = await readJsonBody(request, 6 * 1024 * 1024);
      const projects = sanitizeProjects(body.projects);
      if (!projects) return json({ error: '作品数据格式不正确' }, 400);

      const studentKey = safeId(viewerKey);
      const studentFile = path.join(storageRoot, 'students', `${studentKey}.json`);
      const updatedAt = Date.now();
      await withFileLock(studentFile, async () => {
        await writeJsonFileAtomic(studentFile, {
          studentId: studentKey,
          studentName: actor.name || '本地玩家',
          className: actor.className || '科学营',
          updatedAt,
          projects,
        });
      });

      const active = projects[0];
      const activeVer = active?.versions?.find((v) => v.id === active.activeVersionId) || active?.versions?.at(-1);
      const totalVersions = projects.reduce((sum, p) => sum + p.versions.length, 0);
      const publishedCardIds = [...new Set(projects.map((p) => p.publishedGalleryId).filter(Boolean))];

      await updateClassroomSummary(storageRoot, actor, (prev) => ({
        ...prev,
        projectCount: projects.filter((p) => p.versions.length > 0 || p.draft.trim()).length,
        currentTitle: activeVer?.title || active?.draft?.slice(0, 24) || prev.currentTitle,
        currentVersionCount: active?.versions?.length || 0,
        totalVersions,
        publishedCount: publishedCardIds.length,
        publishedCardIds,
        ...(totalVersions > prev.totalVersions
          ? { consecutiveErrors: 0, lastError: '', lastStatus: prev.lastStatus === 'published' ? 'published' : 'idle' }
          : {}),
      }));

      return json({ ok: true, updatedAt });
    }

    if (subPath === '/api/workspace/error' && method === 'POST') {
      if (!storageRoot) return json({ ok: true });
      const body = await readJsonBody(request, 32 * 1024);
      const errText = String(body.error || '').trim().slice(0, 240);
      const promptText = String(body.prompt || '').trim().slice(0, 120);
      if (errText) {
        await updateClassroomSummary(storageRoot, actor, (prev) => ({
          ...prev,
          lastError: errText,
          ...(promptText ? { lastPrompt: promptText } : {}),
          lastStatus: 'error',
          consecutiveErrors: (prev.consecutiveErrors || 0) + 1,
        }));
      }
      return json({ ok: true });
    }

    // 3. AI 生成与连续迭代（同时支持 JSON 与 SSE 流式响应）
    if (subPath === '/api/ai/generate' && method === 'POST') {
      const body = await readJsonBody(request, 2 * 1024 * 1024);
      const inputPrompts = prompts(body);
      if (!inputPrompts) return json({ error: '请检查想法或当前版本。' }, 400);

      const inflightKey = `${storageRoot || 'local'}:${viewerKey}`;
      if (activeGenerations.has(inflightKey)) {
        return json({ error: '你上一轮创作还在进行中，请稍候或先点停止。' }, 429);
      }

      const ideaPreview = String(body.idea || '').trim().slice(0, 140);
      const wantsStream =
        body.stream === true || String(request.headers.get('accept') || '').includes('text/event-stream');

      if (!wantsStream) {
        activeGenerations.add(inflightKey);
        try {
          await updateClassroomSummary(storageRoot, actor, (prev) => ({
            ...prev,
            lastPrompt: ideaPreview,
            lastStatus: 'generating',
            totalGenerations: (prev.totalGenerations || 0) + 1,
          })).catch(() => {});

          const content = await callPlatformOrEnvModel({ request, runtimeServices, ...inputPrompts });
          const inspected = inspectCard(content);
          if (!inspected.ok) {
            const msg = mapInspectFailure(inspected.reason);
            await updateClassroomSummary(storageRoot, actor, (prev) => ({
              ...prev,
              lastError: msg,
              lastStatus: 'error',
              consecutiveErrors: (prev.consecutiveErrors || 0) + 1,
            })).catch(() => {});
            return json({ error: msg, reason: inspected.reason }, 422);
          }

          await updateClassroomSummary(storageRoot, actor, (prev) => ({
            ...prev,
            currentTitle: inspected.card.title,
            lastError: '',
            lastStatus: 'idle',
            consecutiveErrors: 0,
          })).catch(() => {});

          return json(inspected.card);
        } catch (error) {
          const mapped = mapModelError(error);
          await updateClassroomSummary(storageRoot, actor, (prev) => ({
            ...prev,
            lastError: mapped.error,
            lastStatus: 'error',
            consecutiveErrors: (prev.consecutiveErrors || 0) + 1,
          })).catch(() => {});
          return json({ error: mapped.error }, mapped.status);
        } finally {
          activeGenerations.delete(inflightKey);
        }
      }

      // SSE 流式路径
      activeGenerations.add(inflightKey);
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          let closed = false;
          const sendEvent = (event, data) => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
            } catch {
              closed = true;
            }
          };
          const keepalive = setInterval(() => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(': keepalive\n\n'));
            } catch {
              closed = true;
            }
          }, 8000);

          try {
            await updateClassroomSummary(storageRoot, actor, (prev) => ({
              ...prev,
              lastPrompt: ideaPreview,
              lastStatus: 'generating',
              totalGenerations: (prev.totalGenerations || 0) + 1,
            })).catch(() => {});

            sendEvent('progress', { stage: 'thinking', chars: 0, summaryPreview: '' });

            let fullText = '';
            let lastEmit = 0;
            let lastStage = 'thinking';

            for await (const chunk of streamPlatformOrEnvModel({ request, runtimeServices, ...inputPrompts })) {
              fullText += chunk;
              const now = Date.now();
              const prog = extractStreamingProgress(fullText);
              if (prog.stage !== lastStage || now - lastEmit >= 180) {
                lastStage = prog.stage;
                lastEmit = now;
                sendEvent('progress', prog);
              }
            }

            if (request.signal?.aborted) {
              await updateClassroomSummary(storageRoot, actor, (prev) => ({
                ...prev,
                lastStatus: 'idle',
              })).catch(() => {});
              return;
            }

            sendEvent('progress', { stage: 'validating', chars: fullText.length, summaryPreview: '' });
            const inspected = inspectCard(fullText);
            if (!inspected.ok) {
              const msg = mapInspectFailure(inspected.reason);
              await updateClassroomSummary(storageRoot, actor, (prev) => ({
                ...prev,
                lastError: msg,
                lastStatus: 'error',
                consecutiveErrors: (prev.consecutiveErrors || 0) + 1,
              })).catch(() => {});
              sendEvent('error', { error: msg, reason: inspected.reason, status: 422 });
              return;
            }

            await updateClassroomSummary(storageRoot, actor, (prev) => ({
              ...prev,
              currentTitle: inspected.card.title,
              lastError: '',
              lastStatus: 'idle',
              consecutiveErrors: 0,
            })).catch(() => {});

            sendEvent('done', inspected.card);
          } catch (error) {
            if (request.signal?.aborted || /cancelled|abort/i.test(String(error?.message))) {
              await updateClassroomSummary(storageRoot, actor, (prev) => ({
                ...prev,
                lastStatus: 'idle',
              })).catch(() => {});
            } else {
              const mapped = mapModelError(error);
              await updateClassroomSummary(storageRoot, actor, (prev) => ({
                ...prev,
                lastError: mapped.error,
                lastStatus: 'error',
                consecutiveErrors: (prev.consecutiveErrors || 0) + 1,
              })).catch(() => {});
              sendEvent('error', { error: mapped.error, status: mapped.status });
            }
          } finally {
            clearInterval(keepalive);
            activeGenerations.delete(inflightKey);
            if (!closed) {
              closed = true;
              try {
                controller.close();
              } catch {}
            }
          }
        },
        cancel() {
          activeGenerations.delete(inflightKey);
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'private, no-cache, no-transform',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    // 4. 全班展厅（索引与 HTML 拆分存储 + 同学改进建议）
    if (subPath === '/api/gallery' && method === 'GET') {
      if (!storageRoot) return json({ cards: [] });
      const index = await readGalleryIndex(storageRoot);
      return json({ cards: index.map((c) => toPublicGalleryCard(c, viewerKey)) });
    }

    if (subPath === '/api/gallery' && method === 'POST') {
      const body = await readJsonBody(request, 2 * 1024 * 1024);
      if (!body.title || !validCard(body.html)) {
        return json({ error: '缺少作品标题或网页内容' }, 400);
      }
      const cardId = safeId(body.id) || `gal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const indexFile = galleryIndexPath(storageRoot);
      const htmlFile = galleryHtmlPath(storageRoot, cardId);
      const htmlStr = String(body.html);

      const { savedMeta, updatedIndex } = await withFileLock(indexFile, async () => {
        const list = await readGalleryIndex(storageRoot);
        const existing = list.find((c) => c.id === cardId);
        if (existing && hosted && existing.authorId !== actor.id) {
          throw Object.assign(Error('forbidden'), { status: 403 });
        }
        const meta = {
          id: cardId,
          title: String(body.title).trim().slice(0, 40),
          icon: String(body.icon || '✨').slice(0, 8),
          description: String(body.description || '').trim().slice(0, 120),
          authorName: actor.authenticated ? actor.name : String(body.authorName || '同学').slice(0, 24),
          authorId: actor.id || existing?.authorId || undefined,
          versionNumber:
            typeof body.versionNumber === 'number'
              ? Math.max(1, Math.min(999, Math.trunc(body.versionNumber)))
              : existing?.versionNumber,
          likes: existing ? existing.likes : 0,
          likedBy: existing ? existing.likedBy : [],
          plays: existing ? existing.plays : 0,
          feedbackCount: existing ? existing.feedbackCount : 0,
          publishedAt: Date.now(),
        };
        await writeTextFileAtomic(htmlFile, htmlStr);
        const next = [meta, ...list.filter((c) => c.id !== cardId)].slice(0, 120);
        await writeJsonFileAtomic(indexFile, next);
        return { savedMeta: meta, updatedIndex: next };
      });

      await updateClassroomSummary(storageRoot, actor, (prev) => {
        const ids = [...new Set([cardId, ...(prev.publishedCardIds || [])])];
        return {
          ...prev,
          currentTitle: savedMeta.title,
          publishedCount: ids.length,
          publishedCardIds: ids,
          lastStatus: 'published',
        };
      }).catch(() => {});

      return json({
        card: { ...toPublicGalleryCard(savedMeta, viewerKey), html: htmlStr },
        cards: updatedIndex.map((c) => toPublicGalleryCard(c, viewerKey)),
      });
    }

    const galleryDetail = subPath.match(/^\/api\/gallery\/([^/]+)$/);
    if (galleryDetail && method === 'GET') {
      if (!storageRoot) return json({ error: '作品不存在' }, 404);
      const targetId = safeId(galleryDetail[1]);
      const index = await readGalleryIndex(storageRoot);
      const found = index.find((c) => c.id === targetId);
      if (!found) return json({ error: '作品不存在或已下架' }, 404);
      const [html, feedback] = await Promise.all([
        readGalleryHtml(storageRoot, targetId),
        readJsonFile(galleryFeedbackPath(storageRoot, targetId), []),
      ]);
      if (!html) return json({ error: '作品内容缺失' }, 404);
      return json({
        card: {
          ...toPublicGalleryCard(found, viewerKey),
          html,
          feedback: Array.isArray(feedback) ? feedback : [],
        },
      });
    }

    const galleryAction = subPath.match(/^\/api\/gallery\/([^/]+)\/(like|play)$/);
    if (galleryAction && method === 'POST') {
      if (!storageRoot) return json({ cards: [] });
      const targetId = safeId(galleryAction[1]);
      const action = galleryAction[2];
      const indexFile = galleryIndexPath(storageRoot);
      const { updatedCard, updatedIndex } = await withFileLock(indexFile, async () => {
        const list = await readGalleryIndex(storageRoot);
        let changed = null;
        const next = list.map((c) => {
          if (c.id !== targetId) return c;
          if (action === 'play') {
            changed = { ...c, plays: Number(c.plays || 0) + 1 };
            return changed;
          }
          const likedBy = new Set(Array.isArray(c.likedBy) ? c.likedBy : []);
          if (likedBy.has(viewerKey)) likedBy.delete(viewerKey);
          else likedBy.add(viewerKey);
          const arr = [...likedBy];
          changed = { ...c, likedBy: arr, likes: arr.length };
          return changed;
        });
        await writeJsonFileAtomic(indexFile, next);
        return { updatedCard: changed, updatedIndex: next };
      });
      return json({
        card: updatedCard ? toPublicGalleryCard(updatedCard, viewerKey) : null,
        cards: updatedIndex.map((c) => toPublicGalleryCard(c, viewerKey)),
      });
    }

    const galleryFeedbackMatch = subPath.match(/^\/api\/gallery\/([^/]+)\/feedback$/);
    if (galleryFeedbackMatch && method === 'POST') {
      if (!storageRoot) return json({ error: '服务未就绪' }, 400);
      const targetId = safeId(galleryFeedbackMatch[1]);
      const body = await readJsonBody(request, 16 * 1024);
      const content = String(body.content || '').trim().slice(0, 120);
      if (content.length < 2) return json({ error: '建议至少写 2 个字哦。' }, 400);

      const index = await readGalleryIndex(storageRoot);
      if (!index.some((c) => c.id === targetId)) {
        return json({ error: '作品不存在' }, 404);
      }

      const fbFile = galleryFeedbackPath(storageRoot, targetId);
      const item = {
        id: `fb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        authorId: viewerKey,
        authorName: actor.authenticated ? actor.name : '同学',
        content,
        createdAt: Date.now(),
        resolved: false,
      };
      const feedbackList = await withFileLock(fbFile, async () => {
        const existing = await readJsonFile(fbFile, []);
        const next = [item, ...(Array.isArray(existing) ? existing : [])].slice(0, 80);
        await writeJsonFileAtomic(fbFile, next);
        return next;
      });

      const indexFile = galleryIndexPath(storageRoot);
      await withFileLock(indexFile, async () => {
        const list = await readGalleryIndex(storageRoot);
        const next = list.map((c) => (c.id === targetId ? { ...c, feedbackCount: feedbackList.length } : c));
        await writeJsonFileAtomic(indexFile, next);
      });

      return json({ item, feedback: feedbackList });
    }

    const feedbackResolveMatch = subPath.match(/^\/api\/gallery\/([^/]+)\/feedback\/([^/]+)\/resolve$/);
    if (feedbackResolveMatch && method === 'POST') {
      if (!storageRoot) return json({ error: '服务未就绪' }, 400);
      const targetId = safeId(feedbackResolveMatch[1]);
      const fbId = safeId(feedbackResolveMatch[2]);
      const index = await readGalleryIndex(storageRoot);
      const card = index.find((c) => c.id === targetId);
      if (!card) return json({ error: '作品不存在' }, 404);
      if (hosted && actor.role !== 'teacher' && card.authorId !== actor.id) {
        return json({ error: '只有作品作者或老师可以标记建议。' }, 403);
      }

      const fbFile = galleryFeedbackPath(storageRoot, targetId);
      const feedbackList = await withFileLock(fbFile, async () => {
        const existing = await readJsonFile(fbFile, []);
        const next = (Array.isArray(existing) ? existing : []).map((f) =>
          f.id === fbId ? { ...f, resolved: !f.resolved } : f,
        );
        await writeJsonFileAtomic(fbFile, next);
        return next;
      });
      return json({ feedback: feedbackList });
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

    // 6. 教师巡场看板 API（严格校验 context.teacher，学生端禁止访问）
    if (subPath.startsWith('/api/teacher/')) {
      if (actor.role !== 'teacher') {
        return json({ error: '仅教师后台可访问此接口。' }, 403);
      }
      if (!storageRoot) {
        return json({ students: [], gallery: [], summary: { totalStudents: 0, activeCount: 0, publishedCount: 0, stuckCount: 0, totalVersions: 0 } });
      }

      if (subPath === '/api/teacher/overview' && method === 'GET') {
        const [summaryMap, galleryIndex] = await Promise.all([
          readJsonFile(path.join(storageRoot, 'classroom-summary.json'), {}),
          readGalleryIndex(storageRoot),
        ]);
        const now = Date.now();
        const students = Object.values(summaryMap && typeof summaryMap === 'object' ? summaryMap : []).map((s) => {
          const idleMinutes = Math.floor(Math.max(0, now - Number(s.lastActiveAt || now)) / 60000);
          const needsAttention =
            Number(s.consecutiveErrors || 0) >= 2 ||
            (Number(s.totalVersions || 0) === 0 && idleMinutes >= 5) ||
            s.lastStatus === 'error';
          return { ...s, idleMinutes, needsAttention };
        });

        students.sort((a, b) => {
          if (a.needsAttention !== b.needsAttention) return a.needsAttention ? -1 : 1;
          return Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0);
        });

        const activeCount = students.filter((s) => s.idleMinutes <= 15).length;
        const publishedStudents = students.filter((s) => Number(s.publishedCount || 0) > 0).length;
        const stuckCount = students.filter((s) => s.needsAttention).length;
        const totalVersions = students.reduce((sum, s) => sum + Number(s.totalVersions || 0), 0);

        return json({
          className: actor.className,
          students,
          gallery: galleryIndex.map((c) => toPublicGalleryCard(c, viewerKey)),
          summary: {
            totalStudents: students.length,
            activeCount,
            publishedCount: publishedStudents,
            galleryCount: galleryIndex.length,
            stuckCount,
            totalVersions,
          },
        });
      }

      const studentDetailMatch = subPath.match(/^\/api\/teacher\/students\/([^/]+)$/);
      if (studentDetailMatch && method === 'GET') {
        const targetStudentId = safeId(studentDetailMatch[1]);
        const studentFile = path.join(storageRoot, 'students', `${targetStudentId}.json`);
        const record = await readJsonFile(studentFile, null);
        if (!record) return json({ error: '该学生尚未保存作品记录' }, 404);
        return json(record);
      }

      const removeGalleryMatch = subPath.match(/^\/api\/teacher\/gallery\/([^/]+)$/);
      if (removeGalleryMatch && method === 'DELETE') {
        const targetId = safeId(removeGalleryMatch[1]);
        const indexFile = galleryIndexPath(storageRoot);
        const updatedIndex = await withFileLock(indexFile, async () => {
          const list = await readGalleryIndex(storageRoot);
          const next = list.filter((c) => c.id !== targetId);
          await writeJsonFileAtomic(indexFile, next);
          return next;
        });
        return json({ cards: updatedIndex.map((c) => toPublicGalleryCard(c, viewerKey)) });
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
      const forwardedProto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
      const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
      const url = new URL(req.url || '/', `${forwardedProto}://${forwardedHost}`);
      const apiIdx = url.pathname.indexOf('/api/');
      if (apiIdx >= 0) {
        const apiRel = url.pathname.slice(apiIdx + 1);
        const controller = new AbortController();
        res.on('close', () => {
          if (!res.writableFinished) controller.abort();
        });
        const request = new Request(url, {
          signal: controller.signal,
          method: req.method,
          headers: new Headers(req.headers),
          body: ['GET', 'HEAD', 'DELETE'].includes(req.method || 'GET') ? undefined : Readable.toWeb(req),
          duplex: 'half',
        });
        const originHeader = req.headers.origin;
        const isTrustedOrigin = !originHeader || originHeader === url.origin || originHeader === `https://${forwardedHost}`;
        const response = await handleApplicationApi({
          request,
          context: { opusRootDir: process.cwd() },
          security: { isTrustedOrigin },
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
