import type { CardProject, GalleryFeedbackItem, PulseCardStats } from '../types';

function projectVersionCount(p: CardProject) {
  return p.versions.at(-1)?.versionNumber ?? p.versions.length;
}

export type BadgeCategory = 'start' | 'iterate' | 'craft' | 'interact' | 'social' | 'honor';

export interface BadgeDef {
  id: string;
  icon: string;
  name: string;
  category: BadgeCategory;
  desc: string;
  hint: string;
  teacherOnly?: boolean;
}

export const BADGE_CATEGORIES: { key: BadgeCategory; label: string; subtitle: string; teacherOnly?: boolean }[] = [
  { key: 'start', label: '创造启程', subtitle: '把脑洞变成能玩的活作品' },
  { key: 'iterate', label: '深度迭代', subtitle: '突破瓶颈、越改越硬核' },
  { key: 'craft', label: '挑刺与打磨', subtitle: '像产品经理和工程师一样打磨细节' },
  { key: 'interact', label: '全班互玩', subtitle: '逛展厅、试玩、点赞、提建议' },
  { key: 'social', label: '人气与共创', subtitle: '发布展示、二创魔改、听劝进化' },
  {
    key: 'honor',
    label: '👑 老师亲授荣誉',
    subtitle: '完成挑战或课堂表现突出，向老师申请或由老师现场颁发',
    teacherOnly: true,
  },
];

