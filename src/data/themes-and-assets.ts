import type { AssetItem, CapabilityItem, ReferenceNote, ThemePreset } from '../types';

function toSvgDataUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg.trim())}`;
}

function makeAsset(
  id: string,
  name: string,
  category: AssetItem['category'],
  themeIds: AssetItem['themeIds'],
  description: string,
  svg: string,
): AssetItem {
  return {
    id,
    name,
    category,
    themeIds,
    description,
    svg,
    dataUri: toSvgDataUri(svg),
  };
}

export const BUILTIN_ASSETS: AssetItem[] = [
  // 通用百搭视觉背景（任何题材都能套用）
  makeAsset(
    'bg-starfield',
    '璀璨星轨背景',
    'background',
    ['free', 'magic-academy', 'science-museum', 'campus-fun'],
    '深邃夜空与金色星轨底纹（通用百搭）',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#0B1026"/>
          <stop offset="55%" stop-color="#1D1B4B"/>
          <stop offset="100%" stop-color="#311042"/>
        </linearGradient>
      </defs>
      <rect width="320" height="180" fill="url(#sky)"/>
      <circle cx="160" cy="90" r="65" fill="none" stroke="#FDE68A" stroke-opacity="0.22" stroke-width="1.5"/>
      <circle cx="160" cy="90" r="105" fill="none" stroke="#93C5FD" stroke-opacity="0.16" stroke-width="1.5"/>
      <circle cx="46" cy="40" r="2.2" fill="#FEF08A"/>
      <circle cx="268" cy="34" r="3" fill="#FDE68A"/>
      <circle cx="212" cy="136" r="2" fill="#BAE6FD"/>
      <circle cx="96" cy="128" r="2.5" fill="#FBCFE8"/>
      <circle cx="282" cy="118" r="1.8" fill="#FFFFFF"/>
    </svg>`,
  ),
  makeAsset(
    'bg-parchment',
    '复古羊皮卷背景',
    'background',
    ['free', 'magic-academy', 'science-museum'],
    '古典复古暖米色卷轴质感（适合历史/故事/抽签）',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">
      <defs>
        <linearGradient id="parch" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#FDF6E3"/>
          <stop offset="100%" stop-color="#F3E2BA"/>
        </linearGradient>
      </defs>
      <rect width="320" height="180" fill="url(#parch)"/>
      <rect x="14" y="14" width="292" height="152" rx="14" fill="none" stroke="#B45309" stroke-opacity="0.35" stroke-width="2"/>
      <rect x="20" y="20" width="280" height="140" rx="10" fill="none" stroke="#B45309" stroke-opacity="0.2" stroke-dasharray="5 5"/>
    </svg>`,
  ),
  makeAsset(
    'bg-cyber',
    '霓虹实验室网格',
    'background',
    ['free', 'science-museum', 'campus-fun'],
    '深色科技感荧光线条底纹（适合科普/游戏/动漫）',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">
      <rect width="320" height="180" fill="#090D16"/>
      <g stroke="#22D3EE" stroke-opacity="0.16" stroke-width="1">
        <line x1="0" y1="45" x2="320" y2="45"/>
        <line x1="0" y1="90" x2="320" y2="90"/>
        <line x1="0" y1="135" x2="320" y2="135"/>
        <line x1="64" y1="0" x2="64" y2="180"/>
        <line x1="128" y1="0" x2="128" y2="180"/>
        <line x1="192" y1="0" x2="192" y2="180"/>
        <line x1="256" y1="0" x2="256" y2="180"/>
      </g>
      <circle cx="260" cy="40" r="48" fill="#06B6D4" fill-opacity="0.14"/>
      <circle cx="70" cy="145" r="52" fill="#A855F7" fill-opacity="0.14"/>
    </svg>`,
  ),
  makeAsset(
    'bg-notebook',
    '清新方格手账纸',
    'background',
    ['free', 'science-museum', 'campus-fun'],
    '浅色干净笔记方格背景（适合知识卡/测试卡）',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">
      <rect width="320" height="180" fill="#FAFAF9"/>
      <g stroke="#E2E8F0" stroke-width="1">
        <line x1="0" y1="30" x2="320" y2="30"/><line x1="0" y1="60" x2="320" y2="60"/>
        <line x1="0" y1="90" x2="320" y2="90"/><line x1="0" y1="120" x2="320" y2="120"/>
        <line x1="0" y1="150" x2="320" y2="150"/>
        <line x1="40" y1="0" x2="40" y2="180"/><line x1="80" y1="0" x2="80" y2="180"/>
        <line x1="120" y1="0" x2="120" y2="180"/><line x1="160" y1="0" x2="160" y2="180"/>
        <line x1="200" y1="0" x2="200" y2="180"/><line x1="240" y1="0" x2="240" y2="180"/>
        <line x1="280" y1="0" x2="280" y2="180"/>
      </g>
      <line x1="36" y1="0" x2="36" y2="180" stroke="#FDA4AF" stroke-width="1.5"/>
    </svg>`,
  ),
  // 精选默认插画与徽章
  makeAsset(
    'sorting-hat',
    '魔法分院帽',
    'character',
    ['free', 'magic-academy'],
    '带星光光环的神秘分院帽插画',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <defs>
        <linearGradient id="bg1" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#1E1B4B"/>
          <stop offset="100%" stop-color="#4C1D95"/>
        </linearGradient>
        <linearGradient id="hat" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stop-color="#92400E"/>
          <stop offset="100%" stop-color="#451A03"/>
        </linearGradient>
      </defs>
      <rect width="160" height="160" rx="28" fill="url(#bg1)"/>
      <circle cx="34" cy="36" r="3" fill="#FDE68A"/>
      <circle cx="128" cy="42" r="4" fill="#FDE68A" opacity="0.9"/>
      <ellipse cx="80" cy="116" rx="58" ry="15" fill="#78350F" stroke="#F59E0B" stroke-width="2.5"/>
      <path d="M40 112 C48 72, 62 34, 96 26 C88 46, 98 58, 114 70 C106 86, 116 100, 120 112 Z" fill="url(#hat)" stroke="#F59E0B" stroke-width="2.5"/>
      <path d="M52 104 Q80 94 108 104" fill="none" stroke="#FBBF24" stroke-width="5" stroke-linecap="round"/>
    </svg>`,
  ),
  makeAsset(
    'crest-lion',
    '勇气狮院徽章',
    'badge',
    ['magic-academy'],
    '绯红金边勇气学院盾牌',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <rect width="160" height="160" rx="28" fill="#450A0A"/>
      <path d="M80 18 L128 36 V82 C128 114 104 134 80 144 C56 134 32 114 32 82 V36 Z" fill="#991B1B" stroke="#FBBF24" stroke-width="5"/>
      <circle cx="80" cy="76" r="24" fill="#F59E0B"/>
      <circle cx="80" cy="78" r="16" fill="#FEF3C7"/>
      <circle cx="74" cy="75" r="2.8" fill="#7C2D12"/>
      <circle cx="86" cy="75" r="2.8" fill="#7C2D12"/>
      <text x="80" y="118" text-anchor="middle" fill="#FEF3C7" font-size="14" font-weight="bold" font-family="sans-serif">COURAGE</text>
    </svg>`,
  ),
  makeAsset(
    'crest-serpent',
    '秘银蛇院徽章',
    'badge',
    ['magic-academy'],
    '祖母绿银边野心学院盾牌',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <rect width="160" height="160" rx="28" fill="#022C22"/>
      <path d="M80 18 L128 36 V82 C128 114 104 134 80 144 C56 134 32 114 32 82 V36 Z" fill="#065F46" stroke="#CBD5E1" stroke-width="5"/>
      <path d="M62 96 C62 72, 98 86, 98 64 C98 48, 66 48, 68 62" fill="none" stroke="#E2E8F0" stroke-width="9" stroke-linecap="round"/>
      <text x="80" y="120" text-anchor="middle" fill="#D1FAE5" font-size="13" font-weight="bold" font-family="sans-serif">AMBITION</text>
    </svg>`,
  ),
  makeAsset(
    'crest-eagle',
    '星蓝鹰院徽章',
    'badge',
    ['magic-academy'],
    '深蓝青铜智慧学院盾牌',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <rect width="160" height="160" rx="28" fill="#0F172A"/>
      <path d="M80 18 L128 36 V82 C128 114 104 134 80 144 C56 134 32 114 32 82 V36 Z" fill="#1D4ED8" stroke="#F59E0B" stroke-width="5"/>
      <path d="M48 76 Q80 46 112 76 Q80 68 48 76 Z" fill="#FEF08A"/>
      <text x="80" y="120" text-anchor="middle" fill="#DBEAFE" font-size="13" font-weight="bold" font-family="sans-serif">WISDOM</text>
    </svg>`,
  ),
  makeAsset(
    'crest-badger',
    '暖金獾院徽章',
    'badge',
    ['magic-academy'],
    '暖黄黑边忠诚学院盾牌',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <rect width="160" height="160" rx="28" fill="#1C1917"/>
      <path d="M80 18 L128 36 V82 C128 114 104 134 80 144 C56 134 32 114 32 82 V36 Z" fill="#EAB308" stroke="#292524" stroke-width="5"/>
      <circle cx="80" cy="74" r="23" fill="#292524"/>
      <path d="M68 58 L80 94 L92 58" fill="#FEF9C3"/>
      <text x="80" y="120" text-anchor="middle" fill="#1C1917" font-size="13" font-weight="bold" font-family="sans-serif">LOYALTY</text>
    </svg>`,
  ),
  makeAsset(
    'bacteria-buddy',
    '微观细菌君',
    'character',
    ['free', 'science-museum'],
    '培养皿里活力满满的荧光细菌角色',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <rect width="160" height="160" rx="28" fill="#064E3B"/>
      <circle cx="80" cy="80" r="56" fill="#047857" stroke="#6EE7B7" stroke-width="3" stroke-dasharray="6 5"/>
      <rect x="44" y="54" width="72" height="44" rx="22" fill="#34D399" stroke="#ECFDF5" stroke-width="3"/>
      <circle cx="66" cy="74" r="5" fill="#064E3B"/>
      <circle cx="94" cy="74" r="5" fill="#064E3B"/>
      <path d="M72 84 Q80 91 88 84" fill="none" stroke="#064E3B" stroke-width="3" stroke-linecap="round"/>
    </svg>`,
  ),
  makeAsset(
    'poetry-scroll',
    '盛唐诗卷',
    'character',
    ['free', 'science-museum'],
    '水墨明月与金色竹简插画',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <rect width="160" height="160" rx="28" fill="#1E293B"/>
      <circle cx="116" cy="44" r="20" fill="#FEF08A" opacity="0.92"/>
      <rect x="34" y="42" width="76" height="86" rx="8" fill="#FEF3C7" stroke="#B45309" stroke-width="3"/>
      <rect x="26" y="38" width="12" height="94" rx="6" fill="#92400E"/>
      <rect x="106" y="38" width="12" height="94" rx="6" fill="#92400E"/>
    </svg>`,
  ),
  makeAsset(
    'curve-soccer',
    '弧线香蕉球',
    'character',
    ['free', 'science-museum', 'campus-fun'],
    '带气流轨迹线的绿茵足球图标',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <rect width="160" height="160" rx="28" fill="#14532D"/>
      <path d="M22 126 Q74 114 114 54" fill="none" stroke="#86EFAC" stroke-width="5" stroke-dasharray="8 6" stroke-linecap="round"/>
      <circle cx="106" cy="60" r="30" fill="#FFFFFF" stroke="#0F172A" stroke-width="3"/>
      <polygon points="106,46 118,55 113,69 99,69 94,55" fill="#1E293B"/>
    </svg>`,
  ),
  makeAsset(
    'lucky-ticket',
    '每日幸运签',
    'badge',
    ['free', 'campus-fun', 'magic-academy'],
    '朱砂金箔国潮抽签卡面',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">
      <rect width="160" height="160" rx="28" fill="#7F1D1D"/>
      <rect x="38" y="20" width="84" height="120" rx="14" fill="#FEF2F2" stroke="#F59E0B" stroke-width="4"/>
      <circle cx="80" cy="64" r="20" fill="#DC2626"/>
      <text x="80" y="72" text-anchor="middle" fill="#FEF08A" font-size="22" font-weight="bold" font-family="serif">吉</text>
      <text x="80" y="108" text-anchor="middle" fill="#991B1B" font-size="14" font-weight="bold" font-family="sans-serif">今日上上签</text>
    </svg>`,
  ),
];

