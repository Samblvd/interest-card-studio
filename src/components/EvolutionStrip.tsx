import { Award, Check } from 'lucide-react';
import { BADGE_CATALOG } from '../lib/badges';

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