export const BADGE_CATALOG: BadgeDef[] = [
  // 1. 创造启程（4 枚）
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
  {
    id: 'gallery_updater',
    icon: '🔄',
    name: '持续更新者',
    category: 'start',
    desc: '发布到展厅后继续迭代并更新展厅版本',
    hint: '作品发布后继续打磨新版，再点一次「更新展厅」',
  },

  // 2. 深度迭代（5 枚）
  {
    id: 'iter_6',
    icon: '🔥',
    name: '迭代达人',
    category: 'iterate',
    desc: '单件作品累计迭代达到 6 版',
    hint: '不断打磨细节、手感或新玩法，冲上 6 版',
  },
  {
    id: 'iter_10',
    icon: '🚀',
    name: '进阶工匠',
    category: 'iterate',
    desc: '单件作品累计迭代达到 10 版',
    hint: '突破中段瓶颈，把作品推进到第 10 版！',
  },
  {
    id: 'iter_15',
    icon: '⚡',
    name: '极限工匠',
    category: 'iterate',
    desc: '单件作品累计迭代达到 15 版',
    hint: '把一件心爱作品打磨到第 15 版，冲击全班最肝王',
  },
  {
    id: 'mechanic_upgrade',
    icon: '🧪',
    name: '硬核架构师',
    category: 'iterate',
    desc: '为作品加入进阶机制（滑块/关卡/原理/排行榜）',
    hint: '试试让 AI 加「参数实验室」「关卡编辑器」「原理卡」或「排行榜」',
  },
  {
    id: 'mode_expander',
    icon: '🎭',
    name: '玩法破圈师',
    category: 'iterate',
    desc: '为作品拓展出全新模式、Boss 阶段、图鉴或隐藏彩蛋',
    hint: '试试给作品加上「无尽/限时模式」「Boss 阶段」「图鉴收集」或「战绩复盘」',
  },

  // 3. 挑刺与打磨（5 枚）
  {
    id: 'bug_fixer',
    icon: '🛠️',
    name: '捕虫猎人',
    category: 'craft',
    desc: '发现运行或试玩问题并成功修复迭代',
    hint: '遇到报错点「让 AI 自动修复」，或在迭代中修好一个 Bug',
  },
  {
    id: 'bug_terminator',
    icon: '🛡️',
    name: '排雷专家',
    category: 'craft',
    desc: '累计排查并修复至少 3 次 Bug 或边界问题',
    hint: '主动做极端测试、发现并累计修好 3 个以上问题',
  },
  {
    id: 'critique_seeker',
    icon: '🕵️',
    name: '虚心挑刺者',
    category: 'craft',
    desc: '请 AI 挑刺诊断作品，并采纳其中一条完成迭代',
    hint: '点输入框上方的「请 AI 挑刺」，选一条建议迭代新版',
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
    name: '脑洞多面手',
    category: 'craft',
    desc: '独立创作至少 2 件不同的兴趣卡作品',
    hint: '点顶部「新建」开启第二个全新脑洞并做出第 1 版',
  },

  // 4. 全班互玩（6 枚 — 强烈鼓励同学互动）
  {
    id: 'explorer_play',
    icon: '🕹️',
    name: '展厅巡礼官',
    category: 'interact',
    desc: '在全班展厅试玩至少 3 件同学的作品',
    hint: '点进「展厅」，试玩 3 件不同同学发布的作品',
  },
  {
    id: 'grand_explorer',
    icon: '🧭',
    name: '全班体验王',
    category: 'interact',
    desc: '在全班展厅试玩至少 8 件同学的作品',
    hint: '逛遍全班展厅，试玩 8 件不同同学的作品！',
  },
  {
    id: 'cheerleader',
    icon: '❤️',
    name: '热情点赞王',
    category: 'interact',
    desc: '在全班展厅为至少 3 件同学的作品点赞加油',
    hint: '在展厅里给 3 件你觉得好玩的同学作品点亮红心',
  },
  {
    id: 'super_fan',
    icon: '💖',
    name: '超级拉拉队',
    category: 'interact',
    desc: '在全班展厅累计为 8 件同学的作品点赞鼓掌',
    hint: '发现更多闪光点，给 8 件同学作品送出红心',
  },
  {
    id: 'peer_reviewer',
    icon: '💬',
    name: '毒舌测试官',
    category: 'interact',
    desc: '去展厅试玩并给同学留下至少 2 条改进建议',
    hint: '在展厅试玩同学作品时，写下 2 条具体的改进点子',
  },
  {
    id: 'super_reviewer',
    icon: '🧐',
    name: '金牌品鉴师',
    category: 'interact',
    desc: '累计给同学留下至少 5 条真诚的改进建议',
    hint: '多逛逛展厅，给 5 个作品或场景留下你的好点子',
  },

  // 5. 人气与共创（4 枚 — 发布与正反馈闭环）
  {
    id: 'gallery_debut',
    icon: '🏛️',
    name: '登上展厅',
    category: 'social',
    desc: '把作品发布到全班展厅，邀请同学试玩',
    hint: '点击右下角「发布到展厅」展示你的作品',
  },
  {
    id: 'remix_master',
    icon: '🧬',
    name: '二创魔改师',
    category: 'social',
    desc: '从展厅「做个同款」并魔改出自己的新版本',
    hint: '在展厅挑一个作品点「做个同款」，再向 AI 提改动做出新版',
  },
  {
    id: 'feedback_adopter',
    icon: '🤝',
    name: '听劝进化王',
    category: 'social',
    desc: '采纳同学的改进建议并迭代出新版或更新展厅',
    hint: '点开右上角「同学建议」，采纳一条建议改出新版',
  },
  {
    id: 'crowd_favorite',
    icon: '🎉',
    name: '人气小爆款',
    category: 'social',
    desc: '发布的作品被试玩满 5 次，或收获 3 个点赞',
    hint: '不断打磨作品并更新到展厅，吸引更多同学试玩点赞',
  },

  // 6. 老师亲授荣誉（6 枚 — 必须由老师审批或现场颁发）
  {
    id: 'teacher_wild_idea',
    icon: '🤯',
    name: '最离谱脑洞奖',
    category: 'honor',
    desc: '创意天马行空、让人眼前一亮，获老师亲授认证',
    hint: '做出让全班拍案叫绝的脑洞作品，向老师申请认证！',
    teacherOnly: true,
  },
  {
    id: 'teacher_best_playable',
    icon: '🎮',
    name: '最上头玩法奖',
    category: 'honor',
    desc: '手感顺滑、玩法上头，试玩根本停不下来',
    hint: '把交互手感和爽感打磨到极致，邀请老师试玩并申请！',
    teacherOnly: true,
  },
  {
    id: 'teacher_science_spirit',
    icon: '🔬',
    name: '科学探究之星',
    category: 'honor',
    desc: '巧妙融入科学原理、物理模拟或可调实验参数',
    hint: '把有趣的科学规律做成可动手实验的作品，向老师申请！',
    teacherOnly: true,
  },
  {
    id: 'teacher_helper',
    icon: '🌟',
    name: '最佳热心助教',
    category: 'honor',
    desc: '热心帮同学排错、提高质量建议或分享好思路',
    hint: '在课堂上积极帮助身边同学解决难题，可向老师申请！',
    teacherOnly: true,
  },
  {
    id: 'teacher_stage_star',
    icon: '🎤',
    name: '大屏分享之星',
    category: 'honor',
    desc: '走上讲台或通过大屏向全班展示自己的作品与迭代故事',
    hint: '勇敢报名大屏展示环节，分享你的创作和踩坑心得！',
    teacherOnly: true,
  },
  {
    id: 'teacher_breakthrough',
    icon: '🏆',
    name: '突破自我奖',
    category: 'honor',
    desc: '从卡壳报错一路死磕到惊艳成品，展现极佳韧性',
    hint: '完成一次让你自己都很骄傲的大升级，告诉老师来领奖！',
    teacherOnly: true,
  },
];

