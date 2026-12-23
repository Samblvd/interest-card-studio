import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Crown,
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
  Swords,
  Trophy,
  Vote,
  X,
} from 'lucide-react';
import { buildStandaloneHtmlFile } from '../lib/card-sdk';
import {
  castAwardVote,
  fetchAwards,
  fetchCardDb,
  fetchGalleryDetail,
  submitGalleryFeedback,
} from '../lib/platform-adapter';
import type {
  AwardCategoryKey,
  ClassAwardsState,
  GalleryCard,
  GalleryFeedbackItem,
  LeaderboardEntry,
  ScoreSubmitResult,
} from '../types';
import { CardPreviewFrame } from './CardPreviewFrame';

interface GalleryViewProps {
  cards: GalleryCard[];
  playerName: string;
  currentUserId?: string | null;
  initialCardId?: string;
  awardsStatusHint?: 'closed' | 'open' | 'revealed';
  onClearInitialCard?: () => void;
  onToggleLike: (cardId: string) => void;
  onRecordPlay: (cardId: string) => void;
  onRemixCard: (card: GalleryCard) => void;
  onFeedbackAdded?: (cardId: string, count: number) => void;
  onCardScoreUpdated?: (
    cardId: string,
    info: { topScore: number; topPlayer: string; topPlayerId?: string; scoreCount: number },
  ) => void;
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

function rankMedal(idx: number) {
  if (idx === 0) return '🥇';
  if (idx === 1) return '🥈';
  if (idx === 2) return '🥉';
  return `#${idx + 1}`;
}

export function GalleryView({
  cards,
  playerName,
  currentUserId,
  initialCardId,
  awardsStatusHint,
  onClearInitialCard,
  onToggleLike,
  onRecordPlay,
  onRemixCard,
  onFeedbackAdded,
  onCardScoreUpdated,
}: GalleryViewProps) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'popular' | 'arena' | 'latest' | 'feedback'>('popular');
  const [activeCard, setActiveCard] = useState<GalleryCard | null>(null);
  const [loadingId, setLoadingId] = useState('');
  const [detailError, setDetailError] = useState('');
  const [deviceMode, setDeviceMode] = useState<'phone' | 'desktop'>('desktop');
  const [reloadNonce, setReloadNonce] = useState(0);

  // Modal right sidebar: feedback & live arena leaderboard
  const [sideTab, setSideTab] = useState<'leaderboard' | 'feedback'>('feedback');
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [recordBanner, setRecordBanner] = useState('');
  const [feedbackList, setFeedbackList] = useState<GalleryFeedbackItem[]>([]);
  const [feedbackDraft, setFeedbackDraft] = useState('');
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');

  // Class finale awards voting
  const [awards, setAwards] = useState<ClassAwardsState | null>(null);
  const [votingBusy, setVotingBusy] = useState('');
  const [voteNotice, setVoteNotice] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    void fetchAwards(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setAwards(res);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [awardsStatusHint, cards.length]);

  useEffect(() => {
    if (!voteNotice) return;
    const t = setTimeout(() => setVoteNotice(''), 3500);
    return () => clearTimeout(t);
  }, [voteNotice]);

  useEffect(() => {
    if (!recordBanner) return;
    const t = setTimeout(() => setRecordBanner(''), 6000);
    return () => clearTimeout(t);
  }, [recordBanner]);

