import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Heart,
  MessageSquare,
  MessageSquarePlus,
  Monitor,
  Play,
  RotateCcw,
  Search,
  Send,
  Smartphone,
  Trophy,
  X,
} from 'lucide-react';
import { buildStandaloneHtmlFile } from '../lib/card-sdk';
import { fetchGalleryDetail, submitGalleryFeedback } from '../lib/platform-adapter';
import type { GalleryCard, GalleryFeedbackItem } from '../types';
import { CardPreviewFrame } from './CardPreviewFrame';

interface GalleryViewProps {
  cards: GalleryCard[];
  playerName: string;
  currentUserId?: string | null;
  onToggleLike: (cardId: string) => void;
  onRecordPlay: (cardId: string) => void;
  onRemixCard: (card: GalleryCard) => void;
  onFeedbackAdded?: (cardId: string, count: number) => void;
}

const CARD_TINTS = [
  'from-indigo-50/90 to-sky-50/60',
  'from-amber-50/90 to-orange-50/60',
  'from-emerald-50/90 to-teal-50/60',
  'from-rose-50/90 to-pink-50/60',
  'from-violet-50/90 to-purple-50/60',
  'from-cyan-50/90 to-blue-50/60',
];

function tintFor(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return CARD_TINTS[Math.abs(hash) % CARD_TINTS.length];
}

