import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ChartNoAxesColumn, ChevronDown, Download, GalleryHorizontalEnd, History, Maximize2, MessageCircle, Minimize2, Monitor, Plus, RotateCcw, Send, Smartphone, Square, Undo2 } from 'lucide-react';
import { CardPreviewFrame } from './components/CardPreviewFrame';
import { GalleryView } from './components/GalleryView';
import { CardDataModal, PublishModal } from './components/PublishModal';
import { apiBase, fetchCardDb, request } from './lib/platform-adapter';
import { generate } from './lib/ai-service';
import { buildStandaloneHtmlFile } from './lib/card-sdk';
import { appendVersion, current, loadProjects, newProject } from './lib/projects';
import type { CardDatabaseState, CardProject, GalleryCard, Session } from './types';

const examples = ['让足球绕过人墙', '在月球上跳高', '设计一座会生长的花园'];
const reason = (error: unknown) => error instanceof Error ? error.message : '操作失败，请重试。';

function login() {
  window.frameElement?.dispatchEvent(new CustomEvent('rdfz:lesson-identity', { bubbles: true }));
}

export default function App() {
  const [session, setSession] = useState<Session>();
  const [failure, setFailure] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let controller: AbortController;
    let snapshot: string | undefined;
    function refresh() {
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      setFailure('');
      void request<Session>('session', undefined, signal).then(data => {
        if (!signal.aborted) setSession(data);
      }).catch(error => {
        if (!signal.aborted) setFailure(reason(error));
      });
    }
    function receive(e: MessageEvent) {
      if (e.origin !== location.origin || e.source !== parent || e.data?.type !== 'rdfz:lesson-identity-changed') return;
      const next = JSON.stringify(e.data.student ?? null);
      if (next === snapshot) return;
      setSession(undefined);
      snapshot = next;
      refresh();
    }
    window.addEventListener('message', receive);
    refresh();
    return () => { controller.abort(); window.removeEventListener('message', receive); };
  }, [retry]);
  if (failure) return <div className="center-state">{failure}<button className="action" onClick={() => setRetry(n => n + 1)}>重试</button></div>;
  if (!session) return <div className="center-state">正在打开工坊…</div>;
  if (session.hosted && !session.authenticated) return <main className="center-state">
    <Artwork /><h1>兴趣卡工坊</h1>
    <button className="action primary" onClick={login}>学生登录</button>
    <button className="action" onClick={() => setRetry(n => n + 1)}>我已登录，重新检查</button>
  </main>;
  const key = 'studio:' + JSON.stringify([apiBase(), session.school, session.classId, session.dataMode, session.role, session.kind, session.id]);
  return <Workspace key={key} storageKey={key} session={session} />;
}

