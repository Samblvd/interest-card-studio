import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  Award,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  Cloud,
  CloudOff,
  Download,
  GalleryHorizontalEnd,
  GitBranch,
  History,
  Maximize2,
  MessageCircle,
  MessageSquare,
  Minimize2,
  Monitor,
  Plus,
  RotateCcw,
  Send,
  Shuffle,
  Smartphone,
  Sparkles,
  Square,
  Star,
  Swords,
  Trophy,
  Undo2,
  Vote,
  Wrench,
} from 'lucide-react';
import { CardPreviewFrame } from './components/CardPreviewFrame';
import { EvolutionStrip } from './components/EvolutionStrip';

const TeacherDashboard = lazy(() =>
  import('./components/TeacherDashboard').then((m) => ({ default: m.TeacherDashboard })),
);
const GalleryView = lazy(() => import('./components/GalleryView').then((m) => ({ default: m.GalleryView })));
const BadgeModal = lazy(() => import('./components/BadgeModal').then((m) => ({ default: m.BadgeModal })));
const PublishModal = lazy(() => import('./components/PublishModal').then((m) => ({ default: m.PublishModal })));
const CardDataModal = lazy(() => import('./components/PublishModal').then((m) => ({ default: m.CardDataModal })));
import {
  apiBase,
  applyTeacherBadge,
  fetchCardDb,
  fetchPulse,
  fetchWorkspace,
  fetchWorkspaceVersion,
  reportBadgeCount,
  reportWorkspaceError,
  request,
  requestAiCritique,
  saveWorkspace,
  toggleResolveFeedback,
} from './lib/platform-adapter';
import {
  BADGE_CATALOG,
  evaluateBadges,
  loadBadgeFlags,
  saveBadgeFlags,
  type BadgeActionFlags,
  type BadgeDef,
} from './lib/badges';
import { generate, GenerationError, TrialFailedError } from './lib/ai-service';
import { buildStandaloneHtmlFile } from './lib/card-sdk';
import {
  appendVersion,
  compactProjects,
  HISTORY_LIMIT,
  current,
  isValidProjectList,
  loadProjects,
  newProject,
  retainRecent,
  versionCount,
  versionIds,
  toggleStarVersion,
} from './lib/projects';
import type {
  BadgeRequestItem,
  CardDatabaseState,
  CardProject,
  ClassEventItem,
  CritiqueItem,
  GalleryCard,
  GalleryFeedbackItem,
  PulseCardStats,
  Session,
  StreamProgress,
} from './types';

const IDEA_POOL = [
  { label: '⚽ 足球绕过人墙', prompt: '做一个任意球弧线实验：拖动调整踢球力度和旋转，让足球绕过人墙飞进球门，进球有欢呼和慢动作轨迹' },
  { label: '🌕 月球跳高实验室', prompt: '做一个不同星球的跳高模拟：切换地球、月球、火星、木星，按住蓄力起跳，对比跳起高度、滞空时间和重力单位' },
  { label: '🐱 火锅冲浪橘猫', prompt: '做一个脑洞躲避小游戏：一只戴墨镜的橘猫踩着木勺在沸腾火锅里冲浪，躲开飞来的辣椒和丸子、吃掉肥牛卷加速' },
  { label: '🪐 行星引力弹弓', prompt: '做一个太阳系引力弹弓模拟器：拖动发射探测飞船，调整初速度和角度，利用行星引力甩尾加速飞向目标星门' },
  { label: '🎨 流体光影画板', prompt: '做一个发光粒子流体画板：鼠标拖动带出绚丽流光涡旋，可切换引力吸聚、对称万花筒和霓虹配色，还能一键保存作品图片' },
  { label: '⚡ 霓虹物理弹球台', prompt: '做一个霓虹科幻风单人物理弹球台：按住蓄力发射弹球，撞击发光挡板、加速轨道和连击倍率靶，打爆核心触发多球狂欢' },
  { label: '🤖 嘴硬电子宠物', prompt: '养一只会跟你斗嘴的赛博电子宠物：有丰富动态表情，可以喂食、摸头、出脑筋急转弯或惹它生气，还会触发隐藏进化彩蛋' },
  { label: '🦠 校园谣言模拟器', prompt: '做一个校园传闻/病毒传播模拟沙盘：一群小圆点在教室和操场走动，滑动调节传播率、辟谣速度和戴口罩比例，实时看曲线变化' },
  { label: '🌿 会生长的分形花园', prompt: '设计一座会生长的数学花园：点击地面播下种子，调节分叉角度、风力和生长速度，看每棵树长出独一无二的形态' },
  { label: '🧋 爆单奶茶店', prompt: '做一个手忙脚乱的奶茶店经营小游戏：看顾客头顶气泡快速配茶底、加珍珠冰块和封口，连击出餐有小费暴击' },
  { label: '🧱 像素沙盒世界', prompt: '做一个 2D 像素元素物理沙盒：选沙子、水、火、木头、炸药在画布上涂抹，看元素之间真实的下落、流动、燃烧和爆炸反应' },
  { label: '🚀 弹幕躲避飞船', prompt: '做一个星际弹幕躲避小游戏：手指/鼠标拖动飞船在绚丽几何弹幕中穿梭，擦弹集满能量可按空格或点击放全屏清弹大招' },
  { label: '🐙 奇怪生物捏脸机', prompt: '做一个奇异深海生物捏脸工坊：自由组合眼睛、触手、发光花纹和配饰，点击“随机变异”生成离谱又可爱的生物并可保存图片' },
  { label: '⚡ 多米诺连锁机关', prompt: '做一个物理连锁机关沙盘：在画布上摆放骨牌、弹簧、斜坡和保龄球，点击推倒第一块，测试能不能一路触发终点礼花' },
  { label: '🐟 赛博生态鱼缸', prompt: '做一个会自己演化的发光生态鱼缸：点击投食、调节水温与光照，小鱼会群游追食、大鱼会捕食，还能自定义放新鱼种' },
  { label: '🔦 激光反射迷宫', prompt: '做一个光学反射解谜工坊：拖动旋转平面镜、棱镜和分光器，把彩色激光绕过障碍精准射中所有水晶靶心，还带自定义关卡' },
  { label: '🕳️ 黑洞吞噬宇宙', prompt: '做一个黑洞成长吞噬小游戏：拖动小黑洞先吞小行星和卫星变大，质量够大后再吞行星和恒星，小心躲开更大的黑洞' },
  { label: '🏰 极简塔防沙盘', prompt: '做一个霓虹几何塔防小游戏：在路径旁放置激光塔、减速冰塔和范围炮塔，抵御一波波加速来袭的几何军团并升级炮塔' },
];