export const ASSET_BY_ID: Record<string, AssetItem> = Object.fromEntries(
  BUILTIN_ASSETS.map((item) => [item.id, item]),
);

/**
 * 预置的科学营期末报告 / PPT 思路样例
 * [STEP 2 · RDFZ.AI 接入点] 接入平台后，此处自动替换为从 rdfz.ai 拉取的该学生/本班已上传的期末报告与笔记思路！
 */
export const DEFAULT_REFERENCE_NOTES: ReferenceNote[] = [
  {
    id: 'note_liubang',
    title: '期末报告思路 · 刘邦入关为何赢得民心',
    source: 'rdfz-report',
    updatedAt: Date.now() - 86400_000 * 3,
    content:
      '核心问题：同样攻入咸阳，为什么历史把“得民心”写给了刘邦？\n要点1：面对秦宫财宝听从樊哙张良劝谏，封存府库、还军霸上。\n要点2：废除繁杂苛刻的秦法，当面立“约法三章”（杀人者死，伤人及盗抵罪），规则透明给百姓安全感。\n要点3：与项羽劫掠烧宫对比，得出“决定人心的不只是谁更强，而是谁给普通人留了安稳日子”。',
  },
  {
    id: 'note_bacteria',
    title: '科学营思路 · 细菌的生命周期与指数繁殖',
    source: 'rdfz-report',
    updatedAt: Date.now() - 86400_000 * 2,
    content:
      '核心问题：为什么洗手冲 3 秒赶不走细菌？一个细菌 10 小时能变成多少个？\n要点1：细菌通过二分裂繁殖，适宜条件下大肠杆菌约 20 分钟翻一倍，呈指数爆发。\n要点2：肥皂分子一头亲油一头亲水，揉搓 20 秒才能破坏手部油脂膜冲走细菌。\n要点3：并非所有细菌都有害，肠道有益菌是人体健康盟友。',
  },
  {
    id: 'note_soccer',
    title: '课外探究思路 · 足球香蕉球与电梯球原理',
    source: 'rdfz-report',
    updatedAt: Date.now() - 86400_000,
    content:
      '核心问题：为什么香蕉球能在空中拐弯，而电梯球会突然下坠？\n要点1：香蕉球靠内脚背/外脚背偏心击球产生强烈侧旋，触发马格努斯效应（两侧气流速度不同造成气压差）。\n要点2：电梯球几乎无旋转，高速飞行后段尾流发生卡门涡街失稳，导致球体飘忽急坠。',
  },
];

