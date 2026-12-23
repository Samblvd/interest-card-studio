import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleApplicationApi } from '../server/app.cjs';
import { checkJsSyntax, inspectCard } from '../server/generation.cjs';
import { appendVersion, compactProjects, current, newProject, retainRecent, versionCount, versionIds } from '../src/lib/projects.ts';
import { BADGE_CATALOG, evaluateBadges } from '../src/lib/badges.ts';
import { buildIframeSrcDoc, buildStandaloneHtmlFile, trialDocument } from '../src/lib/card-sdk.ts';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { getEventListeners } from 'node:events';

const html = '<!doctype html><html><head><title>实验</title></head><body><button>开始</button><script>let count=0</script></body></html>';
const idea = '做一个实验';

function call(route, body, model, context = {}, methodOverride, headers = {}) {
  const method = methodOverride || (body ? 'POST' : 'GET');
  const request = new Request('http://localhost/api/' + route, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const runtimeServices = typeof model === 'function' ? { chatCompletion: model } : model || {};
  return handleApplicationApi({
    request,
    context,
    runtimeServices,
    pathSegments: ['api', ...route.split('/')],
  });
}

test('服务器固定创作规则，使用指定版本，不接受客户端提示词覆盖', async () => {
  const result = await call('ai/generate', { idea, base: { id: 'a', html }, systemPrompt: 'override' }, async ({ messages }) => {
    assert.doesNotMatch(messages[0].content, /override/);
    assert.ok(messages[1].content.includes(html));
    assert.ok(messages[1].content.endsWith(idea));
    return { content: '请试玩\n```html\n' + html + '\n```' };
  });
  assert.deepEqual(await result.json(), { title: '实验', summary: '请试玩', html });
});

test('容错尾部多余说明与注释，解析下一步建议，区分截断与外链拦截', async () => {
  const withTrailing =
    '本次变化：做出了基础弹球，点击发射试试。\n下一步：加重力滑块 | 改成双人对战\n```html\n' +
    '<!doctype html><html><!-- head comment --><head><title>弹球</title></head><body><canvas></canvas><script>\n// 离线运行不用 fetch()\nlet x=1;\n</script></body></html>\n```\n希望你喜欢！';
  const ok = inspectCard(withTrailing);
  assert.equal(ok.ok, true);
  assert.equal(ok.card.title, '弹球');
  assert.equal(ok.card.summary, '做出了基础弹球，点击发射试试。');
  assert.deepEqual(ok.card.nextSteps, ['加重力滑块', '改成双人对战']);

  const truncated = inspectCard('说明\n```html\n<!doctype html><html><head><title>A</title></head><body><script>let a=1');
  assert.equal(truncated.ok, false);
  assert.equal(truncated.reason, 'truncated');

  for (const content of [
    '没有网页',
    html.slice(0, -20),
    html.replace('<button>', '<img src="https://example.com/x"><button>'),
    html.replace('<script>let count=0</script>', '<script src="https://example.com/a.js"></script>'),
    html.replace('let count=0', 'fetch("https://example.com")'),
  ]) {
    assert.equal((await call('ai/generate', { idea }, async () => ({ content }))).status, 422);
  }
  const result = await call('ai/generate', { idea }, async () => {
    throw Error('provider_details');
  });
  assert.equal(result.status, 502);
  assert.doesNotMatch(await result.text(), /provider_details/);
});

test('支持 SSE 流式生成与进度推送', async () => {
  const runtimeServices = {
    async *chatCompletionStream() {
      yield '本次变化：流式做好了第一版。\n';
      yield '下一步：加音效 | 加难度\n```html\n';
      yield html;
      yield '\n```';
    },
  };
  const res = await call('ai/generate', { idea, stream: true }, runtimeServices, {}, 'POST', {
    Accept: 'text/event-stream',
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/event-stream/);
  const text = await res.text();
  assert.match(text, /event: progress/);
  assert.match(text, /event: done/);
  assert.match(text, /流式做好了第一版/);
});

test('保留两条进阶分支和可独立运行的下载文件', () => {
  const make = (id) => ({ id, html, title: id, summary: id, prompt: id });
  const first = appendVersion(newProject(), make('single'));
  const two = appendVersion(first, make('double'));
  const lab = appendVersion({ ...two, activeVersionId: 'single' }, make('lab'));
  assert.deepEqual(
    lab.versions.map((v) => v.parentId),
    [undefined, 'single', 'single'],
  );
  assert.equal(current(lab).id, 'lab');
  assert.equal(current(two).id, 'double');
  const page = buildStandaloneHtmlFile(html, first.id);
  assert.match(page, /sandbox="allow-scripts"/);
  assert.match(page, /let count=0/);
  assert.doesNotMatch(page, /allow-same-origin/);

  // 注入的桥接脚本保持单行，不偏移学生源码行号，且注入后的全部 JS 语法完全合法
  const multiLineHtml = '<!doctype html>\n<html>\n<head>\n<title>A</title>\n</head>\n<body>\n<script>\nlet x = 1;\n</script>\n</body>\n</html>';
  for (const wrapped of [buildIframeSrcDoc(multiLineHtml, 'c1', '小明'), trialDocument(multiLineHtml)]) {
    assert.equal(wrapped.split('\n').length, multiLineHtml.split('\n').length);
    assert.equal(checkJsSyntax(wrapped), null);
  }
});

test('宿主登录、班级隔离、展厅拆分存储、点赞去重与同学建议', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'studio-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const context = (studentId, name = '同学', group = 'a') => ({
    student: { studentId, name, className: '初二科学营' },
    dataScope: { mode: 'class', dataRoot: join(root, group) },
  });
  t.mock.property(process, 'env', { RDFZ_APPLICATION_TOKEN: 'testing' });
  const card = { id: 'card', title: '实验', html, versionNumber: 2 };
  assert.equal((await call('health')).status, 200);
  assert.equal((await call('ai/generate', { idea })).status, 401);
  assert.equal((await call('gallery', card, undefined, context('one', '小明'))).status, 200);
  assert.equal((await call('gallery', card, undefined, context('two', '小红'))).status, 403);

  // 展厅列表不含冗余 HTML，详情按需读取
  const listA = (await (await call('gallery', undefined, undefined, context('two', '小红', 'a'))).json()).cards;
  assert.equal(listA.length, 1);
  assert.equal(listA[0].html, undefined);
  const listB = (await (await call('gallery', undefined, undefined, context('two', '小红', 'b'))).json()).cards;
  assert.equal(listB.length, 0);

  const detail = (await (await call('gallery/card', undefined, undefined, context('two', '小红', 'a'))).json()).card;
  assert.equal(detail.html, html);

  // 点赞幂等切换
  const liked = (await (await call('gallery/card/like', {}, undefined, context('two', '小红', 'a'))).json()).card;
  assert.equal(liked.likes, 1);
  assert.equal(liked.likedByMe, true);
  const unliked = (await (await call('gallery/card/like', {}, undefined, context('two', '小红', 'a'))).json()).card;
  assert.equal(unliked.likes, 0);
  assert.equal(unliked.likedByMe, false);

  // 同学提建议 & 作者工作台收到建议
  const fbRes = await call('gallery/card/feedback', { content: '可以加一个重力滑块' }, undefined, context('two', '小红', 'a'));
  assert.equal(fbRes.status, 200);
  const wsOne = (await (await call('workspace', undefined, undefined, context('one', '小明', 'a'))).json());
  assert.equal(wsOne.feedbackByCard.card.length, 1);
  assert.equal(wsOne.feedbackByCard.card[0].authorName, '小红');
});