function stageCapsules(versionCount: number): { label: string; template: string }[] {
  if (versionCount <= 1) {
    return [
      { label: '✨ 加粒子和动效', template: '强化纯视觉爽感和反馈：在操作、碰撞或得分时加上粒子特效、漂浮数值、轨迹拖尾和轻微震屏' },
      { label: '🎯 调顺手感', template: '优化一下操作手感：现在感觉【写哪里别扭/太难/太快】，希望能改成【想要的体验】' },
      { label: '🎉 加一个惊喜彩蛋', template: '给作品加一个意想不到的趣味彩蛋或隐藏机制，比如【写一个你觉得好玩的点子】' },
    ];
  }
  if (versionCount <= 3) {
    return [
      { label: '💥 加道具/连击/新机制', template: '增加一个让玩法更上头的新机制或道具（比如【加速/大招/连击倍率/随机事件】），并配清楚的图标提示' },
      { label: '🧪 参数实验室', template: '加一个参数实验室面板，可以用滑块调节【写1-2个参数，如重力/速度/数量】，标明单位并能一键重置' },
      { label: '🧱 关卡编辑器', template: '加一个自定义关卡/场景编辑器，让我能自己摆放元素并立刻试玩和重置' },
      { label: '🏆 全班排行榜', template: '在结算时接入全班排行榜，记录最高分并展示前 10 名' },
    ];
  }
  if (versionCount <= 5) {
    return [
      { label: '🎨 美术氛围大升级', template: '保持现有玩法不变，把整体美术风格升级成【如像素霓虹/手绘插画/深空科幻/复古游戏机】，让细节和动画更精致' },
      { label: '🔬 背后原理卡', template: '加一个可展开的「背后的原理」小卡片，用初二能看懂的话解释这里的科学规律或机制' },
      { label: '🛡️ 极端边界测试', template: '检查一下当参数调到最大/最小、疯狂连点或切屏回来时有没有穿模、卡死或数值异常，并修好它' },
      { label: '⚡ 精简整理代码', template: '先帮我精简整理一下代码结构，保持全部已有玩法不变，并优化【你想改的细节】' },
    ];
  }
  return [
    { label: '🎭 加新玩法模式', template: '在保留现有玩法的基础上，新增一个可切换的新模式（比如【无尽生存 / 60秒限时冲刺 / Boss 挑战阶段】），带来全新节奏' },
    { label: '📖 加图鉴/彩蛋收集', template: '加一个「图鉴/隐藏彩蛋」收集面板，玩家触发特定条件或操作时点亮条目并给出视觉庆祝提示' },
    { label: '⚖️ 规则魔改/狂暴事件', template: '加入随机事件或狂暴阶段机制（比如每隔几回合触发【双倍倍率/重力突变/场地变化】），让每一局都有意外惊喜' },
    { label: '📊 加战绩复盘评价', template: '在单局结束时加一张酷炫的战绩复盘卡，统计关键表现、给出专属段位称号和下一局改进建议' },
    { label: '⚡ 精简整理代码', template: '先帮我精简整理一下代码结构，保持全部已有玩法不变，并优化【你想改的细节】' },
  ];
}

const reason = (error: unknown) => (error instanceof Error ? error.message : '操作失败，请重试。');

function login() {
  window.parent.postMessage({ type: 'rdfz:lesson-identity' }, '*');
}

function AnonymousDraft() {
  const storageKey = 'interest-card-studio:anonymous-draft';
  const [draft, setDraft] = useState(() => {
    try {
      return localStorage.getItem(storageKey) || '';
    } catch {
      return '';
    }
  });
  const [saveFailed, setSaveFailed] = useState(false);
  function change(value: string) {
    setDraft(value);
    try {
      localStorage.setItem(storageKey, value);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }
  return (
    <>
      <p className="text-sm text-slate-500">
        匿名草稿仅保存在本机；登录后的服务端记录分开保存，不会自动认领或上传匿名草稿。
      </p>
      <textarea
        aria-label="匿名本地草稿"
        maxLength={6000}
        rows={4}
        value={draft}
        onChange={(event) => change(event.target.value)}
        placeholder="可以先在这里记下创作想法，登录后再开始创作。"
        className="w-full max-w-lg rounded-xl border border-slate-200 p-3 text-sm"
      />
      {saveFailed && <p role="alert">本机存储不可用，请自行复制保留草稿。</p>}
    </>
  );
}

export default function App() {
  const [session, setSession] = useState<Session>();
  const [failure, setFailure] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let controller: AbortController;
    function refresh() {
      controller?.abort();
      controller = new AbortController();
      const signal = controller.signal;
      setFailure('');
      void request<Session>('session', undefined, signal)
        .then((data) => {
          if (!signal.aborted) setSession(data);
        })
        .catch((error) => {
          if (!signal.aborted) setFailure(reason(error));
        });
    }
    function receive(event: MessageEvent) {
      // Parent may have another origin. Its notification only triggers a fresh server request.
      if (event.source !== window.parent || event.data?.type !== 'rdfz:lesson-identity-changed') return;
      setSession(undefined);
      refresh();
    }
    window.addEventListener('message', receive);
    refresh();
    return () => {
      controller.abort();
      window.removeEventListener('message', receive);
    };
  }, [retry]);

  if (failure) {
    return (
      <div className="center-state">
        {failure}
        <button className="action" onClick={() => setRetry((n) => n + 1)}>
          重试
        </button>
      </div>
    );
  }
  if (!session) return <div className="center-state">正在打开工坊…</div>;
  if (session.hosted && !session.authenticated) {
    return (
      <main className="center-state">
        <Artwork />
        <h1>兴趣卡工坊</h1>
        <p className="text-sm text-slate-500">请使用平台身份登录，作品与迭代历史会自动云端保存。</p>
        <AnonymousDraft />
        <button className="action primary" onClick={login}>
          学生登录
        </button>
        <button className="action" onClick={() => setRetry((n) => n + 1)}>
          我已登录，重新检查
        </button>
      </main>
    );
  }

  // 教师从平台「查看作答/结果」入口（/lesson/<id>/results）进入时展示巡场看板
  if (session.role === 'teacher') {
    return (
      <Suspense fallback={<div className="center-state">正在打开教师巡场看板…</div>}>
        <TeacherDashboard session={session} />
      </Suspense>
    );
  }

  const key =
    'studio:' + JSON.stringify([apiBase(), session.school, session.classId, session.dataMode, session.role, session.kind, session.id]);
  return <Workspace key={key} storageKey={key} session={session} />;
}

