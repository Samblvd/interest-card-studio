import { ASSET_BY_ID, CAPABILITIES, THEME_BY_ID } from '../data/themes-and-assets';
import type {
  AssetItem,
  CapabilityItem,
  CardVersion,
  ReferenceNote,
  ThemeId,
} from '../types';
import {
  renderArcadeDodgeCard,
  renderCustomTopicCard,
  renderFortuneFlipCard,
  renderMagicQuizCard,
  renderScienceQuizCard,
  type TemplateOptions,
} from './demo-templates';
import { resolveApiUrl } from './platform-adapter';

export interface GenerateCardInput {
  prompt: string;
  themeId: ThemeId;
  customThemeRule?: string;
  selectedAssets: string[];
  customAssets: AssetItem[];
  selectedCapabilities: CapabilityItem['id'][];
  attachedNotes: ReferenceNote[];
  previousVersion: CardVersion | null;
  onProgress?: (stage: string) => void;
}

export interface GenerateCardResult {
  title: string;
  reply: string;
  summary: string;
  html: string;
  templateKind: CardVersion['templateKind'];
  visualTheme: CardVersion['visualTheme'];
  hasTimer: boolean;
  funnyMode: boolean;
  extraQuestions: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function extractTitle(prompt: string, fallback: string, attachedNotes: ReferenceNote[]): string {
  const quoted = prompt.match(/[「《“"]([^」》”"]{2,20})[」》”"]/);
  if (quoted?.[1]) return quoted[1].trim();
  const renamed = prompt.match(/标题改成\s*([^\s，。！？,!.]{2,20})/);
  if (renamed?.[1]) return renamed[1].trim();
  const about = prompt.match(/(?:关于|做一个|做个|做一张)\s*([^\s，。！？,!.的]{2,14})/);
  if (about?.[1] && !/哈利波特|幸运签|细菌|李白|足球|扫帚|卷子|小游戏|兴趣卡|问答/.test(about[1])) {
    return `${about[1]} · 互动兴趣卡`;
  }
  if (attachedNotes.length > 0 && !fallback) {
    return attachedNotes[0].title.replace(/^[^·]+·\s*/, '').slice(0, 18);
  }
  return fallback;
}

export function buildSystemPrompt(
  themeId: ThemeId,
  customThemeRule: string | undefined,
  selectedAssets: string[],
  customAssets: AssetItem[],
  selectedCapabilities: CapabilityItem['id'][],
  attachedNotes: ReferenceNote[],
): string {
  const theme = THEME_BY_ID[themeId];
  const allAssetsMap: Record<string, AssetItem> = {
    ...ASSET_BY_ID,
    ...Object.fromEntries(customAssets.map((a) => [a.id, a])),
  };

  const assetLines = selectedAssets
    .map((id) => allAssetsMap[id])
    .filter(Boolean)
    .map((a) => `- {{ASSET:${a.id}}} ：${a.name}（${a.description}），可直接放进 <img src="{{ASSET:${a.id}}}">`)
    .join('\n');

  const capLines = selectedCapabilities
    .map((id) => CAPABILITIES.find((c) => c.id === id))
    .filter(Boolean)
    .map((c) => `- ${c!.name}：${c!.promptHint}`)
    .join('\n');

  const noteBlock =
    attachedNotes.length > 0
      ? `\n7. 学生附带的参考思路/期末报告素材（请充分提炼其中的核心观点与事实融入玩法）：\n${attachedNotes
          .map((n) => `【${n.title}】\n${n.content}`)
          .join('\n\n')}`
      : '';

  const themeInstruction = customThemeRule?.trim()
    ? `老师本节限定要求：${customThemeRule.trim()}`
    : `当前创作模式：${theme.name}（${theme.teacherConstraint}）`;

  return `你是一位专门帮初中生创作「零代码单文件 HTML 互动兴趣卡」的 AI 创作助手。
${themeInstruction}
你可以根据学生提出的任意自定义主题自由创作（无论是学科知识、动漫游戏、体育电影还是生活脑洞），不要局限于固定模板。

必须严格遵守以下硬性规则：
1. 只输出一个完整的单文件 HTML（从 <!doctype html> 到 </html>），把 CSS 和 JS 全部内联在文件里。
2. 严禁引用任何外网 CDN、外网字体、外网图片或音频链接，保证在学校机房下载后双击即可独立打开。
3. 画面视觉要精致、色彩统一、按钮触控友好，同时适配 390px 手机竖屏和电脑宽屏。
4. 可使用的本地素材占位符（系统会自动替换为离线图片/矢量图；未提供素材时请用内联 SVG 或 Canvas 现场绘制）：
${assetLines || '- 请结合主题用内联 SVG、Canvas 或 Emoji 绘制生动画面'}
5. 需要启用的互动能力：
${capLines || '- 根据创意设计清晰好玩的互动流程'}
6. 平台已向页面注入全局对象 window.CardStudio，可直接调用：
   - window.CardStudio.getPlayer() -> { name: string }
   - await window.CardStudio.submitScore({ playerName, score, group, label }) -> LeaderboardEntry[]
   - await window.CardStudio.getLeaderboard() -> LeaderboardEntry[]
   - await window.CardStudio.vote(option) -> Record<string, number>
   - await window.CardStudio.getVotes() -> Record<string, number>${noteBlock}

输出格式：先用 2 句轻松友好的中文告诉同学你做了什么/改了什么，再给出完整 \`\`\`html ... \`\`\` 代码块。`;
}

function extractHtmlFromMarkdown(text: string): { reply: string; html: string | null } {
  const match = text.match(/```html\s*([\s\S]*?)```/i) ?? text.match(/```\s*(<!doctype html[\s\S]*?<\/html>)\s*```/i);
  if (match?.[1]) {
    const reply = text.replace(match[0], '').trim() || '已经帮你生成好了最新的兴趣卡，快在右边试玩看看！';
    return { reply, html: match[1].trim() };
  }
  const rawIdx = text.toLowerCase().indexOf('<!doctype html');
  if (rawIdx >= 0) {
    return {
      reply: text.slice(0, rawIdx).trim() || '已经帮你生成好了最新的兴趣卡，快在右边试玩看看！',
      html: text.slice(rawIdx).trim(),
    };
  }
  return { reply: text.trim(), html: null };
}

async function runDemoEngine(input: GenerateCardInput): Promise<GenerateCardResult> {
  const {
    prompt,
    selectedAssets,
    selectedCapabilities,
    attachedNotes,
    previousVersion,
    onProgress,
  } = input;
  const combinedHint = `${prompt} ${attachedNotes.map((n) => `${n.title} ${n.content}`).join(' ')}`;
  const lower = combinedHint.toLowerCase();

  onProgress?.('正在理解你的创意与参考思路…');
  await sleep(260);
  onProgress?.('正在搭配素材与互动积木…');
  await sleep(260);
  onProgress?.('正在拼装单文件 HTML 与排行榜…');
  await sleep(240);

  let templateKind: CardVersion['templateKind'] = previousVersion?.templateKind;
  if (!templateKind || /重新做|换一个|做一个|做个|我想做|帮我做/.test(prompt)) {
    if (/幸运签|抽签|翻面|运势|翻卡/.test(prompt)) {
      templateKind = 'fortune-flip';
    } else if (/躲避|接住|扫帚|卷子|反应|手速|跑酷|大逃亡/.test(prompt)) {
      templateKind = 'arcade-game';
    } else if (/哈利波特|魔法|霍格沃茨|分院/.test(prompt)) {
      templateKind = 'magic-quiz';
    } else if (
      /细菌|李白|足球|香蕉球|射门/.test(prompt) ||
      (attachedNotes.length === 0 && /生物|物理|历史/.test(prompt))
    ) {
      templateKind = 'science-quiz';
    } else {
      templateKind = 'custom-topic';
    }
  }

  let visualTheme: TemplateOptions['visualTheme'] = previousVersion?.visualTheme ?? 'default';
  if (/星空|暗黑|深蓝|深色|魔法夜/.test(prompt) || selectedAssets.includes('bg-starfield')) {
    visualTheme = 'dark-star';
  }
  if (/羊皮|复古|古风|米色|卷轴/.test(prompt) || selectedAssets.includes('bg-parchment')) {
    visualTheme = 'parchment';
  }
  if (/霓虹|赛博|科技|炫酷/.test(prompt) || selectedAssets.includes('bg-cyber')) {
    visualTheme = 'neon';
  }

  const hasTimer =
    (previousVersion?.hasTimer ?? false) ||
    selectedCapabilities.includes('timer') ||
    /倒计时|限时|计时/.test(prompt);

  const funnyMode =
    (previousVersion?.funnyMode ?? false) ||
    /搞笑|吐槽|沙雕|整活|幽默|毒舌/.test(prompt);

  const extraQuestions = Math.min(
    2,
    (previousVersion?.extraQuestions ?? 0) + (/加.*题|更难|进阶|多几道/.test(prompt) ? 2 : 0),
  );

  const noteTitle = attachedNotes[0]?.title.replace(/^[^·]+·\s*/, '').slice(0, 18);
  const defaultTitle =
    templateKind === 'magic-quiz'
      ? '霍格沃茨四学院闯关赛'
      : templateKind === 'fortune-flip'
        ? '每日校园幸运签'
        : templateKind === 'arcade-game'
          ? (lower.includes('扫帚') ? '飞天扫帚接星挑战' : '极速反应大挑战')
          : templateKind === 'science-quiz'
            ? lower.includes('李白')
              ? '盛唐诗仙 · 李白冷知识卡'
              : lower.includes('足球') || lower.includes('香蕉球')
                ? '香蕉球物理闯关卡'
                : '微观世界 · 细菌生命周期卡'
            : noteTitle || '我的原创互动兴趣卡';

  const title = extractTitle(prompt, previousVersion?.title ?? defaultTitle, attachedNotes);

  const opts: TemplateOptions = {
    title,
    visualTheme,
    hasTimer,
    funnyMode,
    extraQuestions,
    capabilities: selectedCapabilities,
    assets: selectedAssets,
    topicHint: prompt,
  };

  let html = '';
  if (templateKind === 'magic-quiz') html = renderMagicQuizCard(opts);
  else if (templateKind === 'fortune-flip') html = renderFortuneFlipCard(opts);
  else if (templateKind === 'arcade-game') html = renderArcadeDodgeCard(opts);
  else if (templateKind === 'science-quiz') html = renderScienceQuizCard(opts);
  else html = renderCustomTopicCard(opts, attachedNotes);

  const changes: string[] = [];
  if (!previousVersion) {
    changes.push(`已经帮你做好了「${title}」互动卡`);
    if (attachedNotes.length > 0) changes.push(`并融入了你选的「${attachedNotes[0].title}」思路`);
  } else {
    if (visualTheme !== previousVersion.visualTheme) changes.push('切换了全新的视觉配色风格');
    if (hasTimer && !previousVersion.hasTimer) changes.push('加上了 15 秒倒计时模式');
    if (funnyMode && !previousVersion.funnyMode) changes.push('把文案改得更幽默毒舌了');
    if (extraQuestions > (previousVersion.extraQuestions ?? 0)) changes.push('补充了 2 道进阶难题');
    if (title !== previousVersion.title) changes.push(`把标题更新成了「${title}」`);
    if (changes.length === 0) changes.push(`按你的新想法重新优化了「${title}」`);
  }

  const summary = changes.join('，');
  const reply = `${summary}！现在就可以在右侧直接试玩，满意的话点右上角「发布展厅」或「下载网页 (.html)」。`;

  return {
    title,
    reply,
    summary,
    html,
    templateKind,
    visualTheme,
    hasTimer,
    funnyMode,
    extraQuestions,
  };
}

/**
 * 优先请求服务端 ./api/ai/generate（由后台安全调用模型，浏览器不存密钥）。
 * 若当前环境未配置服务端密钥或处于纯离线演示模式，自动平滑降级为本地演示引擎。
 */
export async function generateInterestCard(input: GenerateCardInput): Promise<GenerateCardResult> {
  const {
    prompt,
    themeId,
    customThemeRule,
    selectedAssets,
    customAssets,
    selectedCapabilities,
    attachedNotes,
    previousVersion,
    onProgress,
  } = input;

  const systemPrompt = buildSystemPrompt(
    themeId,
    customThemeRule,
    selectedAssets,
    customAssets,
    selectedCapabilities,
    attachedNotes,
  );
  const userPrompt = previousVersion
    ? `这是当前已有的单文件 HTML 版本（标题：${previousVersion.title}）：\n\`\`\`html\n${previousVersion.html}\n\`\`\`\n\n请基于上面的代码，按同学的新要求修改并输出完整的新版 HTML：\n${prompt}`
    : `同学的创意想法：\n${prompt}`;

  onProgress?.('正在连接服务端 AI 生成兴趣卡…');

  try {
    const res = await fetch(resolveApiUrl('api/ai/generate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemPrompt,
        userPrompt,
        themeId,
        selectedAssets,
        selectedCapabilities,
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as { fallback?: boolean; content?: string };
      if (!data.fallback && data.content) {
        const { reply, html } = extractHtmlFromMarkdown(data.content);
        if (html) {
          const titleMatch = html.match(/<title>([^<]{1,30})<\/title>/i);
          const title =
            titleMatch?.[1]?.trim() ||
            extractTitle(prompt, previousVersion?.title ?? '我的 AI 兴趣卡', attachedNotes);
          return {
            title,
            reply,
            summary: `AI 已生成「${title}」`,
            html,
            templateKind: 'custom-ai',
            visualTheme: previousVersion?.visualTheme ?? 'default',
            hasTimer: selectedCapabilities.includes('timer'),
            funnyMode: false,
            extraQuestions: 0,
          };
        }
      }
    }
  } catch {
    // 后端未启动或离线本地预览时，自动回退到本地演示引擎
  }

  return runDemoEngine(input);
}