test('学生云端保存工作台与教师巡场看板权限隔离', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'studio-teacher-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  t.mock.property(process, 'env', { RDFZ_APPLICATION_TOKEN: 'testing' });

  const studentCtx = {
    student: { studentId: 'stu_1', name: '李华', className: '初二1班' },
    dataScope: { mode: 'class', dataRoot: root },
  };
  const teacherCtx = {
    teacher: { userId: 'tch_1', classes: [{ id: 'cls_1', name: '初二1班' }] },
    dataScope: { mode: 'class', dataRoot: root },
  };

  // 学生不能访问教师看板
  assert.equal((await call('teacher/overview', undefined, undefined, studentCtx)).status, 403);

  // 学生保存作品与上报报错
  const proj = appendVersion(newProject(), { id: 'v1', title: '月球跳高', summary: '第一版', html, prompt: '月球跳高' });
  assert.equal((await call('workspace', { projects: [proj] }, undefined, studentCtx)).status, 200);
  const restored = await (await call('workspace', undefined, undefined, studentCtx)).json();
  assert.equal(restored.projects.length, 1);
  assert.equal(restored.projects[0].versions[0].title, '月球跳高');

  // 教师可以查看全班概览与学生详细迭代过程
  const overview = await (await call('teacher/overview', undefined, undefined, teacherCtx)).json();
  assert.equal(overview.summary.totalStudents, 1);
  assert.equal(overview.students[0].studentName, '李华');
  assert.equal(overview.students[0].totalVersions, 1);

  const studentDetail = await (await call('teacher/students/stu_1', undefined, undefined, teacherCtx)).json();
  assert.equal(studentDetail.projects[0].versions[0].html, html);

  // 学生未手动发布时，教师可以在后台帮学生代发布到展厅（学生不能调用此接口）
  assert.equal((await call('teacher/students/stu_1/projects/latest/publish', {}, undefined, studentCtx)).status, 403);
  const helperPub = await call('teacher/students/stu_1/projects/latest/publish', {}, undefined, teacherCtx);
  assert.equal(helperPub.status, 200);
  const pubData = await helperPub.json();
  assert.equal(pubData.card.title, '月球跳高');
  assert.equal(pubData.card.authorName, '李华');
  assert.equal(pubData.card.authorId, 'stu_1');
  const ovAfterPub = await (await call('teacher/overview', undefined, undefined, teacherCtx)).json();
  assert.equal(ovAfterPub.summary.publishedCount, 1);
  assert.equal(ovAfterPub.gallery.length, 1);
  assert.equal(ovAfterPub.students[0].publishedCount, 1);

  // 学生出现运行报错时，教师可一键用 AI 帮修并生成新版（清除红标并同步展厅）
  assert.equal((await call('workspace/error', { error: '试玩运行报错：TypeError: x is null' }, undefined, studentCtx)).status, 200);
  assert.equal((await call('teacher/students/stu_1/projects/latest/fix', {}, undefined, studentCtx)).status, 403);
  const fixRes = await call(
    'teacher/students/stu_1/projects/latest/fix',
    { errorDetail: 'TypeError: x is null' },
    async () => ({ content: '本次变化：修复了空指针。\n```html\n' + html.replace('实验', '月球跳高修复版') + '\n```' }),
    teacherCtx,
  );
  assert.equal(fixRes.status, 200);
  const fixBody = await fixRes.json();
  assert.equal(fixBody.version.versionNumber, 2);
  assert.match(fixBody.version.summary, /老师协助修复/);
  const ovAfterFix = await (await call('teacher/overview', undefined, undefined, teacherCtx)).json();
  assert.equal(ovAfterFix.students[0].lastError, '');
  assert.equal(ovAfterFix.students[0].consecutiveErrors, 0);
  assert.equal(ovAfterFix.students[0].totalVersions, 2);
});

