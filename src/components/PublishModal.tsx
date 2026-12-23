import { useState } from 'react';
import { Check, Trophy, X } from 'lucide-react';
import type { CardDatabaseState } from '../types';

const EMOJI_CHOICES = ['🧙', '✨', '🎋', '🦠', '📜', '⚽', '⚡', '🎮', '🧪', '🚀', '🎯', '🦊'];

interface PublishModalProps {
  open: boolean;
  busy: boolean;
  error: string;
  audience: string;
  initialTitle: string;
  initialIcon: string;
  initialDesc: string;
  versionNumber: number;
  onClose: () => void;
  onConfirm: (payload: { title: string; icon: string; description: string }) => void;
}

export function PublishModal({
  open,
  busy, error, audience,
  initialTitle,
  initialIcon,
  initialDesc,
  versionNumber,
  onClose,
  onConfirm,
}: PublishModalProps) {
  const [title, setTitle] = useState(initialTitle);
  const [icon, setIcon] = useState(initialIcon || '✨');
  const [description, setDescription] = useState(initialDesc);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">发布到展厅</h3>
            <p className="mt-0.5 text-xs text-slate-500">当前发布版本：V{versionNumber} · {audience}可试玩、复制和下载，请勿包含个人信息</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">选一个封面图标</label>
            <div className="mt-2 flex flex-wrap gap-2">
              {EMOJI_CHOICES.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() => setIcon(e)}
                  className={`flex h-9 w-9 items-center justify-center rounded-xl border text-lg transition ${
                    icon === e
                      ? 'border-slate-900 bg-slate-900/5 ring-2 ring-slate-900/15'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {e}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">兴趣卡名称（最多 20 字）</label>
            <input
              value={title}
              maxLength={20}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="比如：霍格沃茨四学院闯关赛"
              className="mt-1.5 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-slate-900"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">一句话介绍玩法</label>
            <textarea
              value={description}
              maxLength={80}
              rows={3}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="告诉同学这张卡片怎么玩、有什么彩蛋！"
              className="mt-1.5 w-full resize-none rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-slate-900"
            />
          </div>
        </div>

        {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            先取消
          </button>
          <button
            type="button"
            disabled={busy || !title.trim()}
            onClick={() =>
              onConfirm({
                title: title.trim(),
                icon,
                description: description.trim() || '快来试试我用 AI 做的互动兴趣卡！',
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#17181C] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" />
            {busy ? '正在发布…' : '确认发布'}
          </button>
        </div>
      </div>
    </div>
  );
}

interface DataModalProps {
  open: boolean;
  cardTitle: string;
  dbState: CardDatabaseState;
  onClose: () => void;
}

export function CardDataModal({ open, cardTitle, dbState, onClose }: DataModalProps) {
  if (!open) return null;
  const voteEntries = Object.entries(dbState.votes).sort((a, b) => b[1] - a[1]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-500" />
            <h3 className="text-sm font-bold text-slate-900">实时互动数据 · {cardTitle}</h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-1 text-[11px] text-slate-400">
          显示当前卡片已提交的分数和投票。
        </p>

        <div className="mt-4">
          <div className="text-xs font-bold text-slate-700">🏅 排行榜记录（{dbState.leaderboard.length} 条）</div>
          {dbState.leaderboard.length === 0 ? (
            <div className="mt-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-400">
              还没有成绩记录，快在右边试玩通关提交一个分数吧！
            </div>
          ) : (
            <div className="mt-2 max-h-44 space-y-1.5 overflow-y-auto">
              {dbState.leaderboard.slice(0, 10).map((row, idx) => (
                <div
                  key={row.id}
                  className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                >
                  <span className="font-medium text-slate-700">
                    #{idx + 1} {row.playerName}
                    {row.group ? <span className="ml-1.5 text-slate-400">({row.group})</span> : null}
                  </span>
                  <span className="font-bold text-amber-600">{row.score} 分</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-4">
          <div className="text-xs font-bold text-slate-700">🗳️ 阵营 / 投票统计</div>
          {voteEntries.length === 0 ? (
            <div className="mt-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-400">暂无投票数据</div>
          ) : (
            <div className="mt-2 space-y-1.5">
              {voteEntries.map(([option, count]) => (
                <div key={option} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs">
                  <span className="text-slate-700">{option}</span>
                  <span className="font-bold text-violet-600">{count} 票</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