export const TEACHER_BADGE_CATALOG = BADGE_CATALOG.filter((b) => b.teacherOnly);

export interface BadgeActionFlags {
  unlocked: string[];
  downloaded: boolean;
  branched: boolean;
  remixed: boolean;
  remixedAndIterated: boolean;
  bugFixed: boolean;
  bugFixCount: number;
  adoptedFeedback: boolean;
  updatedAfterAdopt: boolean;
  galleryUpdated: boolean;
  usedCritique: boolean;
}

const EMPTY_FLAGS: BadgeActionFlags = {
  unlocked: [],
  downloaded: false,
  branched: false,
  remixed: false,
  remixedAndIterated: false,
  bugFixed: false,
  bugFixCount: 0,
  adoptedFeedback: false,
  updatedAfterAdopt: false,
  galleryUpdated: false,
  usedCritique: false,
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
      remixedAndIterated: Boolean(parsed?.remixedAndIterated),
      bugFixed: Boolean(parsed?.bugFixed),
      bugFixCount: Math.max(0, Number(parsed?.bugFixCount || (parsed?.bugFixed ? 1 : 0))),
      adoptedFeedback: Boolean(parsed?.adoptedFeedback),
      updatedAfterAdopt: Boolean(parsed?.updatedAfterAdopt),
      galleryUpdated: Boolean(parsed?.galleryUpdated),
      usedCritique: Boolean(parsed?.usedCritique),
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

const TEACHER_ONLY_ID_SET = new Set(TEACHER_BADGE_CATALOG.map((b) => b.id));
const VALID_BADGE_ID_SET = new Set(BADGE_CATALOG.map((b) => b.id));

export function evaluateBadges(params: {
  projects: CardProject[];
  flags: BadgeActionFlags;
  myCards: PulseCardStats[];
  feedbackByCard: Record<string, GalleryFeedbackItem[]>;
  feedbackGivenCount: number;
  feedbackAdoptedCount: number;
  peersPlayedCount?: number;
  peersLikedCount?: number;
  awardedBadges?: string[];
}): Set<string> {
  const {
    projects,
    flags,
    myCards,
    feedbackByCard,
    feedbackGivenCount,
    feedbackAdoptedCount,
    peersPlayedCount = 0,
    peersLikedCount = 0,
    awardedBadges = [],
  } = params;
  // 历史已解锁自动徽章永久保留；老师亲授徽章以服务端 awardedBadges 为准
  const unlocked = new Set<string>(
    flags.unlocked.filter((id) => VALID_BADGE_ID_SET.has(id) && !TEACHER_ONLY_ID_SET.has(id)),
  );
  for (const id of awardedBadges) {
    if (TEACHER_ONLY_ID_SET.has(id)) unlocked.add(id);
  }

  const maxProjectVersions = projects.reduce((m, p) => Math.max(m, projectVersionCount(p)), 0);
  const nonEmptyProjects = projects.filter((p) => p.versions.length > 0).length;

  let hasBranch = flags.branched;
  let hasMechanic = false;
  let hasModeExpansion = false;
  let hasStarred = false;
  let promptBugFixes = 0;
  let hasRemixedAndIterated = flags.remixedAndIterated;

  for (const p of projects) {
    const numMap = new Map(p.versions.map((v) => [v.id, v.versionNumber ?? 0]));
    const isRemixProject = p.versions.some((v) => v.prompt.startsWith('从展厅复制「'));
    if (isRemixProject && projectVersionCount(p) >= 2) hasRemixedAndIterated = true;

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
      if (/新模式|无尽模式|限时|Boss|大招|图鉴|彩蛋|狂暴|随机事件|复盘|评价|成就|皮肤|关卡/i.test(v.prompt) && (v.versionNumber ?? 0) >= 2) {
        hasModeExpansion = true;
      }
      if (/修复|修好|bug|报错|穿模|穿墙|卡死|边界/i.test(v.prompt) && (v.versionNumber ?? 0) >= 2) {
        promptBugFixes += 1;
      }
    }
  }

  const totalBugFixes = Math.max(flags.bugFixCount || 0, flags.bugFixed ? 1 : 0, promptBugFixes);
  const hasPublished = projects.some((p) => Boolean(p.publishedGalleryId)) || myCards.length > 0;
  const hasResolvedFeedback = Object.values(feedbackByCard).some((list) => list.some((f) => f.resolved));
  const maxPlays = myCards.reduce((m, c) => Math.max(m, Number(c.plays || 0)), 0);
  const maxLikes = myCards.reduce((m, c) => Math.max(m, Number(c.likes || 0)), 0);

  // 1. 创造启程（4）
  if (maxProjectVersions >= 1) unlocked.add('first_spark');
  if (maxProjectVersions >= 3) unlocked.add('polisher');
  if (hasBranch) unlocked.add('branch_explorer');
  if (flags.galleryUpdated) unlocked.add('gallery_updater');

  // 2. 深度迭代（5）
  if (maxProjectVersions >= 6) unlocked.add('iter_6');
  if (maxProjectVersions >= 10) unlocked.add('iter_10');
  if (maxProjectVersions >= 15) unlocked.add('iter_15');
  if (hasMechanic) unlocked.add('mechanic_upgrade');
  if (hasModeExpansion) unlocked.add('mode_expander');

  // 3. 挑刺与打磨（5）
  if (totalBugFixes >= 1) unlocked.add('bug_fixer');
  if (totalBugFixes >= 3) unlocked.add('bug_terminator');
  if (flags.usedCritique) unlocked.add('critique_seeker');
  if (hasStarred && flags.downloaded) unlocked.add('milestone_star');
  if (nonEmptyProjects >= 2) unlocked.add('multi_creator');

  // 4. 全班互玩（6）
  if (peersPlayedCount >= 3) unlocked.add('explorer_play');
  if (peersPlayedCount >= 8) unlocked.add('grand_explorer');
  if (peersLikedCount >= 3) unlocked.add('cheerleader');
  if (peersLikedCount >= 8) unlocked.add('super_fan');
  if (feedbackGivenCount >= 2) unlocked.add('peer_reviewer');
  if (feedbackGivenCount >= 5) unlocked.add('super_reviewer');

  // 5. 人气与共创（4）
  if (hasPublished) unlocked.add('gallery_debut');
  if (hasRemixedAndIterated) unlocked.add('remix_master');
  if (flags.updatedAfterAdopt || (feedbackAdoptedCount >= 1 && maxProjectVersions >= 2) || (hasResolvedFeedback && hasPublished)) {
    unlocked.add('feedback_adopter');
  }
  if (maxPlays >= 5 || maxLikes >= 3) unlocked.add('crowd_favorite');

  return unlocked;
}

export function getCreatorRank(unlockedCount: number): { icon: string; title: string } {
  if (unlockedCount >= 24) return { icon: '👑', title: '科学营传说工匠' };
  if (unlockedCount >= 18) return { icon: '🏆', title: '首席产品架构师' };
  if (unlockedCount >= 12) return { icon: '🌟', title: '展厅人气创作者' };
  if (unlockedCount >= 7) return { icon: '🔥', title: '进阶迭代创客' };
  if (unlockedCount >= 3) return { icon: '🔧', title: '工坊探索者' };
  return { icon: '🌱', title: '初入工坊' };
}
