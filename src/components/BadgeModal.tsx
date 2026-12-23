import { useState } from 'react';
import { Award, Check, Clock, Crown, Lock, Send, X } from 'lucide-react';
import { BADGE_CATALOG, BADGE_CATEGORIES, getCreatorRank } from '../lib/badges';
import type { BadgeRequestItem } from '../types';

interface BadgeModalProps {
  open: boolean;
  unlockedIds: Set<string>;
  badgeRequests?: BadgeRequestItem[];
  onApplyTeacherBadge?: (badgeId: string, reason: string) => Promise<void>;
  onClose: () => void;
}

export function BadgeModal({
  open,
  unlockedIds,
  badgeRequests = [],
  onApplyTeacherBadge,
  onClose,
}: BadgeModalProps) {
  const [applyingId, setApplyingId] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [applyError, setApplyError] = useState('');

  if (!open) return null;

  const total = BADGE_CATALOG.length;
  const count = BADGE_CATALOG.filter((b) => unlockedIds.has(b.id)).length;
  const rank = getCreatorRank(count);
  const pct = Math.round((count / total) * 100);

  async function submitApplication(badgeId: string) {
    if (!onApplyTeacherBadge || submitting) return;
    const trimmed = reason.trim();
    if (trimmed.length < 2) {
      setApplyError('请用一句话告诉老师你的亮点或完成情况哦');
      return;
    }
    setSubmitting(true);
    setApplyError('');
    try {
      await onApplyTeacherBadge(badgeId, trimmed);
      setApplyingId('');
      setReason('');
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : '提交申请失败，请稍后重试');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 backdrop-blur-xs sm:p-4">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 bg-gradient-to-r from-indigo-50/80 via-white to-amber-50/70 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-100 text-2xl shadow-xs">
              {rank.icon}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">工坊徽章册</h3>
                <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                  {rank.title}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                已点亮 <strong className="text-indigo-600">{count}</strong> / {total} 枚徽章（含 6 枚老师亲授荣誉，需向老师申请或由老师现场颁发）
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-slate-100 px-6 py-2.5">
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-violet-500 to-amber-500 transition-all duration-500"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {BADGE_CATEGORIES.map((cat) => {
            const items = BADGE_CATALOG.filter((b) => b.category === cat.key);
            const catDone = items.filter((b) => unlockedIds.has(b.id)).length;
            return (
              <section key={cat.key}>
                <div className="mb-2.5 flex items-baseline justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className={`text-xs font-bold ${cat.teacherOnly ? 'text-amber-800' : 'text-slate-800'}`}>
                      {cat.label}
                    </h4>
                    <span className="text-[11px] text-slate-400">{cat.subtitle}</span>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-400">
                    {catDone}/{items.length}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {items.map((badge) => {
                    const done = unlockedIds.has(badge.id);
                    const pendingReq = badge.teacherOnly
                      ? badgeRequests.find((r) => r.badgeId === badge.id && r.status === 'pending')
                      : undefined;
                    const rejectedReq = badge.teacherOnly
                      ? badgeRequests.find((r) => r.badgeId === badge.id && r.status === 'rejected')
                      : undefined;
                    const isApplying = applyingId === badge.id;

                    return (
                      <div
                        key={badge.id}
                        className={`relative flex flex-col justify-between rounded-2xl border p-3.5 transition ${
                          done
                            ? badge.teacherOnly
                              ? 'border-amber-300 bg-gradient-to-br from-amber-50 via-yellow-50/70 to-orange-50/40 shadow-sm'
                              : 'border-amber-200 bg-gradient-to-br from-amber-50/70 via-white to-indigo-50/40 shadow-xs'
                            : badge.teacherOnly
                              ? 'border-amber-200/70 bg-amber-50/25'
                              : 'border-slate-200/80 bg-slate-50/60 opacity-80'
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={`flex h-10 w-10 items-center justify-center rounded-xl text-xl ${
                                done
                                  ? 'bg-amber-100/90'
                                  : badge.teacherOnly
                                    ? 'bg-amber-100/60'
                                    : 'bg-slate-200/70 grayscale'
                              }`}
                            >
                              {badge.icon}
                            </span>
                            {done ? (
                              <span
                                className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  badge.teacherOnly
                                    ? 'bg-amber-200/90 text-amber-900'
                                    : 'bg-emerald-100 text-emerald-700'
                                }`}
                              >
                                {badge.teacherOnly ? <Crown className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                                {badge.teacherOnly ? '老师已亲授' : '已解锁'}
                              </span>
                            ) : pendingReq ? (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                                <Clock className="h-2.5 w-2.5" /> 待老师确认
                              </span>
                            ) : badge.teacherOnly ? (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100/80 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                                需老师审批
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-slate-200/80 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                                <Lock className="h-2.5 w-2.5" /> 待解锁
                              </span>
                            )}
                          </div>

                          <div className="mt-2.5">
                            <div className={`text-xs font-bold ${done ? 'text-slate-900' : 'text-slate-700'}`}>
                              {badge.name}
                            </div>
                            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                              {done ? badge.desc : badge.hint}
                            </p>
                          </div>
                        </div>

                        {badge.teacherOnly && !done && onApplyTeacherBadge && (
                          <div className="mt-2.5 border-t border-amber-100 pt-2">
                            {pendingReq ? (
                              <p className="text-[11px] text-indigo-600">
                                已提交理由：「{pendingReq.reason}」，等老师巡场或看板审批即可点亮！
                              </p>
                            ) : isApplying ? (
                              <div className="space-y-1.5">
                                <input
                                  value={reason}
                                  maxLength={120}
                                  onChange={(e) => {
                                    setReason(e.target.value);
                                    setApplyError('');
                                  }}
                                  placeholder="一句话说说你的作品亮点或表现…"
                                  className="w-full rounded-lg border border-amber-200 bg-white px-2 py-1 text-[11px] text-slate-800 outline-none focus:border-amber-500"
                                />
                                {applyError && <p className="text-[10px] text-rose-600">{applyError}</p>}
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => {
                                      setApplyingId('');
                                      setReason('');
                                      setApplyError('');
                                    }}
                                    className="rounded-lg px-2 py-1 text-[11px] text-slate-500 hover:bg-slate-100"
                                  >
                                    取消
                                  </button>
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => void submitApplication(badge.id)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                                  >
                                    <Send className="h-2.5 w-2.5" /> {submitting ? '提交中…' : '提交申请'}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setApplyingId(badge.id);
                                  setReason('');
                                  setApplyError('');
                                }}
                                className="w-full rounded-xl border border-amber-300 bg-white py-1.5 text-[11px] font-semibold text-amber-800 transition hover:bg-amber-50"
                              >
                                {rejectedReq ? '继续打磨后再次申请' : '🙋 向老师申请'}
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface EvolutionStripProps {
  projectTotalVersions: number;
  isPublished: boolean;
  unlockedIds: Set<string>;
  onOpenBadges: () => void;
}

export function EvolutionStrip({
  projectTotalVersions,
  isPublished,
  unlockedIds,
  onOpenBadges,
}: EvolutionStripProps) {
  const steps = [
    { label: 'V1 跑起来', done: projectTotalVersions >= 1 },
    { label: 'V3 打磨', done: projectTotalVersions >= 3 },
    { label: 'V6 进阶', done: projectTotalVersions >= 6 },
    { label: '展厅', done: isPublished || unlockedIds.has('gallery_debut') },
    { label: '听劝升级', done: unlockedIds.has('feedback_adopter') },
  ];

  return (
    <button
      type="button"
      onClick={onOpenBadges}
      title={`查看全部 ${BADGE_CATALOG.length} 枚可收集徽章`}
      className="flex w-full items-center justify-between gap-1.5 border-b border-slate-100 bg-slate-50/80 px-3.5 py-2 text-left transition hover:bg-indigo-50/50"
    >
      <div className="flex flex-wrap items-center gap-1">
        {steps.map((s) => (
          <span
            key={s.label}
            className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
              s.done ? 'bg-indigo-600 text-white' : 'bg-white text-slate-400 ring-1 ring-slate-200'
            }`}
          >
            {s.done && <Check className="h-2.5 w-2.5" />}
            {s.label}
          </span>
        ))}
      </div>
      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold text-amber-700">
        <Award className="h-3.5 w-3.5 text-amber-500" />
        {unlockedIds.size}/{BADGE_CATALOG.length}
      </span>
    </button>
  );
}