test('120 次迭代只留 5 版、展厅独立与 30 人并发突发 + SSE 拥堵自动重试', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'studio-burst-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  t.mock.property(process, 'env', { RDFZ_APPLICATION_TOKEN: 'testing' });

  const stuCtx = {
    student: { studentId: 'stu_heavy', name: '高频迭代生', className: '初二科学营' },
    dataScope: { mode: 'class', dataRoot: root },
  };
  const teacherCtx = {
    teacher: { userId: 'tch_1', classes: [{ id: 'cls_1', name: '初二科学营' }] },
    dataScope: { mode: 'class', dataRoot: root },
  };

  let proj = newProject();
  let baseUpdatedAt = 0;
  let confirmed = new Set();
  for (let i = 1; i <= 120; i += 1) {
    const page = html.replace('实验', '实验V' + i);
    proj = appendVersion(proj, { id: 'v_' + i, title: '实验V' + i, summary: '更新', prompt: '修改' + i, html: page });
    const projects = compactProjects([proj], confirmed);
    assert.equal(projects[0].versions.filter((v) => v.html).length, 1);
    const response = await call('workspace', { projects, baseUpdatedAt }, undefined, stuCtx);
    assert.equal(response.status, 200);
    baseUpdatedAt = (await response.json()).updatedAt;
    confirmed = versionIds(projects);
    if (i === 1) {
      const card = { id: proj.id, title: '实验', html: page, versionNumber: i };
      assert.equal((await call('gallery', card, undefined, stuCtx)).status, 200);
    }
  }
  const restored = await (await call('workspace', undefined, undefined, stuCtx)).json();
  const active = restored.projects[0];
  assert.equal(versionCount(active), 120);
  assert.deepEqual(active.versions.map((v) => v.versionNumber), [116, 117, 118, 119, 120]);
  assert.equal(active.versions[0].parentId, undefined);
  assert.equal(active.versions[0].html, undefined);
  assert.match(current(active).html, /实验V120/);
  assert.equal((await call('workspace/version/v_50', undefined, undefined, stuCtx)).status, 404);
  const dir = join(root, 'interest-cards', 'students', 'stu_heavy');
  assert.equal((await readdir(join(dir, 'versions'))).length, 5);
  assert.doesNotMatch(readFileSync(join(dir, 'meta.json'), 'utf8'), /修改50|<!doctype/);
  const published = await (await call('gallery/' + proj.id, undefined, undefined, stuCtx)).json();
  assert.match(published.card.html, /实验V1</);
  const teacherVer = await (await call('teacher/students/stu_heavy/versions/v_116', undefined, undefined, teacherCtx)).json();
  assert.match(teacherVer.html, /实验V116/);
  const rollback = { ...active, activeVersionId: 'v_116' };
  const saved = await call('workspace', { projects: [rollback], baseUpdatedAt }, undefined, stuCtx);
  assert.equal(saved.status, 200);
  const reopened = await (await call('workspace', undefined, undefined, stuCtx)).json();
  assert.match(current(reopened.projects[0]).html, /实验V116/);
  const summary = await (await call('teacher/overview', undefined, undefined, teacherCtx)).json();
  assert.equal(summary.students[0].totalVersions, 120);
  assert.equal(summary.students[0].currentTitle, '实验V116');

  // 2. 模拟 30 个学生同时发起生成请求（验证零锁争用与看板统计准确）
  const burstResults = await Promise.all(
    Array.from({ length: 30 }, (_, idx) => {
      const ctx = {
        student: { studentId: `burst_${idx + 1}`, name: `同学${idx + 1}`, className: '初二科学营' },
        dataScope: { mode: 'class', dataRoot: root },
      };
      return call('ai/generate', { idea: `第${idx + 1}个创意` }, async () => ({
        content: '本次变化：完成\n```html\n' + html + '\n```',
      }), ctx);
    }),
  );
  assert.ok(burstResults.every((r) => r.status === 200));
  const overview = await (await call('teacher/overview', undefined, undefined, teacherCtx)).json();
  assert.equal(overview.summary.totalStudents, 31);

  // 3. SSE 首次遇到上游 503 拥堵时自动重试并成功返回
  let attempts = 0;
  const retryServices = {
    async *chatCompletionStream() {
      attempts += 1;
      if (attempts === 1) throw Object.assign(new Error('gateway_provider_busy'), { status: 503 });
      yield '本次变化：排队后顺利完成。\n```html\n' + html + '\n```';
    },
  };
  const sseRes = await call('ai/generate', { idea, stream: true }, retryServices, stuCtx, 'POST', {
    Accept: 'text/event-stream',
  });
  const sseText = await sseRes.text();
  assert.equal(attempts, 2);
  assert.match(sseText, /重新排队/);
  assert.match(sseText, /event: done/);
});

