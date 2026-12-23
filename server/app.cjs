'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { Readable } = require('node:stream');
const { checkJsSyntax, critiquePrompts, prompts, inspectCard, parseCritique, stitchContinuation, validCard } = require('./generation.cjs');

const writeQueues = new Map();
const activeGenerations = new Set();

// Coalesced per-storageRoot classroom summary cache to avoid 30-way lock contention on NAS
const summaryStates = new Map();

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
  try {
    await fs.writeFile(tmp, content, 'utf8');
    await fs.rename(tmp, filePath);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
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

function isRetryableCongestionError(error) {
  if (!error) return false;
  if (error.status === 429 || error.status === 503) return true;
  const msg = String(error.message || '') + ' ' + String(error.code || '');
  return /429|503|busy|rate.?limit|queue.?timeout|queue.?full|overloaded/i.test(msg);
}

function sleepWithSignal(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason || Error('application_request_cancelled'));
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal.reason || Error('application_request_cancelled'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function callPlatformOrEnvModel({
  request,
  runtimeServices,
  systemPrompt,
  userPrompt,
  messages: explicitMessages,
  maxTokens = 8192,
  timeoutMs = 110_000,
}) {
  const messages = explicitMessages || [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  if (runtimeServices && typeof runtimeServices.chatCompletion === 'function') {
    const result = await runtimeServices.chatCompletion({
      messages,
      thinking: 'disabled',
      maxTokens,
      timeoutMs,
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
    body: JSON.stringify({ model, max_tokens: maxTokens, messages }),
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)]),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw Object.assign(Error('provider_failed'), { status: res.status });
  }
  const data = await res.json();
  return String(data?.choices?.[0]?.message?.content || '').trim();
}

async function* streamPlatformOrEnvModel({ request, runtimeServices, systemPrompt, userPrompt, messages: explicitMessages }) {
  const messages = explicitMessages || [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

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

  if (runtimeServices && typeof runtimeServices.chatCompletion === 'function') {
    const content = await callPlatformOrEnvModel({ request, runtimeServices, messages });
    if (content) yield content;
    return;
  }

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
    return { status: 503, error: '模型服务暂时繁忙或未开启，请稍等几秒再试。' };
  }
  if (error?.status === 429 || /busy|rate.?limit|queue/i.test(String(error?.message))) {
    return { status: 429, error: '同时创作的同学较多，请等 3 秒后再点重试。' };
  }
  if (/timeout|timed out/i.test(String(error?.name) + String(error?.message))) {
    return { status: 504, error: '生成超时，请尝试把这次改动拆小一点再试。' };
  }
  return { status: 502, error: 'AI 暂时没有完成创作，请稍后重试。' };
}

function mapInspectFailure(reason, detail) {
  if (reason === 'truncated') {
    return '作品代码偏长导致输出被截断。可以让 AI「先精简整理代码结构」，或把这次改动拆小一点再试。';
  }
  if (reason === 'syntax_error') {
    return detail ? `生成的代码存在语法问题（${detail}），请重试或把改动拆小一点。` : '生成的代码存在语法问题，请重试。';
  }
  return '这次网页不完整或含外部依赖，请重试或缩小改动。';
}

function extractStreamingProgress(buffer) {
  const docIdx = buffer.search(/<!doctype\s+html>/i);
  const patchIdx = buffer.search(/<{4,}\s*SEARCH/i);
  const codeIdx = docIdx >= 0 && patchIdx >= 0 ? Math.min(docIdx, patchIdx) : Math.max(docIdx, patchIdx);
  const fenceIdx = buffer.indexOf('```');
  const cut = codeIdx >= 0 ? (fenceIdx >= 0 ? Math.min(codeIdx, fenceIdx) : codeIdx) : fenceIdx;
  const rawPreview = (cut >= 0 ? buffer.slice(0, cut) : buffer)
    .replace(/^(?:[-*•]\s*)?(?:本次变化|本次改动|改动说明|变化)[：:]\s*/gm, '')
    .trim()
    .slice(0, 140);

  let stage = 'thinking';
  if (codeIdx >= 0) {
    stage = 'writing_code';
  } else if (rawPreview.length > 0) {
    stage = 'writing_summary';
  }
  return { stage, chars: buffer.length, summaryPreview: rawPreview };
}

// --- Coalesced Classroom Summary (zero lock contention on 30-student bursts) ---

function getSummaryState(storageRoot) {
  let st = summaryStates.get(storageRoot);
  if (!st) {
    st = { map: null, loaded: false, dirty: false, timer: null, loadingPromise: null };
    summaryStates.set(storageRoot, st);
  }
  return st;
}

async function ensureSummaryLoaded(storageRoot) {
  const st = getSummaryState(storageRoot);
  if (st.loaded) return st;
  if (!st.loadingPromise) {
    const summaryFile = path.join(storageRoot, 'classroom-summary.json');
    st.loadingPromise = readJsonFile(summaryFile, {})
      .then((data) => {
        st.map = data && typeof data === 'object' ? data : {};
        st.loaded = true;
        return st;
      })
      .finally(() => {
        st.loadingPromise = null;
      });
  }
  return st.loadingPromise;
}

async function flushClassroomSummary(storageRoot) {
  const st = getSummaryState(storageRoot);
  if (st.timer) {
    clearTimeout(st.timer);
    st.timer = null;
  }
  if (!st.dirty || !st.map) return;
  st.dirty = false;
  const snapshot = { ...st.map };
  const summaryFile = path.join(storageRoot, 'classroom-summary.json');
  await withFileLock(summaryFile, async () => {
    await writeJsonFileAtomic(summaryFile, snapshot);
  }).catch(() => {
    st.dirty = true;
  });
}

async function updateClassroomSummary(storageRoot, actor, updater) {
  if (!storageRoot || actor.role === 'teacher') return;
  const studentKey = safeId(actor.id || 'local_player');
  const st = await ensureSummaryLoaded(storageRoot);
  const prev = st.map[studentKey] || {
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
    feedbackGivenCount: 0,
    feedbackAdoptedCount: 0,
    peersPlayedIds: [],
    peersLikedIds: [],
    badgeCount: 0,
  };
  const next = updater({
    ...prev,
    studentName: actor.name || prev.studentName || '同学',
    className: actor.className || prev.className || '科学营',
  });
  st.map[studentKey] = { ...next, lastActiveAt: Date.now() };
  st.dirty = true;
  if (!st.timer) {
    st.timer = setTimeout(() => {
      st.timer = null;
      void flushClassroomSummary(storageRoot);
    }, 800);
    st.timer.unref?.();
  }
}

async function readClassroomSummaryMap(storageRoot) {
  const st = await ensureSummaryLoaded(storageRoot);
  if (st.dirty) await flushClassroomSummary(storageRoot);
  return st.map || {};
}

// --- Split Student Workspace Storage (meta.json + versions/<versionId>.html) ---

function studentDir(storageRoot, studentKey) {
  return path.join(storageRoot, 'students', safeId(studentKey));
}

function studentMetaPath(storageRoot, studentKey) {
  return path.join(studentDir(storageRoot, studentKey), 'meta.json');
}

function studentLegacyPath(storageRoot, studentKey) {
  return path.join(storageRoot, 'students', `${safeId(studentKey)}.json`);
}

function studentVersionHtmlPath(storageRoot, studentKey, versionId) {
  return path.join(studentDir(storageRoot, studentKey), 'versions', `${safeId(versionId)}.html`);
}

function sanitizeVersionMeta(v) {
  if (
    !v ||
    typeof v.id !== 'string' ||
    !v.id ||
    typeof v.title !== 'string' ||
    typeof v.prompt !== 'string' ||
    typeof v.summary !== 'string'
  ) {
    return null;
  }
  return {
    id: safeId(v.id),
    ...(typeof v.parentId === 'string' && v.parentId ? { parentId: safeId(v.parentId) } : {}),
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
    prompt: v.prompt.slice(0, 6000),
    ...(typeof v.createdAt === 'number' ? { createdAt: v.createdAt } : {}),
    ...(v.starred ? { starred: true } : {}),
  };
}

const HISTORY_LIMIT = 5;

function recentProject(p) {
  const start = p.versions.length - HISTORY_LIMIT;
  const versions = p.versions.flatMap((v, i) =>
    i < start && v?.id !== p.activeVersionId ? [] : [{ ...v, versionNumber: v?.versionNumber ?? i + 1 }],
  );
  const ids = new Set(versions.map((v) => v.id));
  for (const v of versions) {
    if (v.parentId && !ids.has(v.parentId)) delete v.parentId;
  }
  return { ...p, versions };
}

function sanitizeProjectsMetaAndExtractHtml(rawProjects) {
  if (!Array.isArray(rawProjects) || !rawProjects.length || rawProjects.length > 30) return null;
  const projects = [];
  const extractedHtml = new Map();
  const seen = new Set();
  for (const p of rawProjects) {
    if (!p?.id || safeId(p.id) !== p.id || !Array.isArray(p.versions) || projects.some((item) => item.id === p.id)) return null;
    const activeVersionId = p.activeVersionId ?? p.versions.at(-1)?.id;
    const versions = [];
    for (const v of recentProject({ ...p, activeVersionId }).versions) {
      const meta = sanitizeVersionMeta(v);
      if (!meta || meta.id !== v.id || seen.has(v.id)) return null;
      if (!Number.isSafeInteger(v.versionNumber) || v.versionNumber <= (versions.at(-1)?.versionNumber ?? 0)) return null;
      seen.add(v.id);
      if (v.html !== undefined) {
        if (typeof v.html !== 'string' || !v.html.trim() || v.html.length > 300000) return null;
        extractedHtml.set(meta.id, v.html);
      }
      versions.push({ ...meta, versionNumber: v.versionNumber });
    }
    if (versions.length && !versions.some((v) => v.id === activeVersionId)) return null;
    const publishedMeta =
      p.publishedMeta && typeof p.publishedMeta === 'object'
        ? {
            title: String(p.publishedMeta.title || '').slice(0, 40),
            icon: String(p.publishedMeta.icon || '✨').slice(0, 8),
            description: String(p.publishedMeta.description || '').slice(0, 120),
          }
        : undefined;
    projects.push({
      id: safeId(p.id),
      draft: typeof p.draft === 'string' ? p.draft.slice(0, 6000) : '',
      versions,
      ...(activeVersionId ? { activeVersionId } : {}),
      ...(typeof p.publishedGalleryId === 'string' && p.publishedGalleryId
        ? { publishedGalleryId: safeId(p.publishedGalleryId) }
        : {}),
      ...(publishedMeta ? { publishedMeta } : {}),
    });
  }
  return { projects, extractedHtml };
}

async function readStudentRecord(storageRoot, studentKey) {
  const split = await readJsonFile(studentMetaPath(storageRoot, studentKey), null);
  if (split && Array.isArray(split.projects)) return { record: split, legacyHtmlMap: null };

  const legacy = await readJsonFile(studentLegacyPath(storageRoot, studentKey), null);
  if (!legacy || !Array.isArray(legacy.projects)) return { record: null, legacyHtmlMap: null };

  const legacyHtmlMap = new Map();
  const projects = legacy.projects.map((p) => ({
    ...p,
    versions: Array.isArray(p.versions)
      ? p.versions.map((v) => {
          if (typeof v.html === 'string' && v.html) legacyHtmlMap.set(safeId(v.id), v.html);
          const { html: _drop, ...rest } = v;
          return rest;
        })
      : [],
  }));
  return { record: { ...legacy, projects }, legacyHtmlMap };
}

async function readStudentVersionHtml(storageRoot, studentKey, versionId, legacyHtmlMap = null) {
  const safeVid = safeId(versionId);
  if (legacyHtmlMap && legacyHtmlMap.has(safeVid)) return legacyHtmlMap.get(safeVid);
  const direct = await readTextFile(studentVersionHtmlPath(storageRoot, studentKey, safeVid), '');
  if (direct) return direct;
  // Fallback to legacy single-file record if not migrated yet
  const legacy = await readJsonFile(studentLegacyPath(storageRoot, studentKey), null);
  if (legacy && Array.isArray(legacy.projects)) {
    for (const p of legacy.projects) {
      const found = (p.versions || []).find((v) => safeId(v?.id) === safeVid);
      if (found && typeof found.html === 'string') return found.html;
    }
  }
  return '';
}

async function readRetainedHtml(storageRoot, studentKey, id) {
  const { record, legacyHtmlMap } = await readStudentRecord(storageRoot, studentKey);
  if (!record?.projects.some((p) => recentProject(p).versions.some((v) => v.id === id))) return '';
  return readStudentVersionHtml(storageRoot, studentKey, id, legacyHtmlMap);
}

async function hydrateActiveVersionHtmls(storageRoot, studentKey, projects, legacyHtmlMap = null) {
  projects = projects.map(recentProject);
  const ids = new Set();
  // Hydrate the active version of the top 3 projects so initial workspace loads in 1 round-trip
  for (const p of projects.slice(0, 3)) {
    const activeId = p.activeVersionId || p.versions.at(-1)?.id;
    if (activeId) ids.add(activeId);
  }
  const htmlMap = Object.create(null);
  await Promise.all(
    [...ids].map(async (vid) => {
      const h = await readStudentVersionHtml(storageRoot, studentKey, vid, legacyHtmlMap);
      if (h) htmlMap[vid] = h;
    }),
  );
  // Also attach html inline on those active versions for seamless frontend & legacy-test compatibility
  const hydratedProjects = projects.map((p) => ({
    ...p,
    versions: p.versions.map((v) => (htmlMap[v.id] ? { ...v, html: htmlMap[v.id] } : v)),
  }));
  return { projects: hydratedProjects, htmlMap };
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

function teacherBadgesPath(storageRoot) {
  return path.join(storageRoot, 'teacher-badges.json');
}

function classEventsPath(storageRoot) {
  return path.join(storageRoot, 'class-events.json');
}

function classAwardsPath(storageRoot) {
  return path.join(storageRoot, 'class-awards.json');
}

const AWARD_CATEGORIES = [
  { key: 'best_playable', icon: '🎮', label: '最上头玩法', desc: '手感最顺、玩到停不下来' },
  { key: 'wildest_idea', icon: '🤯', label: '最离谱脑洞', desc: '创意最炸裂、全场爆笑惊喜' },
  { key: 'most_scientific', icon: '🔬', label: '最硬核科学', desc: '原理/物理模拟/参数设计最牛' },
];
const AWARD_CATEGORY_KEYS = new Set(AWARD_CATEGORIES.map((c) => c.key));

async function readClassEvents(storageRoot) {
  const list = await readJsonFile(classEventsPath(storageRoot), []);
  return Array.isArray(list) ? list : [];
}

async function appendClassEvent(storageRoot, event) {
  const file = classEventsPath(storageRoot);
  return withFileLock(file, async () => {
    const list = await readClassEvents(storageRoot);
    const next = [event, ...list].slice(0, 30);
    await writeJsonFileAtomic(file, next);
    return next;
  });
}

async function readClassAwards(storageRoot) {
  const raw = await readJsonFile(classAwardsPath(storageRoot), null);
  const status = raw?.status === 'open' || raw?.status === 'revealed' ? raw.status : 'closed';
  const votes = raw && typeof raw.votes === 'object' && raw.votes ? raw.votes : {};
  return {
    status,
    votes,
    openedAt: Number(raw?.openedAt || 0),
    revealedAt: Number(raw?.revealedAt || 0),
  };
}

function buildAwardsSummary(awards, galleryIndex, viewerKey, isTeacher) {
  const cardById = new Map(galleryIndex.map((c) => [c.id, c]));
  const tally = {};
  for (const cat of AWARD_CATEGORIES) tally[cat.key] = {};

  const voterIds = new Set();
  for (const [voterId, ballot] of Object.entries(awards.votes || {})) {
    if (!ballot || typeof ballot !== 'object') continue;
    let counted = false;
    for (const cat of AWARD_CATEGORIES) {
      const cid = ballot[cat.key];
      if (typeof cid === 'string' && cardById.has(cid)) {
        tally[cat.key][cid] = (tally[cat.key][cid] || 0) + 1;
        counted = true;
      }
    }
    if (counted) voterIds.add(voterId);
  }

  const winners = {};
  for (const cat of AWARD_CATEGORIES) {
    const entries = Object.entries(tally[cat.key])
      .map(([cardId, count]) => {
        const card = cardById.get(cardId);
        return {
          cardId,
          title: card.title,
          icon: card.icon,
          authorName: card.authorName,
          votes: count,
          likes: card.likes,
          plays: card.plays,
        };
      })
      .sort((a, b) => b.votes - a.votes || b.likes - a.likes || b.plays - a.plays)
      .slice(0, 5);
    winners[cat.key] = entries;
  }

  const rawMy = viewerKey ? awards.votes[safeId(viewerKey)] : undefined;
  const myVotes = {};
  if (rawMy && typeof rawMy === 'object') {
    for (const cat of AWARD_CATEGORIES) {
      if (typeof rawMy[cat.key] === 'string' && cardById.has(rawMy[cat.key])) {
        myVotes[cat.key] = rawMy[cat.key];
      }
    }
  }

  const exposeResults = isTeacher || awards.status === 'revealed';
  return {
    status: awards.status,
    categories: AWARD_CATEGORIES,
    totalVoters: voterIds.size,
    myVotes,
    tally: exposeResults || awards.status === 'open' ? tally : {},
    winners: exposeResults ? winners : {},
    openedAt: awards.openedAt,
    revealedAt: awards.revealedAt,
  };
}

const TEACHER_BADGE_IDS = new Set([
  'teacher_wild_idea',
  'teacher_best_playable',
  'teacher_science_spirit',
  'teacher_helper',
  'teacher_stage_star',
  'teacher_breakthrough',
]);

async function readTeacherBadges(storageRoot) {
  const data = await readJsonFile(teacherBadgesPath(storageRoot), null);
  return {
    awarded: data && typeof data.awarded === 'object' && data.awarded ? data.awarded : {},
    requests: Array.isArray(data?.requests) ? data.requests : [],
  };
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
    topScore: typeof item.topScore === 'number' && Number.isFinite(item.topScore) ? item.topScore : undefined,
    topPlayer: typeof item.topPlayer === 'string' && item.topPlayer ? item.topPlayer.slice(0, 24) : undefined,
    topPlayerId: typeof item.topPlayerId === 'string' && item.topPlayerId ? item.topPlayerId : undefined,
    scoreCount: Math.max(0, Number(item.scoreCount || 0)),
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
    ...(typeof meta.topScore === 'number' ? { topScore: meta.topScore } : {}),
    ...(meta.topPlayer ? { topPlayer: meta.topPlayer } : {}),
    ...(meta.topPlayerId ? { topPlayerId: meta.topPlayerId } : {}),
    scoreCount: meta.scoreCount || 0,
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

    // 2. 学生工作台分文件云端持久化（meta.json + versions/<vid>.html，只保留近期版本及当前选择）
    if (subPath === '/api/workspace' && method === 'GET') {
      if (!storageRoot) return json({ projects: [], feedbackByCard: {} });
      const { record, legacyHtmlMap } = await readStudentRecord(storageRoot, viewerKey);
      const rawProjects = Array.isArray(record?.projects) ? record.projects : [];
      const { projects } = await hydrateActiveVersionHtmls(storageRoot, viewerKey, rawProjects, legacyHtmlMap);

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

    // 按需读取单个历史版本的 HTML
    const workspaceVersionMatch = subPath.match(/^\/api\/workspace\/version\/([^/]+)$/);
    if (workspaceVersionMatch && method === 'GET') {
      if (!storageRoot) return json({ error: '未就绪' }, 400);
      const vid = safeId(workspaceVersionMatch[1]);
      const htmlStr = await readRetainedHtml(storageRoot, viewerKey, vid);
      if (!htmlStr) return json({ error: '未找到该版本的网页内容' }, 404);
      return json({ id: vid, html: htmlStr });
    }

    // 按学生串行提交。目录是提交点，新网页写入失败时旧目录和旧网页仍可用。
    if (subPath === '/api/workspace' && method === 'POST') {
      if (!storageRoot) return json({ ok: false }, 400);
      const body = await readJsonBody(request, 3.5 * 1024 * 1024);
      const parsed = sanitizeProjectsMetaAndExtractHtml(body.projects);
      if (!parsed) return json({ error: '作品数据格式不正确' }, 400);

      const { projects, extractedHtml } = parsed;
      const studentKey = safeId(viewerKey);
      const metaFile = studentMetaPath(storageRoot, studentKey);
      return await withFileLock(metaFile, async () => {
        const { record } = await readStudentRecord(storageRoot, studentKey);
        const previous = record?.projects || [];
        const last = record?.updatedAt || 0;
        if ((body.baseUpdatedAt ?? 0) !== last) {
          // A lost response may have followed a successful commit.
          if (JSON.stringify(previous) === JSON.stringify(projects)) return json({ ok: true, updatedAt: last });
          return json({ error: '云端作品已更新。请先下载本机作品备份。' }, 409);
        }
        const oldIds = new Set(previous.flatMap((p) => p.versions.map((v) => v.id)));
        const keep = new Set(projects.flatMap((p) => p.versions.map((v) => v.id)));
        for (const old of previous) {
          if (!old.versions.length) continue;
          const next = projects.find((p) => p.id === old.id);
          const count = old.versions.at(-1).versionNumber ?? old.versions.length;
          if (!next || (next.versions.at(-1)?.versionNumber ?? 0) < count) {
            return json({ error: '保存内容缺少已有作品或版本，请先下载备份。' }, 409);
          }
        }
        const additions = [...keep].filter((id) => !oldIds.has(id));
        if (additions.some((id) => !extractedHtml.has(id))) {
          return json({ error: '新版本缺少网页，已保留上一次保存的作品。' }, 400);
        }

        const updatedAt = Math.max(Date.now(), last + 1);
        const written = [];
        const discard = async (id) => {
          try {
            await fs.rm(studentVersionHtmlPath(storageRoot, studentKey, id), { force: true });
          } catch {
            console.warn('工作台旧版网页清理失败');
          }
        };
        try {
          for (const id of additions) {
            await writeTextFileAtomic(studentVersionHtmlPath(storageRoot, studentKey, id), extractedHtml.get(id));
            written.push(id);
          }
          await writeJsonFileAtomic(metaFile, {
            studentId: studentKey,
            studentName: actor.name || '本地玩家',
            className: actor.className || '科学营',
            updatedAt,
            projects,
          });
        } catch (error) {
          await Promise.all(written.map(discard));
          throw error;
        }
        // Only reclaim pages referenced by the previous directory. Gallery snapshots are independent.
        await Promise.all([...oldIds].filter((id) => !keep.has(id)).map(discard));

        const active = projects[0];
        const activeVer = active?.versions?.find((v) => v.id === active.activeVersionId) || active?.versions?.at(-1);
        const totalVersions = projects.reduce((sum, p) => sum + (p.versions.at(-1)?.versionNumber ?? 0), 0);
        const publishedCardIds = [...new Set(projects.map((p) => p.publishedGalleryId).filter(Boolean))];

        await updateClassroomSummary(storageRoot, actor, (prev) => ({
          ...prev,
          projectCount: projects.filter((p) => p.versions.length > 0 || p.draft.trim()).length,
          currentTitle: activeVer?.title || active?.draft?.slice(0, 24) || prev.currentTitle,
          currentVersionCount: active?.versions.at(-1)?.versionNumber || 0,
          totalVersions,
          publishedCount: publishedCardIds.length,
          publishedCardIds,
          ...(totalVersions > prev.totalVersions
            ? { consecutiveErrors: 0, lastError: '', lastStatus: 'idle' }
            : {}),
        }));

        return json({ ok: true, updatedAt });
      });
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

    // 轻量 30 秒轮询心跳（< 3 KB，只读零锁）：实时推送同学建议、全班破纪录战报、终场投票状态与本人互动统计
    if (subPath === '/api/pulse' && method === 'GET') {
      if (!storageRoot) {
        return json({
          galleryCount: 0,
          myCards: [],
          feedbackByCard: {},
          classEvents: [],
          awardsStatus: 'closed',
          myAwardVotes: {},
          myStats: { feedbackGivenCount: 0, feedbackAdoptedCount: 0, peersPlayedCount: 0, peersLikedCount: 0 },
        });
      }
      const [index, summaryMap, tb, events, awards] = await Promise.all([
        readGalleryIndex(storageRoot),
        readClassroomSummaryMap(storageRoot),
        readTeacherBadges(storageRoot),
        readClassEvents(storageRoot),
        readClassAwards(storageRoot),
      ]);
      const studentKey = safeId(viewerKey);
      const meSummary = summaryMap[studentKey] || {};
      const myCardIds = new Set(Array.isArray(meSummary.publishedCardIds) ? meSummary.publishedCardIds : []);
      const myCards = index
        .filter((c) => (actor.id && c.authorId === actor.id) || myCardIds.has(c.id))
        .map((c) => ({
          id: c.id,
          title: c.title,
          likes: c.likes,
          plays: c.plays,
          feedbackCount: c.feedbackCount || 0,
          versionNumber: c.versionNumber,
          ...(typeof c.topScore === 'number' ? { topScore: c.topScore } : {}),
          ...(c.topPlayer ? { topPlayer: c.topPlayer } : {}),
        }));

      const feedbackByCard = {};
      await Promise.all(
        myCards.map(async (c) => {
          const list = await readJsonFile(galleryFeedbackPath(storageRoot, c.id), []);
          if (Array.isArray(list) && list.length) feedbackByCard[c.id] = list;
        }),
      );

      const awardedBadges = Array.isArray(tb.awarded[studentKey])
        ? tb.awarded[studentKey].map((a) => a.badgeId).filter(Boolean)
        : [];
      const badgeRequests = tb.requests
        .filter((r) => r.studentId === studentKey)
        .map((r) => ({ id: r.id, badgeId: r.badgeId, reason: r.reason, status: r.status, createdAt: r.createdAt }));

      const myAwardVotes =
        awards.votes && typeof awards.votes[studentKey] === 'object' && awards.votes[studentKey]
          ? awards.votes[studentKey]
          : {};

      return json({
        galleryCount: index.length,
        myCards,
        feedbackByCard,
        awardedBadges,
        badgeRequests,
        classEvents: events.slice(0, 8),
        awardsStatus: awards.status,
        myAwardVotes,
        myStats: {
          feedbackGivenCount: Number(meSummary.feedbackGivenCount || 0),
          feedbackAdoptedCount: Number(meSummary.feedbackAdoptedCount || 0),
          peersPlayedCount: Array.isArray(meSummary.peersPlayedIds) ? meSummary.peersPlayedIds.length : 0,
          peersLikedCount: Array.isArray(meSummary.peersLikedIds) ? meSummary.peersLikedIds.length : 0,
        },
      });
    }

    // 学生申请「老师亲授荣誉徽章」
    if (subPath === '/api/badges/apply' && method === 'POST') {
      if (!storageRoot) return json({ error: '服务未就绪' }, 400);
      const body = await readJsonBody(request, 16 * 1024);
      const badgeId = String(body.badgeId || '').trim();
      const applyReason = String(body.reason || '').trim().slice(0, 120);
      if (!TEACHER_BADGE_IDS.has(badgeId)) return json({ error: '只能申请老师亲授荣誉徽章。' }, 400);
      if (applyReason.length < 2) return json({ error: '请简单写一句申请理由（至少 2 个字）。' }, 400);

      const studentKey = safeId(viewerKey);
      const tbFile = teacherBadgesPath(storageRoot);
      const result = await withFileLock(tbFile, async () => {
        const tb = await readTeacherBadges(storageRoot);
        const alreadyAwarded = (tb.awarded[studentKey] || []).some((a) => a.badgeId === badgeId);
        if (alreadyAwarded) return { error: '你已经获得这枚荣誉徽章啦！', status: 400 };
        const hasPending = tb.requests.some(
          (r) => r.studentId === studentKey && r.badgeId === badgeId && r.status === 'pending',
        );
        if (hasPending) return { error: '已经提交过申请，请等老师现场确认哦。', status: 400 };

        const reqItem = {
          id: `breq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          studentId: studentKey,
          studentName: actor.authenticated ? actor.name : '同学',
          badgeId,
          reason: applyReason,
          status: 'pending',
          createdAt: Date.now(),
        };
        tb.requests = [reqItem, ...tb.requests].slice(0, 300);
        await writeJsonFileAtomic(tbFile, tb);
        return {
          request: reqItem,
          badgeRequests: tb.requests
            .filter((r) => r.studentId === studentKey)
            .map((r) => ({ id: r.id, badgeId: r.badgeId, reason: r.reason, status: r.status, createdAt: r.createdAt })),
        };
      });
      if (result.error) return json({ error: result.error }, result.status || 400);
      return json(result);
    }

    // 同步学生已解锁徽章数量至教师看板（轻量内存聚合，零锁竞争）
    if (subPath === '/api/workspace/badges' && method === 'POST') {
      if (!storageRoot) return json({ ok: true });
      const body = await readJsonBody(request, 8 * 1024);
      const count = Math.max(0, Math.min(50, Math.trunc(Number(body.count || 0))));
      await updateClassroomSummary(storageRoot, actor, (prev) => ({
        ...prev,
        badgeCount: Math.max(Number(prev.badgeCount || 0), count),
      }));
      return json({ ok: true });
    }

    // 3.0 轻量「请 AI 挑刺」（仅 500 tokens，约 2 秒给出 3 条具体槽点与质变升级点子，绝不改代码）
    if (subPath === '/api/ai/critique' && method === 'POST') {
      const body = await readJsonBody(request, 512 * 1024);
      const cPrompts = critiquePrompts(body);
      if (!cPrompts) return json({ error: '当前作品还没准备好，先生成第一版吧。' }, 400);
      try {
        const content = await callPlatformOrEnvModel({
          request,
          runtimeServices,
          messages: [
            { role: 'system', content: cPrompts.systemPrompt },
            { role: 'user', content: cPrompts.userPrompt },
          ],
          maxTokens: 600,
          timeoutMs: 35_000,
        });
        const items = parseCritique(content);
        if (!items.length) return json({ error: '挑刺玩家刚才走神了，再点一次试试。' }, 502);
        return json({ items });
      } catch (error) {
        const mapped = mapModelError(error);
        return json({ error: mapped.error }, mapped.status);
      }
    }

    // 3. AI 生成与连续迭代（SSE 流式 + 瞬时拥堵自动退避重试 + 每人单飞保护）
    if (subPath === '/api/ai/generate' && method === 'POST') {
      const body = await readJsonBody(request, 2 * 1024 * 1024);
      const baseHtml = typeof body?.base?.html === 'string' ? body.base.html : undefined;
      // 高频迭代防膨胀：当源码超过 24 KB（约 550+ 行）时，自动切入「保留玩法 + 整页代码瘦身」模式，防止越改越崩
      const autoCompact = Boolean(baseHtml && Buffer.byteLength(baseHtml, 'utf8') >= 24 * 1024);
      const inputPrompts = prompts(body, { forceFullHtml: body.forceFullHtml === true || autoCompact });
      if (!inputPrompts) return json({ error: '请检查想法或当前版本。' }, 400);

      const inflightKey = `${storageRoot || 'local'}:${viewerKey}`;
      if (activeGenerations.has(inflightKey)) {
        return json({ error: '你上一轮创作还在进行中，请稍候或先点停止。' }, 429);
      }

      const ideaPreview = String(body.idea || '').trim().slice(0, 140);
      const wantsStream =
        body.stream === true || String(request.headers.get('accept') || '').includes('text/event-stream');
      const CONTINUE_INSTRUCTION =
        '上一条输出被截断了。请紧接着上面的最后一个字符继续输出剩余代码，直到结束标记（</html> 或 >>>> REPLACE），不要重复已输出部分，不要加多余解释。';

      if (!wantsStream) {
        activeGenerations.add(inflightKey);
        try {
          void updateClassroomSummary(storageRoot, actor, (prev) => ({
            ...prev,
            lastPrompt: ideaPreview,
            lastStatus: 'generating',
            totalGenerations: (prev.totalGenerations || 0) + 1,
          }));

          const startedAt = Date.now();
          let activePrompts = inputPrompts;
          let fullText = await callPlatformOrEnvModel({ request, runtimeServices, ...activePrompts });
          let inspected = inspectCard(fullText, baseHtml);

          // 1. 截断自动续写拼接（最多 1 次）
          if (!inspected.ok && inspected.reason === 'truncated' && !request.signal?.aborted && Date.now() - startedAt < 75_000) {
            const tail = await callPlatformOrEnvModel({
              request,
              runtimeServices,
              messages: [
                { role: 'system', content: activePrompts.systemPrompt },
                { role: 'user', content: activePrompts.userPrompt },
                { role: 'assistant', content: fullText },
                { role: 'user', content: CONTINUE_INSTRUCTION },
              ],
            });
            fullText = stitchContinuation(fullText, tail);
            inspected = inspectCard(fullText, baseHtml);
          }

          // 2. 补丁未命中或脚本语法错误时，自动切换精简整页模式重试 1 次
          if (
            !inspected.ok &&
            ((inspected.reason === 'patch_mismatch' && baseHtml) || inspected.reason === 'syntax_error') &&
            !request.signal?.aborted &&
            Date.now() - startedAt < 65_000
          ) {
            const retryBody =
              inspected.reason === 'syntax_error'
                ? {
                    ...body,
                    runtimeError: `上次生成的代码存在 JS 语法错误（${inspected.detail || '请检查括号和语句完整'}），请务必完整修复，确保零报错启动。`,
                  }
                : body;
            activePrompts = prompts(retryBody, { forceFullHtml: true });
            fullText = await callPlatformOrEnvModel({ request, runtimeServices, ...activePrompts });
            inspected = inspectCard(fullText, baseHtml);
            if (!inspected.ok && inspected.reason === 'truncated' && !request.signal?.aborted && Date.now() - startedAt < 90_000) {
              const tail = await callPlatformOrEnvModel({
                request,
                runtimeServices,
                messages: [
                  { role: 'system', content: activePrompts.systemPrompt },
                  { role: 'user', content: activePrompts.userPrompt },
                  { role: 'assistant', content: fullText },
                  { role: 'user', content: CONTINUE_INSTRUCTION },
                ],
              });
              fullText = stitchContinuation(fullText, tail);
              inspected = inspectCard(fullText, baseHtml);
            }
          }

          if (!inspected.ok) {
            const msg = mapInspectFailure(inspected.reason, inspected.detail);
            void updateClassroomSummary(storageRoot, actor, (prev) => ({
              ...prev,
              lastError: msg,
              lastStatus: 'error',
              consecutiveErrors: (prev.consecutiveErrors || 0) + 1,
            }));
            return json({ error: msg, reason: inspected.reason }, 422);
          }

          void updateClassroomSummary(storageRoot, actor, (prev) => ({
            ...prev,
            currentTitle: inspected.card.title,
            lastError: '',
            lastStatus: 'idle',
            consecutiveErrors: 0,
          }));

          return json(inspected.card);
        } catch (error) {
          const mapped = mapModelError(error);
          void updateClassroomSummary(storageRoot, actor, (prev) => ({
            ...prev,
            lastError: mapped.error,
            lastStatus: 'error',
            consecutiveErrors: (prev.consecutiveErrors || 0) + 1,
          }));
          return json({ error: mapped.error }, mapped.status);
        } finally {
          activeGenerations.delete(inflightKey);
        }
      }

      // SSE 流式路径（内置拥堵重试 + 截断自动续写 + 补丁兜底）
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

          const streamCollect = async (callArgs, prefixChars = 0, fixedNote = '') => {
            let text = '';
            let lastEmit = 0;
            let lastStage = 'thinking';
            for await (const chunk of streamPlatformOrEnvModel(callArgs)) {
              text += chunk;
              const now = Date.now();
              const prog = fixedNote
                ? { stage: 'writing_code', chars: prefixChars + text.length, summaryPreview: fixedNote }
                : extractStreamingProgress(text);
              if (prog.stage !== lastStage || now - lastEmit >= 180) {
                lastStage = prog.stage;
                lastEmit = now;
                sendEvent('progress', prog);
              }
            }
            return text;
          };

          try {
            void updateClassroomSummary(storageRoot, actor, (prev) => ({
              ...prev,
              lastPrompt: ideaPreview,
              lastStatus: 'generating',
              totalGenerations: (prev.totalGenerations || 0) + 1,
            }));

            sendEvent('progress', { stage: 'thinking', chars: 0, summaryPreview: '' });

            let activePrompts = inputPrompts;
            let fullText = '';
            const startedAt = Date.now();

            for (let attempt = 0; attempt < 2; attempt += 1) {
              try {
                fullText = await streamCollect({ request, runtimeServices, ...activePrompts });
                break;
              } catch (err) {
                const canRetry =
                  attempt === 0 &&
                  fullText.length === 0 &&
                  !request.signal?.aborted &&
                  Date.now() - startedAt < 45_000 &&
                  isRetryableCongestionError(err);
                if (!canRetry) throw err;
                const backoffMs = 1500 + Math.floor(Math.random() * 2000);
                sendEvent('progress', {
                  stage: 'thinking',
                  chars: 0,
                  summaryPreview: '当前同时创作的同学较多，正在自动重新排队…',
                });
                await sleepWithSignal(backoffMs, request.signal);
              }
            }

            if (request.signal?.aborted) {
              void updateClassroomSummary(storageRoot, actor, (prev) => ({
                ...prev,
                lastStatus: 'idle',
              }));
              return;
            }

            let inspected = inspectCard(fullText, baseHtml);

            // 1. 截断自动续写拼接（最多 1 次，无缝救回超长作品）
            if (!inspected.ok && inspected.reason === 'truncated' && !request.signal?.aborted && Date.now() - startedAt < 75_000) {
              const note = '作品内容较丰富，AI 正在自动续写收尾…';
              sendEvent('progress', { stage: 'writing_code', chars: fullText.length, summaryPreview: note });
              const tail = await streamCollect(
                {
                  request,
                  runtimeServices,
                  messages: [
                    { role: 'system', content: activePrompts.systemPrompt },
                    { role: 'user', content: activePrompts.userPrompt },
                    { role: 'assistant', content: fullText },
                    { role: 'user', content: CONTINUE_INSTRUCTION },
                  ],
                },
                fullText.length,
                note,
              );
              fullText = stitchContinuation(fullText, tail);
              inspected = inspectCard(fullText, baseHtml);
            }

            // 2. 补丁未命中或脚本语法错误时，自动切换精简整页模式重试 1 次
            if (
              !inspected.ok &&
              ((inspected.reason === 'patch_mismatch' && baseHtml) || inspected.reason === 'syntax_error') &&
              !request.signal?.aborted &&
              Date.now() - startedAt < 65_000
            ) {
              const note =
                inspected.reason === 'syntax_error'
                  ? '检测到脚本语法问题，AI 正在自动修复重整…'
                  : '正在自动切换整页精简模式确保改动完整…';
              sendEvent('progress', { stage: 'writing_code', chars: 0, summaryPreview: note });
              const retryBody =
                inspected.reason === 'syntax_error'
                  ? {
                      ...body,
                      runtimeError: `上次生成的代码存在 JS 语法错误（${inspected.detail || '请检查括号和语句完整'}），请务必完整修复，确保零报错启动。`,
                    }
                  : body;
              activePrompts = prompts(retryBody, { forceFullHtml: true });
              fullText = await streamCollect({ request, runtimeServices, ...activePrompts }, 0, note);
              inspected = inspectCard(fullText, baseHtml);
              if (!inspected.ok && inspected.reason === 'truncated' && !request.signal?.aborted && Date.now() - startedAt < 95_000) {
                const contNote = '正在自动续写收尾…';
                sendEvent('progress', { stage: 'writing_code', chars: fullText.length, summaryPreview: contNote });
                const tail = await streamCollect(
                  {
                    request,
                    runtimeServices,
                    messages: [
                      { role: 'system', content: activePrompts.systemPrompt },
                      { role: 'user', content: activePrompts.userPrompt },
                      { role: 'assistant', content: fullText },
                      { role: 'user', content: CONTINUE_INSTRUCTION },
                    ],
                  },
                  fullText.length,
                  contNote,
                );
                fullText = stitchContinuation(fullText, tail);
                inspected = inspectCard(fullText, baseHtml);
              }
            }

            sendEvent('progress', { stage: 'validating', chars: fullText.length, summaryPreview: '' });
            if (!inspected.ok) {
              const msg = mapInspectFailure(inspected.reason, inspected.detail);
              void updateClassroomSummary(storageRoot, actor, (prev) => ({
                ...prev,
                lastError: msg,
                lastStatus: 'error',
                consecutiveErrors: (prev.consecutiveErrors || 0) + 1,
              }));
              sendEvent('error', { error: msg, reason: inspected.reason, status: 422 });
              return;
            }

            void updateClassroomSummary(storageRoot, actor, (prev) => ({
              ...prev,
              currentTitle: inspected.card.title,
              lastError: '',
              lastStatus: 'idle',
              consecutiveErrors: 0,
            }));

            sendEvent('done', inspected.card);
          } catch (error) {
            if (request.signal?.aborted || /cancelled|abort/i.test(String(error?.message))) {
              void updateClassroomSummary(storageRoot, actor, (prev) => ({
                ...prev,
                lastStatus: 'idle',
              }));
            } else {
              const mapped = mapModelError(error);
              void updateClassroomSummary(storageRoot, actor, (prev) => ({
                ...prev,
                lastError: mapped.error,
                lastStatus: 'error',
                consecutiveErrors: (prev.consecutiveErrors || 0) + 1,
              }));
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
          ...(typeof existing?.topScore === 'number' ? { topScore: existing.topScore } : {}),
          ...(existing?.topPlayer ? { topPlayer: existing.topPlayer } : {}),
          ...(existing?.topPlayerId ? { topPlayerId: existing.topPlayerId } : {}),
          scoreCount: existing ? existing.scoreCount || 0 : 0,
          publishedAt: Date.now(),
        };
        await writeTextFileAtomic(htmlFile, htmlStr);
        const next = [meta, ...list.filter((c) => c.id !== cardId)].slice(0, 120);
        await writeJsonFileAtomic(indexFile, next);
        return { savedMeta: meta, updatedIndex: next };
      });

      void updateClassroomSummary(storageRoot, actor, (prev) => {
        const ids = [...new Set([cardId, ...(prev.publishedCardIds || [])])];
        return {
          ...prev,
          currentTitle: savedMeta.title,
          publishedCount: ids.length,
          publishedCardIds: ids,
          lastStatus: 'published',
        };
      });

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
      const { updatedCard, updatedIndex, addedLike } = await withFileLock(indexFile, async () => {
        const list = await readGalleryIndex(storageRoot);
        let changed = null;
        let likedNow = false;
        const next = list.map((c) => {
          if (c.id !== targetId) return c;
          if (action === 'play') {
            changed = { ...c, plays: Number(c.plays || 0) + 1 };
            return changed;
          }
          const likedBy = new Set(Array.isArray(c.likedBy) ? c.likedBy : []);
          if (likedBy.has(viewerKey)) likedBy.delete(viewerKey);
          else {
            likedBy.add(viewerKey);
            likedNow = true;
          }
          const arr = [...likedBy];
          changed = { ...c, likedBy: arr, likes: arr.length };
          return changed;
        });
        await writeJsonFileAtomic(indexFile, next);
        return { updatedCard: changed, updatedIndex: next, addedLike: likedNow };
      });
      if (updatedCard && (!updatedCard.authorId || updatedCard.authorId !== actor.id)) {
        if (action === 'play') {
          void updateClassroomSummary(storageRoot, actor, (prev) => {
            const set = new Set(Array.isArray(prev.peersPlayedIds) ? prev.peersPlayedIds : []);
            set.add(targetId);
            return { ...prev, peersPlayedIds: [...set].slice(0, 50) };
          });
        } else if (action === 'like' && addedLike) {
          void updateClassroomSummary(storageRoot, actor, (prev) => {
            const set = new Set(Array.isArray(prev.peersLikedIds) ? prev.peersLikedIds : []);
            set.add(targetId);
            return { ...prev, peersLikedIds: [...set].slice(0, 50) };
          });
        }
      }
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

      void updateClassroomSummary(storageRoot, actor, (prev) => ({
        ...prev,
        feedbackGivenCount: Number(prev.feedbackGivenCount || 0) + 1,
      }));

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
      let becameResolved = false;
      const feedbackList = await withFileLock(fbFile, async () => {
        const existing = await readJsonFile(fbFile, []);
        const next = (Array.isArray(existing) ? existing : []).map((f) => {
          if (f.id !== fbId) return f;
          if (!f.resolved) becameResolved = true;
          return { ...f, resolved: !f.resolved };
        });
        await writeJsonFileAtomic(fbFile, next);
        return next;
      });
      if (becameResolved) {
        void updateClassroomSummary(storageRoot, actor, (prev) => ({
          ...prev,
          feedbackAdoptedCount: Number(prev.feedbackAdoptedCount || 0) + 1,
        }));
      }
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
        const rawScore = Number(body.score);
        if (!Number.isFinite(rawScore)) return json({ error: '无效的分数' }, 400);
        const score = Math.round(rawScore * 100) / 100;
        const playerName = actor.authenticated ? actor.name : String(body.playerName || '同学').slice(0, 24);
        const playerKey = actor.authenticated && actor.id ? safeId(actor.id) : `name:${playerName}`;

        const scoreResult = await withFileLock(dbFile, async () => {
          const db = await readJsonFile(dbFile, { leaderboard: [], votes: {} });
          db.leaderboard = Array.isArray(db.leaderboard) ? db.leaderboard : [];
          const prevTop = db.leaderboard[0]
            ? { playerName: db.leaderboard[0].playerName, score: Number(db.leaderboard[0].score || 0) }
            : null;

          const existingIdx = db.leaderboard.findIndex(
            (item) => (item.playerId && item.playerId === playerKey) || (!item.playerId && item.playerName === playerName),
          );
          let isPersonalBest = true;
          const entry = {
            id: `sc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            playerId: playerKey,
            playerName,
            score,
            group: body.group ? String(body.group).slice(0, 24) : undefined,
            label: body.label ? String(body.label).slice(0, 24) : undefined,
            createdAt: Date.now(),
          };
          if (existingIdx >= 0) {
            if (score > Number(db.leaderboard[existingIdx].score || 0)) {
              db.leaderboard[existingIdx] = entry;
            } else {
              isPersonalBest = false;
            }
          } else {
            db.leaderboard.push(entry);
          }

          db.leaderboard.sort((a, b) => Number(b.score || 0) - Number(a.score || 0) || a.createdAt - b.createdAt);
          db.leaderboard = db.leaderboard.slice(0, 50);
          await writeJsonFileAtomic(dbFile, db);

          const isNewRecord = score > 0 && (!prevTop || score > prevTop.score);
          return { leaderboard: db.leaderboard, isNewRecord, isPersonalBest, prevTop };
        });

        // 同步榜一战绩到展厅索引，并在打破全班纪录时写入全班实时战报流
        const leader = scoreResult.leaderboard[0];
        if (leader) {
          const indexFile = galleryIndexPath(storageRoot);
          const matchedCard = await withFileLock(indexFile, async () => {
            const list = await readGalleryIndex(storageRoot);
            let hit = null;
            const next = list.map((c) => {
              if (c.id !== cardId) return c;
              hit = {
                ...c,
                topScore: leader.score,
                topPlayer: leader.playerName,
                topPlayerId: leader.playerId,
                scoreCount: scoreResult.leaderboard.length,
              };
              return hit;
            });
            if (hit) await writeJsonFileAtomic(indexFile, next);
            return hit;
          });

          if (matchedCard && scoreResult.isNewRecord) {
            await appendClassEvent(storageRoot, {
              id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: 'record_broken',
              cardId: matchedCard.id,
              cardTitle: matchedCard.title,
              cardIcon: matchedCard.icon,
              playerName,
              playerId: actor.id || playerKey,
              score,
              prevScore: scoreResult.prevTop?.score,
              prevPlayer: scoreResult.prevTop?.playerName,
              createdAt: Date.now(),
            }).catch(() => {});
          }
        }

        return json({
          leaderboard: scoreResult.leaderboard,
          isNewRecord: scoreResult.isNewRecord,
          isPersonalBest: scoreResult.isPersonalBest,
          prevTop: scoreResult.prevTop,
        });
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

    // 5.5 终场全班投票颁奖台 API
    if (subPath === '/api/awards' && method === 'GET') {
      if (!storageRoot) {
        return json({ status: 'closed', categories: AWARD_CATEGORIES, totalVoters: 0, myVotes: {}, tally: {}, winners: {} });
      }
      const [awards, index] = await Promise.all([readClassAwards(storageRoot), readGalleryIndex(storageRoot)]);
      return json(buildAwardsSummary(awards, index, viewerKey, actor.role === 'teacher'));
    }

    if (subPath === '/api/awards/vote' && method === 'POST') {
      if (!storageRoot) return json({ error: '服务未就绪' }, 400);
      const body = await readJsonBody(request, 8 * 1024);
      const category = String(body.category || '').trim();
      const cardId = safeId(body.cardId);
      if (!AWARD_CATEGORY_KEYS.has(category)) return json({ error: '无效的奖项类别' }, 400);
      if (!cardId) return json({ error: '请选择要投票的作品' }, 400);

      const index = await readGalleryIndex(storageRoot);
      const targetCard = index.find((c) => c.id === cardId);
      if (!targetCard) return json({ error: '该作品不存在或已下架' }, 404);
      if (actor.id && targetCard.authorId && targetCard.authorId === actor.id) {
        return json({ error: '不能给自己发布的展厅作品投票哦，去支持同学的作品吧！' }, 400);
      }

      const voterKey = safeId(viewerKey);
      const awardsFile = classAwardsPath(storageRoot);
      const updated = await withFileLock(awardsFile, async () => {
        const awards = await readClassAwards(storageRoot);
        if (awards.status !== 'open') return { error: '老师尚未开启终场投票，或投票已锁定揭晓。', status: 400 };
        const prevBallot = awards.votes[voterKey] && typeof awards.votes[voterKey] === 'object' ? awards.votes[voterKey] : {};
        // 再次点同一个作品可取消该票，点新作品则改投
        const nextBallot = { ...prevBallot };
        if (nextBallot[category] === cardId) {
          delete nextBallot[category];
        } else {
          nextBallot[category] = cardId;
        }
        awards.votes[voterKey] = nextBallot;
        await writeJsonFileAtomic(awardsFile, awards);
        return { awards };
      });
      if (updated.error) return json({ error: updated.error }, updated.status || 400);
      return json(buildAwardsSummary(updated.awards, index, viewerKey, actor.role === 'teacher'));
    }

    // 6. 教师巡场看板 API（严格校验 context.teacher，学生端禁止访问）
    if (subPath.startsWith('/api/teacher/')) {
      if (actor.role !== 'teacher') {
        return json({ error: '仅教师后台可访问此接口。' }, 403);
      }
      if (!storageRoot) {
        return json({
          students: [],
          gallery: [],
          summary: { totalStudents: 0, activeCount: 0, publishedCount: 0, galleryCount: 0, stuckCount: 0, totalVersions: 0 },
        });
      }

      if (subPath === '/api/teacher/overview' && method === 'GET') {
        const [summaryMap, galleryIndex, tb, awards, events] = await Promise.all([
          readClassroomSummaryMap(storageRoot),
          readGalleryIndex(storageRoot),
          readTeacherBadges(storageRoot),
          readClassAwards(storageRoot),
          readClassEvents(storageRoot),
        ]);
        const now = Date.now();
        const students = Object.values(summaryMap && typeof summaryMap === 'object' ? summaryMap : []).map((s) => {
          const idleMinutes = Math.floor(Math.max(0, now - Number(s.lastActiveAt || now)) / 60000);
          const needsAttention =
            Number(s.consecutiveErrors || 0) >= 2 ||
            (Number(s.totalVersions || 0) === 0 && idleMinutes >= 5) ||
            s.lastStatus === 'error';
          const awardedBadges = Array.isArray(tb.awarded[s.studentId])
            ? tb.awarded[s.studentId].map((a) => a.badgeId)
            : [];
          return { ...s, idleMinutes, needsAttention, awardedBadges };
        });

        students.sort((a, b) => {
          if (a.needsAttention !== b.needsAttention) return a.needsAttention ? -1 : 1;
          return Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0);
        });

        const activeCount = students.filter((s) => s.idleMinutes <= 15).length;
        const publishedStudents = students.filter((s) => Number(s.publishedCount || 0) > 0).length;
        const stuckCount = students.filter((s) => s.needsAttention).length;
        const totalVersions = students.reduce((sum, s) => sum + Number(s.totalVersions || 0), 0);
        const pendingBadgeRequests = tb.requests.filter((r) => r.status === 'pending').length;

        return json({
          className: actor.className,
          students,
          gallery: galleryIndex.map((c) => toPublicGalleryCard(c, viewerKey)),
          badgeRequests: tb.requests,
          awards: buildAwardsSummary(awards, galleryIndex, viewerKey, true),
          classEvents: events.slice(0, 15),
          summary: {
            totalStudents: students.length,
            activeCount,
            publishedCount: publishedStudents,
            galleryCount: galleryIndex.length,
            stuckCount,
            totalVersions,
            pendingBadgeRequests,
          },
        });
      }

      // 教师控制终场全班投票状态（开启 / 揭晓颁奖台 / 关闭 / 清空重投）
      if (subPath === '/api/teacher/awards/status' && method === 'POST') {
        const body = await readJsonBody(request, 8 * 1024);
        const nextStatus = body.status === 'open' || body.status === 'revealed' || body.status === 'closed' ? body.status : '';
        if (!nextStatus) return json({ error: '无效的投票状态' }, 400);
        const reset = body.reset === true;

        const awardsFile = classAwardsPath(storageRoot);
        const updatedAwards = await withFileLock(awardsFile, async () => {
          const awards = await readClassAwards(storageRoot);
          awards.status = nextStatus;
          if (reset) awards.votes = {};
          if (nextStatus === 'open') awards.openedAt = Date.now();
          if (nextStatus === 'revealed') awards.revealedAt = Date.now();
          await writeJsonFileAtomic(awardsFile, awards);
          return awards;
        });
        const galleryIndex = await readGalleryIndex(storageRoot);
        return json({ ok: true, awards: buildAwardsSummary(updatedAwards, galleryIndex, viewerKey, true) });
      }

      // 教师审批学生徽章申请（批准/暂缓）
      if (subPath === '/api/teacher/badges/review' && method === 'POST') {
        const body = await readJsonBody(request, 16 * 1024);
        const requestId = String(body.requestId || '').trim();
        const action = body.action === 'approve' ? 'approve' : body.action === 'reject' ? 'reject' : '';
        if (!requestId || !action) return json({ error: '无效的审批参数' }, 400);

        const tbFile = teacherBadgesPath(storageRoot);
        const updated = await withFileLock(tbFile, async () => {
          const tb = await readTeacherBadges(storageRoot);
          const target = tb.requests.find((r) => r.id === requestId);
          if (!target) return null;
          target.status = action === 'approve' ? 'approved' : 'rejected';
          target.reviewedAt = Date.now();
          if (action === 'approve') {
            const list = Array.isArray(tb.awarded[target.studentId]) ? tb.awarded[target.studentId] : [];
            if (!list.some((a) => a.badgeId === target.badgeId)) {
              list.push({ badgeId: target.badgeId, awardedAt: Date.now(), note: target.reason });
            }
            tb.awarded[target.studentId] = list;
          }
          await writeJsonFileAtomic(tbFile, tb);
          return { tb, target };
        });
        if (!updated) return json({ error: '未找到该申请' }, 404);
        return json({ ok: true, badgeRequests: updated.tb.requests, awarded: updated.tb.awarded[updated.target.studentId] || [] });
      }

      // 教师主动直接颁发荣誉徽章给任意学生（无需等学生申请）
      if (subPath === '/api/teacher/badges/award' && method === 'POST') {
        const body = await readJsonBody(request, 16 * 1024);
        const targetStudentId = safeId(body.studentId);
        const badgeId = String(body.badgeId || '').trim();
        const note = String(body.note || '').trim().slice(0, 100);
        if (!targetStudentId || !TEACHER_BADGE_IDS.has(badgeId)) return json({ error: '参数不正确' }, 400);

        const tbFile = teacherBadgesPath(storageRoot);
        const awardedList = await withFileLock(tbFile, async () => {
          const tb = await readTeacherBadges(storageRoot);
          const list = Array.isArray(tb.awarded[targetStudentId]) ? tb.awarded[targetStudentId] : [];
          if (!list.some((a) => a.badgeId === badgeId)) {
            list.push({ badgeId, awardedAt: Date.now(), note: note || '老师现场颁发' });
          }
          tb.awarded[targetStudentId] = list;
          // 同步把同徽章的待审申请标为 approved
          for (const r of tb.requests) {
            if (r.studentId === targetStudentId && r.badgeId === badgeId && r.status === 'pending') {
              r.status = 'approved';
              r.reviewedAt = Date.now();
            }
          }
          await writeJsonFileAtomic(tbFile, tb);
          return list;
        });
        return json({ ok: true, awarded: awardedList });
      }

      const teacherVersionMatch = subPath.match(/^\/api\/teacher\/students\/([^/]+)\/versions\/([^/]+)$/);
      if (teacherVersionMatch && method === 'GET') {
        const targetStudentId = safeId(teacherVersionMatch[1]);
        const targetVersionId = safeId(teacherVersionMatch[2]);
        const htmlStr = await readRetainedHtml(storageRoot, targetStudentId, targetVersionId);
        if (!htmlStr) return json({ error: '未找到该版本的网页内容' }, 404);
        return json({ id: targetVersionId, html: htmlStr });
      }

      const studentDetailMatch = subPath.match(/^\/api\/teacher\/students\/([^/]+)$/);
      if (studentDetailMatch && method === 'GET') {
        const targetStudentId = safeId(studentDetailMatch[1]);
        const { record, legacyHtmlMap } = await readStudentRecord(storageRoot, targetStudentId);
        if (!record) return json({ error: '该学生尚未保存作品记录' }, 404);
        const { projects } = await hydrateActiveVersionHtmls(storageRoot, targetStudentId, record.projects || [], legacyHtmlMap);
        return json({ ...record, projects });
      }

      if (studentDetailMatch && method === 'DELETE') {
        const targetStudentId = safeId(studentDetailMatch[1]);
        const metaFile = studentMetaPath(storageRoot, targetStudentId);
        const removedGalleryIds = new Set();

        await withFileLock(metaFile, async () => {
          const { record } = await readStudentRecord(storageRoot, targetStudentId);
          for (const p of record?.projects || []) {
            if (p.publishedGalleryId) removedGalleryIds.add(safeId(p.publishedGalleryId));
          }
          await fs.rm(studentDir(storageRoot, targetStudentId), { recursive: true, force: true }).catch(() => {});
          await fs.rm(studentLegacyPath(storageRoot, targetStudentId), { force: true }).catch(() => {});
        });

        const st = await ensureSummaryLoaded(storageRoot);
        const prevSummary = st.map[targetStudentId];
        if (Array.isArray(prevSummary?.publishedCardIds)) {
          for (const cid of prevSummary.publishedCardIds) removedGalleryIds.add(safeId(cid));
        }
        delete st.map[targetStudentId];
        st.dirty = true;
        await flushClassroomSummary(storageRoot);

        // 同步清理该学生的荣誉徽章及申请记录
        const tbFile = teacherBadgesPath(storageRoot);
        await withFileLock(tbFile, async () => {
          const tb = await readTeacherBadges(storageRoot);
          delete tb.awarded[targetStudentId];
          tb.requests = tb.requests.filter((r) => r.studentId !== targetStudentId);
          await writeJsonFileAtomic(tbFile, tb);
        }).catch(() => {});

        // 同步清理该学生发布到展厅的全部作品与留言
        const indexFile = galleryIndexPath(storageRoot);
        await withFileLock(indexFile, async () => {
          const list = await readGalleryIndex(storageRoot);
          const next = list.filter((c) => {
            const match = (c.authorId && safeId(c.authorId) === targetStudentId) || removedGalleryIds.has(c.id);
            if (match) removedGalleryIds.add(c.id);
            return !match;
          });
          await writeJsonFileAtomic(indexFile, next);
        });

        await Promise.all(
          [...removedGalleryIds].flatMap((cid) => [
            fs.rm(galleryHtmlPath(storageRoot, cid), { force: true }).catch(() => {}),
            fs.rm(galleryFeedbackPath(storageRoot, cid), { force: true }).catch(() => {}),
            fs.rm(path.join(storageRoot, 'cards', `${cid}.json`), { force: true }).catch(() => {}),
          ]),
        );

        // 清理该学生的投票与被删作品关联的战报/选票
        await withFileLock(classAwardsPath(storageRoot), async () => {
          const awards = await readClassAwards(storageRoot);
          delete awards.votes[targetStudentId];
          for (const ballot of Object.values(awards.votes)) {
            if (!ballot || typeof ballot !== 'object') continue;
            for (const key of Object.keys(ballot)) {
              if (removedGalleryIds.has(ballot[key])) delete ballot[key];
            }
          }
          await writeJsonFileAtomic(classAwardsPath(storageRoot), awards);
        }).catch(() => {});

        await withFileLock(classEventsPath(storageRoot), async () => {
          const events = await readClassEvents(storageRoot);
          const next = events.filter((e) => e.playerId !== targetStudentId && !removedGalleryIds.has(e.cardId));
          await writeJsonFileAtomic(classEventsPath(storageRoot), next);
        }).catch(() => {});

        return json({ ok: true, removedStudentId: targetStudentId, removedGalleryIds: [...removedGalleryIds] });
      }

      // 教师清除某个学生的红字报错状态（比如已确认作品正常，消除误报预警）
      const clearStudentErrorMatch = subPath.match(/^\/api\/teacher\/students\/([^/]+)\/clear-error$/);
      if (clearStudentErrorMatch && method === 'POST') {
        const targetStudentId = safeId(clearStudentErrorMatch[1]);
        const st = await ensureSummaryLoaded(storageRoot);
        if (st.map[targetStudentId]) {
          const prevSum = st.map[targetStudentId];
          st.map[targetStudentId] = {
            ...prevSum,
            lastError: '',
            consecutiveErrors: 0,
            lastStatus: Number(prevSum.publishedCount || 0) > 0 ? 'published' : 'idle',
          };
          st.dirty = true;
          await flushClassroomSummary(storageRoot);
        }
        return json({ ok: true });
      }

      // 教师在后台一键用 AI 帮学生修复报错作品，保存为新版本并清除报错状态
      const fixStudentProjectMatch = subPath.match(/^\/api\/teacher\/students\/([^/]+)\/projects\/([^/]+)\/fix$/);
      if (fixStudentProjectMatch && method === 'POST') {
        const targetStudentId = safeId(fixStudentProjectMatch[1]);
        const requestedProjectId = safeId(fixStudentProjectMatch[2]);
        const body = await readJsonBody(request, 16 * 1024);
        const metaFile = studentMetaPath(storageRoot, targetStudentId);

        const [{ record, legacyHtmlMap }, summaryMap] = await Promise.all([
          readStudentRecord(storageRoot, targetStudentId),
          readClassroomSummaryMap(storageRoot),
        ]);
        if (!record || !Array.isArray(record.projects) || record.projects.length === 0) {
          return json({ error: '该学生还没有可修复的已保存作品。' }, 404);
        }

        const targetProj =
          requestedProjectId === 'latest'
            ? record.projects.find((p) => Array.isArray(p.versions) && p.versions.length > 0)
            : record.projects.find((p) => safeId(p.id) === requestedProjectId);
        if (!targetProj || !Array.isArray(targetProj.versions) || targetProj.versions.length === 0) {
          return json({ error: '未找到该学生可修复的版本。' }, 404);
        }

        const requestedVersionId = body.versionId ? safeId(body.versionId) : '';
        const targetVer =
          (requestedVersionId && targetProj.versions.find((v) => safeId(v.id) === requestedVersionId)) ||
          targetProj.versions.find((v) => v.id === targetProj.activeVersionId) ||
          targetProj.versions.at(-1);
        if (!targetVer) return json({ error: '未找到可修复的版本。' }, 404);

        let baseHtml = targetVer.html || legacyHtmlMap?.get(safeId(targetVer.id)) || '';
        if (!baseHtml) baseHtml = await readRetainedHtml(storageRoot, targetStudentId, targetVer.id);
        if (!validCard(baseHtml)) return json({ error: '该版本源码缺失，无法自动修复。' }, 400);

        const syntaxCheck = checkJsSyntax(baseHtml);
        const rawErr = String(body.errorDetail || summaryMap[targetStudentId]?.lastError || '').trim();
        const combinedError = [
          syntaxCheck ? `静态语法检查发现：${syntaxCheck}` : '',
          rawErr && !/Script error\.?$/i.test(rawErr) ? rawErr : '',
          '请全面排查空指针/DOM 未就绪/变量未定义/数组越界/事件监听和状态锁问题，确保点击操作、动画循环与重来全程零报错。',
        ]
          .filter(Boolean)
          .join('；');

        const fixIdea = `老师协助一键修复作品运行报错：保留「${targetVer.title}」的全部现有玩法、画面和创意，彻底修好启动及试玩时的脚本错误，并精简整理代码确保稳定运行。`;
        const fixPrompts = prompts(
          { idea: fixIdea, base: { id: targetVer.id, html: baseHtml }, runtimeError: combinedError },
          { forceFullHtml: true },
        );
        if (!fixPrompts) return json({ error: '无法构造修复任务。' }, 400);

        let inspected;
        try {
          let fullText = await callPlatformOrEnvModel({ request, runtimeServices, ...fixPrompts });
          inspected = inspectCard(fullText, baseHtml);
          if (!inspected.ok && inspected.reason === 'truncated' && !request.signal?.aborted) {
            const tail = await callPlatformOrEnvModel({
              request,
              runtimeServices,
              messages: [
                { role: 'system', content: fixPrompts.systemPrompt },
                { role: 'user', content: fixPrompts.userPrompt },
                { role: 'assistant', content: fullText },
                {
                  role: 'user',
                  content: '上一条输出被截断了。请紧接着上面的最后一个字符继续输出剩余代码，直到 </html>，不要重复已输出部分。',
                },
              ],
            });
            fullText = stitchContinuation(fullText, tail);
            inspected = inspectCard(fullText, baseHtml);
          }
        } catch (error) {
          const mapped = mapModelError(error);
          return json({ error: mapped.error }, mapped.status);
        }

        if (!inspected || !inspected.ok) {
          return json({ error: mapInspectFailure(inspected?.reason, inspected?.detail) }, 422);
        }

        const newVersionId = `fix_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const nextVersionNumber = Math.max(0, Number(targetProj.versions.at(-1)?.versionNumber || targetProj.versions.length)) + 1;
        const newVersionMeta = {
          id: newVersionId,
          parentId: targetVer.id,
          versionNumber: nextVersionNumber,
          title: inspected.card.title || targetVer.title,
          summary: `🛠️ 老师协助修复：${inspected.card.summary}`,
          ...(Array.isArray(inspected.card.nextSteps) && inspected.card.nextSteps.length
            ? { nextSteps: inspected.card.nextSteps }
            : {}),
          prompt: '🛠️ 老师协助 AI 修复运行报错',
          createdAt: Date.now(),
        };

        await writeTextFileAtomic(studentVersionHtmlPath(storageRoot, targetStudentId, newVersionId), inspected.card.html);

        const updatedRecord = await withFileLock(metaFile, async () => {
          const { record: latest } = await readStudentRecord(storageRoot, targetStudentId);
          if (!latest) return record;
          const nextProjects = (latest.projects || []).map((p) => {
            if (safeId(p.id) !== safeId(targetProj.id)) return p;
            return recentProject({
              ...p,
              versions: [...(p.versions || []), newVersionMeta],
              activeVersionId: newVersionId,
            });
          });
          const nextRecord = {
            ...latest,
            updatedAt: Math.max(Date.now(), Number(latest.updatedAt || 0) + 1),
            projects: nextProjects,
          };
          await writeJsonFileAtomic(metaFile, nextRecord);
          return nextRecord;
        });

        // 若该作品已发布到展厅，顺便同步更新展厅 HTML 与版本号
        let updatedCard = null;
        if (targetProj.publishedGalleryId) {
          const cid = safeId(targetProj.publishedGalleryId);
          const indexFile = galleryIndexPath(storageRoot);
          await writeTextFileAtomic(galleryHtmlPath(storageRoot, cid), inspected.card.html);
          updatedCard = await withFileLock(indexFile, async () => {
            const list = await readGalleryIndex(storageRoot);
            let hit = null;
            const next = list.map((c) => {
              if (c.id !== cid) return c;
              hit = { ...c, versionNumber: nextVersionNumber, publishedAt: Date.now() };
              return hit;
            });
            if (hit) await writeJsonFileAtomic(indexFile, next);
            return hit ? toPublicGalleryCard(hit, viewerKey) : null;
          });
        }

        const st = await ensureSummaryLoaded(storageRoot);
        if (st.map[targetStudentId]) {
          const prevSum = st.map[targetStudentId];
          const remainingVersions = (updatedRecord.projects || []).reduce(
            (sum, p) => sum + Math.max(0, Number(p.versions.at(-1)?.versionNumber || p.versions.length || 0)),
            0,
          );
          st.map[targetStudentId] = {
            ...prevSum,
            currentTitle: newVersionMeta.title,
            currentVersionCount: nextVersionNumber,
            totalVersions: Math.max(Number(prevSum.totalVersions || 0) + 1, remainingVersions),
            lastError: '',
            consecutiveErrors: 0,
            lastPrompt: newVersionMeta.prompt,
            lastStatus: Number(prevSum.publishedCount || 0) > 0 ? 'published' : 'idle',
            lastActiveAt: Date.now(),
          };
          st.dirty = true;
          await flushClassroomSummary(storageRoot);
        }

        const { projects } = await hydrateActiveVersionHtmls(storageRoot, targetStudentId, updatedRecord.projects || []);
        return json({
          ok: true,
          version: { ...newVersionMeta, html: inspected.card.html },
          student: { ...updatedRecord, projects },
          ...(updatedCard ? { card: updatedCard } : {}),
        });
      }

      // 教师代学生发布/更新指定作品到全班展厅（支持 projectId === 'latest' 自动选取最新有版本的作品）
      const publishStudentProjectMatch = subPath.match(/^\/api\/teacher\/students\/([^/]+)\/projects\/([^/]+)\/publish$/);
      if (publishStudentProjectMatch && method === 'POST') {
        const targetStudentId = safeId(publishStudentProjectMatch[1]);
        const requestedProjectId = safeId(publishStudentProjectMatch[2]);
        const body = await readJsonBody(request, 16 * 1024);
        const metaFile = studentMetaPath(storageRoot, targetStudentId);

        const { record, legacyHtmlMap } = await readStudentRecord(storageRoot, targetStudentId);
        if (!record || !Array.isArray(record.projects) || record.projects.length === 0) {
          return json({ error: '该学生还没有可发布的已保存作品。' }, 404);
        }

        const targetProj =
          requestedProjectId === 'latest'
            ? record.projects.find((p) => Array.isArray(p.versions) && p.versions.length > 0)
            : record.projects.find((p) => safeId(p.id) === requestedProjectId);
        if (!targetProj || !Array.isArray(targetProj.versions) || targetProj.versions.length === 0) {
          return json({ error: '未找到该学生可发布的有效版本。' }, 404);
        }

        const requestedVersionId = body.versionId ? safeId(body.versionId) : '';
        const targetVer =
          (requestedVersionId && targetProj.versions.find((v) => safeId(v.id) === requestedVersionId)) ||
          targetProj.versions.find((v) => v.id === targetProj.activeVersionId) ||
          targetProj.versions.at(-1);
        if (!targetVer) return json({ error: '未找到可发布的版本。' }, 404);

        let htmlStr = targetVer.html || legacyHtmlMap?.get(safeId(targetVer.id)) || '';
        if (!htmlStr) {
          htmlStr = await readRetainedHtml(storageRoot, targetStudentId, targetVer.id);
        }
        if (!validCard(htmlStr)) {
          return json({ error: '该版本的网页内容不完整或已被淘汰，请先检查最新版本。' }, 400);
        }

        const cardId = safeId(targetProj.publishedGalleryId || targetProj.id) || `gal_${Date.now()}`;
        const title = String(body.title || targetProj.publishedMeta?.title || targetVer.title || '学生兴趣卡').trim().slice(0, 40);
        const icon = String(body.icon || targetProj.publishedMeta?.icon || '✨').slice(0, 8);
        const description = String(
          body.description || targetProj.publishedMeta?.description || targetVer.summary || '老师推荐试玩作品！',
        )
          .trim()
          .slice(0, 120);
        const authorName = String(record.studentName || '同学').slice(0, 24);
        const versionNumber = Math.max(1, Math.min(999, Math.trunc(Number(targetVer.versionNumber || targetProj.versions.length || 1))));

        const indexFile = galleryIndexPath(storageRoot);
        const htmlFile = galleryHtmlPath(storageRoot, cardId);
        const { savedMeta, updatedIndex } = await withFileLock(indexFile, async () => {
          const list = await readGalleryIndex(storageRoot);
          const existing = list.find((c) => c.id === cardId);
          const meta = {
            id: cardId,
            title,
            icon,
            description,
            authorName: existing?.authorName || authorName,
            authorId: targetStudentId,
            versionNumber,
            likes: existing ? existing.likes : 0,
            likedBy: existing ? existing.likedBy : [],
            plays: existing ? existing.plays : 0,
            feedbackCount: existing ? existing.feedbackCount : 0,
            ...(typeof existing?.topScore === 'number' ? { topScore: existing.topScore } : {}),
            ...(existing?.topPlayer ? { topPlayer: existing.topPlayer } : {}),
            ...(existing?.topPlayerId ? { topPlayerId: existing.topPlayerId } : {}),
            scoreCount: existing ? existing.scoreCount || 0 : 0,
            publishedAt: Date.now(),
          };
          await writeTextFileAtomic(htmlFile, htmlStr);
          const next = [meta, ...list.filter((c) => c.id !== cardId)].slice(0, 120);
          await writeJsonFileAtomic(indexFile, next);
          return { savedMeta: meta, updatedIndex: next };
        });

        // 回写学生作品的 publishedGalleryId，并在看板摘要中标记已发布
        const updatedRecord = await withFileLock(metaFile, async () => {
          const { record: latest } = await readStudentRecord(storageRoot, targetStudentId);
          if (!latest) return record;
          const nextProjects = (latest.projects || []).map((p) =>
            safeId(p.id) === safeId(targetProj.id)
              ? { ...p, publishedGalleryId: cardId, publishedMeta: { title, icon, description } }
              : p,
          );
          const nextRecord = {
            ...latest,
            updatedAt: Math.max(Date.now(), Number(latest.updatedAt || 0) + 1),
            projects: nextProjects,
          };
          await writeJsonFileAtomic(metaFile, nextRecord);
          return nextRecord;
        });

        const st = await ensureSummaryLoaded(storageRoot);
        const prevSum = st.map[targetStudentId];
        if (prevSum) {
          const ids = [...new Set([cardId, ...(prevSum.publishedCardIds || [])])];
          st.map[targetStudentId] = {
            ...prevSum,
            currentTitle: title,
            publishedCount: ids.length,
            publishedCardIds: ids,
            lastStatus: 'published',
          };
          st.dirty = true;
          await flushClassroomSummary(storageRoot);
        }

        const { projects } = await hydrateActiveVersionHtmls(storageRoot, targetStudentId, updatedRecord.projects || []);
        return json({
          ok: true,
          card: toPublicGalleryCard(savedMeta, viewerKey),
          gallery: updatedIndex.map((c) => toPublicGalleryCard(c, viewerKey)),
          student: { ...updatedRecord, projects },
        });
      }

      const deleteStudentProjectMatch = subPath.match(/^\/api\/teacher\/students\/([^/]+)\/projects\/([^/]+)$/);
      if (deleteStudentProjectMatch && method === 'DELETE') {
        const targetStudentId = safeId(deleteStudentProjectMatch[1]);
        const targetProjectId = safeId(deleteStudentProjectMatch[2]);
        const metaFile = studentMetaPath(storageRoot, targetStudentId);

        let removedPublishedId = '';
        const updatedRecord = await withFileLock(metaFile, async () => {
          const { record } = await readStudentRecord(storageRoot, targetStudentId);
          if (!record) return null;
          const previous = Array.isArray(record.projects) ? record.projects : [];
          const removed = previous.find((p) => safeId(p.id) === targetProjectId);
          if (!removed) return { notFound: true };

          if (removed.publishedGalleryId) removedPublishedId = safeId(removed.publishedGalleryId);
          const remaining = previous.filter((p) => safeId(p.id) !== targetProjectId);
          const updatedAt = Math.max(Date.now(), Number(record.updatedAt || 0) + 1);
          const nextRecord = {
            ...record,
            updatedAt,
            projects: remaining,
          };
          await writeJsonFileAtomic(metaFile, nextRecord);

          // 清理被删除作品对应的全部版本 HTML
          const versionIdsToRemove = (removed.versions || []).map((v) => safeId(v.id)).filter(Boolean);
          await Promise.all(
            versionIdsToRemove.map((vid) =>
              fs.rm(studentVersionHtmlPath(storageRoot, targetStudentId, vid), { force: true }).catch(() => {}),
            ),
          );
          return nextRecord;
        });

        if (!updatedRecord || updatedRecord.notFound) {
          return json({ error: '未找到该学生作品' }, 404);
        }

        // 若该作品曾发布到展厅，一并从展厅彻底下架并清理文件
        if (removedPublishedId) {
          const indexFile = galleryIndexPath(storageRoot);
          await withFileLock(indexFile, async () => {
            const list = await readGalleryIndex(storageRoot);
            const next = list.filter((c) => c.id !== removedPublishedId);
            await writeJsonFileAtomic(indexFile, next);
          });
          await Promise.all([
            fs.rm(galleryHtmlPath(storageRoot, removedPublishedId), { force: true }).catch(() => {}),
            fs.rm(galleryFeedbackPath(storageRoot, removedPublishedId), { force: true }).catch(() => {}),
          ]);
        }

        // 同步更新教师看板摘要（若该学生作品已删空，同步清零版数/最近提示词与报错，避免残留幽灵数据）
        const active = updatedRecord.projects[0];
        const activeVer = active?.versions?.find((v) => v.id === active.activeVersionId) || active?.versions?.at(-1);
        const publishedCardIds = [...new Set(updatedRecord.projects.map((p) => p.publishedGalleryId).filter(Boolean))];
        const remainingVersions = updatedRecord.projects.reduce(
          (sum, p) => sum + Math.max(0, Number(p.versions.at(-1)?.versionNumber || p.versions.length || 0)),
          0,
        );
        const st = await ensureSummaryLoaded(storageRoot);
        if (st.map[targetStudentId]) {
          st.map[targetStudentId] = {
            ...st.map[targetStudentId],
            projectCount: updatedRecord.projects.filter((p) => p.versions.length > 0 || p.draft.trim()).length,
            currentTitle: activeVer?.title || '',
            currentVersionCount: active?.versions.at(-1)?.versionNumber || 0,
            totalVersions: remainingVersions,
            publishedCount: publishedCardIds.length,
            publishedCardIds,
            ...(updatedRecord.projects.length === 0
              ? {
                  totalGenerations: 0,
                  lastPrompt: '',
                  lastError: '',
                  consecutiveErrors: 0,
                  lastStatus: 'idle',
                }
              : {
                  lastPrompt: activeVer?.prompt || st.map[targetStudentId].lastPrompt || '',
                  lastStatus: publishedCardIds.length > 0 ? 'published' : 'idle',
                }),
          };
          st.dirty = true;
          await flushClassroomSummary(storageRoot);
        }

        const { projects } = await hydrateActiveVersionHtmls(storageRoot, targetStudentId, updatedRecord.projects || []);
        return json({ ...updatedRecord, projects, removedPublishedId: removedPublishedId || undefined });
      }

      const deleteGalleryFeedbackMatch = subPath.match(/^\/api\/teacher\/gallery\/([^/]+)\/feedback\/([^/]+)$/);
      if (deleteGalleryFeedbackMatch && method === 'DELETE') {
        const targetCardId = safeId(deleteGalleryFeedbackMatch[1]);
        const targetFbId = safeId(deleteGalleryFeedbackMatch[2]);
        const fbFile = galleryFeedbackPath(storageRoot, targetCardId);
        const feedbackList = await withFileLock(fbFile, async () => {
          const existing = await readJsonFile(fbFile, []);
          const next = (Array.isArray(existing) ? existing : []).filter((f) => f.id !== targetFbId);
          await writeJsonFileAtomic(fbFile, next);
          return next;
        });
        const indexFile = galleryIndexPath(storageRoot);
        await withFileLock(indexFile, async () => {
          const list = await readGalleryIndex(storageRoot);
          const next = list.map((c) => (c.id === targetCardId ? { ...c, feedbackCount: feedbackList.length } : c));
          await writeJsonFileAtomic(indexFile, next);
        });
        return json({ feedback: feedbackList });
      }

      const removeGalleryMatch = subPath.match(/^\/api\/teacher\/gallery\/([^/]+)$/);
      if (removeGalleryMatch && method === 'DELETE') {
        const targetId = safeId(removeGalleryMatch[1]);
        const indexFile = galleryIndexPath(storageRoot);
        let removedCard = null;
        const updatedIndex = await withFileLock(indexFile, async () => {
          const list = await readGalleryIndex(storageRoot);
          removedCard = list.find((c) => c.id === targetId) || null;
          const next = list.filter((c) => c.id !== targetId);
          await writeJsonFileAtomic(indexFile, next);
          return next;
        });
        await Promise.all([
          fs.rm(galleryHtmlPath(storageRoot, targetId), { force: true }).catch(() => {}),
          fs.rm(galleryFeedbackPath(storageRoot, targetId), { force: true }).catch(() => {}),
          fs.rm(path.join(storageRoot, 'cards', `${targetId}.json`), { force: true }).catch(() => {}),
        ]);
        await withFileLock(classEventsPath(storageRoot), async () => {
          const events = await readClassEvents(storageRoot);
          const next = events.filter((e) => e.cardId !== targetId);
          await writeJsonFileAtomic(classEventsPath(storageRoot), next);
        }).catch(() => {});
        if (removedCard?.authorId) {
          const authorKey = safeId(removedCard.authorId);
          const st = await ensureSummaryLoaded(storageRoot);
          if (st.map[authorKey]) {
            const nextIds = (st.map[authorKey].publishedCardIds || []).filter((id) => id !== targetId);
            st.map[authorKey] = {
              ...st.map[authorKey],
              publishedCardIds: nextIds,
              publishedCount: nextIds.length,
            };
            st.dirty = true;
            await flushClassroomSummary(storageRoot);
          }
        }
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
