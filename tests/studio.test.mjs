import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleApplicationApi } from '../server/app.cjs';
import { appendVersion, current, newProject } from '../src/lib/projects.ts';
import { buildStandaloneHtmlFile } from '../src/lib/card-sdk.ts';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { getEventListeners } from 'node:events';

const html = '<!doctype html><html><head><title>实验</title></head><body><button>开始</button><script>let count=0</script></body></html>';
const idea = '做一个实验';
function call(route, body, model, context = {}) {
  const request = new Request('http://localhost/api/' + route, body && { method: 'POST', body: JSON.stringify(body) });
  return handleApplicationApi({ request, context, runtimeServices: {chatCompletion:model}, pathSegments:['api', ...route.split('/')] });
}

test('服务器固定创作规则，使用指定版本，不接受客户端提示词覆盖',async()=>{
  const result = await call('ai/generate', {idea, base:{id:'a',html},systemPrompt:'override'}, async ({messages})=>{
    assert.doesNotMatch(messages[0].content,/override/);
    assert.ok(messages[1].content.includes(html));
    assert.ok(messages[1].content.endsWith(idea));
    return {content:'请试玩\n```html\n'+html+'\n```'};
  });
  assert.deepEqual(await result.json(), {title:'实验',summary:'请试玩',html});
});

test('拒绝不完整网页、外链和缺少正文的回复，模型异常不泄露详情',async()=>{
  for (const content of ['没有网页', html.slice(0,-20), html.replace('<button>', '<img src="https://example.com/x"><button>')]) {
    assert.equal((await call('ai/generate',{idea},async()=>({content}))).status,422);
  }
  const result = await call('ai/generate',{idea},async()=>{throw Error('provider_details')});
  assert.equal(result.status,502);
  assert.doesNotMatch(await result.text(),/provider_details/);
});

test('保留两条进阶分支和可独立运行的下载文件',()=>{
  const make = id => ({id,html,title:id,summary:id,prompt:id});
  const first=appendVersion(newProject(),make('single'));
  const two=appendVersion(first,make('double'));
  const lab=appendVersion({...two,activeVersionId:'single'},make('lab'));
  assert.deepEqual(lab.versions.map(v=>v.parentId),[undefined,'single','single']);
  assert.equal(current(lab).id,'lab');
  assert.equal(current(two).id,'double');
  const page=buildStandaloneHtmlFile(html,first.id);
  assert.match(page,/sandbox="allow-scripts"/);
  assert.match(page,/let count=0/);
  assert.doesNotMatch(page,/allow-same-origin/);
});

test('宿主登录、班级隔离与展厅归属', async t=>{
  const root=await mkdtemp(join(tmpdir(),'studio-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const context=(studentId,group='a')=>({student:{studentId},dataScope:{mode:'class',dataRoot:join(root,group)}});
  t.mock.property(process, 'env', { RDFZ_APPLICATION_TOKEN: 'testing' });
  const card={id:'card',title:'实验',html};
  assert.equal((await call('health')).status,200);
  assert.equal((await call('ai/generate',{idea})).status,401);
  assert.equal((await call('gallery',card,undefined,context('one'))).status,200);
  assert.equal((await call('gallery',card,undefined,context('two'))).status,403);
  const list=async group=>(await (await call('gallery',undefined,undefined,context('two',group))).json()).cards;
  assert.equal((await list('a')).length,1);
  assert.equal((await list('b')).length,0);
});

test('旧环境没有 AbortSignal.any 时主动取消和超时仍可区分',async ()=>{
  const code=readFileSync(new URL('../src/shared/abort-scope.ts', import.meta.url),'utf8');
  const createAbortScope=runInNewContext(stripTypeScriptTypes(code).replace('export function','function')+';createAbortScope',
    { AbortSignal:{},AbortController,DOMException,setTimeout,clearTimeout });
  const c=new AbortController();
  const scope=createAbortScope([c.signal],1000);
  assert.equal(getEventListeners(c.signal, 'abort').length,1);
  c.abort('stop');
  assert.equal(getEventListeners(c.signal, 'abort').length,0);
  assert.equal(scope.signal.reason,'stop');
  scope.dispose();
  const other=createAbortScope([],5);
  await new Promise(resolve=>other.signal.addEventListener('abort',resolve,{once:true}));
  assert.equal(other.signal.reason.name,'TimeoutError');
  other.dispose();
});