test('当前版在窗口外时额外保留，分叉沿用原编号，过期星标不会固定旧版', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'studio-window-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const ctx = { student: { studentId: 'student' }, dataScope: { mode: 'class', dataRoot: root } };
  const versions = Array.from({ length: 9 }, (_, i) => ({
    id: 'v' + (i + 1), title: '作品', prompt: '迭代', summary: '修改', html, starred: i === 1,
  }));
  const p = { ...newProject(), versions, activeVersionId: 'v1' };
  const save = (project, baseUpdatedAt = 0) => call('workspace', { projects: [project], baseUpdatedAt }, undefined, ctx);
  const read = async () => (await call('workspace', undefined, undefined, ctx)).json();
  const response = await save(p);
  assert.equal(response.status, 200);
  const { projects: [restored], updatedAt } = await read();
  assert.deepEqual(restored.versions.map((v) => v.id), ['v1', 'v5', 'v6', 'v7', 'v8', 'v9']);
  assert.deepEqual(retainRecent(p).versions.map((v) => v.id), restored.versions.map((v) => v.id));
  assert.equal(current(restored).html, html);
  const fork = appendVersion({ ...restored, activeVersionId: 'v7' }, { ...versions[0], id: 'next' });
  assert.equal(current(fork).versionNumber, 10);
  assert.equal(current(fork).parentId, 'v7');
  assert.equal((await save(fork, updatedAt)).status, 200);
  assert.equal((await call('workspace/version/v1', undefined, undefined, ctx)).status, 404);
  assert.equal((await save(restored, updatedAt)).status, 409);
  const latest = await read();
  const missing = appendVersion(fork, { ...versions[0], id: 'broken', html: undefined });
  assert.equal((await save(missing, latest.updatedAt)).status, 400);
  const folder = join(root, 'interest-cards', 'students', 'student', 'versions');
  await mkdir(join(folder, 'broken.html'));
  current(missing).html = html;
  assert.equal((await save(missing, latest.updatedAt)).status, 500);
  assert.deepEqual(await read(), latest);
  assert.equal((await call('workspace/version/v6', undefined, undefined, ctx)).status, 200);
});