function Workspace({ storageKey, session }: { storageKey: string; session: Session }) {
  const [saved] = useState(() => loadProjects(storageKey));
  const [projects, setProjects] = useState(saved.projects);
  const [saveFailed, setSaveFailed] = useState(saved.blocked);
  const [syncState, setSyncState] = useState<'loading' | 'saved' | 'saving' | 'offline'>('loading');
  const [feedbackByCard, setFeedbackByCard] = useState<Record<string, GalleryFeedbackItem[]>>({});
  const [showFeedbackPanel, setShowFeedbackPanel] = useState(false);

  const [stage, setStage] = useState('');
  const [streamProgress, setStreamProgress] = useState<StreamProgress | null>(null);
  const [error, setError] = useState('');
  const [errorReason, setErrorReason] = useState('');
  const [trialFixContext, setTrialFixContext] = useState<{ detail: string; failedHtml: string; idea: string } | null>(null);
  const [runtimeError, setRuntimeError] = useState('');
  const [loadingVersionId, setLoadingVersionId] = useState('');

  const [nonce, setNonce] = useState(0);
  const [ideaPage, setIdeaPage] = useState(0);
  const [phone, setPhone] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [mobilePreview, setMobilePreview] = useState(false);
  const [galleryPending, setGalleryPending] = useState(false);
  const [gallery, setGallery] = useState<GalleryCard[]>();
  const [pendingGalleryCardId, setPendingGalleryCardId] = useState('');
  const [awardsStatus, setAwardsStatus] = useState<'closed' | 'open' | 'revealed'>('closed');
  const [dismissedAwardsBanner, setDismissedAwardsBanner] = useState('');
  const [recordAlert, setRecordAlert] = useState<ClassEventItem | null>(null);
  const [modal, setModal] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState('');
  const [notice, setNotice] = useState('');
  const [stats, setStats] = useState<CardDatabaseState>();

  // Badges, AI critique & 30s peer pulse state
  const [badgeFlags, setBadgeFlags] = useState<BadgeActionFlags>(() => loadBadgeFlags(storageKey));
  const [badgesOpen, setBadgesOpen] = useState(false);
  const [badgeToast, setBadgeToast] = useState<BadgeDef | null>(null);
  const [awardedBadges, setAwardedBadges] = useState<string[]>([]);
  const [badgeRequests, setBadgeRequests] = useState<BadgeRequestItem[]>([]);
  const [critiqueItems, setCritiqueItems] = useState<CritiqueItem[]>([]);
  const [critiqueLoading, setCritiqueLoading] = useState(false);
  const [critiqueError, setCritiqueError] = useState('');
  const usedCritiquePendingRef = useRef(false);
  const [galleryCount, setGalleryCount] = useState(0);
  const [myCards, setMyCards] = useState<PulseCardStats[]>([]);
  const [mySocialStats, setMySocialStats] = useState({
    feedbackGivenCount: 0,
    feedbackAdoptedCount: 0,
    peersPlayedCount: 0,
    peersLikedCount: 0,
  });
  const [peerAlert, setPeerAlert] = useState<{ cardId: string; cardTitle: string; authorName: string; content: string } | null>(null);
  const pulseBaselineRef = useRef<{
    initialized: boolean;
    feedbackIds: Set<string>;
    eventIds: Set<string>;
    cardStats: Map<string, { likes: number; plays: number }>;
  }>({ initialized: false, feedbackIds: new Set(), eventIds: new Set(), cardStats: new Map() });
  const badgeInitRef = useRef(false);
  const celebratedBadgesRef = useRef<Set<string>>(new Set(badgeFlags.unlocked));
  const reportedBadgeCountRef = useRef(-1);

  const generation = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const projectsRef = useRef(projects);
  const sync = useRef({
    base: saved.pendingBase ?? 0,
    confirmed: new Set<string>(),
    pending: saved.pendingBase !== undefined,
    ready: false,
    writing: false,
    signal: undefined as AbortSignal | undefined,
  });
  const [syncError, setSyncError] = useState('');
  const [conflict, setConflict] = useState(false);

  const project = projects[0];
  const version = current(project);
  const number = (id?: string) => project.versions.find((v) => v.id === id)?.versionNumber ?? 0;
  const dbId = project.publishedGalleryId || project.id;
  const name = session.name || '本地玩家';
  const isOlderVersion = Boolean(version && project.versions.length > 1 && version.id !== project.versions.at(-1)?.id);

  const projectFeedback = useMemo(() => {
    if (!project.publishedGalleryId) return [];
    return feedbackByCard[project.publishedGalleryId] || [];
  }, [feedbackByCard, project.publishedGalleryId]);
  const unresolvedFeedbackCount = projectFeedback.filter((f) => !f.resolved).length;

  const unlockedBadges = useMemo(
    () =>
      evaluateBadges({
        projects,
        flags: badgeFlags,
        myCards,
        feedbackByCard,
        feedbackGivenCount: mySocialStats.feedbackGivenCount,
        feedbackAdoptedCount: mySocialStats.feedbackAdoptedCount,
        peersPlayedCount: mySocialStats.peersPlayedCount,
        peersLikedCount: mySocialStats.peersLikedCount,
        awardedBadges,
      }),
    [projects, badgeFlags, myCards, feedbackByCard, mySocialStats, awardedBadges],
  );

  function markBadgeFlag(patchFlags: Partial<BadgeActionFlags>) {
    setBadgeFlags((prev) => {
      const next = { ...prev, ...patchFlags };
      saveBadgeFlags(storageKey, next);
      return next;
    });
  }

  // Persist unlocked badges, celebrate newly unlocked ones (including teacher-awarded honors), and sync count to teacher dashboard
  useEffect(() => {
    const autoUnlocked = [...unlockedBadges].filter((id) => !BADGE_CATALOG.find((b) => b.id === id)?.teacherOnly);
    const prevAutoSet = new Set(badgeFlags.unlocked);
    const autoChanged = autoUnlocked.some((id) => !prevAutoSet.has(id));

    if (!badgeInitRef.current && syncState !== 'loading') {
      for (const id of unlockedBadges) celebratedBadgesRef.current.add(id);
      badgeInitRef.current = true;
    } else if (badgeInitRef.current) {
      const newlyCelebrated = BADGE_CATALOG.filter((b) => unlockedBadges.has(b.id) && !celebratedBadgesRef.current.has(b.id));
      if (newlyCelebrated.length > 0) {
        for (const b of newlyCelebrated) celebratedBadgesRef.current.add(b.id);
        setBadgeToast(newlyCelebrated[0]);
      }
    }

    if (autoChanged) {
      const nextFlags: BadgeActionFlags = { ...badgeFlags, unlocked: autoUnlocked };
      setBadgeFlags(nextFlags);
      saveBadgeFlags(storageKey, nextFlags);
    }

    if (unlockedBadges.size !== reportedBadgeCountRef.current && syncState !== 'loading') {
      reportedBadgeCountRef.current = unlockedBadges.size;
      void reportBadgeCount(unlockedBadges.size);
    }
  }, [unlockedBadges, badgeFlags, storageKey, syncState]);

  useEffect(() => {
    if (!badgeToast) return;
    const timer = setTimeout(() => setBadgeToast(null), 5000);
    return () => clearTimeout(timer);
  }, [badgeToast]);

  useEffect(() => {
    if (!peerAlert) return;
    const timer = setTimeout(() => setPeerAlert(null), 9000);
    return () => clearTimeout(timer);
  }, [peerAlert]);

  useEffect(() => {
    if (!recordAlert) return;
    const timer = setTimeout(() => setRecordAlert(null), 10000);
    return () => clearTimeout(timer);
  }, [recordAlert]);

  // 30 秒静默轻量轮询（< 2 KB）：实时推送同学催更建议与展厅试玩动态
  useEffect(() => {
    let active = true;
    async function pollPulse() {
      if (!active || document.visibilityState === 'hidden' || generation.current) return;
      try {
        const res = await fetchPulse();
        if (!active) return;
        setGalleryCount(res.galleryCount);
        setMyCards(res.myCards);
        setMySocialStats(res.myStats);
        if (Array.isArray(res.awardedBadges)) setAwardedBadges(res.awardedBadges);
        if (Array.isArray(res.badgeRequests)) setBadgeRequests(res.badgeRequests);
        if (res.awardsStatus) setAwardsStatus(res.awardsStatus);
        if (Object.keys(res.feedbackByCard).length > 0) {
          setFeedbackByCard((prev) => ({ ...prev, ...res.feedbackByCard }));
        }

        const base = pulseBaselineRef.current;
        const currentFbIds = new Set<string>();
        const currentEventIds = new Set<string>();
        let newestFb: { cardId: string; cardTitle: string; authorName: string; content: string } | null = null;
        let newestRecord: ClassEventItem | null = null;
        const titleMap = new Map(res.myCards.map((c) => [c.id, c.title]));

        for (const [cardId, list] of Object.entries(res.feedbackByCard)) {
          for (const item of list) {
            currentFbIds.add(item.id);
            if (base.initialized && !base.feedbackIds.has(item.id) && item.authorId !== session.id) {
              newestFb = {
                cardId,
                cardTitle: titleMap.get(cardId) || '你的作品',
                authorName: item.authorName,
                content: item.content,
              };
            }
          }
        }

        for (const ev of res.classEvents || []) {
          currentEventIds.add(ev.id);
          if (
            base.initialized &&
            !base.eventIds.has(ev.id) &&
            ev.type === 'record_broken' &&
            !newestRecord &&
            ev.playerId !== session.id
          ) {
            newestRecord = ev;
          }
        }

        if (base.initialized) {
          if (newestRecord) setRecordAlert(newestRecord);
          if (newestFb) {
            setPeerAlert(newestFb);
          } else {
            for (const c of res.myCards) {
              const old = base.cardStats.get(c.id);
              if (old && (c.likes > old.likes || c.plays >= old.plays + 2)) {
                setNotice(`🎉 你的《${c.title}》刚收获了同学试玩（${c.plays} 次试玩 · ${c.likes} 赞）！`);
                break;
              }
            }
          }
        }

        base.initialized = true;
        base.feedbackIds = currentFbIds;
        base.eventIds = currentEventIds;
        base.cardStats = new Map(res.myCards.map((c) => [c.id, { likes: c.likes, plays: c.plays }]));
      } catch {}
    }

    const initialTimer = setTimeout(() => void pollPulse(), 1800);
    const interval = setInterval(() => void pollPulse(), 30_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void pollPulse();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      clearTimeout(initialTimer);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [session.id]);

  function cacheProjects() {
    if (saved.blocked) return;
    const state = sync.current;
    try {
      const [first, ...rest] = compactProjects(projectsRef.current, state.confirmed, true);
      const pendingBase = state.pending || state.writing ? state.base : undefined;
      localStorage.setItem(storageKey, JSON.stringify([{ ...first, pendingBase }, ...rest]));
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }

  // One write at a time. Changes made during a save share the next snapshot.
  async function flushWorkspace() {
    const state = sync.current;
    if (!state.ready || state.writing || state.signal?.aborted) return;
    state.writing = true;
    setSyncState('saving');
    try {
      while (state.pending) {
        state.pending = false;
        const snapshot = projectsRef.current;
        const result = await saveWorkspace(compactProjects(snapshot, state.confirmed), state.base, state.signal);
        if (state.signal?.aborted) return;
        if (!result.ok || !result.updatedAt) throw Error('云端未确认保存，请重试。');
        state.base = result.updatedAt;
        state.confirmed = versionIds(snapshot);
      }
      setSyncState('saved');
    } catch (err) {
      state.pending = true;
      if (!state.signal?.aborted) {
        setConflict(err instanceof Error && 'status' in err && err.status === 409);
        setSyncError(reason(err));
        setSyncState('offline');
      }
    } finally {
      state.writing = false;
      if (!state.signal?.aborted) cacheProjects();
    }
  }

  function updateProjects(next: CardProject[], save = false) {
    projectsRef.current = next;
    setProjects(next);
    if (save) {
      sync.current.pending = true;
      cacheProjects();
      void flushWorkspace();
    }
  }

  async function restoreWorkspace(signal?: AbortSignal, useRemote = false) {
    const state = sync.current;
    const initial = projectsRef.current;
    state.ready = false;
    setSyncState('loading');
    try {
      const res = await fetchWorkspace(signal);
      if (signal?.aborted) return;
      if (!isValidProjectList(res.projects)) throw Error('暂时无法读取云端作品。');
      setFeedbackByCard(res.feedbackByCard || {});
      state.confirmed = versionIds(res.projects);
      const local = projectsRef.current;
      const remote = res.projects;
      const sameSelection = remote.length === local.length && remote.every((p, i) =>
        p.id === local[i].id && p.activeVersionId === local[i].activeVersionId &&
        p.publishedGalleryId === local[i].publishedGalleryId &&
        p.versions.length === local[i].versions.length &&
        p.versions.every((v, j) => v.id === local[i].versions[j].id && !!v.starred === !!local[i].versions[j].starred),
      );
      if (sameSelection || (useRemote && local === initial && remote.length)) state.pending = false;
      state.ready = true;
      if (state.pending || (!remote.length && local.some((p) => p.versions.length))) {
        state.pending = true;
        const changed = state.base !== (res.updatedAt || 0);
        if (!changed) {
          setConflict(false);
          setSyncError('');
          void flushWorkspace();
          return;
        }
        setConflict(true);
        setSyncError('云端和本机都有修改。请先下载本机作品备份。');
        setSyncState('offline');
        return;
      }
      setConflict(false);
      state.base = res.updatedAt || 0;
      if (remote.length) {
        const drafts = new Map(local.map((p) => [p.id, p.draft]));
        const restored = remote.map((p) => ({ ...p, draft: drafts.get(p.id) ?? p.draft }));
        if (local[0].draft && !local[0].versions.length && !remote.some((p) => p.id === local[0].id)) {
          if (restored.length < 30) restored.unshift(local[0]);
          else restored[0].draft = local[0].draft;
        }
        updateProjects(restored);
      }
      setSyncState('saved');
    } catch (err) {
      if (signal?.aborted) return;
      setSyncError(reason(err));
      setSyncState('offline');
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    sync.current.signal = controller.signal;
    void restoreWorkspace(controller.signal);
    return () => controller.abort();
  }, []);

  // Typing stays local. A completed version is cached immediately before its cloud request.
  useEffect(() => {
    const timer = setTimeout(cacheProjects, 350);
    return () => clearTimeout(timer);
  }, [projects]);

  // 只在选中未缓存的版本时读取网页。
  useEffect(() => {
    if (!version || version.html) {
      setLoadingVersionId('');
      return;
    }
    const targetId = version.id;
    const controller = new AbortController();
    setLoadingVersionId(targetId);
    void fetchWorkspaceVersion(targetId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        updateProjects(
          projectsRef.current.map((p) => ({
            ...p,
            versions: p.versions.map((v) => (v.id === targetId ? { ...v, html: res.html } : v)),
          })),
        );
      })
      .catch((err) => {
        if (!controller.signal.aborted) setNotice(reason(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingVersionId('');
      });
    return () => controller.abort();
  }, [version?.id, version?.html, nonce]);

  useEffect(() => () => generation.current?.abort(), []);
  useEffect(() => {
    history.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [version, gallery]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    setRuntimeError('');
    setCritiqueItems([]);
    setCritiqueError('');
  }, [version?.id, nonce]);

  function patch(fields: Partial<CardProject>, syncCloud = false) {
    const [first, ...rest] = projectsRef.current;
    const changed = { ...first, ...fields };
    updateProjects([fields.activeVersionId ? retainRecent(changed) : changed, ...rest], syncCloud);
  }
  function stop() {
    generation.current?.abort();
    generation.current = null;
    setStage('');
    setStreamProgress(null);
  }
  function openProject(next: CardProject) {
    stop();
    setGallery(undefined);
    setError('');
    setErrorReason('');
    setTrialFixContext(null);
    setRuntimeError('');
    setExpanded(false);
    setMobilePreview(false);
    setShowFeedbackPanel(false);
    const rest = projectsRef.current.filter((p) => p.id !== next.id && (p.versions.length || p.draft));
    if (rest.length >= 30) {
      setNotice('最多保留 30 件作品，请继续修改已有作品。');
      return;
    }
    updateProjects([next, ...rest], true);
  }
  function select(id: string) {
    if (id === version?.id) {
      setMobilePreview(true);
      return;
    }
    stop();
    setError('');
    setErrorReason('');
    setTrialFixContext(null);
    setRuntimeError('');
    patch({ activeVersionId: id }, true);
    setMobilePreview(true);
  }

  function fillPrompt(text: string) {
    patch({ draft: text });
    setError('');
    setErrorReason('');
    setTrialFixContext(null);
    requestAnimationFrame(() => {
      const el = input.current;
      if (el) {
        el.focus();
        el.setSelectionRange(text.length, text.length);
      }
    });
  }

  async function runGeneration(options?: {
    overrideIdea?: string;
    overrideBase?: { id: string; html: string };
    errorContext?: string;
    forceFullHtml?: boolean;
  }) {
    const idea = (options?.overrideIdea ?? project.draft).trim();
    if (!idea) {
      setNotice('请先在输入框写下你想修改的内容。');
      return;
    }
    if (generation.current || galleryPending) return;
    if (syncState === 'loading') {
      setNotice('正在读取云端作品，请稍等 1 秒再点。');
      return;
    }
    const controller = new AbortController();
    generation.current = controller;
    setError('');
    setErrorReason('');
    setTrialFixContext(null);
    setRuntimeError('');
    setExpanded(false);
    setStreamProgress({ stage: 'thinking', chars: 0, summaryPreview: '' });
    setStage(version ? 'AI 正在思考修改方案…' : 'AI 正在构思第一版…');

    const baseVersion = options?.overrideBase
      ? { id: options.overrideBase.id, html: options.overrideBase.html, title: '', summary: '', prompt: '' }
      : version;
    if (baseVersion && !baseVersion.html) {
      setError('当前版本正在从云端加载，请稍等 1 秒再点迭代。');
      generation.current = null;
      setStage('');
      setStreamProgress(null);
      return;
    }

    try {
      const next = await generate(
        idea,
        baseVersion,
        controller.signal,
        (prog) => {
          setStreamProgress(prog);
          if (prog.stage === 'writing_summary') {
            setStage('AI 正在说明改动…');
          } else if (prog.stage === 'writing_code') {
            const kb = (prog.chars / 1024).toFixed(1);
            setStage(`AI 正在编写互动网页…（已生成 ${kb} KB）`);
          } else if (prog.stage === 'validating') {
            setStage('正在校验代码完整性…');
          }
        },
        () => setStage('正在沙箱试运行检查…'),
        options?.errorContext,
        options?.forceFullHtml,
      );
      if (controller.signal.aborted) return;
      const curProj = projectsRef.current[0];
      const wasBranched = Boolean(
        curProj.activeVersionId &&
          curProj.versions.length > 1 &&
          curProj.activeVersionId !== curProj.versions.at(-1)?.id,
      );
      const isRemixProj = curProj.versions.some((v) => v.prompt.startsWith('从展厅复制「'));
      const nextProjects = [appendVersion(curProj, next), ...projectsRef.current.slice(1)];
      updateProjects(nextProjects, true);
      const isBugFixAction = Boolean(options?.errorContext) || /修复|修好|bug|报错|穿模|穿墙|卡死|边界/i.test(idea);
      const didUseCritique = usedCritiquePendingRef.current;
      usedCritiquePendingRef.current = false;
      if (wasBranched || isRemixProj || isBugFixAction || badgeFlags.adoptedFeedback || didUseCritique) {
        markBadgeFlag({
          ...(wasBranched ? { branched: true } : {}),
          ...(isRemixProj ? { remixedAndIterated: true } : {}),
          ...(isBugFixAction ? { bugFixed: true, bugFixCount: (badgeFlags.bugFixCount || 0) + 1 } : {}),
          ...(badgeFlags.adoptedFeedback ? { updatedAfterAdopt: true } : {}),
          ...(didUseCritique ? { usedCritique: true } : {}),
        });
      }
      setCritiqueItems([]);
      setCritiqueError('');
      setMobilePreview(true);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err instanceof TrialFailedError) {
        setError(err.message);
        setErrorReason('trial');
        setTrialFixContext({ detail: err.detail, failedHtml: err.failedHtml, idea });
        void reportWorkspaceError('试运行报错：' + err.detail, idea);
      } else {
        const msg = reason(err);
        setError(msg);
        setErrorReason(err instanceof GenerationError && err.reason ? err.reason : '');
      }
    } finally {
      if (controller === generation.current) {
        generation.current = null;
        setStage('');
        setStreamProgress(null);
      }
    }
  }

  function autoFixTrialError() {
    if (!trialFixContext) return;
    const detail =
      trialFixContext.detail === 'Script error.'
        ? '脚本启动时存在语法或运行时错误（请仔细检查所有变量声明、括号闭合与事件绑定，确保零报错启动）'
        : trialFixContext.detail;
    void runGeneration({
      overrideIdea: `修复刚生成版本的启动错误，并完成原来的需求：${trialFixContext.idea}`,
      overrideBase: { id: version?.id || 'failed_trial', html: trialFixContext.failedHtml },
      errorContext: detail,
      forceFullHtml: true,
    });
  }

  function autoFixRuntimeError() {
    if (!runtimeError || !version) return;
    void runGeneration({
      overrideIdea: '彻底修复刚才试玩时触发的脚本报错，顺便精简整理代码结构，保留全部现有画面和玩法。',
      errorContext: runtimeError,
      forceFullHtml: true,
    });
  }

  function download() {
    if (!version?.html) return;
    const file = new Blob([buildStandaloneHtmlFile(version.html, dbId)], { type: 'text/html;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = version.title.replace(/[\\/:*?"<>|]/g, '_') + '-V' + number(version.id) + '.html';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    markBadgeFlag({ downloaded: true });
  }

  async function publish(fields: Pick<GalleryCard, 'title' | 'icon' | 'description'>) {
    if (publishing || !version?.html) return;
    setPublishing(true);
    setPublishError('');
    try {
      const wasAlreadyPublished = Boolean(project.publishedGalleryId);
      const { card } = await request<{ card: GalleryCard }>('gallery', {
        ...fields,
        id: dbId,
        html: version.html,
        versionNumber: number(version.id),
      });
      patch(
        {
          publishedGalleryId: card.id,
          publishedMeta: { title: fields.title, icon: fields.icon, description: fields.description },
        },
        true,
      );
      setModal(false);
      setNotice(wasAlreadyPublished ? '已把最新版本更新到全班展厅！' : '已发布到全班展厅，快去看看同学的作品吧！');
      if (badgeFlags.adoptedFeedback || wasAlreadyPublished) {
        markBadgeFlag({
          ...(badgeFlags.adoptedFeedback ? { updatedAfterAdopt: true } : {}),
          ...(wasAlreadyPublished ? { galleryUpdated: true } : {}),
        });
      }
    } catch (err) {
      setPublishError(reason(err));
    } finally {
      setPublishing(false);
    }
  }

  async function openGallery(targetCardId?: string) {
    setGalleryPending(true);
    try {
      const result = await request<{ cards: GalleryCard[] }>('gallery');
      setGallery(result.cards);
      if (targetCardId) setPendingGalleryCardId(targetCardId);
    } catch (err) {
      setNotice(reason(err));
    } finally {
      setGalleryPending(false);
    }
  }

  async function interact(id: string, action: 'like' | 'play') {
    try {
      const result = await request<{ card?: GalleryCard; cards: GalleryCard[] }>(
        'gallery/' + encodeURIComponent(id) + '/' + action,
        {},
      );
      if (result.card) {
        setGallery((cards) => cards?.map((c) => (c.id === id ? { ...c, ...result.card } : c)));
        // 立刻刷新一次脉搏统计，让「展厅巡礼官」「热情点赞王」徽章当场弹出庆祝
        void fetchPulse()
          .then((p) => {
            setGalleryCount(p.galleryCount);
            setMyCards(p.myCards);
            setMySocialStats(p.myStats);
          })
          .catch(() => {});
      }
    } catch (err) {
      setNotice(reason(err));
    }
  }

  async function adoptFeedback(item: GalleryFeedbackItem) {
    const cardId = project.publishedGalleryId;
    fillPrompt(`同学（${item.authorName}）的改进建议：${item.content}。请帮我实现这个改进`);
    setShowFeedbackPanel(false);
    setPeerAlert(null);
    markBadgeFlag({ adoptedFeedback: true });
    if (cardId && !item.resolved) {
      try {
        const res = await toggleResolveFeedback(cardId, item.id);
        setFeedbackByCard((prev) => ({ ...prev, [cardId]: res.feedback }));
      } catch {}
    }
  }

  async function handleRequestCritique() {
    if (!version?.html || critiqueLoading || stage) return;
    setCritiqueLoading(true);
    setCritiqueError('');
    try {
      const res = await requestAiCritique(version.html, version.title, number(version.id));
      setCritiqueItems(res.items || []);
    } catch (err) {
      setCritiqueError(reason(err));
    } finally {
      setCritiqueLoading(false);
    }
  }

  async function handleApplyTeacherBadge(badgeId: string, applyReason: string) {
    const res = await applyTeacherBadge(badgeId, applyReason);
    setBadgeRequests(res.badgeRequests || []);
    const def = BADGE_CATALOG.find((b) => b.id === badgeId);
    setNotice(`已向老师申请「${def?.name || '荣誉徽章'}」，等待老师审批点亮！`);
  }

  const total = versionCount(project);
  const pills = useMemo(() => stageCapsules(total), [total]);
  const aiNextSteps = version?.nextSteps || [];

  const compose = (
    <div className="composer">
      {version && !stage && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={critiqueLoading || !version.html}
            onClick={() => void handleRequestCritique()}
            className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
            title="让 AI 扮演毒舌测试员，专门帮你想出突破瓶颈的 3 个进化点子"
          >
            🕵️ {critiqueLoading ? 'AI 正在挑刺诊断…' : '请 AI 挑刺'}
          </button>
          {aiNextSteps.map((step) => (
            <button
              key={'ai-' + step}
              type="button"
              onClick={() => fillPrompt(step)}
              className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 text-[11px] font-medium text-indigo-700 transition hover:bg-indigo-100"
            >
              <Sparkles className="h-3 w-3" />
              {step}
            </button>
          ))}
          {pills.map((pill) => (
            <button
              key={pill.label}
              type="button"
              onClick={() => fillPrompt(pill.template)}
              className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-indigo-300 hover:bg-white hover:text-indigo-700"
            >
              {pill.label}
            </button>
          ))}
        </div>
      )}

      {critiqueError && !stage && (
        <div className="mb-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700">
          挑刺失败：{critiqueError}
        </div>
      )}

      {critiqueItems.length > 0 && !stage && (
        <div className="mb-2 rounded-2xl border border-amber-200 bg-amber-50/60 p-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-amber-900">
            <span>🕵️ AI 毒舌测试员诊断（点任意一条带入修改）：</span>
            <button
              type="button"
              onClick={() => setCritiqueItems([])}
              className="font-normal text-amber-700 hover:underline"
            >
              收起
            </button>
          </div>
          <div className="space-y-1.5">
            {critiqueItems.map((item, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  usedCritiquePendingRef.current = true;
                  fillPrompt(`[${item.tag}升级] ${item.text}`);
                }}
                className="flex w-full items-start gap-2 rounded-xl border border-amber-200/80 bg-white px-2.5 py-1.5 text-left text-[11px] text-slate-700 transition hover:border-amber-400 hover:bg-amber-50/40"
              >
                <span className="shrink-0 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                  {item.tag}
                </span>
                <span className="leading-relaxed">{item.text}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <textarea
        ref={input}
        rows={version ? 3 : 4}
        maxLength={6000}
        readOnly={!!stage}
        value={project.draft}
        placeholder={version ? '哪里想改？说清具体细节或现象，AI 会保留已有玩法来修改…' : '我想做一个…（说清主题 + 怎么操作 + 想看到什么变化）'}
        aria-label={version ? '修改建议' : '创作想法'}
        onBlur={() => {
          // 防止 iOS 微信 WebView 第三方输入法收起后 iframe 视口偏移导致底部按钮热区错位
          setTimeout(() => window.scrollTo(0, 0), 60);
        }}
        onChange={(e) => {
          patch({ draft: e.target.value });
          setError('');
          setTrialFixContext(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            void runGeneration();
          }
        }}
      />

      {stage && streamProgress?.summaryPreview && (
        <div className="mt-2 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3 py-2 text-xs leading-relaxed text-indigo-900">
          <span className="mr-1.5 font-semibold text-indigo-600">AI 思路：</span>
          {streamProgress.summaryPreview}
        </div>
      )}

      <div className="composer-foot">
        <span role="status" className="truncate">
          {stage ||
            (version
              ? isOlderVersion
                ? `将从第 ${number(version.id)} 版分叉改出新版`
                : `基于第 ${number(version.id)} 版继续迭代`
              : 'Enter 发送 · Shift + Enter 换行')}
        </span>
        {stage ? (
          <button type="button" className="action" onClick={stop}>
            <Square />
            停止
          </button>
        ) : (
          <button
            type="button"
            className="action primary"
            onClick={() => void runGeneration()}
            disabled={!project.draft.trim() || galleryPending || syncState === 'loading'}
          >
            {error ? '重试' : version ? '迭代新版' : '开始创作'}
            <ArrowUp />
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="problem mt-2 flex flex-wrap items-center justify-between gap-2">
          <span className="flex-1 text-xs leading-relaxed">{error}</span>
          {trialFixContext && (
            <button
              type="button"
              disabled={!!stage}
              onClick={autoFixTrialError}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
            >
              <Wrench className="h-3.5 w-3.5" /> 让 AI 自动修复
            </button>
          )}
          {!trialFixContext && errorReason === 'auth_required' && (
            <button
              type="button"
              onClick={login}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              重新登录
            </button>
          )}
          {!trialFixContext && errorReason === 'truncated' && version && (
            <button
              type="button"
              onClick={() =>
                void runGeneration({
                  overrideIdea:
                    '请先精简整理代码结构（合并重复样式和冗余逻辑、删除多余注释），保留全部核心玩法与画面，同时顺便完成：' +
                    project.draft.trim(),
                })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Sparkles className="h-3.5 w-3.5" /> 先精简代码再继续
            </button>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="studio-shell">
      <header className="studio-head">
        <div className="brand">
          <span>
            <GalleryHorizontalEnd />
          </span>
          兴趣卡工坊
        </div>
        {gallery ? (
          <button className="action" onClick={() => setGallery(undefined)}>
            返回创作
          </button>
        ) : (
          <>
            <label className="action picker">
              作品 ({projects.filter((p) => p.versions.length > 0 || p === project).length})
              <ChevronDown />
              <select
                value={project.id}
                aria-label="我的作品"
                onChange={(e) => openProject(projects.find((p) => p.id === e.target.value)!)}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {current(p)?.title || p.draft.slice(0, 20) || '新作品'}
                    {p.versions.length ? `（V${current(p)?.versionNumber}）` : ''}
                  </option>
                ))}
              </select>
            </label>
            <button className="action" onClick={() => openProject(newProject())}>
              <Plus />
              新建
            </button>
            <button className="action" disabled={!!stage || galleryPending} onClick={() => void openGallery()}>
              {galleryPending
                ? '读取中…'
                : awardsStatus === 'open'
                  ? `🗳️ 展厅投票 (${galleryCount})`
                  : awardsStatus === 'revealed'
                    ? `🏆 展厅颁奖 (${galleryCount})`
                    : galleryCount > 0
                      ? `展厅 (${galleryCount})`
                      : '展厅'}
            </button>
          </>
        )}
        <button
          type="button"
          className="action !bg-amber-50 !text-amber-800 hover:!bg-amber-100"
          onClick={() => setBadgesOpen(true)}
          title="查看我收集的工坊徽章"
        >
          <Award className="text-amber-500" />
          徽章 {unlockedBadges.size}/{BADGE_CATALOG.length}
        </button>
        <span
          className="hidden items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-500 lg:inline-flex"
          title={syncState === 'saved' ? '作品已同步到云端，正在输入的草稿仅保存在本机' : '保存状态'}
        >
          {syncState === 'offline' ? <CloudOff className="h-3.5 w-3.5 text-amber-600" /> : <Cloud className="h-3.5 w-3.5 text-emerald-600" />}
          {syncState === 'loading' ? '读取中…' : syncState === 'saving' ? '同步中…' : syncState === 'saved' ? '已保存' : '未同步'}
        </span>
        {session.hosted && session.role === 'student' && (
          <button className="action account" onClick={login} title="学生登录或切换身份" aria-label="学生登录或切换身份">
            {name} · 切换
          </button>
        )}
      </header>
      {session.hosted && (
        <p className="px-4 py-1 text-xs text-slate-500">
          匿名本地草稿与已登录服务端记录分开保存，不自动认领；输入中的草稿仅保存在当前身份的本机缓存。
        </p>
      )}

      {syncState === 'offline' && (
        <div className="problem" role="alert">
          {syncError} {saveFailed && '本机也未能保存，请先下载网页备份。'}
          {conflict && sync.current.ready ? (
            <button className="action" disabled={!!stage} onClick={() => {
              if (window.confirm('将用云端作品替换本机尚未同步的版本。已下载需要保留的网页吗？')) {
                void restoreWorkspace(sync.current.signal, true);
              }
            }}>采用云端版本</button>
          ) : (
            <button className="action" onClick={() => sync.current.ready
              ? void flushWorkspace()
              : void restoreWorkspace(sync.current.signal)}>
              {sync.current.ready ? '重试保存' : '重新读取'}
            </button>
          )}
        </div>
      )}
      {(notice || badgeToast) && (
        <div className="pointer-events-none fixed left-1/2 top-16 z-60 flex -translate-x-1/2 flex-col items-center gap-2">
          {badgeToast && (
            <button
              type="button"
              onClick={() => {
                setBadgeToast(null);
                setBadgesOpen(true);
              }}
              className="pointer-events-auto flex items-center gap-2.5 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 via-white to-indigo-50 px-4 py-2.5 text-left shadow-xl transition hover:scale-[1.02]"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-xl">{badgeToast.icon}</span>
              <div>
                <div className="text-xs font-bold text-amber-800">
                  {badgeToast.teacherOnly ? `👑 老师亲授荣誉徽章 · ${badgeToast.name}` : `🏅 解锁新徽章 · ${badgeToast.name}`}
                </div>
                <div className="text-[11px] text-slate-600">{badgeToast.desc}</div>
              </div>
            </button>
          )}
          {notice && (
            <div className="pointer-events-auto rounded-xl bg-[#222844] px-4 py-2 text-xs font-medium text-white shadow-lg" role="status">
              {notice}
            </div>
          )}
        </div>
      )}
      {recordAlert && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-gradient-to-r from-amber-50 via-orange-50 to-rose-50 px-4 py-2 text-xs text-amber-950">
          <span className="flex items-center gap-1.5">
            <Swords className="h-4 w-4 shrink-0 text-orange-600" />
            <span>
              🔥 <strong>{recordAlert.playerName}</strong> 刚以 <strong>{recordAlert.score} 分</strong> 刷新了
              《{recordAlert.cardIcon} {recordAlert.cardTitle}》全班榜一
              {recordAlert.prevPlayer && typeof recordAlert.prevScore === 'number'
                ? `（超越 ${recordAlert.prevPlayer} 的 ${recordAlert.prevScore} 分）`
                : '！'}
            </span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!!stage || galleryPending}
              onClick={() => {
                const targetId = recordAlert.cardId;
                setRecordAlert(null);
                void openGallery(targetId);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-amber-600 to-orange-600 px-2.5 py-1 font-semibold text-white hover:from-amber-700 hover:to-orange-700 disabled:opacity-50"
            >
              ⚔️ 去抢榜一
            </button>
            <button type="button" onClick={() => setRecordAlert(null)} className="rounded-lg px-2 py-1 text-amber-700 hover:bg-amber-100">
              知道了
            </button>
          </div>
        </div>
      )}
      {!gallery && (awardsStatus === 'open' || awardsStatus === 'revealed') && dismissedAwardsBanner !== awardsStatus && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200 bg-gradient-to-r from-indigo-600 via-violet-600 to-amber-500 px-4 py-2 text-xs text-white">
          <span className="flex items-center gap-1.5 font-semibold">
            {awardsStatus === 'open' ? <Vote className="h-4 w-4 shrink-0" /> : <Trophy className="h-4 w-4 shrink-0" />}
            {awardsStatus === 'open'
              ? '🗳️ 老师已开启全班终场投票！每人 3 票，快去展厅支持你最喜欢的同学作品！'
              : '🏆 全班终场颁奖台已揭晓！快去展厅看看谁拿下了三大奖项冠军！'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!!stage || galleryPending}
              onClick={() => void openGallery()}
              className="rounded-lg bg-white px-2.5 py-1 font-bold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
            >
              {awardsStatus === 'open' ? '立刻去投票' : '查看颁奖台'}
            </button>
            <button
              type="button"
              onClick={() => setDismissedAwardsBanner(awardsStatus)}
              className="rounded-lg px-2 py-1 text-white/85 hover:bg-white/15"
            >
              收起
            </button>
          </div>
        </div>
      )}
      {peerAlert && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-200 bg-indigo-50 px-4 py-2 text-xs text-indigo-900">
          <span className="flex items-center gap-1.5">
            <MessageSquare className="h-4 w-4 shrink-0 text-indigo-600" />
            <strong>{peerAlert.authorName}</strong> 刚给你的《{peerAlert.cardTitle}》提了建议：「{peerAlert.content}」
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setGallery(undefined);
                setShowFeedbackPanel(true);
                setPeerAlert(null);
              }}
              className="rounded-lg bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700"
            >
              查看并采纳
            </button>
            <button type="button" onClick={() => setPeerAlert(null)} className="rounded-lg px-2 py-1 text-indigo-600 hover:bg-indigo-100">
              知道了
            </button>
          </div>
        </div>
      )}

      {gallery ? (
        <Suspense fallback={<div className="center-state">正在打开全班展厅…</div>}>
          <GalleryView
            cards={gallery}
            playerName={name}
            currentUserId={session.id}
            initialCardId={pendingGalleryCardId}
            awardsStatusHint={awardsStatus}
            onClearInitialCard={() => setPendingGalleryCardId('')}
            onToggleLike={(id) => interact(id, 'like')}
            onRecordPlay={(id) => interact(id, 'play')}
            onRemixCard={(card) => {
              markBadgeFlag({ remixed: true });
              openProject(newProject(card));
            }}
            onFeedbackAdded={(cardId, count) => {
              setGallery((list) => list?.map((c) => (c.id === cardId ? { ...c, feedbackCount: count } : c)));
              setMySocialStats((prev) => ({ ...prev, feedbackGivenCount: prev.feedbackGivenCount + 1 }));
            }}
            onCardScoreUpdated={(cardId, info) => {
              setGallery((list) =>
                list?.map((c) =>
                  c.id === cardId
                    ? {
                        ...c,
                        topScore: info.topScore,
                        topPlayer: info.topPlayer,
                        topPlayerId: info.topPlayerId,
                        scoreCount: info.scoreCount,
                      }
                    : c,
                ),
              );
            }}
          />
        </Suspense>
      ) : !version ? (
        <main className="start">
          <div className="start-inner">
            <Artwork />
            <h1>你想做一张什么样的兴趣卡？</h1>
            <p>挑一个你真正感兴趣的话题，说出你的想法，和 AI 一起一版一版打磨成可玩的作品。</p>
            {compose}
            <p className="mt-3 text-xs text-slate-400">
              💡 好想法小公式：<strong>主题</strong> + <strong>玩家怎么操作</strong> + <strong>画面会有什么变化</strong>
            </p>
            <div className="ideas">
              {IDEA_POOL.slice(ideaPage * 6, ideaPage * 6 + 6).map((item) => (
                <button
                  key={item.label}
                  disabled={!!stage}
                  onClick={() => fillPrompt(item.prompt)}
                  title={item.prompt}
                >
                  {item.label}
                </button>
              ))}
              <button
                type="button"
                disabled={!!stage}
                onClick={() => setIdeaPage((p) => (p + 1) % Math.ceil(IDEA_POOL.length / 6))}
                className="inline-flex items-center gap-1 !border-indigo-200 !bg-indigo-50/70 !text-indigo-700 hover:!bg-indigo-100"
              >
                <Shuffle className="h-3.5 w-3.5" /> 换一批脑洞
              </button>
            </div>
          </div>
        </main>
      ) : (
        <main className={'desk' + (expanded ? ' expanded' : '') + (mobilePreview ? ' show-preview' : '')}>
          <aside className="dialogue">
            <div className="bar">
              <History />
              <strong>累计 {total} 版 · 保留近 {HISTORY_LIMIT} 版</strong>
              {projectFeedback.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowFeedbackPanel((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  同学建议 {unresolvedFeedbackCount > 0 ? `(${unresolvedFeedbackCount})` : `(${projectFeedback.length})`}
                </button>
              )}
              <button className="action mobile" onClick={() => setMobilePreview(true)}>
                试玩
              </button>
            </div>
            <EvolutionStrip
              projectTotalVersions={total}
              isPublished={Boolean(project.publishedGalleryId)}
              unlockedIds={unlockedBadges}
              onOpenBadges={() => setBadgesOpen(true)}
            />

            {showFeedbackPanel && projectFeedback.length > 0 && (
              <div className="max-h-56 overflow-y-auto border-b border-indigo-100 bg-indigo-50/40 p-3">
                <div className="mb-2 flex items-center justify-between text-xs font-bold text-indigo-900">
                  <span>展厅收到的同学改进建议</span>
                  <button className="text-slate-400 hover:text-slate-600" onClick={() => setShowFeedbackPanel(false)}>
                    收起
                  </button>
                </div>
                <div className="space-y-2">
                  {projectFeedback.map((fb) => (
                    <div key={fb.id} className="rounded-xl border border-indigo-100 bg-white p-2.5 text-xs">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="font-semibold text-slate-700">{fb.authorName}</span>
                        {fb.resolved && (
                          <span className="inline-flex items-center gap-0.5 text-emerald-600">
                            <Check className="h-3 w-3" /> 已采纳
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-slate-700">{fb.content}</p>
                      <button
                        type="button"
                        onClick={() => void adoptFeedback(fb)}
                        className="mt-2 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                      >
                        采纳并带入输入框
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="versions" ref={history}>
              {project.versions.map((v) => {
                const parentNum = v.parentId ? number(v.parentId) : 0;
                const isFork = Boolean(parentNum && parentNum + 1 !== number(v.id));
                return (
                  <section key={v.id}>
                    <p className="bubble">{v.prompt}</p>
                    <div className="version-wrap" aria-current={v === version}>
                      <button className="version" aria-current={v === version} onClick={() => select(v.id)}>
                        <div className="flex items-center justify-between gap-2">
                          <b className="flex items-center gap-1.5">
                            第 {v.versionNumber} 版
                            {isFork && (
                              <span className="inline-flex items-center gap-0.5 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-600">
                                <GitBranch className="h-3 w-3" /> 从第 {parentNum} 版分叉
                              </span>
                            )}
                          </b>
                          <small>{v === version ? '当前版本' : '切回此版'}</small>
                        </div>
                        <p>{v.summary}</p>
                      </button>
                      <button
                        type="button"
                        title={v.starred ? '取消星标' : '星标不延长保留时间，长期保存请下载网页'}
                        onClick={(e) => {
                          e.stopPropagation();
                          const [first, ...rest] = projectsRef.current;
                          updateProjects([toggleStarVersion(first, v.id), ...rest], true);
                        }}
                        className={`star-btn ${v.starred ? 'starred' : ''}`}
                      >
                        <Star className={`h-3.5 w-3.5 ${v.starred ? 'fill-amber-400 text-amber-400' : ''}`} />
                      </button>
                    </div>
                  </section>
                );
              })}
            </div>
            {compose}
          </aside>

          <section className="stage">
            <div className="bar tools">
              <button className="action mobile" onClick={() => setMobilePreview(false)}>
                <MessageCircle />
                {stage ? '生成中' : error ? '重试' : '修改'}
              </button>
              <strong title={version.title}>{version.title}</strong>
              <label className="action picker">
                第 {number(version.id)} 版
                <ChevronDown />
                <select aria-label="选择版本" value={version.id} onChange={(e) => select(e.target.value)}>
                  {project.versions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.starred ? '⭐ ' : ''}第 {v.versionNumber} 版 · {v.prompt.slice(0, 28)}
                    </option>
                  ))}
                </select>
              </label>
              {version.parentId && (
                <button className="action" title="切回上一版" onClick={() => select(version.parentId!)}>
                  <Undo2 />
                  <span>上一版</span>
                </button>
              )}
              <button className="action" title="重新试玩" onClick={() => setNonce((n) => n + 1)}>
                <RotateCcw />
                <span>重玩</span>
              </button>
              <button
                className="action wide-only"
                title={phone ? '电脑预览' : '手机预览'}
                onClick={() => setPhone(!phone)}
              >
                {phone ? <Monitor /> : <Smartphone />}
              </button>
              <button
                className="action wide-only"
                title={expanded ? '退出放大' : '放大试玩'}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? <Minimize2 /> : <Maximize2 />}
              </button>
            </div>

            <div className="playground relative">
              {version.html ? (
                <CardPreviewFrame
                  key={version.id}
                  html={version.html}
                  cardId={dbId}
                  deviceMode={phone ? 'phone' : 'desktop'}
                  playerName={name}
                  reloadNonce={nonce}
                  onRuntimeError={(msg) => {
                    setRuntimeError(msg);
                    void reportWorkspaceError('试玩运行报错：' + msg, version.prompt);
                  }}
                />
              ) : (
                <div className="text-sm text-slate-400">
                  {loadingVersionId === version.id ? `正在从云端载入第 ${number(version.id)} 版…` : (
                    <button className="action" onClick={() => setNonce((n) => n + 1)}>重新载入此版</button>
                  )}
                </div>
              )}
            </div>

            {runtimeError && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
                <span className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  试玩时检测到报错：{runtimeError}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!!stage}
                    onClick={autoFixRuntimeError}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-1.5 font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
                  >
                    <Wrench className="h-3.5 w-3.5" /> 让 AI 彻底修复
                  </button>
                  {version.parentId && project.versions.some((v) => v.id === version.parentId) && (
                    <button
                      type="button"
                      disabled={!!stage}
                      onClick={() => select(version.parentId!)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      <Undo2 className="h-3.5 w-3.5" /> 退回上一稳定版
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setRuntimeError('')}
                    className="rounded-lg px-2 py-1 text-amber-700 hover:bg-amber-100"
                  >
                    忽略
                  </button>
                </div>
              </div>
            )}

            <div className="bar delivery">
              <button
                className="action"
                title="互动数据"
                onClick={() => fetchCardDb(dbId).then(setStats).catch((e) => setNotice(reason(e)))}
              >
                <ChartNoAxesColumn />
                数据
              </button>
              <button
                className="action"
                disabled={!!stage || !version.html}
                onClick={() => {
                  setModal(true);
                  setPublishError('');
                }}
              >
                <Send />
                {project.publishedGalleryId ? '更新展厅' : '发布到展厅'}
              </button>
              <button className="action primary" disabled={!version.html} onClick={download}>
                <Download />
                下载网页
              </button>
            </div>
          </section>

          {modal && (
            <Suspense fallback={null}>
              <PublishModal
                open
                initialTitle={project.publishedMeta?.title || version.title}
                initialIcon={project.publishedMeta?.icon || '✨'}
                initialDesc={project.publishedMeta?.description || ''}
                versionNumber={number(version.id)}
                busy={publishing}
                error={publishError}
                audience={session.dataMode === 'class' ? '本班同学' : '展厅访问者'}
                onClose={() => {
                  if (!publishing) setModal(false);
                }}
                onConfirm={publish}
              />
            </Suspense>
          )}
          {stats && (
            <Suspense fallback={null}>
              <CardDataModal open cardTitle={version.title} dbState={stats} onClose={() => setStats(undefined)} />
            </Suspense>
          )}
        </main>
      )}
      {badgesOpen && (
        <Suspense fallback={null}>
          <BadgeModal
            open
            unlockedIds={unlockedBadges}
            badgeRequests={badgeRequests}
            onApplyTeacherBadge={handleApplyTeacherBadge}
            onClose={() => setBadgesOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}

function Artwork() {
  return (
    <svg className="art" viewBox="0 0 216 130" fill="none" aria-hidden="true">
      <g transform="rotate(-19 77 78)">
        <rect x="38" y="31" width="73" height="89" rx="12" fill="#ff9366" stroke="#fff" strokeWidth="4" />
        <circle cx="72" cy="69" r="18" stroke="#863a33" strokeWidth="3" />
        <path d="M55 67h34M72 51q-18 18 0 36M72 51q18 18 0 36" stroke="#863a33" strokeWidth="2" />
      </g>
      <g transform="rotate(17 150 74)">
        <rect x="111" y="25" width="73" height="93" rx="12" fill="#c1ee97" stroke="#fff" strokeWidth="4" />
        <path d="M146 90q29-5 23-38-29 4-23 38Z" fill="#21806a" />
        <path d="M139 98l22-35" stroke="#124f47" strokeWidth="3" />
      </g>
      <g transform="rotate(-4 108 62)">
        <rect x="67" y="9" width="81" height="105" rx="13" fill="#4657e9" stroke="#fff" strokeWidth="4" />
        <circle cx="108" cy="60" r="24" fill="#fff" />
        <path d="m102 49 17 11-17 11z" fill="#4657e9" />
      </g>
      <path d="M26 23v18M17 32h18m150-23v14m-7-7h14" stroke="#4657e9" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