  const cardTitleById = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cards
      .filter(
        (c) =>
          !q ||
          c.title.toLowerCase().includes(q) ||
          c.description.toLowerCase().includes(q) ||
          c.authorName.toLowerCase().includes(q) ||
          (c.topPlayer || '').toLowerCase().includes(q),
      )
      .sort((a, b) => {
        if (sortBy === 'arena') {
          return (
            (b.scoreCount || 0) - (a.scoreCount || 0) ||
            (b.topScore || 0) - (a.topScore || 0) ||
            b.plays - a.plays ||
            b.publishedAt - a.publishedAt
          );
        }
        if (sortBy === 'popular') return b.likes - a.likes || b.plays - a.plays || b.publishedAt - a.publishedAt;
        if (sortBy === 'feedback') return (b.feedbackCount || 0) - (a.feedbackCount || 0) || b.publishedAt - a.publishedAt;
        return b.publishedAt - a.publishedAt;
      });
  }, [cards, query, sortBy]);

  const topThree = useMemo(
    () =>
      [...cards]
        .filter((c) => c.likes > 0 || c.plays > 0 || (c.scoreCount || 0) > 0)
        .sort((a, b) => b.likes - a.likes || (b.scoreCount || 0) - (a.scoreCount || 0) || b.plays - a.plays)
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
    setRecordBanner('');
    setActiveCard(card);
    setFeedbackList(card.feedback || []);
    setLeaderboard([]);
    setSideTab((card.scoreCount || 0) > 0 || (card.topScore || 0) > 0 ? 'leaderboard' : 'feedback');
    setReloadNonce((n) => n + 1);
    onRecordPlay(card.id);

    const [full, db] = await Promise.all([
      ensureCardDetail(card),
      fetchCardDb(card.id).catch(() => ({ leaderboard: [], votes: {} })),
    ]);
    if (full) {
      setActiveCard(full);
      setFeedbackList(full.feedback || []);
    }
    setLeaderboard(db.leaderboard || []);
    if ((db.leaderboard || []).length > 0) setSideTab('leaderboard');
  }

  // 支持从顶部破纪录战报一键直达对应作品抢榜
  useEffect(() => {
    if (!initialCardId) return;
    const hit = cards.find((c) => c.id === initialCardId);
    if (hit) {
      onClearInitialCard?.();
      void openCard(hit);
    }
  }, [initialCardId, cards]);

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

  function handleScoreSubmitted(cardId: string, result: ScoreSubmitResult & { score: number }) {
    setLeaderboard(result.leaderboard || []);
    setSideTab('leaderboard');
    const leader = result.leaderboard?.[0];
    if (leader) {
      onCardScoreUpdated?.(cardId, {
        topScore: leader.score,
        topPlayer: leader.playerName,
        topPlayerId: leader.playerId,
        scoreCount: result.leaderboard.length,
      });
    }
    if (result.isNewRecord) {
      const prevDesc =
        result.prevTop && result.prevTop.playerName !== playerName
          ? `（打破了 ${result.prevTop.playerName} 的 ${result.prevTop.score} 分纪录）`
          : '';
      setRecordBanner(`🏆 新纪录！你以 ${result.score} 分登顶全班榜一${prevDesc}！`);
    }
  }

  async function handleCastVote(category: AwardCategoryKey, cardId: string) {
    const key = `${category}:${cardId}`;
    if (votingBusy) return;
    setVotingBusy(key);
    try {
      const updated = await castAwardVote(category, cardId);
      setAwards(updated);
      const catDef = updated.categories.find((c) => c.key === category);
      const picked = updated.myVotes[category] === cardId;
      const card = cardTitleById.get(cardId);
      setVoteNotice(
        picked
          ? `✅ 已把「${catDef?.icon || ''} ${catDef?.label || ''}」投给《${card?.title || ''}》！`
          : `已取消「${catDef?.label || ''}」投票，可改投其他作品`,
      );
    } catch (err) {
      setVoteNotice(err instanceof Error ? err.message : '投票失败，请稍后重试');
    } finally {
      setVotingBusy('');
    }
  }

  const votingOpen = awards?.status === 'open';
  const awardsRevealed = awards?.status === 'revealed';
  const castCount = awards ? Object.keys(awards.myVotes || {}).length : 0;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6">
        {/* 顶栏：标题 + 排序 + 搜索 */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">全班兴趣卡展厅 · 打榜竞技场</h2>
              <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                共 {cards.length} 件
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              试玩同学作品、挑战全班最高分抢榜一、提改进建议，或点复制做个同款继续魔改！
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
              {(
                [
                  ['popular', '最热'],
                  ['arena', '⚔️ 打榜热战'],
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
                placeholder="搜作品、作者或榜一…"
                className="w-44 rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs outline-none focus:border-slate-900"
              />
            </div>
          </div>
        </div>

        {voteNotice && (
          <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-800">
            {voteNotice}
          </div>
        )}

        {/* 🗳️ 终场全班投票状态栏（老师开启后显示） */}
        {votingOpen && awards && (
          <section className="mt-3 rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-amber-50/70 p-3.5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-indigo-600 text-white">
                  <Vote className="h-4 w-4" />
                </span>
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    🗳️ 全班终场投票已开启！每人 3 票（已投 {castCount}/3，不能投给自己，揭晓前可改票）
                  </div>
                  <div className="text-[11px] text-slate-500">
                    直接在下方任意同学作品卡片底部点对应奖项按钮即可投票 · 全班已有 {awards.totalVoters} 人参与
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {awards.categories.map((cat) => {
                  const votedCardId = awards.myVotes[cat.key];
                  const votedCard = votedCardId ? cardTitleById.get(votedCardId) : undefined;
                  return (
                    <span
                      key={cat.key}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                        votedCard
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'border border-dashed border-slate-300 bg-white text-slate-500'
                      }`}
                    >
                      <span>{cat.icon}</span>
                      <span>{cat.label}：</span>
                      <span className="max-w-[90px] truncate">{votedCard ? votedCard.title : '未投'}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {/* 🏆 全班终场颁奖台（老师点击揭晓后展示） */}
        {awardsRevealed && awards && (
          <section className="mt-3 rounded-2xl border border-amber-300 bg-gradient-to-br from-amber-50 via-yellow-50/60 to-indigo-50/50 p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Crown className="h-5 w-5 text-amber-500" />
                <h3 className="text-sm font-extrabold text-amber-950">🏆 科学营终场颁奖台 · 全班投票获奖名单</h3>
              </div>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                全班共 {awards.totalVoters} 人参与投票
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {awards.categories.map((cat) => {
                const podium = (awards.winners[cat.key] || []).slice(0, 3);
                return (
                  <div key={cat.key} className="rounded-2xl border border-amber-200/80 bg-white/95 p-3.5 shadow-2xs">
                    <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <span className="text-base">{cat.icon}</span>
                      <span>{cat.label}</span>
                    </div>
                    {podium.length === 0 ? (
                      <p className="text-[11px] text-slate-400">该奖项暂无投票记录</p>
                    ) : (
                      <div className="space-y-1.5">
                        {podium.map((entry, idx) => {
                          const targetCard = cardTitleById.get(entry.cardId);
                          return (
                            <button
                              key={entry.cardId}
                              type="button"
                              onClick={() => targetCard && void openCard(targetCard)}
                              className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition ${
                                idx === 0
                                  ? 'border border-amber-300 bg-amber-50/90 font-bold text-slate-900 hover:bg-amber-100/70'
                                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span className="shrink-0">{rankMedal(idx)}</span>
                                <span className="shrink-0">{entry.icon}</span>
                                <span className="truncate">{entry.title}</span>
                                <span className="shrink-0 text-[10px] font-normal text-slate-400">· {entry.authorName}</span>
                              </div>
                              <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-amber-700 shadow-2xs">
                                {entry.votes} 票
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* 紧凑人气榜条 */}
        {!query && cards.length >= 3 && topThree.length > 0 && !awardsRevealed && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200/80 bg-amber-50/50 px-3.5 py-2 text-xs">
            <span className="inline-flex items-center gap-1 font-bold text-amber-800">
              <Trophy className="h-3.5 w-3.5 text-amber-500" /> 人气热榜
            </span>
            {topThree.map((c, idx) => (
              <button
                key={c.id}
                onClick={() => void openCard(c)}
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/70 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-amber-400 hover:text-indigo-700"
              >
                <span className="font-bold text-amber-600">#{idx + 1}</span>
                <span>{c.icon}</span>
                <span className="max-w-[110px] truncate font-semibold">{c.title}</span>
                {typeof c.topScore === 'number' && c.topScore > 0 ? (
                  <span className="text-amber-700">🥇{c.topScore}</span>
                ) : (
                  <span className="text-slate-400">♥{c.likes}</span>
                )}
              </button>
            ))}
          </div>
        )}

        {detailError && <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">{detailError}</p>}

        {/* 紧凑多列自适应网格 */}
        {!filtered.length ? (
          <div className="mt-5 flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white/70 py-14 text-center">
            <p className="text-sm font-medium text-slate-600">这里还没有匹配的作品</p>
            <p className="mt-1 text-xs text-slate-400">做好第一版后，点右下角「发布到展厅」就能让全班同学试玩打榜啦！</p>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] items-start gap-3 pb-10">
            {filtered.map((card) => {
              const isMine = Boolean(currentUserId && card.authorId === currentUserId);
              const hasArenaScore = typeof card.topScore === 'number' && card.topScore > 0 && Boolean(card.topPlayer);
              const iAmChampion = Boolean(
                hasArenaScore &&
                  ((currentUserId && card.topPlayerId === currentUserId) || (!currentUserId && card.topPlayer === playerName)),
              );

              return (
                <article
                  key={card.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_3px_rgba(28,40,62,0.06)] transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md"
                >
                  {/* 可点击主体区 */}
                  <button
                    type="button"
                    disabled={loadingId === card.id}
                    onClick={() => void openCard(card)}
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

                    {/* 榜一战绩条（有分数记录时醒目展示） */}
                    {hasArenaScore && (
                      <div className="flex items-center justify-between gap-1 border-b border-amber-100 bg-amber-50/80 px-3.5 py-1.5 text-[11px]">
                        <span className="truncate font-bold text-amber-900">
                          🥇 榜一：{card.topPlayer} · {card.topScore} 分
                        </span>
                        <span className="shrink-0 text-[10px] font-medium text-amber-700">
                          {card.scoreCount || 1}人打榜
                        </span>
                      </div>
                    )}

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

                  {/* 终场投票快捷按钮（开启投票且不是自己作品时显示） */}
                  {votingOpen && awards && !isMine && (
                    <div className="mx-3 mt-2 flex flex-wrap gap-1 rounded-xl bg-indigo-50/70 p-1.5">
                      {awards.categories.map((cat) => {
                        const selected = awards.myVotes[cat.key] === card.id;
                        const busy = votingBusy === `${cat.key}:${card.id}`;
                        const liveVotes = awards.tally[cat.key]?.[card.id] || 0;
                        return (
                          <button
                            key={cat.key}
                            type="button"
                            disabled={busy}
                            onClick={() => void handleCastVote(cat.key, card.id)}
                            title={selected ? `取消「${cat.label}」投票` : `把「${cat.label}」投给这件作品`}
                            className={`inline-flex flex-1 items-center justify-center gap-0.5 rounded-lg px-1.5 py-1 text-[10px] font-bold transition ${
                              selected
                                ? 'bg-indigo-600 text-white shadow-2xs'
                                : 'bg-white text-slate-700 hover:bg-indigo-100 hover:text-indigo-800'
                            }`}
                          >
                            <span>{cat.icon}</span>
                            <span>{selected ? '已投' : cat.label.slice(1, 3)}</span>
                            {liveVotes > 0 && <span className="opacity-80">{liveVotes}</span>}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* 紧凑底栏操作 */}
                  <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-100 px-3 py-2">
                    <button
                      disabled={loadingId === card.id}
                      onClick={() => void openCard(card)}
                      className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50 ${
                        hasArenaScore && !iAmChampion
                          ? 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700'
                          : 'bg-[#17181C] hover:bg-slate-800'
                      }`}
                    >
                      {hasArenaScore && !iAmChampion ? (
                        <Swords className="h-3 w-3" />
                      ) : iAmChampion ? (
                        <Crown className="h-3 w-3 text-amber-300" />
                      ) : (
                        <Play className="h-3 w-3 fill-current" />
                      )}
                      {loadingId === card.id ? '载入…' : hasArenaScore ? (iAmChampion ? '守擂试玩' : '抢他榜一') : '试玩'}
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
                      onClick={() => void handleRemix(card)}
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
                  <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                    <span>{activeCard.title}</span>
                    {activeCard.versionNumber ? (
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-600">
                        V{activeCard.versionNumber}
                      </span>
                    ) : null}
                    {leaderboard[0] && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                        🥇 榜一：{leaderboard[0].playerName} · {leaderboard[0].score} 分
                      </span>
                    )}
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
                  onClick={() => void downloadCard(activeCard)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" /> 下载
                </button>
                <button
                  onClick={() => void handleRemix(activeCard)}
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

            {recordBanner && (
              <div className="border-b border-amber-300 bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 px-5 py-2 text-center text-xs font-bold text-white shadow-xs">
                {recordBanner}
              </div>
            )}

            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
                {activeCard.html ? (
                  <CardPreviewFrame
                    html={activeCard.html}
                    cardId={activeCard.id}
                    playerName={playerName}
                    deviceMode={deviceMode}
                    reloadNonce={reloadNonce}
                    onScoreSubmitted={(res) => handleScoreSubmitted(activeCard.id, res)}
                  />
                ) : (
                  <div className="text-sm text-slate-500">正在载入作品内容…</div>
                )}
              </div>

              <aside className="flex h-64 w-full flex-col border-t border-slate-200 bg-white lg:h-auto lg:w-80 lg:border-l lg:border-t-0">
                {/* 侧栏双标签：实时排行榜 / 改进建议 */}
                <div className="grid grid-cols-2 border-b border-slate-100 p-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setSideTab('leaderboard')}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl py-2 font-bold transition ${
                      sideTab === 'leaderboard' ? 'bg-amber-50 text-amber-800' : 'text-slate-500 hover:bg-slate-50'
                    }`}
                  >
                    <Trophy className="h-3.5 w-3.5 text-amber-500" />
                    排行榜 ({leaderboard.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSideTab('feedback')}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl py-2 font-bold transition ${
                      sideTab === 'feedback' ? 'bg-indigo-50 text-indigo-700' : 'text-slate-500 hover:bg-slate-50'
                    }`}
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5 text-indigo-500" />
                    提建议 ({feedbackList.length})
                  </button>
                </div>

                {/* 投票期弹窗内快捷投票条 */}
                {votingOpen && awards && !(currentUserId && activeCard.authorId === currentUserId) && (
                  <div className="border-b border-indigo-100 bg-indigo-50/50 px-3 py-2">
                    <div className="mb-1 text-[10px] font-bold text-indigo-800">🗳️ 喜欢这件作品？给它投一票：</div>
                    <div className="flex gap-1">
                      {awards.categories.map((cat) => {
                        const selected = awards.myVotes[cat.key] === activeCard.id;
                        return (
                          <button
                            key={cat.key}
                            type="button"
                            onClick={() => void handleCastVote(cat.key, activeCard.id)}
                            className={`inline-flex flex-1 items-center justify-center gap-0.5 rounded-lg py-1 text-[10px] font-bold transition ${
                              selected
                                ? 'bg-indigo-600 text-white'
                                : 'border border-indigo-200 bg-white text-indigo-800 hover:bg-indigo-100'
                            }`}
                          >
                            {selected && <Check className="h-2.5 w-2.5" />}
                            {cat.icon} {cat.label.slice(1, 3)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {sideTab === 'leaderboard' ? (
                  <div className="flex-1 space-y-2 overflow-y-auto p-3.5">
                    {leaderboard.length === 0 ? (
                      <div className="rounded-xl bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-400">
                        <p className="font-semibold text-slate-600">还没有同学上榜哦</p>
                        <p className="mt-1">
                          试玩通关或结算时会自动同步分数到这里。如果这件作品还没接入排行榜，去隔壁「提建议」催作者加上「全班排行榜」吧！
                        </p>
                      </div>
                    ) : (
                      leaderboard.slice(0, 15).map((entry, idx) => {
                        const isMe =
                          (currentUserId && entry.playerId === currentUserId) ||
                          (!currentUserId && entry.playerName === playerName);
                        return (
                          <div
                            key={entry.id}
                            className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                              idx === 0
                                ? 'border-amber-200 bg-gradient-to-r from-amber-50 to-yellow-50/40'
                                : isMe
                                  ? 'border-indigo-200 bg-indigo-50/60'
                                  : 'border-slate-100 bg-slate-50/70'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="w-6 shrink-0 text-center font-bold">{rankMedal(idx)}</span>
                              <span className="truncate font-semibold text-slate-800">
                                {entry.playerName}
                                {isMe && <span className="ml-1 text-[10px] font-medium text-indigo-600">（我）</span>}
                              </span>
                            </div>
                            <span className="shrink-0 font-mono text-xs font-extrabold text-amber-800">
                              {entry.score}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                ) : (
                  <>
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
                          placeholder="比如：可以加个重力滑块或全班排行榜…"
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
                  </>
                )}
              </aside>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