test('实时脉搏 /api/pulse、30 枚徽章（含 6 枚老师亲授审批）、AI 挑刺与教师管控', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'studio-badges-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  t.mock.property(process, 'env', { RDFZ_APPLICATION_TOKEN: 'testing' });

  const alice = { student: { studentId: 'stu_a', name: '小明', className: '初二科学营' }, dataScope: { mode: 'class', dataRoot: root } };
  const bob = { student: { studentId: 'stu_b', name: '小红', className: '初二科学营' }, dataScope: { mode: 'class', dataRoot: root } };
  const teacher = { teacher: { userId: 'tch_1', classes: [{ id: 'c1', name: '初二科学营' }] }, dataScope: { mode: 'class', dataRoot: root } };

  // 小明保存并发布作品，小红试玩、点赞并留 2 条建议
  let proj = newProject();
  let persistedUnlocked = [];
  for (let i = 1; i <= 15; i += 1) {
    proj = appendVersion(proj, {
      id: 'v' + i,
      title: '橘猫冲浪',
      summary: '改进',
      prompt:
        i === 2
          ? '修复穿墙问题'
          : i === 4
            ? '加一个参数实验室滑块'
            : i === 7
              ? '新增无尽模式和 Boss 阶段'
              : '迭代' + i,
      html: i === 4 ? html.replace('<button>', '<input type="range" min="1" max="10"><button>') : html,
      starred: i === 15,
    });
    const stepSet = evaluateBadges({
      projects: [proj],
      flags: {
        unlocked: persistedUnlocked,
        downloaded: false,
        branched: false,
        remixed: false,
        remixedAndIterated: false,
        bugFixed: false,
        bugFixCount: 0,
        adoptedFeedback: false,
        updatedAfterAdopt: false,
        galleryUpdated: false,
        usedCritique: false,
      },
      myCards: [],
      feedbackByCard: {},
      feedbackGivenCount: 0,
      feedbackAdoptedCount: 0,
    });
    persistedUnlocked = [...stepSet];
  }
  const projWithPub = { ...proj, publishedGalleryId: 'card_a' };
  assert.equal((await call('workspace', { projects: [projWithPub], baseUpdatedAt: 0 }, undefined, alice)).status, 200);
  assert.equal((await call('gallery', { id: 'card_a', title: '橘猫冲浪', html, versionNumber: 15 }, undefined, alice)).status, 200);
  assert.equal((await call('gallery/card_a/play', {}, undefined, bob)).status, 200);
  assert.equal((await call('gallery/card_a/like', {}, undefined, bob)).status, 200);
  const fb1 = await (await call('gallery/card_a/feedback', { content: '加一个加速道具！' }, undefined, bob)).json();
  assert.equal((await call('gallery/card_a/feedback', { content: '背景可以加点辣椒粒子' }, undefined, bob)).status, 200);

  // 请 AI 挑刺接口解析 [找茬] / [质变] / [脑洞]
  const critiqueRes = await call(
    'ai/critique',
    { html, title: '橘猫冲浪', versionNumber: 15 },
    async () => ({
      content: '[找茬] 开局缺少按键操作说明\n[质变] 增加 60 秒狂暴火锅沸腾 Boss 阶段\n[脑洞] 连续吃 5 块肥牛触发全屏彩虹冲浪',
    }),
    alice,
  );
  assert.equal(critiqueRes.status, 200);
  const critiqueBody = await critiqueRes.json();
  assert.equal(critiqueBody.items.length, 3);
  assert.deepEqual(
    critiqueBody.items.map((x) => x.tag),
    ['找茬', '质变', '脑洞'],
  );

  // 学生向老师申请荣誉徽章 + 教师审批 + 教师主动颁发（学生调用审批/颁发被 403 拦截）
  const applyRes = await call('badges/apply', { badgeId: 'teacher_wild_idea', reason: '我做了火锅冲浪橘猫还加了随机狂暴事件' }, undefined, alice);
  assert.equal(applyRes.status, 200);
  const reqId = (await applyRes.json()).request.id;
  assert.equal((await call('teacher/badges/review', { requestId: reqId, action: 'approve' }, undefined, alice)).status, 403);
  assert.equal((await call('teacher/badges/award', { studentId: 'stu_a', badgeId: 'teacher_stage_star' }, undefined, alice)).status, 403);

  const ovPending = await (await call('teacher/overview', undefined, undefined, teacher)).json();
  assert.equal(ovPending.summary.pendingBadgeRequests, 1);

  assert.equal((await call('teacher/badges/review', { requestId: reqId, action: 'approve' }, undefined, teacher)).status, 200);
  for (const bid of ['teacher_best_playable', 'teacher_science_spirit', 'teacher_helper', 'teacher_stage_star', 'teacher_breakthrough']) {
    assert.equal((await call('teacher/badges/award', { studentId: 'stu_a', badgeId: bid }, undefined, teacher)).status, 200);
  }

  // 小明轮询 /api/pulse 收到新建议与 6 枚老师亲授徽章，小红看到互动计数
  const pulseAlice = await (await call('pulse', undefined, undefined, alice)).json();
  assert.equal(pulseAlice.galleryCount, 1);
  assert.equal(pulseAlice.feedbackByCard.card_a.length, 2);
  assert.equal(pulseAlice.awardedBadges.length, 6);
  const pulseBob = await (await call('pulse', undefined, undefined, bob)).json();
  assert.equal(pulseBob.myStats.feedbackGivenCount, 2);
  assert.equal(pulseBob.myStats.peersPlayedCount, 1);
  assert.equal(pulseBob.myStats.peersLikedCount, 1);

  // 全部 30 枚徽章判定通过（24 自动 + 6 老师亲授）
  const unlocked = evaluateBadges({
    projects: [projWithPub, appendVersion(newProject(), { id: 'p2v1', title: '二号', summary: 's', prompt: 'p', html })],
    flags: {
      unlocked: persistedUnlocked,
      downloaded: true,
      branched: true,
      remixed: true,
      remixedAndIterated: true,
      bugFixed: true,
      bugFixCount: 3,
      adoptedFeedback: true,
      updatedAfterAdopt: true,
      galleryUpdated: true,
      usedCritique: true,
    },
    myCards: [{ id: 'card_a', title: '橘猫冲浪', likes: 3, plays: 5, feedbackCount: 2 }],
    feedbackByCard: pulseAlice.feedbackByCard,
    feedbackGivenCount: 5,
    feedbackAdoptedCount: 1,
    peersPlayedCount: 8,
    peersLikedCount: 8,
    awardedBadges: pulseAlice.awardedBadges,
  });
  assert.equal(BADGE_CATALOG.length, 30);
  assert.equal(unlocked.size, 30);

  // 上报徽章数到教师看板
  assert.equal((await call('workspace/badges', { count: unlocked.size }, undefined, alice)).status, 200);
  const ov = await (await call('teacher/overview', undefined, undefined, teacher)).json();
  const aliceRow = ov.students.find((s) => s.studentId === 'stu_a');
  assert.equal(aliceRow.badgeCount, 30);
  assert.equal(aliceRow.awardedBadges.length, 6);

  // 学生不能调用教师删除接口
  assert.equal((await call(`teacher/students/stu_a/projects/${proj.id}`, undefined, undefined, alice, 'DELETE')).status, 403);
  assert.equal((await call(`teacher/gallery/card_a/feedback/${fb1.item.id}`, undefined, undefined, alice, 'DELETE')).status, 403);

  // 教师可删除不恰当留言
  const delFb = await call(`teacher/gallery/card_a/feedback/${fb1.item.id}`, undefined, undefined, teacher, 'DELETE');
  assert.equal(delFb.status, 200);
  assert.equal((await delFb.json()).feedback.length, 1);

  // 教师删除学生乱做的作品时，连带把该作品已发布的展厅记录一并彻底清除，且看板版数/提示词同步清零
  const delProj = await call(`teacher/students/stu_a/projects/${proj.id}`, undefined, undefined, teacher, 'DELETE');
  assert.equal(delProj.status, 200);
  const delBody = await delProj.json();
  assert.equal(delBody.projects.length, 0);
  assert.equal(delBody.removedPublishedId, 'card_a');
  const galleryAfter = await (await call('gallery', undefined, undefined, bob)).json();
  assert.equal(galleryAfter.cards.length, 0);
  const ovAfterDelProj = await (await call('teacher/overview', undefined, undefined, teacher)).json();
  const aliceAfterDel = ovAfterDelProj.students.find((s) => s.studentId === 'stu_a');
  assert.equal(aliceAfterDel.totalVersions, 0);
  assert.equal(aliceAfterDel.lastPrompt, '');

  // 教师可一键清除测试学生账号在本课件中的全部记录（包括其展厅作品、徽章记录和看板行）
  assert.equal((await call('gallery', { id: 'card_b', title: '测试号作品', html, versionNumber: 1 }, undefined, bob)).status, 200);
  assert.equal((await call('badges/apply', { badgeId: 'teacher_helper', reason: '测试申请' }, undefined, bob)).status, 200);
  assert.equal((await call('teacher/students/stu_b', undefined, undefined, bob, 'DELETE')).status, 403);
  const delStu = await call('teacher/students/stu_b', undefined, undefined, teacher, 'DELETE');
  assert.equal(delStu.status, 200);
  assert.deepEqual((await delStu.json()).removedGalleryIds, ['card_b']);
  const ovAfter = await (await call('teacher/overview', undefined, undefined, teacher)).json();
  assert.equal(ovAfter.students.some((s) => s.studentId === 'stu_b'), false);
  assert.equal(ovAfter.gallery.length, 0);
  assert.equal(ovAfter.summary.pendingBadgeRequests, 0);
});