function Workspace({ storageKey, session }: { storageKey: string; session: Session }) {
  const [saved] = useState(() => loadProjects(storageKey));
  const [projects, setProjects] = useState(saved.projects);
  const [saveFailed, setSaveFailed] = useState(saved.blocked);
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);
  const [phone, setPhone] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [mobilePreview, setMobilePreview] = useState(false);
  const [galleryPending, setGalleryPending] = useState(false);
  const [gallery, setGallery] = useState<GalleryCard[]>();
  const [modal, setModal] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState('');
  const [notice, setNotice] = useState('');
  const [stats, setStats] = useState<CardDatabaseState>();
  const generation = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const project = projects[0];
  const version = current(project);
  const number = (id?: string) => project.versions.findIndex(v => v.id === id) + 1;
  const dbId = project.publishedGalleryId || project.id;
  const name = session.name || '本地玩家';

  useEffect(() => {
    if (saved.blocked) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(projects));
      setSaveFailed(false);
    } catch { setSaveFailed(true); }
  }, [projects, storageKey, saved]);
  useEffect(() => () => generation.current?.abort(), []);
  useEffect(() => {
    history.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [version, gallery]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  function patch(fields: Partial<CardProject>) {
    setProjects(([first, ...rest]) => [{ ...first, ...fields }, ...rest]);
  }
  function stop() {
    generation.current?.abort();
    generation.current = null;
    setStage('');
  }
  function openProject(next: CardProject) {
    stop();
    setGallery(undefined);
    setError('');
    setExpanded(false);
    setMobilePreview(false);
    setProjects(items => [next, ...items.filter(p => p.id !== next.id && (p.versions.length || p.draft))]);
  }
  function select(id: string) {
    if (id === version?.id) { setMobilePreview(true); return; }
    stop();
    setError('');
    patch({ activeVersionId: id });
    setMobilePreview(true);
  }
  async function send() {
    const idea = project.draft.trim();
    if (generation.current || galleryPending || !idea) return;
    const controller = new AbortController();
    generation.current = controller;
    setError('');
    setExpanded(false);
    setStage(version ? 'AI 正在修改作品…' : 'AI 正在制作第一版…');
    try {
      const next = await generate(idea, version, controller.signal, () => setStage('正在检查新版能否启动…'));
      if (controller.signal.aborted) return;
      setProjects(([first, ...rest]) => [appendVersion(first, next), ...rest]);
      setMobilePreview(true);
    } catch (err) {
      if (!controller.signal.aborted) setError(reason(err));
    } finally {
      if (controller === generation.current) {
        generation.current = null;
        setStage('');
      }
    }
  }
  function download() {
    if (!version) return;
    const file = new Blob([buildStandaloneHtmlFile(version.html, dbId)], { type: 'text/html;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = version.title.replace(/[\\/:*?"<>|]/g, '_') + '-V' + number(version.id) + '.html';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function publish(fields: Pick<GalleryCard, 'title' | 'icon' | 'description'>) {
    if (publishing || !version) return;
    setPublishing(true);
    setPublishError('');
    try {
      const { card } = await request<{ card: GalleryCard }>('gallery', { ...fields, id: dbId, html: version.html });
      patch({ publishedGalleryId: card.id });
      setModal(false);
      setNotice('已发布到展厅');
    } catch (err) { setPublishError(reason(err)); }
    finally { setPublishing(false); }
  }
  async function openGallery() {
    setGalleryPending(true);
    try {
      const result = await request<{cards: GalleryCard[]}>('gallery');
      setGallery(result.cards);
    } catch (err) { setNotice(reason(err)); }
    finally { setGalleryPending(false); }
  }
  async function interact(id: string, action: 'like' | 'play') {
    const liked = gallery?.find(card => card.id === id)?.likedByMe;
    try {
      const result = await request<{cards: GalleryCard[]}>('gallery/' + encodeURIComponent(id) + '/' + action, { delta: liked ? -1 : 1 });
      const updated = result.cards.find(card => card.id === id);
      if (updated) setGallery(cards => cards?.map(card => card.id === id
        ? { ...updated, likedByMe: action === 'like' ? !liked : liked } : card));
    } catch (err) { setNotice(reason(err)); }
  }

  const compose = <div className="composer">
    <textarea ref={input} rows={version ? 3 : 4} maxLength={6000} readOnly={!!stage} value={project.draft}
      placeholder={version ? '哪里想改？比如，加一个练习模式…' : '我想做一个…'}
      aria-label={version ? '修改建议' : '创作想法'}
      onChange={e => { patch({ draft: e.target.value }); setError(''); }}
      onKeyDown={e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
          e.preventDefault(); void send();
        }
      }}/>
    <div className="composer-foot">
      <span role="status">{stage || (version ? '基于第 ' + number(version.id) + ' 版修改' : 'Enter 发送 · Shift + Enter 换行')}</span>
      {stage ? <button className="action" onClick={stop}><Square/>停止</button> :
        <button className="action primary" onClick={send} disabled={!project.draft.trim() || galleryPending}>
          {error ? '重试' : version ? '修改' : '开始创作'}<ArrowUp/>
        </button>}
    </div>
    {error && <p role="alert" className="problem">{error}</p>}
  </div>;

  return <div className="studio-shell">
    <header className="studio-head">
      <div className="brand"><span><GalleryHorizontalEnd/></span>兴趣卡工坊</div>
      {gallery ? <button className="action" onClick={() => setGallery(undefined)}>返回创作</button> : <>
        <label className="action picker">我的作品<ChevronDown/>
          <select value={project.id} aria-label="我的作品" onChange={e => openProject(projects.find(p => p.id === e.target.value)!)}>
            {projects.map(p => <option key={p.id} value={p.id}>{current(p)?.title || p.draft.slice(0,20) || '新作品'}</option>)}
          </select>
        </label>
        <button className="action" onClick={() => openProject(newProject())}><Plus/>新建</button>
        <button className="action" disabled={!!stage || galleryPending} onClick={openGallery}>{galleryPending ? '读取中…' : '展厅'}</button>
      </>}
      {session.hosted && session.role === 'student' && <button className="action account" onClick={login}>{name} · 切换</button>}
    </header>
    {saveFailed && <p className="problem" role="alert">本机存储不可用，改动未保存。请在离开前下载作品。</p>}
    {notice && <div className="notice" role="status">{notice}</div>}
    {gallery ? <GalleryView cards={gallery} playerName={name} onToggleLike={id => interact(id,'like')}
      onRecordPlay={id => interact(id,'play')} onRemixCard={card => openProject(newProject(card))}/> :
    !version ? <main className="start"><div className="start-inner">
      <Artwork/>
      <h1>你想做一张什么样的兴趣卡？</h1>
      <p>说出你的想法，AI 帮你做出可以玩的第一版。</p>
      {compose}
      <div className="ideas">{examples.map(text => <button key={text} disabled={!!stage}
        onClick={() => { patch({ draft: text }); input.current?.focus(); setError(''); }}>{text}</button>)}</div>
    </div></main> :
    <main className={'desk' + (expanded ? ' expanded' : '') + (mobilePreview ? ' show-preview' : '')}>
      <aside className="dialogue">
        <div className="bar"><History/><strong>创作记录</strong>
          {!saveFailed && <small>已保存到本机</small>}
          <button className="action mobile" onClick={() => setMobilePreview(true)}>试玩</button>
        </div>
        <div className="versions" ref={history}>
          {project.versions.map((v,i) => <section key={v.id}>
            <p className="bubble">{v.prompt}</p>
            <button className="version" aria-current={v === version} onClick={() => select(v.id)}>
              <b>第 {i+1} 版 {v.parentId && number(v.parentId) !== i && '· 从第 ' + number(v.parentId) + ' 版改出'}</b>
              <small>{v === version ? '当前版本' : '切回此版'}</small>
              <p>{v.summary}</p>
            </button>
          </section>)}
        </div>
        {compose}
      </aside>
      <section className="stage">
        <div className="bar tools">
          <button className="action mobile" onClick={() => setMobilePreview(false)}><MessageCircle/>{stage ? '生成中' : error ? '重试' : '修改'}</button>
          <strong title={version.title}>{version.title}</strong>
          <label className="action picker">第 {number(version.id)} 版<ChevronDown/>
            <select aria-label="选择版本" value={version.id} onChange={e => select(e.target.value)}>
              {project.versions.map((v,i) => <option key={v.id} value={v.id}>第 {i+1} 版 · {v.prompt.slice(0,30)}</option>)}
            </select>
          </label>
          {version.parentId && <button className="action" title="切回上一版" onClick={() => select(version.parentId!)}><Undo2/><span>上一版</span></button>}
          <button className="action" title="重新试玩" onClick={() => setNonce(n => n+1)}><RotateCcw/><span>重玩</span></button>
          <button className="action wide-only" title={phone ? '电脑预览' : '手机预览'} onClick={() => setPhone(!phone)}>{phone ? <Monitor/> : <Smartphone/>}</button>
          <button className="action wide-only" title={expanded ? '退出放大' : '放大试玩'} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2/> : <Maximize2/>}</button>
        </div>
        <div className="playground">
          <CardPreviewFrame key={version.id} html={version.html} cardId={dbId} deviceMode={phone ? 'phone' : 'desktop'} playerName={name} reloadNonce={nonce}/>
        </div>
        <div className="bar delivery">
          <button className="action" title="互动数据" onClick={() => fetchCardDb(dbId).then(setStats).catch(e => setNotice(reason(e)))}><ChartNoAxesColumn/>数据</button>
          <button className="action" disabled={!!stage} onClick={() => { setModal(true); setPublishError(''); }}><Send/>{project.publishedGalleryId ? '更新展厅' : '发布'}</button>
          <button className="action primary" onClick={download}><Download/>下载网页</button>
        </div>
      </section>
      {modal && <PublishModal open initialTitle={version.title} initialIcon="✨" initialDesc="" versionNumber={number(version.id)}
        busy={publishing} error={publishError} audience={session.dataMode === 'class' ? '本班同学' : '展厅访问者'}
        onClose={() => { if (!publishing) setModal(false); }} onConfirm={publish}/>}
      {stats && <CardDataModal open cardTitle={version.title} dbState={stats} onClose={() => setStats(undefined)}/>}
    </main>}
  </div>;
}