export function GalleryView({
  cards,
  playerName,
  currentUserId,
  onToggleLike,
  onRecordPlay,
  onRemixCard,
  onFeedbackAdded,
}: GalleryViewProps) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'popular' | 'latest' | 'feedback'>('popular');
  const [activeCard, setActiveCard] = useState<GalleryCard | null>(null);
  const [loadingId, setLoadingId] = useState('');
  const [detailError, setDetailError] = useState('');
  const [deviceMode, setDeviceMode] = useState<'phone' | 'desktop'>('desktop');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [feedbackList, setFeedbackList] = useState<GalleryFeedbackItem[]>([]);
  const [feedbackDraft, setFeedbackDraft] = useState('');
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cards
      .filter(
        (c) =>
          !q ||
          c.title.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q) ||
          c.authorName.toLowerCase().includes(q),
      )
      .sort((a, b) => {
        if (sortBy === 'popular') return b.likes - a.likes || b.plays - a.plays || b.publishedAt - a.publishedAt;
        if (sortBy === 'feedback') return (b.feedbackCount || 0) - (a.feedbackCount || 0) || b.publishedAt - a.publishedAt;
        return b.publishedAt - a.publishedAt;
      });
  }, [cards, query, sortBy]);

  const topThree = useMemo(
    () =>
      [...cards]
        .filter((c) => c.likes > 0 || c.plays > 0)
        .sort((a, b) => b.likes - a.likes || b.plays - a.plays)
        .slice(0, 3),
    [cards],
  );

  async function ensureCardDetail(card: GalleryCard): Promise<GalleryCard | null> {
    if (card.html) return card;
    setLoadingId(card.id);
    setDetailError('');
    try {
      const { card: full } = await fetchGalleryDetail(card.id);
      return full;
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : '读取作品失败，请重试。');
      return null;
    } finally {
      setLoadingId('');
    }
  }

  async function openCard(card: GalleryCard) {
    setFeedbackDraft('');
    setFeedbackError('');
    setActiveCard(card);
    setFeedbackList(card.feedback || []);
    setReloadNonce((n) => n + 1);
    onRecordPlay(card.id);
    const full = await ensureCardDetail(card);
    if (full) {
      setActiveCard(full);
      setFeedbackList(full.feedback || []);
    }
  }

  async function handleRemix(card: GalleryCard) {
    const full = await ensureCardDetail(card);
    if (full && full.html) {
      setActiveCard(null);
      onRemixCard(full);
    }
  }

  async function downloadCard(card: GalleryCard) {
    const full = await ensureCardDetail(card);
    if (!full || !full.html) return;
    const standalone = buildStandaloneHtmlFile(full.html, full.id);
    const blob = new Blob([standalone], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${full.title.replace(/[\\/:*?"<>|]/g, '_')}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function sendFeedback() {
    if (!activeCard || sendingFeedback) return;
    const text = feedbackDraft.trim();
    if (text.length < 2) {
      setFeedbackError('至少写 2 个字的具体建议哦。');
      return;
    }
    setSendingFeedback(true);
    setFeedbackError('');
    try {
      const res = await submitGalleryFeedback(activeCard.id, text);
      setFeedbackList(res.feedback);
      setFeedbackDraft('');
      onFeedbackAdded?.(activeCard.id, res.feedback.length);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : '发送建议失败，请重试。');
    } finally {
      setSendingFeedback(false);
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6">
        {/* 顶栏：标题 + 排序 + 搜索 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">全班兴趣卡展厅</h2>
              <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                共 {cards.length} 件
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              点卡片立刻试玩、给作者留一条改进建议，或点复制做个同款继续魔改。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
              {(
                [
                  ['popular', '最热'],
                  ['latest', '最新'],
                  ['feedback', '建议最多'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setSortBy(key)}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    sortBy === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜作品或作者…"
                className="w-44 rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs outline-none focus:border-slate-900"
              />
            </div>
          </div>
        </div>

        {/* 紧凑人气榜条（参考方块工坊展厅人气排行，仅在 >= 3 件且有互动时展示） */}
        {!query && cards.length >= 3 && topThree.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200/80 bg-amber-50/50 px-3.5 py-2 text-xs">
            <span className="inline-flex items-center gap-1 font-bold text-amber-800">
              <Trophy className="h-3.5 w-3.5 text-amber-500" /> 人气热榜
            </span>
            {topThree.map((c, idx) => (
              <button
                key={c.id}
                onClick={() => openCard(c)}
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/70 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-amber-400 hover:text-indigo-700"
              >
                <span className="font-bold text-amber-600">#{idx + 1}</span>
                <span>{c.icon}</span>
                <span className="max-w-[110px] truncate font-semibold">{c.title}</span>
                <span className="text-slate-400">♥{c.likes}</span>
              </button>
            ))}
          </div>
        )}

        {detailError && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{detailError}</p>}

        {/* 紧凑多列自适应网格（参考方块工坊 auto-fill 布局，零多余留白，一屏轻松排 12~16 件作品） */}
        {!filtered.length ? (
          <div className="mt-5 flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white/70 py-14 text-center">
            <p className="text-sm font-medium text-slate-600">这里还没有匹配的作品</p>
            <p className="mt-1 text-xs text-slate-400">做好第一版后，点右下角「发布到展厅」就能让全班同学试玩啦！</p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] items-start gap-3 pb-10">
            {filtered.map((card) => {
              const isMine = Boolean(currentUserId && card.authorId === currentUserId);
              return (
                <article
                  key={card.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(28,40,62,0.06)] transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md"
                >
                  {/* 可点击主体区：紧凑封面头 + 标题 + 简介 */}
                  <button
                    type="button"
                    disabled={loadingId === card.id}
                    onClick={() => openCard(card)}
                    className="flex flex-col text-left focus:outline-none"
                  >
                    <div className={`flex items-center justify-between bg-gradient-to-br ${tintFor(card.id)} px-3.5 py-2.5`}>
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/90 text-xl shadow-2xs">
                          {card.icon}
                        </span>
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-bold text-slate-900 group-hover:text-indigo-700">
                            {card.title}
                          </h3>
                          <div className="truncate text-[11px] text-slate-500">
                            {isMine ? '我的发布' : card.authorName}
                          </div>
                        </div>
                      </div>
                      {card.versionNumber ? (
                        <span className="shrink-0 rounded-full bg-white/85 px-2 py-0.5 text-[10px] font-bold text-indigo-600 shadow-2xs">
                          V{card.versionNumber}
                        </span>
                      ) : null}
                    </div>

                    <div className="px-3.5 pt-2.5">
                      <p className="line-clamp-2 min-h-[2.25rem] text-xs leading-[1.45] text-slate-500">
                        {card.description || '快来试玩我用 AI 做的互动兴趣卡！'}
                      </p>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                        <span>▶ 试玩 {card.plays}</span>
                        <span className="inline-flex items-center gap-0.5">
                          <MessageSquare className="h-3 w-3" /> {card.feedbackCount || 0} 条建议
                        </span>
                      </div>
                    </div>
                  </button>

                  {/* 紧凑底栏操作 */}
                  <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-100 px-3 py-2">
                    <button
                      disabled={loadingId === card.id}
                      onClick={() => openCard(card)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#17181C] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      {loadingId === card.id ? '载入…' : '试玩'}
                    </button>
                    <button
                      onClick={() => onToggleLike(card.id)}
                      title={card.likedByMe ? '取消点赞' : '给作品点赞'}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                        card.likedByMe
                          ? 'border-rose-200 bg-rose-50 text-rose-600'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Heart className={`h-3 w-3 ${card.likedByMe ? 'fill-current' : ''}`} />
                      {card.likes}
                    </button>
                    <button
                      title="做个同款继续改"
                      disabled={loadingId === card.id}
                      onClick={() => handleRemix(card)}
                      className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {activeCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs sm:p-4">
          <div className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl bg-[#F4F5F8] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-5 py-3">
              <div className="flex items-center gap-2.5">
                <span className="text-xl">{activeCard.icon}</span>
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    {activeCard.title}
                    {activeCard.versionNumber ? (
                      <span className="ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-600">
                        V{activeCard.versionNumber}
                      </span>
                    ) : null}
                  </div>
                  <div className="text-[11px] text-slate-400">作者：{activeCard.authorName}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> 重玩
                </button>
                <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    onClick={() => setDeviceMode('phone')}
                    title="手机比例"
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                      deviceMode === 'phone' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setDeviceMode('desktop')}
                    title="电脑宽屏"
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                      deviceMode === 'desktop' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    <Monitor className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button
                  onClick={() => downloadCard(activeCard)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> 下载
                </button>
                <button
                  onClick={() => handleRemix(activeCard)}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Copy className="h-3.5 w-3.5" /> 做个同款
                </button>
                <button
                  onClick={() => setActiveCard(null)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
                {activeCard.html ? (
                  <CardPreviewFrame
                    html={activeCard.html}
                    cardId={activeCard.id}
                    playerName={playerName}
                    deviceMode={deviceMode}
                    reloadNonce={reloadNonce}
                  />
                ) : (
                  <div className="text-sm text-slate-500">正在载入作品内容…</div>
                )}
              </div>

              <aside className="flex h-64 w-full flex-col border-t border-slate-200 bg-white lg:h-auto lg:w-80 lg:border-l lg:border-t-0">
                <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
                  <MessageSquarePlus className="h-4 w-4 text-indigo-600" />
                  <strong className="text-xs font-bold text-slate-900">给作者提改进建议（{feedbackList.length}）</strong>
                </div>

                <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
                  {feedbackList.length === 0 ? (
                    <p className="rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-400">
                      试玩后发现哪里手感不太顺、有小 Bug，或者想到更酷的新玩法？写一条具体建议，作者能直接带回工坊继续迭代！
                    </p>
                  ) : (
                    feedbackList.map((item) => (
                      <div key={item.id} className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span className="font-semibold text-slate-600">{item.authorName}</span>
                          {item.resolved && (
                            <span className="inline-flex items-center gap-0.5 text-emerald-600">
                              <CheckCircle2 className="h-3 w-3" /> 已采纳
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-700">{item.content}</p>
                      </div>
                    ))
                  )}
                </div>

                <div className="border-t border-slate-100 p-3">
                  <div className="flex gap-2">
                    <input
                      value={feedbackDraft}
                      maxLength={120}
                      onChange={(e) => {
                        setFeedbackDraft(e.target.value);
                        setFeedbackError('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          void sendFeedback();
                        }
                      }}
                      placeholder="比如：可以加个重力滑块…"
                      className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs outline-none focus:border-indigo-500"
                    />
                    <button
                      disabled={sendingFeedback || !feedbackDraft.trim()}
                      onClick={() => void sendFeedback()}
                      className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-45"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {feedbackError && <p className="mt-1.5 text-[11px] text-rose-600">{feedbackError}</p>}
                </div>
              </aside>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