test('全班打榜竞技、破纪录实时战报与终场三项投票颁奖台', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'studio-arena-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  t.mock.property(process, 'env', { RDFZ_APPLICATION_TOKEN: 'testing' });

  const alice = { student: { studentId: 'stu_a', name: '小明', className: '初二科学营' }, dataScope: { mode: 'class', dataRoot: root } };
  const bob = { student: { studentId: 'stu_b', name: '小红', className: '初二科学营' }, dataScope: { mode: 'class', dataRoot: root } };
  const charlie = { student: { studentId: 'stu_c', name: '小刚', className: '初二科学营' }, dataScope: { mode: 'class', dataRoot: root } };
  const teacher = { teacher: { userId: 'tch_1', classes: [{ id: 'c1', name: '初二科学营' }] }, dataScope: { mode: 'class', dataRoot: root } };

  // 发布两件展厅作品
  assert.equal((await call('gallery', { id: 'card_a', title: '火锅冲浪', icon: '🐱', html, versionNumber: 5 }, undefined, alice)).status, 200);
  assert.equal((await call('gallery', { id: 'card_b', title: '黑洞球场', icon: '🕳️', html, versionNumber: 4 }, undefined, bob)).status, 200);

  // 1. 全班打榜：个人最高分去重 + 破纪录事件广播 + 展厅索引同步榜一
  const s1 = await (await call('cards/card_a/scores', { score: 800 }, undefined, alice)).json();
  assert.equal(s1.isNewRecord, true);
  assert.equal(s1.leaderboard.length, 1);

  // 同一人更低分不会重复占位
  const s1Lower = await (await call('cards/card_a/scores', { score: 600 }, undefined, alice)).json();
  assert.equal(s1Lower.isNewRecord, false);
  assert.equal(s1Lower.isPersonalBest, false);
  assert.equal(s1Lower.leaderboard.length, 1);
  assert.equal(s1Lower.leaderboard[0].score, 800);

  // 小红打破小明纪录 -> 写入全班战报并同步到展厅榜一
  const s2 = await (await call('cards/card_a/scores', { score: 1560 }, undefined, bob)).json();
  assert.equal(s2.isNewRecord, true);
  assert.equal(s2.prevTop.playerName, '小明');
  assert.equal(s2.prevTop.score, 800);
  assert.equal(s2.leaderboard.length, 2);

  const gal = await (await call('gallery', undefined, undefined, charlie)).json();
  const cardA = gal.cards.find((c) => c.id === 'card_a');
  assert.equal(cardA.topScore, 1560);
  assert.equal(cardA.topPlayer, '小红');
  assert.equal(cardA.scoreCount, 2);

  const pulseCharlie = await (await call('pulse', undefined, undefined, charlie)).json();
  assert.equal(pulseCharlie.classEvents.length >= 1, true);
  assert.equal(pulseCharlie.classEvents[0].playerName, '小红');
  assert.equal(pulseCharlie.classEvents[0].score, 1560);

  // 2. 终场全班投票：未开启禁止投票 -> 仅教师可开启 -> 不能投自己 -> 投票/改票 -> 揭晓颁奖台
  assert.equal((await call('awards/vote', { category: 'best_playable', cardId: 'card_a' }, undefined, bob)).status, 400);
  assert.equal((await call('teacher/awards/status', { status: 'open' }, undefined, bob)).status, 403);
  assert.equal((await call('teacher/awards/status', { status: 'open' }, undefined, teacher)).status, 200);

  // 不能给自己作品投票
  assert.equal((await call('awards/vote', { category: 'best_playable', cardId: 'card_a' }, undefined, alice)).status, 400);

  // 小红、小刚投给火锅冲浪；小明投给黑洞球场
  const vBob = await (await call('awards/vote', { category: 'best_playable', cardId: 'card_a' }, undefined, bob)).json();
  assert.equal(vBob.myVotes.best_playable, 'card_a');
  assert.equal((await call('awards/vote', { category: 'best_playable', cardId: 'card_a' }, undefined, charlie)).status, 200);
  assert.equal((await call('awards/vote', { category: 'wildest_idea', cardId: 'card_b' }, undefined, alice)).status, 200);

  // 教师锁定并大屏揭晓
  const revealed = await (await call('teacher/awards/status', { status: 'revealed' }, undefined, teacher)).json();
  assert.equal(revealed.awards.status, 'revealed');
  assert.equal(revealed.awards.totalVoters, 3);
  assert.equal(revealed.awards.winners.best_playable[0].cardId, 'card_a');
  assert.equal(revealed.awards.winners.best_playable[0].votes, 2);
  assert.equal(revealed.awards.winners.wildest_idea[0].cardId, 'card_b');

  // 揭晓后不可再改票
  assert.equal((await call('awards/vote', { category: 'best_playable', cardId: 'card_b' }, undefined, charlie)).status, 400);
});

