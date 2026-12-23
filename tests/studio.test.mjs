import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleApplicationApi } from '../server/app.cjs';
import { inspectCard } from '../server/generation.cjs';
import { appendVersion, current, newProject } from '../src/lib/projects.ts';
import { buildStandaloneHtmlFile } from '../src/lib/card-sdk.ts';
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
