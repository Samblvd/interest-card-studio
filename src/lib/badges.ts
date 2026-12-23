import type { CardProject, GalleryFeedbackItem, PulseCardStats } from '../types';

function projectVersionCount(p: CardProject) {
  return p.versions.at(-1)?.versionNumber ?? p.versions.length;
}

export type BadgeCategory = 'start' | 'iterate' | 'craft' | 'social';

export interface BadgeDef {
  id: string;
  icon: string;
  name: string;
  category: BadgeCategory;
  desc: string;
  hint: string;
}

export const BADGE_CATEGORIES: { key: BadgeCategory; label: string; subtitle: string }[] = [
  { key: 'start', label: '创造启程', subtitle: '把想法变成活作品' },
  { key: 'iterate', label: '深度迭代', subtitle: '越改越好玩、越改越硬核' },
  { key: 'craft', label: '抓虫与留档', subtitle: '像工程师一样测试与探索' },
  { key: 'social', label: '展厅共创', subtitle: '和全班同学互玩催更' },
];

export const BADGE_CATALOG: BadgeDef[] = [
  // 1. 创造启程
  {
    id: 'first_spark',
    icon: '🌱',
    name: '破壳而出',
    category: 'start',
    desc: '做出第一个能动手试玩的兴趣卡版本',
    hint: '在输入框写出你的想法，生成第 1 版',
  },
  {
    id: 'polisher',
    icon: '🔧',
    name: '手感打磨师',
    category: 'start',
    desc: '把同一件作品连续迭代到第 3 版',
    hint: '试玩后继续向 AI 提具体改进，累计达到 3 版',
  },
  {
    id: 'branch_explorer',
    icon: '🌌',
    name: '平行宇宙',
    category: 'start',
    desc: '切回任意旧版并分叉出一条新路线',
    hint: '在左侧记录或顶部版本菜单切回旧版，基于它改出新方向',
  },

  // 2. 深度迭代
  {
    id: 'iter_6',
    icon: '🔥',
    name: '迭代达人',
    category: 'iterate',
    desc: '单件作品累计迭代达到 6 版',
    hint: '不断打磨细节、手感或新玩法，冲上 6 版',
  },
  {
    id: 'iter_12',
    icon: '⚡',
    name: '极限工匠',
    category: 'iterate',
    desc: '单件作品累计迭代达到 12 版',
    hint: '把一件心爱作品打磨到第 12 版，冲击全班最肝王',
  },
  {
    id: 'mechanic_upgrade',
    icon: '🧪',
    name: '硬核架构师',
    category: 'iterate',
    desc: '为作品加入进阶机制（滑块/关卡/原理/排行榜）',
    hint: '试试让 AI 加「参数实验室」「关卡编辑器」「原理卡」或「排行榜」',
  },

  // 3. 抓虫与留档
  {
    id: 'bug_fixer',
    icon: '🛠️',
    name: '捕虫猎人',
    category: 'craft',
    desc: '发现运行或试玩问题并成功修复迭代',
    hint: '遇到报错点「让 AI 自动修复」，或在迭代中修好一个 Bug',
  },
  {
    id: 'milestone_star',
    icon: '⭐',
    name: '留档收藏家',
    category: 'craft',
    desc: '给满意的版本点星标，并下载网页备份到本机',
    hint: '在迭代记录给版本点 ⭐ 星标，并点一次「下载网页」',
  },
  {
    id: 'multi_creator',
    icon: '🧩',
    name: '跨界多面手',
    category: 'craft',
    desc: '创作至少 2 件作品，或在展厅做同款二创魔改',
    hint: '点顶部「新建」开启第二个脑洞，或去展厅「做个同款」',
  },

  // 4. 展厅共创
  {
    id: 'gallery_debut',
    icon: '🏛️',
    name: '登上展厅',
    category: 'social',
    desc: '把作品发布到全班展厅，邀请同学试玩',
    hint: '点击右下角「发布到展厅」展示你的作品',
  },
  {
    id: 'peer_reviewer',
    icon: '💬',
    name: '毒舌测试官',
    category: 'social',
    desc: '去展厅试玩并给同学留下至少 2 条改进建议',
    hint: '进「全班展厅」试玩同学作品，写出至少 2 条真诚建议',
  },
  {
    id: 'feedback_adopter',
    icon: '🤝',
    name: '听劝进化王',
    category: 'social',
    desc: '采纳同学的改进建议并迭代出新版或更新展厅',
    hint: '点开右上角「同学建议」，采纳一条建议改出新版',
  },
];

export interface BadgeActionFlags {
  unlocked: string[];
  downloaded: boolean;
  branched: boolean;
  remixed: boolean;
  bugFixed: boolean;
  adoptedFeedback: boolean;
  updatedAfterAdopt: boolean;
}

const EMPTY_FLAGS: BadgeActionFlags = {
  unlocked: [],
  downloaded: false,
  branched: false,
  remixed: false,
  bugFixed: false,
  adoptedFeedback: false,
  updatedAfterAdopt: false,
};