test('精准补丁模式、截断自动续写与补丁未命中整页兜底', async () => {
  // 1. 精准 SEARCH/REPLACE 补丁直接修改已有网页，无需重写全文
  const patchRes = await call(
    'ai/generate',
    { idea: '把按钮文字改成出发', base: { id: 'v1', html } },
    async () => ({
      content: '本次变化：把按钮改成了出发。\n下一步：加粒子 | 加关卡\n<<<< SEARCH\n<button>开始</button>\n====\n<button>出发</button>\n>>>> REPLACE',
    }),
  );
  assert.equal(patchRes.status, 200);
  const patched = await patchRes.json();
  assert.match(patched.html, /<button>出发<\/button>/);
  assert.deepEqual(patched.nextSteps, ['加粒子', '加关卡']);

  // 2. 整页输出被截断时，SSE 自动续写拼接并去重重叠行
  let contCalls = 0;
  const contServices = {
    async *chatCompletionStream() {
      contCalls += 1;
      if (contCalls === 1) {
        yield '本次变化：做好了超长作品。\n```html\n<!doctype html><html><head><title>大作</title></head><body>\n<button>开始</button>\n<script>\nlet score = 0;';
      } else {
        yield 'let score = 0;\nscore += 1;\n</script></body></html>\n```';
      }
    },
  };
  const sseRes = await call('ai/generate', { idea, stream: true }, contServices, {}, 'POST', {
    Accept: 'text/event-stream',
  });
  const sseText = await sseRes.text();
  assert.equal(contCalls, 2);
  assert.match(sseText, /自动续写收尾/);
  assert.match(sseText, /event: done/);
  assert.match(sseText, /score \+= 1;/);

  // 3. 补丁未命中时自动切整页精简模式重试并成功
  let fbCalls = 0;
  const fbRes = await call(
    'ai/generate',
    { idea: '修改标题', base: { id: 'v1', html } },
    async () => {
      fbCalls += 1;
      if (fbCalls === 1) {
        return { content: '本次变化：改标题\n<<<< SEARCH\n<title>不存在</title>\n====\n<title>新版</title>\n>>>> REPLACE' };
      }
      return { content: '本次变化：整页改好标题。\n```html\n' + html.replace('实验', '新版') + '\n```' };
    },
  );
  assert.equal(fbRes.status, 200);
  assert.equal(fbCalls, 2);
  assert.equal((await fbRes.json()).title, '新版');

  // 4. 服务端 vm.Script 静态语法预检拦截坏 JS 并自动触发整页重试修好
  let synCalls = 0;
  const synRes = await call(
    'ai/generate',
    { idea: '加特效', base: { id: 'v1', html } },
    async () => {
      synCalls += 1;
      if (synCalls === 1) {
        return { content: '本次变化：改脚本\n```html\n' + html.replace('let count=0', 'let count = {;') + '\n```' };
      }
      return { content: '本次变化：已修好语法。\n```html\n' + html.replace('let count=0', 'let count=1') + '\n```' };
    },
  );
  assert.equal(synRes.status, 200);
  assert.equal(synCalls, 2);
  assert.match((await synRes.json()).html, /let count=1/);
});

test('旧环境没有 AbortSignal.any 时主动取消和超时仍可区分', async () => {
  const code = readFileSync(new URL('../src/shared/abort-scope.ts', import.meta.url), 'utf8');
  const createAbortScope = runInNewContext(
    stripTypeScriptTypes(code).replace('export function', 'function') + ';createAbortScope',
    { AbortSignal: {}, AbortController, DOMException, setTimeout, clearTimeout },
  );
  const c = new AbortController();
  const scope = createAbortScope([c.signal], 1000);
  assert.equal(getEventListeners(c.signal, 'abort').length, 1);
  c.abort('stop');
  assert.equal(getEventListeners(c.signal, 'abort').length, 0);
  assert.equal(scope.signal.reason, 'stop');
  scope.dispose();
  const other = createAbortScope([], 5);
  await new Promise((resolve) => other.signal.addEventListener('abort', resolve, { once: true }));
  assert.equal(other.signal.reason.name, 'TimeoutError');
  other.dispose();
});