function Artwork() {
  return <svg className="art" viewBox="0 0 216 130" fill="none" aria-hidden="true">
    <g transform="rotate(-19 77 78)"><rect x="38" y="31" width="73" height="89" rx="12" fill="#ff9366" stroke="#fff" strokeWidth="4"/>
      <circle cx="72" cy="69" r="18" stroke="#863a33" strokeWidth="3"/><path d="M55 67h34M72 51q-18 18 0 36M72 51q18 18 0 36" stroke="#863a33" strokeWidth="2"/></g>
    <g transform="rotate(17 150 74)"><rect x="111" y="25" width="73" height="93" rx="12" fill="#c1ee97" stroke="#fff" strokeWidth="4"/>
      <path d="M146 90q29-5 23-38-29 4-23 38Z" fill="#21806a"/><path d="M139 98l22-35" stroke="#124f47" strokeWidth="3"/></g>
    <g transform="rotate(-4 108 62)"><rect x="67" y="9" width="81" height="105" rx="13" fill="#4657e9" stroke="#fff" strokeWidth="4"/>
      <circle cx="108" cy="60" r="24" fill="#fff"/><path d="m102 49 17 11-17 11z" fill="#4657e9"/></g>
    <path d="M26 23v18M17 32h18m150-23v14m-7-7h14" stroke="#4657e9" strokeWidth="4" strokeLinecap="round"/>
  </svg>;
}
