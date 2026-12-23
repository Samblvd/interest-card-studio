import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Heart,
  MessageSquarePlus,
  Monitor,
  Play,
  RotateCcw,
  Search,
  Send,
  Smartphone,
  X,
} from 'lucide-react';
import { buildStandaloneHtmlFile } from '../lib/card-sdk';
import { fetchGalleryDetail, submitGalleryFeedback } from '../lib/platform-adapter';
import type { GalleryCard, GalleryFeedbackItem } from '../types';
import { CardPreviewFrame } from './CardPreviewFrame';

interface GalleryViewProps {
  cards: GalleryCard[];
  playerName: string;
  onToggleLike: (cardId: string) => void;
  onRecordPlay: (cardId: string) => void;
  onRemixCard: (card: GalleryCard) => void;
  onFeedbackAdded?: (cardId: string, count: number) => void;
}

export function GalleryView({
  cards,
  playerName,
  onToggleLike,
  onRecordPlay,
  onRemixCard,
  onFeedbackAdded,
}: GalleryViewProps) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'popular' | 'latest' | 'feedback'>('latest');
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
    <div className="mx-auto flex h-[calc(100vh-60px)] w-full max-w-6xl flex-col px-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">全班兴趣卡展厅</h2>
          <p className="mt-1 text-xs text-slate-500">
            试玩同学的作品、给作者提一条具体的改进建议，或点复制在自己的副本上继续迭代。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
            {(
              [
                ['latest', '最新'],
                ['popular', '最热'],
                ['feedback', '讨论最多'],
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
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜作品或作者…"
              className="w-48 rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs outline-none focus:border-slate-900"
            />
          </div>
        </div>
      </div>

      {detailError && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{detailError}</p>}

      <div className="mt-5 grid flex-1 grid-cols-1 gap-4 overflow-y-auto pb-8 sm:grid-cols-2 lg:grid-cols-3">
        {!filtered.length && (
          <div className="col-span-full flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white/70 py-16 text-center">
            <p className="text-sm font-medium text-slate-600">这里还没有匹配的作品</p>
            <p className="mt-1 text-xs text-slate-400">做好第一版后，点右下角「发布」就能让全班同学试玩啦！</p>
          </div>
        )}
        {filtered.map((card) => (
          <div
            key={card.id}
            className="group flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-2xl">
                  {card.icon}
                </div>
                {card.versionNumber && (
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-600">
                    V{card.versionNumber}
                  </span>
                )}
              </div>

              <h3 className="mt-3.5 text-base font-bold text-slate-900">{card.title}</h3>
              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-500">{card.description}</p>
            </div>

            <div className="mt-5">
              <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-400">
                <span>作者：{card.authorName}</span>
                <div className="flex items-center gap-3">
                  <span>试玩 {card.plays}</span>
                  <span>建议 {card.feedbackCount || 0}</span>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2">
                <button
                  disabled={loadingId === card.id}
                  onClick={() => openCard(card)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#17181C] px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  {loadingId === card.id ? '载入中…' : '试玩 & 提建议'}
                </button>
                <button
                  onClick={() => onToggleLike(card.id)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    card.likedByMe
                      ? 'border-rose-200 bg-rose-50 text-rose-600'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Heart className={`h-3.5 w-3.5 ${card.likedByMe ? 'fill-current' : ''}`} />
                  {card.likes}
                </button>
                <button
                  title="做个同款"
                  disabled={loadingId === card.id}
                  onClick={() => handleRemix(card)}
                  className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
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