export const CAPABILITIES: CapabilityItem[] = [
  {
    id: 'leaderboard',
    name: '全班排行榜',
    shortDesc: '玩家闯关后自动记分、刷全班榜单',
    promptHint: '加入真实可交互的全班排行榜（使用 window.CardStudio.submitScore 和 getLeaderboard）',
    badgeColor: '#F59E0B',
  },
  {
    id: 'voting',
    name: '阵营/人气投票',
    shortDesc: '支持选择阵营或投票并实时看票数比例',
    promptHint: '加入阵营选择或投票统计（使用 window.CardStudio.vote 和 getVotes）',
    badgeColor: '#8B5CF6',
  },
  {
    id: 'flip3d',
    name: '3D 翻卡动效',
    shortDesc: '点击卡面立体翻转、带微光特效',
    promptHint: '加入 3D 翻面卡片动效与微光高光质感',
    badgeColor: '#EC4899',
  },
  {
    id: 'timer',
    name: '倒计时挑战',
    shortDesc: '给答题或挑战加上紧张刺激的倒计时',
    promptHint: '加入 15 秒倒计时条，超时自动判定并增加紧张感',
    badgeColor: '#EF4444',
  },
  {
    id: 'sound',
    name: '交互音效',
    shortDesc: '纯浏览器合成点击、答对、胜利提示音',
    promptHint: '使用 Web Audio API 合成轻巧的点击和胜利音效（不依赖外部 mp3）',
    badgeColor: '#10B981',
  },
];

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'free',
    name: '自由创作 · 任意主题',
    tag: '开放模式',
    accent: '#2563EB',
    softBg: '#EFF6FF',
    welcomeMessage:
      '你好！欢迎来到「AI 兴趣卡工坊」。今天不限题材——不管你想把上节课的期末报告思路变成互动问答、做一个你喜欢的动漫/电影/体育小游戏，还是做一个 3D 翻面幸运签，直接把想法告诉我，或者点左侧「思路库」导入你之前的报告提纲，右边立刻长出能玩的网页！',
    teacherConstraint: '不限主题，自由创作！也可以点击左侧「思路库」，把你之前科学营的期末报告变成好玩的互动兴趣卡。',
    starterIdeas: [
      {
        id: 'free-hp',
        title: '哈利波特四学院闯关',
        subtitle: '选学院 + 魔法问答 + 学院总分排行榜',
        emoji: '🧙',
        prompt:
          '我想做一个哈利波特主题的问答类小游戏，让大家了解整个故事线、经典人物、魔法咒语和剧情。玩法是先选择自己所属的四大学院，然后闯关回答问题，答对加分并给所在学院累积荣誉，最后有一个全班排行榜。',
        recommendedAssets: ['sorting-hat', 'crest-lion', 'crest-serpent', 'crest-eagle', 'crest-badger', 'bg-starfield'],
        recommendedCapabilities: ['leaderboard', 'voting', 'sound'],
      },
      {
        id: 'free-fortune',
        title: '每日校园幸运签',
        subtitle: '3D 立体翻面抽签 + 全班手气统计',
        emoji: '🎋',
        prompt:
          '帮我做一个「每日校园幸运签」兴趣卡，主界面是一张可以点击 3D 翻面的卡片，翻开后揭晓今日运势签（大吉/中吉/小吉/隐藏款）、一句幽默建议和抽签概率，还可以再抽一次并查看全班手气比例。',
        recommendedAssets: ['lucky-ticket', 'bg-parchment'],
        recommendedCapabilities: ['flip3d', 'voting', 'sound'],
      },
      {
        id: 'free-science',
        title: '把我的科普思路做成闯关卡',
        subtitle: '选左侧「思路库」或自定学科主题，变身可玩问答',
        emoji: '🧪',
        prompt:
          '帮我做一个关于“细菌生命周期”的科普互动卡：用好懂有趣的语言出闯关题，答完能看到自己的探索段位和全班排行榜！',
        recommendedAssets: ['bacteria-buddy', 'bg-cyber'],
        recommendedCapabilities: ['leaderboard', 'sound'],
      },
      {
        id: 'free-dodge',
        title: '极速反应小游戏',
        subtitle: '键盘/触屏操控接星躲障碍 + 全班高分榜',
        emoji: '⚡',
        prompt:
          '做一个极速反应小游戏：左右移动接住幸运星加分，躲开天上掉下来的作业卷子，结束后把最高分提交到全班排行榜！',
        recommendedAssets: ['bg-cyber'],
        recommendedCapabilities: ['leaderboard', 'timer', 'sound'],
      },
    ],
  },
  {
    id: 'science-museum',
    name: '脑洞科学馆 · 知识兴趣卡',
    tag: '预设主题',
    accent: '#0F766E',
    softBg: '#ECFEFF',
    welcomeMessage:
      '你好！这里是「脑洞科学馆」。直接点左侧「思路库」导入你之前的期末报告，或者输入任何你感兴趣的学科/课外知识，把它变成同学点开就能玩 3 分钟的互动科普卡！',
    teacherConstraint: '把一个学科知识点、期末报告或课外科学现象，做成“边玩边懂”的互动兴趣卡。',
    starterIdeas: [
      {
        id: 'bacteria-quiz',
        title: '细菌生命周期大揭秘',
        subtitle: '微观科普问答 + 繁殖倍增挑战',
        emoji: '🦠',
        prompt:
          '帮我做一个关于“细菌的生命周期”的科普互动卡：用好懂有趣的语言出闯关题，答完能看到自己的微观研究员称号和全班排行榜！',
        recommendedAssets: ['bacteria-buddy', 'bg-cyber'],
        recommendedCapabilities: ['leaderboard', 'timer', 'sound'],
      },
      {
        id: 'libai-journey',
        title: '盛唐诗仙 · 李白人生卡',
        subtitle: '历史冷知识闯关 + 阵营投票',
        emoji: '📜',
        prompt:
          '我想做一个关于李白生平的互动兴趣卡，用趣味选择题和反常识冷知识带大家重新认识李白，还可以投票选出大家最喜欢的一首李白诗！',
        recommendedAssets: ['poetry-scroll', 'bg-parchment'],
        recommendedCapabilities: ['leaderboard', 'voting', 'flip3d'],
      },
      {
        id: 'soccer-curve',
        title: '香蕉球物理挑战卡',
        subtitle: '足球脚法与马格努斯效应互动闯关',
        emoji: '⚽',
        prompt:
          '做一个讲解足球弧线球/香蕉球脚法和背后物理原理的兴趣卡，包含触球部位趣味问答和排行榜，让不懂足球的同学 2 分钟也能看懂！',
        recommendedAssets: ['curve-soccer', 'bg-cyber'],
        recommendedCapabilities: ['leaderboard', 'sound'],
      },
    ],
  },
  {
    id: 'magic-academy',
    name: '奇幻故事 · 角色互动卡',
    tag: '预设主题',
    accent: '#6D28D9',
    softBg: '#F3EEFF',
    welcomeMessage:
      '你好！欢迎来到「奇幻故事工坊」。挑一本你最爱的小说、动漫或电影，做一张带阵营投票、剧情闯关或排行榜的互动卡吧！',
    teacherConstraint: '围绕你喜欢的小说、动漫或故事设定，创作一张可玩的互动兴趣卡。',
    starterIdeas: [
      {
        id: 'hp-quiz',
        title: '哈利波特四学院闯关',
        subtitle: '选学院 + 魔法问答 + 学院总分排行榜',
        emoji: '🧙',
        prompt:
          '我想做一个哈利波特主题的问答类小游戏，让大家了解整个故事线、经典人物、魔法咒语和剧情。玩法是先选择自己所属的四大学院，然后闯关回答问题，答对加分并给所在学院累积荣誉，最后有一个全班排行榜。',
        recommendedAssets: ['sorting-hat', 'crest-lion', 'crest-serpent', 'crest-eagle', 'crest-badger', 'bg-starfield'],
        recommendedCapabilities: ['leaderboard', 'voting', 'sound'],
      },
      {
        id: 'spell-dodge',
        title: '扫帚飞天接星挑战',
        subtitle: '手指/键盘操控躲避障碍的极速小游戏',
        emoji: '⚡',
        prompt:
          '做一个极速反应小游戏：骑着飞天扫帚接住金色飞贼和星星加分，躲开失控的魔法书，结束后自动把最高分提交到全班排行榜！',
        recommendedAssets: ['bg-starfield', 'sorting-hat'],
        recommendedCapabilities: ['leaderboard', 'timer', 'sound'],
      },
    ],
  },
  {
    id: 'campus-fun',
    name: '校园整活 · 轻松小游戏',
    tag: '预设主题',
    accent: '#EA580C',
    softBg: '#FFF7ED',
    welcomeMessage:
      '你好！做一张让全班同学笑出声的校园运势签、趣味测试或手速挑战小游戏，发到展厅一起比高分吧！',
    teacherConstraint: '轻松有趣、打开就能直接玩，适合全班同学互测刷榜。',
    starterIdeas: [
      {
        id: 'campus-fortune',
        title: '今日校园幸运签',
        subtitle: '轻触翻面看看今天抽到什么签',
        emoji: '🎋',
        prompt:
          '做一个「今日校园幸运签」抽签卡，点击正面卡片 3D 翻转，揭晓今天的幸运等级（上上签/大吉/中吉/隐藏彩蛋签）、一句专门写给初中生的幽默签文，支持翻看概率说明和全班今日手气统计。',
        recommendedAssets: ['lucky-ticket', 'bg-parchment'],
        recommendedCapabilities: ['flip3d', 'voting', 'sound'],
      },
      {
        id: 'homework-dodge',
        title: '寒假大逃亡 · 躲避卷子',
        subtitle: '反应力挑战 + 全班高分榜',
        emoji: '🏃',
        prompt:
          '做一个搞笑的校园反应小游戏：左右移动角色接住寒假快乐星，躲避天上掉下来的数学卷子，冲进全班排行榜！',
        recommendedAssets: ['bg-cyber'],
        recommendedCapabilities: ['leaderboard', 'timer', 'sound'],
      },
    ],
  },
];

export const THEME_BY_ID: Record<ThemePreset['id'], ThemePreset> = Object.fromEntries(
  THEME_PRESETS.map((t) => [t.id, t]),
) as Record<ThemePreset['id'], ThemePreset>;