export function loadBadgeFlags(storageKey: string): BadgeActionFlags {
  try {
    const raw = localStorage.getItem(storageKey + ':badges');
    if (!raw) return { ...EMPTY_FLAGS, unlocked: [] };
    const parsed = JSON.parse(raw);
    return {
      unlocked: Array.isArray(parsed?.unlocked) ? parsed.unlocked.filter((x: unknown) => typeof x === 'string') : [],
      downloaded: Boolean(parsed?.downloaded),
      branched: Boolean(parsed?.branched),
      remixed: Boolean(parsed?.remixed),
      bugFixed: Boolean(parsed?.bugFixed),
      adoptedFeedback: Boolean(parsed?.adoptedFeedback),
      updatedAfterAdopt: Boolean(parsed?.updatedAfterAdopt),
    };
  } catch {
    return { ...EMPTY_FLAGS, unlocked: [] };
  }
}

export function saveBadgeFlags(storageKey: string, flags: BadgeActionFlags) {
  try {
    localStorage.setItem(storageKey + ':badges', JSON.stringify(flags));
  } catch {}
}

export function evaluateBadges(params: {
  projects: CardProject[];
  flags: BadgeActionFlags;
  myCards: PulseCardStats[];
  feedbackByCard: Record<string, GalleryFeedbackItem[]>;
  feedbackGivenCount: number;
  feedbackAdoptedCount: number;
}): Set<string> {
  const { projects, flags, myCards, feedbackByCard, feedbackGivenCount, feedbackAdoptedCount } = params;
  const unlocked = new Set<string>(flags.unlocked);

  const maxProjectVersions = projects.reduce((m, p) => Math.max(m, projectVersionCount(p)), 0);
  const nonEmptyProjects = projects.filter((p) => p.versions.length > 0).length;

  let hasBranch = flags.branched;
  let hasMechanic = false;
  let hasStarred = false;
  let hasBugPromptFix = flags.bugFixed;

  for (const p of projects) {
    const numMap = new Map(p.versions.map((v) => [v.id, v.versionNumber ?? 0]));
    for (const v of p.versions) {
      if (v.starred) hasStarred = true;
      if (v.parentId) {
        const pNum = numMap.get(v.parentId) ?? 0;
        const vNum = v.versionNumber ?? 0;
        if (pNum > 0 && vNum > 0 && pNum + 1 !== vNum) hasBranch = true;
      }
      if (/滑块|参数实验室|关卡编辑|自定义关卡|排行榜|背后.*原理|原理卡|边界测试/i.test(v.prompt)) {
        hasMechanic = true;
      }
      if (v.html && (/<input[^>]*type=["']?range/i.test(v.html) || /CardStudio\.(?:submitScore|vote)/i.test(v.html))) {
        hasMechanic = true;
      }
      if (/修复|修好|bug|报错|穿模|穿墙|卡死/i.test(v.prompt) && (v.versionNumber ?? 0) >= 2) {
        hasBugPromptFix = true;
      }
    }
  }

  const hasPublished = projects.some((p) => Boolean(p.publishedGalleryId)) || myCards.length > 0;
  const hasResolvedFeedback = Object.values(feedbackByCard).some((list) => list.some((f) => f.resolved));

  if (maxProjectVersions >= 1) unlocked.add('first_spark');
  if (maxProjectVersions >= 3) unlocked.add('polisher');
  if (hasBranch) unlocked.add('branch_explorer');
  if (maxProjectVersions >= 6) unlocked.add('iter_6');
  if (maxProjectVersions >= 12) unlocked.add('iter_12');
  if (hasMechanic) unlocked.add('mechanic_upgrade');
  if (hasBugPromptFix) unlocked.add('bug_fixer');
  if (hasStarred && flags.downloaded) unlocked.add('milestone_star');
  if (nonEmptyProjects >= 2 || flags.remixed) unlocked.add('multi_creator');
  if (hasPublished) unlocked.add('gallery_debut');
  if (feedbackGivenCount >= 2) unlocked.add('peer_reviewer');
  if (flags.updatedAfterAdopt || (feedbackAdoptedCount >= 1 && maxProjectVersions >= 2) || (hasResolvedFeedback && hasPublished)) {
    unlocked.add('feedback_adopter');
  }

  return unlocked;
}

export function getCreatorRank(unlockedCount: number): { icon: string; title: string } {
  if (unlockedCount >= 10) return { icon: '👑', title: '科学营传说工匠' };
  if (unlockedCount >= 7) return { icon: '🏆', title: '首席产品架构师' };
  if (unlockedCount >= 4) return { icon: '🔥', title: '进阶迭代创客' };
  if (unlockedCount >= 2) return { icon: '🔧', title: '工坊探索者' };
  return { icon: '🌱', title: '初入工坊' };
}
