import type { CapabilityItem } from '../types';

export interface TemplateOptions {
  title: string;
  subtitle?: string;
  visualTheme: 'default' | 'dark-star' | 'parchment' | 'neon';
  hasTimer: boolean;
  funnyMode: boolean;
  extraQuestions: number;
  capabilities: CapabilityItem['id'][];
  assets: string[];
  topicHint?: string;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getPalette(theme: TemplateOptions['visualTheme'], fallback: 'magic' | 'parchment' | 'science' | 'arcade') {
  if (theme === 'parchment') {
    return {
      bg: '#FBF3E0',
      bgAccent: 'radial-gradient(circle at top right, #FDE68A55, transparent 60%), linear-gradient(180deg, #FDF7E7 0%, #F1DFB6 100%)',
      cardBg: 'rgba(255,252,244,0.92)',
      text: '#2E1A08',
      muted: '#785535',
      border: 'rgba(180,83,9,0.25)',
      primary: '#B45309',
      primaryText: '#FFFFFF',
      soft: 'rgba(180,83,9,0.1)',
    };
  }
  if (theme === 'neon') {
    return {
      bg: '#080C17',
      bgAccent: 'radial-gradient(circle at 20% 10%, rgba(34,211,238,0.22), transparent 50%), radial-gradient(circle at 85% 90%, rgba(168,85,247,0.22), transparent 55%), #080C17',
      cardBg: 'rgba(15,23,42,0.88)',
      text: '#F8FAFC',
      muted: '#94A3B8',
      border: 'rgba(56,189,248,0.28)',
      primary: '#06B6D4',
      primaryText: '#082F49',
      soft: 'rgba(34,211,238,0.14)',
    };
  }
  if (theme === 'dark-star' || fallback === 'magic') {
    return {
      bg: '#0D1025',
      bgAccent: 'radial-gradient(circle at 80% 12%, rgba(245,158,11,0.22), transparent 45%), radial-gradient(circle at 15% 80%, rgba(124,58,237,0.28), transparent 55%), linear-gradient(180deg, #0D1025 0%, #191338 100%)',
      cardBg: 'rgba(23, 21, 52, 0.88)',
      text: '#F8FAFC',
      muted: '#C4B5FD',
      border: 'rgba(251,191,36,0.28)',
      primary: '#F59E0B',
      primaryText: '#1E1B4B',
      soft: 'rgba(251,191,36,0.14)',
    };
  }
  if (fallback === 'parchment') {
    return getPalette('parchment', 'parchment');
  }
  if (fallback === 'arcade') {
    return getPalette('neon', 'arcade');
  }
  return {
    bg: '#062624',
    bgAccent: 'radial-gradient(circle at 85% 15%, rgba(45,212,191,0.22), transparent 50%), linear-gradient(180deg, #042F2E 0%, #0F172A 100%)',
    cardBg: 'rgba(15, 34, 42, 0.9)',
    text: '#F0FDFA',
    muted: '#99F6E4',
    border: 'rgba(45,212,191,0.26)',
    primary: '#14B8A6',
    primaryText: '#042F2E',
    soft: 'rgba(45,212,191,0.14)',
  };
}

const SOUND_HELPER_JS = `
var __audioCtx = null;
function playTone(freq, dur, type) {
  try {
    if (!__audioCtx) __audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    var osc = __audioCtx.createOscillator();
    var gain = __audioCtx.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.08, __audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, __audioCtx.currentTime + (dur || 0.14));
    osc.connect(gain);
    gain.connect(__audioCtx.destination);
    osc.start();
    osc.stop(__audioCtx.currentTime + (dur || 0.14));
  } catch (e) {}
}
`;

export function renderMagicQuizCard(opts: TemplateOptions): string {
  const pal = getPalette(opts.visualTheme, 'magic');
  const baseQuestions = [
    {
      q: '想让魔杖尖端发光照明，应该念哪句咒语？',
      choices: ['荧光闪烁（Lumos）', '除你武器（Expelliarmus）', '羽加迪姆勒维奥萨', '阿瓦达索命'],
      answer: 0,
      tip: 'Lumos 源自拉丁语“光”，熄灭魔杖光则念 Nox（诺克斯）！',
    },
    {
      q: '在霍格沃茨，能把人送去九又四分之三站台的是哪个车站？',
      choices: ['国王十字车站', '贝克街地铁站', '滑铁卢车站', '帕丁顿车站'],
      answer: 0,
      tip: '穿过 9 号与 10 号站台之间的检票口墙壁，就能看见红色霍格沃茨特快！',
    },
    {
      q: '魁地奇比赛中，抓到金色飞贼可以直接为本学院赢得多少分？',
      choices: ['50 分', '100 分', '150 分', '200 分'],
      answer: 2,
      tip: '抓到金色飞贼不仅直接加 150 分，还会立刻宣告整场比赛结束。',
    },
    {
      q: '哪件魔法物品能显示城堡里所有人的实时位置，但使用前得念“我庄严宣誓我没干好事”？',
      choices: ['厄里斯魔镜', '活点地图', '冥想盆', '时间转换器'],
      answer: 1,
      tip: '活点地图由月亮脸、虫尾巴、大脚板和尖头叉子四位劫盗者共同制作。',
    },
    {
      q: '呼神护卫（Expecto Patronum）主要用来击退哪种黑暗生物？',
      choices: ['摄魂怪', '巨怪', '蛇怪', '狼人'],
      answer: 0,
      tip: '释放守护神咒时，必须在脑海中集中想着一段最快乐的记忆！',
    },
  ];
  const bonusQuestions = [
    {
      q: '【进阶加题】哈利·波特魔杖里的杖芯材料来自哪只神奇动物？',
      choices: ['凤凰福克斯的尾羽', '独角兽尾毛', '火龙心弦', '夜骐尾羽'],
      answer: 0,
      tip: '福克斯只献出过两根尾羽，另一根就在伏地魔的魔杖里！',
    },
    {
      q: '【进阶加题】哪一瓶魔药能让人在短时间内拥有极致好运？',
      choices: ['福灵剂', '复方汤剂', '吐真剂', '迷情剂'],
      answer: 0,
      tip: '福灵剂（Felix Felicis）又叫“液体运气”，但喝多了会让人过度自负哦。',
    },
  ];
  const questions = baseQuestions.concat(bonusQuestions.slice(0, opts.extraQuestions));
  const subtitle = opts.funnyMode
    ? '答错会被分院帽无情吐槽，冲进学院荣誉榜！'
    : (opts.subtitle || '选择你的魔法学院，闯关答对为学院冲榜！');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(opts.title)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    background: ${pal.bgAccent};
    color: ${pal.text};
    min-height: 100vh;
    padding: 16px;
    display: flex;
    justify-content: center;
  }
  .wrap { width: 100%; max-width: 480px; display: flex; flex-direction: column; gap: 12px; }
  .hero {
    background: ${pal.cardBg};
    border: 1px solid ${pal.border};
    border-radius: 20px;
    padding: 16px;
    display: flex;
    align-items: center;
    gap: 12px;
    backdrop-filter: blur(8px);
  }
  .hero img { width: 58px; height: 58px; border-radius: 14px; flex-shrink: 0; }
  .hero h1 { font-size: 18px; line-height: 1.25; }
  .hero p { font-size: 12px; color: ${pal.muted}; margin-top: 4px; }
  .panel {
    background: ${pal.cardBg};
    border: 1px solid ${pal.border};
    border-radius: 20px;
    padding: 16px;
  }
  .houses { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 12px; }
  .house-btn {
    border: 1.5px solid ${pal.border};
    background: ${pal.soft};
    color: ${pal.text};
    border-radius: 16px;
    padding: 12px 10px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    transition: transform .15s, border-color .15s;
  }
  .house-btn:hover { transform: translateY(-2px); border-color: ${pal.primary}; }
  .house-btn img { width: 50px; height: 50px; border-radius: 12px; }
  .house-name { font-weight: 700; font-size: 14px; }
  .house-tag { font-size: 11px; color: ${pal.muted}; }
  .top-bar { display: flex; justify-content: space-between; align-items: center; font-size: 12px; color: ${pal.muted}; margin-bottom: 10px; }
  .pill { background: ${pal.soft}; color: ${pal.primary}; padding: 3px 10px; border-radius: 999px; font-weight: 700; }
  .timer-track { height: 6px; border-radius: 999px; background: rgba(255,255,255,0.12); overflow: hidden; margin-bottom: 12px; }
  .timer-fill { height: 100%; background: ${pal.primary}; width: 100%; transition: width .2s linear; }
  .q-text { font-size: 16px; font-weight: 700; line-height: 1.5; margin-bottom: 14px; }
  .choice {
    width: 100%;
    text-align: left;
    padding: 12px 14px;
    margin-bottom: 8px;
    border-radius: 14px;
    border: 1.5px solid ${pal.border};
    background: rgba(255,255,255,0.04);
    color: ${pal.text};
    font-size: 14px;
    cursor: pointer;
    transition: all .15s;
  }
  .choice:hover:not(:disabled) { border-color: ${pal.primary}; background: ${pal.soft}; }
  .choice.ok { border-color: #22C55E; background: rgba(34,197,94,0.2); }
  .choice.bad { border-color: #EF4444; background: rgba(239,68,68,0.2); }
  .tip { margin-top: 10px; padding: 10px 12px; border-radius: 12px; background: ${pal.soft}; font-size: 12px; line-height: 1.5; }
  .btn {
    width: 100%;
    margin-top: 12px;
    padding: 12px;
    border: none;
    border-radius: 14px;
    background: ${pal.primary};
    color: ${pal.primaryText};
    font-weight: 800;
    font-size: 14px;
    cursor: pointer;
  }
  .btn-ghost {
    width: 100%;
    margin-top: 8px;
    padding: 10px;
    border: 1px solid ${pal.border};
    border-radius: 14px;
    background: transparent;
    color: ${pal.text};
    font-size: 13px;
    cursor: pointer;
  }
  .board-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 10px;
    border-radius: 10px;
    background: rgba(255,255,255,0.05);
    margin-top: 6px;
    font-size: 13px;
  }
  .house-score-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 10px 0; }
  .hs-card { padding: 8px 10px; border-radius: 12px; background: ${pal.soft}; font-size: 12px; display: flex; justify-content: space-between; }
  .hide { display: none; }
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <img src="{{ASSET:sorting-hat}}" alt="分院帽" />
    <div>
      <h1>${escapeHtml(opts.title)}</h1>
      <p>${escapeHtml(subtitle)}</p>
    </div>
  </div>

  <div id="view-pick" class="panel">
    <div style="font-weight:700;font-size:15px;">第一步：选择你要效力的魔法学院</div>
    <div style="font-size:12px;color:${pal.muted};margin-top:4px;">你的每一次答对都会为所属学院累计积分！</div>
    <div class="houses">
      <button class="house-btn" onclick="pickHouse('格兰芬多 · 狮院')">
        <img src="{{ASSET:crest-lion}}" alt="狮院" />
        <span class="house-name">格兰芬多</span>
        <span class="house-tag">勇气与冒险</span>
      </button>
      <button class="house-btn" onclick="pickHouse('斯莱特林 · 蛇院')">
        <img src="{{ASSET:crest-serpent}}" alt="蛇院" />
        <span class="house-name">斯莱特林</span>
        <span class="house-tag">野心与机敏</span>
      </button>
      <button class="house-btn" onclick="pickHouse('拉文克劳 · 鹰院')">
        <img src="{{ASSET:crest-eagle}}" alt="鹰院" />
        <span class="house-name">拉文克劳</span>
        <span class="house-tag">智慧与博学</span>
      </button>
      <button class="house-btn" onclick="pickHouse('赫奇帕奇 · 獾院')">
        <img src="{{ASSET:crest-badger}}" alt="獾院" />
        <span class="house-name">赫奇帕奇</span>
        <span class="house-tag">忠诚与勤勉</span>
      </button>
    </div>
    <button class="btn-ghost" onclick="showBoardOnly()">先看看全班学院排行榜 →</button>
  </div>

  <div id="view-quiz" class="panel hide">
    <div class="top-bar">
      <span id="house-badge" class="pill"></span>
      <span id="progress-text">1 / ${questions.length}</span>
      <span id="score-text">积分 0</span>
    </div>
    ${opts.hasTimer ? '<div class="timer-track"><div id="timer-fill" class="timer-fill"></div></div>' : ''}
    <div id="q-text" class="q-text"></div>
    <div id="choices"></div>
    <div id="tip" class="tip hide"></div>
    <button id="next-btn" class="btn hide" onclick="nextQ()">下一题 →</button>
  </div>

  <div id="view-result" class="panel hide">
    <div style="text-align:center;">
      <div id="res-badge" style="font-size:36px;">🏆</div>
      <h2 id="res-title" style="font-size:20px;margin-top:6px;"></h2>
      <p id="res-sub" style="font-size:13px;color:${pal.muted};margin-top:4px;"></p>
    </div>
    <div style="margin-top:14px;font-weight:700;font-size:13px;">🏛️ 四大学院总分榜</div>
    <div id="house-scores" class="house-score-grid"></div>
    <div style="margin-top:12px;font-weight:700;font-size:13px;">🏅 全班个人排行榜</div>
    <div id="board-list"></div>
    <button class="btn" onclick="restart()">再挑战一次</button>
  </div>
</div>

<script>
${SOUND_HELPER_JS}
var QUESTIONS = ${JSON.stringify(questions)};
var FUNNY = ${JSON.stringify(opts.funnyMode)};
var HAS_TIMER = ${JSON.stringify(opts.hasTimer)};
var state = { house: '', idx: 0, score: 0, streak: 0, locked: false, timerId: null, left: 15 };

function pickHouse(name) {
  playTone(520, 0.12, 'triangle');
  state.house = name;
  state.idx = 0;
  state.score = 0;
  state.streak = 0;
  if (window.CardStudio && window.CardStudio.vote) {
    window.CardStudio.vote(name);
  }
  document.getElementById('view-pick').classList.add('hide');
  document.getElementById('view-result').classList.add('hide');
  document.getElementById('view-quiz').classList.remove('hide');
  renderQ();
}

function renderQ() {
  clearInterval(state.timerId);
  state.locked = false;
  var item = QUESTIONS[state.idx];
  document.getElementById('house-badge').textContent = state.house.split(' ')[0];
  document.getElementById('progress-text').textContent = (state.idx + 1) + ' / ' + QUESTIONS.length;
  document.getElementById('score-text').textContent = '积分 ' + state.score;
  document.getElementById('q-text').textContent = item.q;
  document.getElementById('tip').classList.add('hide');
  document.getElementById('next-btn').classList.add('hide');
  var box = document.getElementById('choices');
  box.innerHTML = '';
  item.choices.forEach(function (c, i) {
    var b = document.createElement('button');
    b.className = 'choice';
    b.textContent = String.fromCharCode(65 + i) + '. ' + c;
    b.onclick = function () { answer(i); };
    box.appendChild(b);
  });
  if (HAS_TIMER) {
    state.left = 15;
    var fill = document.getElementById('timer-fill');
    if (fill) fill.style.width = '100%';
    state.timerId = setInterval(function () {
      state.left -= 0.2;
      if (fill) fill.style.width = Math.max(0, (state.left / 15) * 100) + '%';
      if (state.left <= 0) {
        clearInterval(state.timerId);
        answer(-1);
      }
    }, 200);
  }
}

function answer(choiceIdx) {
  if (state.locked) return;
  state.locked = true;
  clearInterval(state.timerId);
  var item = QUESTIONS[state.idx];
  var btns = document.querySelectorAll('.choice');
  btns.forEach(function (b, i) {
    b.disabled = true;
    if (i === item.answer) b.classList.add('ok');
    else if (i === choiceIdx) b.classList.add('bad');
  });
  var ok = choiceIdx === item.answer;
  if (ok) {
    state.streak += 1;
    var gain = 20 + (state.streak > 1 ? 5 : 0);
    state.score += gain;
    playTone(660, 0.14, 'triangle');
  } else {
    state.streak = 0;
    playTone(220, 0.18, 'sawtooth');
  }
  document.getElementById('score-text').textContent = '积分 ' + state.score;
  var tip = document.getElementById('tip');
  var prefix = ok
    ? (FUNNY ? '🪄 稳了！院长当场给你加分！' : '✅ 回答正确！')
    : (choiceIdx === -1 ? '⏱️ 超时啦！' : (FUNNY ? '🎩 分院帽扶额：这题都能选偏？' : '❌ 差点意思！'));
  tip.textContent = prefix + ' ' + item.tip;
  tip.classList.remove('hide');
  var nb = document.getElementById('next-btn');
  nb.textContent = state.idx === QUESTIONS.length - 1 ? '结算积分并查看排行榜 🏆' : '下一题 →';
  nb.classList.remove('hide');
}

function nextQ() {
  if (state.idx < QUESTIONS.length - 1) {
    state.idx += 1;
    renderQ();
  } else {
    finishQuiz();
  }
}

function finishQuiz() {
  playTone(784, 0.22, 'triangle');
  document.getElementById('view-quiz').classList.add('hide');
  document.getElementById('view-result').classList.remove('hide');
  var player = (window.CardStudio && window.CardStudio.getPlayer) ? window.CardStudio.getPlayer().name : '同学';
  document.getElementById('res-title').textContent = player + ' · 获得 ' + state.score + ' 分！';
  document.getElementById('res-sub').textContent = '已为「' + state.house + '」记入学院荣誉总分';
  if (window.CardStudio && window.CardStudio.submitScore) {
    window.CardStudio.submitScore({
      playerName: player,
      score: state.score,
      group: state.house.split(' ')[0],
      label: state.score >= 90 ? '首席级长' : (state.score >= 60 ? '优秀巫师' : '魔法见习生')
    }).then(renderBoard);
  } else {
    renderBoard([]);
  }
}

function showBoardOnly() {
  document.getElementById('view-pick').classList.add('hide');
  document.getElementById('view-result').classList.remove('hide');
  document.getElementById('res-title').textContent = '霍格沃茨全班荣誉榜';
  document.getElementById('res-sub').textContent = '快来闯关为你的学院冲刺第一名！';
  if (window.CardStudio && window.CardStudio.getLeaderboard) {
    window.CardStudio.getLeaderboard().then(renderBoard);
  }
}

function renderBoard(list) {
  var rows = Array.isArray(list) ? list : [];
  var houseMap = { '格兰芬多': 0, '斯莱特林': 0, '拉文克劳': 0, '赫奇帕奇': 0 };
  rows.forEach(function (r) {
    if (r.group && houseMap[r.group] !== undefined) houseMap[r.group] += Number(r.score || 0);
  });
  var hs = document.getElementById('house-scores');
  hs.innerHTML = Object.keys(houseMap).map(function (k) {
    return '<div class="hs-card"><span>' + k + '</span><strong>' + houseMap[k] + ' 分</strong></div>';
  }).join('');

  var bl = document.getElementById('board-list');
  if (!rows.length) {
    bl.innerHTML = '<div class="board-row"><span>还没有人上榜，快做第一个霸榜的人吧！</span></div>';
    return;
  }
  bl.innerHTML = rows.slice(0, 8).map(function (r, i) {
    var medal = i === 0 ? '🥇' : (i === 1 ? '🥈' : (i === 2 ? '🥉' : '#' + (i + 1)));
    return '<div class="board-row"><span>' + medal + ' ' + r.playerName + ' <small style="opacity:.7">(' + (r.group || '魔法学院') + ')</small></span><strong>' + r.score + ' 分</strong></div>';
  }).join('');
}

function restart() {
  document.getElementById('view-result').classList.add('hide');
  document.getElementById('view-pick').classList.remove('hide');
}
</script>
</body>
</html>`;
}

export function renderFortuneFlipCard(opts: TemplateOptions): string {
  const pal = getPalette(opts.visualTheme, 'parchment');
  const fortunes = opts.funnyMode
    ? [
        { level: '隐藏彩蛋签', prob: '5%', color: '#9333EA', title: '欧皇附体 · 卷子退散', desc: '今天老师点名完美跳过你，而且食堂刚好打到最后一份炸鸡腿。' },
        { level: '上上签 · 大吉', prob: '20%', color: '#DC2626', title: '灵感爆棚 · 一遍写对', desc: '脑子今天像开了高帧率模式，难题看两眼竟然真有思路！' },
        { level: '中吉', prob: '40%', color: '#D97706', title: '稳中向好 · 莫慌', desc: '虽然有点想摸鱼，但只要先干完最简单那一步，效率会突然起飞。' },
        { level: '小吉', prob: '35%', color: '#0F766E', title: '低调蓄力 · 别立 Flag', desc: '千万别说“这题肯定不会考”，安静吃瓜反而有意外收获。' },
      ]
    : [
        { level: '隐藏上上签', prob: '10%', color: '#9333EA', title: '星光眷顾 · 灵感满格', desc: '今天特别适合去研究一件你一直好奇的小问题，直觉准得惊人。' },
        { level: '大吉', prob: '20%', color: '#DC2626', title: '顺风顺水 · 事半功倍', desc: '卡住很久的思路今天会出现关键突破，大胆迈出第一步吧！' },
        { level: '中吉', prob: '40%', color: '#D97706', title: '稳步前行 · 细水长流', desc: '把大任务拆成三件小事来做，今天会有超预期的踏实感。' },
        { level: '小吉', prob: '30%', color: '#0F766E', title: '宜观察 · 宜好奇', desc: '多和身边同学聊两句，一个意想不到的好点子正藏在对话里。' },
      ];

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(opts.title)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    background: ${pal.bgAccent};
    color: ${pal.text};
    min-height: 100vh;
    padding: 18px 16px;
    display: flex;
    justify-content: center;
  }
  .wrap { width: 100%; max-width: 440px; display: flex; flex-direction: column; align-items: center; gap: 14px; }
  .head { text-align: center; }
  .head h1 { font-size: 20px; font-weight: 800; }
  .head p { font-size: 12px; color: ${pal.muted}; margin-top: 4px; }
  .scene { width: 100%; max-width: 300px; height: 360px; perspective: 1000px; cursor: pointer; }
  .card3d {
    width: 100%;
    height: 100%;
    position: relative;
    transform-style: preserve-3d;
    transition: transform 0.7s cubic-bezier(0.22, 1, 0.36, 1);
  }
  .card3d.flipped { transform: rotateY(180deg); }
  .face {
    position: absolute;
    inset: 0;
    backface-visibility: hidden;
    border-radius: 24px;
    border: 2px solid ${pal.border};
    background: ${pal.cardBg};
    box-shadow: 0 18px 40px rgba(0,0,0,0.14);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 22px;
    text-align: center;
  }
  .front img { width: 128px; height: 128px; border-radius: 22px; margin-bottom: 16px; }
  .front .cta {
    margin-top: 12px;
    padding: 8px 18px;
    border-radius: 999px;
    background: ${pal.primary};
    color: ${pal.primaryText};
    font-size: 13px;
    font-weight: 700;
  }
  .back { transform: rotateY(180deg); justify-content: space-between; }
  .level-tag {
    padding: 5px 14px;
    border-radius: 999px;
    color: #FFF;
    font-size: 12px;
    font-weight: 800;
  }
  .f-title { font-size: 21px; font-weight: 800; margin-top: 12px; }
  .f-desc { font-size: 14px; line-height: 1.65; color: ${pal.muted}; margin-top: 10px; }
  .prob-note { font-size: 11px; color: ${pal.muted}; border-top: 1px dashed ${pal.border}; padding-top: 10px; width: 100%; }
  .actions { width: 100%; display: flex; gap: 10px; }
  .btn {
    flex: 1;
    padding: 11px;
    border: none;
    border-radius: 14px;
    background: ${pal.primary};
    color: ${pal.primaryText};
    font-weight: 700;
    font-size: 13px;
    cursor: pointer;
  }
  .panel {
    width: 100%;
    background: ${pal.cardBg};
    border: 1px solid ${pal.border};
    border-radius: 18px;
    padding: 14px;
  }
  .bar-row { margin-top: 8px; font-size: 12px; }
  .bar-top { display: flex; justify-content: space-between; margin-bottom: 4px; }
  .bar-bg { height: 7px; background: ${pal.soft}; border-radius: 999px; overflow: hidden; }
  .bar-fg { height: 100%; background: ${pal.primary}; border-radius: 999px; transition: width .3s; }
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <h1>${escapeHtml(opts.title)}</h1>
    <p>轻触卡面 3D 翻开今日专属签 · 仅供娱乐与好运加持</p>
  </div>

  <div class="scene" onclick="drawFortune()">
    <div id="card3d" class="card3d">
      <div class="face front">
        <img src="{{ASSET:lucky-ticket}}" alt="幸运签" />
        <div style="font-weight:800;font-size:17px;">点击翻开今日签</div>
        <div style="font-size:12px;color:${pal.muted};margin-top:6px;">看看你今天是欧皇还是蓄力派</div>
        <div class="cta">✨ 轻触翻面</div>
      </div>
      <div class="face back">
        <div id="f-level" class="level-tag">上上签</div>
        <div>
          <div id="f-title" class="f-title"></div>
          <div id="f-desc" class="f-desc"></div>
        </div>
        <div id="f-prob" class="prob-note"></div>
      </div>
    </div>
  </div>

  <div class="actions">
    <button class="btn" onclick="drawFortune(true)">🔄 再抽一次</button>
  </div>

  <div class="panel">
    <div style="font-weight:700;font-size:13px;">📊 全班今日手气统计</div>
    <div id="vote-bars" style="margin-top:6px;"></div>
  </div>
</div>

<script>
${SOUND_HELPER_JS}
var FORTUNES = ${JSON.stringify(fortunes)};
var flipped = false;

function pickWeighted() {
  var r = Math.random();
  if (r < 0.1) return FORTUNES[0];
  if (r < 0.3) return FORTUNES[1];
  if (r < 0.7) return FORTUNES[2];
  return FORTUNES[3];
}

function drawFortune(forceRedraw) {
  var el = document.getElementById('card3d');
  if (flipped && !forceRedraw) {
    el.classList.remove('flipped');
    flipped = false;
    return;
  }
  playTone(580, 0.14, 'triangle');
  var f = pickWeighted();
  var apply = function () {
    document.getElementById('f-level').textContent = f.level;
    document.getElementById('f-level').style.background = f.color;
    document.getElementById('f-title').textContent = f.title;
    document.getElementById('f-desc').textContent = f.desc;
    document.getElementById('f-prob').textContent = '卡片概率公示：隐藏款 10% · 大吉 20% · 中吉 40% · 小吉 30%';
    el.classList.add('flipped');
    flipped = true;
    if (window.CardStudio && window.CardStudio.vote) {
      window.CardStudio.vote(f.level).then(renderVotes);
    }
  };
  if (flipped) {
    el.classList.remove('flipped');
    setTimeout(apply, 260);
  } else {
    apply();
  }
}

function renderVotes(votes) {
  var v = votes || {};
  var total = 0;
  FORTUNES.forEach(function (f) { total += Number(v[f.level] || 0); });
  var box = document.getElementById('vote-bars');
  if (!total) {
    box.innerHTML = '<div style="font-size:12px;opacity:.7;padding-top:4px;">翻开你的第一支签，开启全班手气统计！</div>';
    return;
  }
  box.innerHTML = FORTUNES.map(function (f) {
    var count = Number(v[f.level] || 0);
    var pct = Math.round((count / total) * 100);
    return '<div class="bar-row"><div class="bar-top"><span>' + f.level + '</span><span>' + count + ' 次 (' + pct + '%)</span></div><div class="bar-bg"><div class="bar-fg" style="width:' + pct + '%;background:' + f.color + '"></div></div></div>';
  }).join('');
}

if (window.CardStudio && window.CardStudio.getVotes) {
  window.CardStudio.getVotes().then(renderVotes);
}
</script>
</body>
</html>`;
}

export function renderScienceQuizCard(opts: TemplateOptions): string {
  const hint = (opts.topicHint || opts.title || '').toLowerCase();
  const isLibai = hint.includes('李白') || hint.includes('诗');
  const isSoccer = hint.includes('足球') || hint.includes('香蕉球') || hint.includes('射门');
  const isBacteria = hint.includes('细菌') || hint.includes('生物') || hint.includes('微生物');

  const assetId = isLibai
    ? 'poetry-scroll'
    : isSoccer
      ? 'curve-soccer'
      : isBacteria
        ? 'bacteria-buddy'
        : (opts.assets[0] || 'bacteria-buddy');

  const pal = getPalette(opts.visualTheme, isLibai ? 'parchment' : 'science');

  const questions = isLibai
    ? [
        { q: '李白写诗狂放不羁，请问他一辈子考过几次进士科举？', choices: ['0 次，从未参加过科举', '考了 3 次都没中', '中过状元', '中过榜眼'], answer: 0, tip: '李白出身商人家庭且性格洒脱，终生未参加科举，靠名声与举荐入长安！' },
        { q: '《将进酒》中“天生我材必有用”的下一句是什么？', choices: ['千金散尽还复来', '长风破浪会有时', '直挂云帆济沧海', '轻舟已过万重山'], answer: 0, tip: '这两句把盛唐少年的自信与豪迈写到了极致。' },
        { q: '下列哪位诗人曾被称为李白的“头号迷弟”，为他写过十多首怀念诗？', choices: ['杜甫', '王维', '白居易', '王勃'], answer: 0, tip: '杜甫比李白小 11 岁，留下“白也诗无敌，飘然思不群”等名句！' },
        { q: '李白在长安供奉翰林期间，其实主要负责什么工作？', choices: ['起草文书、陪皇帝写诗助兴', '领兵打仗', '管理全国税收', '修建宫殿'], answer: 0, tip: '他本想施展政治抱负，却发现只是御用文人，最终选择离开长安。' },
      ]
    : isSoccer
      ? [
          { q: '踢出“香蕉球”在空中拐弯，背后的核心物理原理是什么？', choices: ['马格努斯效应（旋转导致两侧气压差）', '地球自转偏向力', '单纯风吹歪了', '万有引力突然变化'], answer: 0, tip: '足球高速旋转带动周围空气，流速快的一侧压强小，球就被“压”出弧线！' },
          { q: '想踢出经典内脚背兜射弧线球，触球点通常偏向足球的哪一侧？', choices: ['球体的中下部偏侧边', '正中心死磕', '足球最顶部', '随便碰一下'], answer: 0, tip: '击打偏心位置产生力矩，同时裹脚摩擦给球加上强烈侧旋！' },
          { q: '同样脚力下，为什么“电梯球”会在球门前突然急坠？', choices: ['几乎无旋转触发空气阻力突变（卡门涡街）', '球变重了', '守门员吸过去的', '草皮弹力'], answer: 0, tip: '几乎不旋转的球在高速飞行后段尾流不稳定，轨迹飘忽并急速下坠。' },
          { q: '实战中用脚背外侧搓出的反方向弧线球，常被称为？', choices: ['外脚背弧线（Trivela）', '勺子点球', '倒挂金钩', '蝎子摆尾'], answer: 0, tip: '巴西球星卡洛斯的经典任意球就是外脚背超级弧线代表作！' },
        ]
      : [
          { q: '条件适宜时，大肠杆菌大约每隔多久就能一分为二完成一次分裂？', choices: ['约 20 分钟', '约 12 小时', '约 3 天', '约 1 个月'], answer: 0, tip: '指数增长极其恐怖：按每 20 分钟翻倍，1 个细菌 10 小时就能涨到超十亿！' },
          { q: '细菌最主要的繁殖方式叫什么？', choices: ['二分裂', '产卵繁殖', '种子萌发', '孢子开花'], answer: 0, tip: '原核生物先复制遗传物质，再直接一分为二变成两个新个体。' },
          { q: '为什么用流动水 + 肥皂认真搓手 20 秒比冲 3 秒管用得多？', choices: ['表面活性剂破坏油脂膜并带走附着细菌', '细菌怕水声', '肥皂温度高', '纯粹心理安慰'], answer: 0, tip: '肥皂分子一头亲油一头亲水，能把藏在手部油脂里的细菌彻底包裹冲走。' },
          { q: '下列关于人体内细菌的说法，哪一项是正确的？', choices: ['肠道里住着大量帮助消化的有益菌', '所有细菌都会让人生病', '健康人体内绝对没有细菌', '细菌必须靠肉眼才能看见'], answer: 0, tip: '人体肠道菌群是健康的“隐形盟友”，只有一小部分细菌是致病菌！' },
        ];

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(opts.title)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    background: ${pal.bgAccent};
    color: ${pal.text};
    min-height: 100vh;
    padding: 16px;
    display: flex;
    justify-content: center;
  }
  .wrap { width: 100%; max-width: 480px; display: flex; flex-direction: column; gap: 12px; }
  .hero {
    background: ${pal.cardBg};
    border: 1px solid ${pal.border};
    border-radius: 20px;
    padding: 16px;
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .hero img { width: 58px; height: 58px; border-radius: 14px; }
  .hero h1 { font-size: 18px; }
  .hero p { font-size: 12px; color: ${pal.muted}; margin-top: 4px; }
  .panel { background: ${pal.cardBg}; border: 1px solid ${pal.border}; border-radius: 20px; padding: 16px; }
  .choice {
    width: 100%; text-align: left; padding: 12px 14px; margin-top: 8px;
    border-radius: 14px; border: 1.5px solid ${pal.border}; background: rgba(255,255,255,0.04);
    color: ${pal.text}; font-size: 14px; cursor: pointer;
  }
  .choice.ok { border-color: #22C55E; background: rgba(34,197,94,0.2); }
  .choice.bad { border-color: #EF4444; background: rgba(239,68,68,0.2); }
  .tip { margin-top: 10px; padding: 10px 12px; border-radius: 12px; background: ${pal.soft}; font-size: 12px; line-height: 1.5; }
  .btn { width: 100%; margin-top: 12px; padding: 12px; border: none; border-radius: 14px; background: ${pal.primary}; color: ${pal.primaryText}; font-weight: 800; font-size: 14px; cursor: pointer; }
  .row { display: flex; justify-content: space-between; padding: 8px 10px; border-radius: 10px; background: rgba(255,255,255,0.05); margin-top: 6px; font-size: 13px; }
  .hide { display: none; }
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <img src="{{ASSET:${assetId}}}" alt="主题图" />
    <div>
      <h1>${escapeHtml(opts.title)}</h1>
      <p>${opts.funnyMode ? '别被直觉忽悠，来看看你是真懂还是蒙的！' : '边玩边懂 · 答完解锁你的知识段位与全班榜'}</p>
    </div>
  </div>
  <div id="quiz" class="panel">
    <div style="display:flex;justify-content:space-between;font-size:12px;color:${pal.muted};margin-bottom:8px;">
      <span id="step">第 1 / ${questions.length} 题</span>
      <span id="pts">得分 0</span>
    </div>
    <div id="q" style="font-size:16px;font-weight:700;line-height:1.5;margin-bottom:8px;"></div>
    <div id="opts"></div>
    <div id="tip" class="tip hide"></div>
    <button id="nxt" class="btn hide" onclick="goNext()">下一题 →</button>
  </div>
  <div id="done" class="panel hide">
    <div style="text-align:center;">
      <div style="font-size:34px;">🎯</div>
      <h2 id="final-title" style="font-size:20px;margin-top:6px;"></h2>
      <p id="final-sub" style="font-size:13px;color:${pal.muted};margin-top:4px;"></p>
    </div>
    <div style="margin-top:14px;font-weight:700;font-size:13px;">🏅 全班挑战排行榜</div>
    <div id="board"></div>
    <button class="btn" onclick="resetGame()">再玩一局</button>
  </div>
</div>
<script>
${SOUND_HELPER_JS}
var QS = ${JSON.stringify(questions)};
var idx = 0, score = 0, locked = false;
function render() {
  locked = false;
  var cur = QS[idx];
  document.getElementById('step').textContent = '第 ' + (idx + 1) + ' / ' + QS.length + ' 题';
  document.getElementById('pts').textContent = '得分 ' + score;
  document.getElementById('q').textContent = cur.q;
  document.getElementById('tip').classList.add('hide');
  document.getElementById('nxt').classList.add('hide');
  var box = document.getElementById('opts');
  box.innerHTML = '';
  cur.choices.forEach(function (c, i) {
    var b = document.createElement('button');
    b.className = 'choice';
    b.textContent = String.fromCharCode(65 + i) + '. ' + c;
    b.onclick = function () { choose(i); };
    box.appendChild(b);
  });
}
function choose(i) {
  if (locked) return;
  locked = true;
  var cur = QS[idx];
  document.querySelectorAll('.choice').forEach(function (b, k) {
    b.disabled = true;
    if (k === cur.answer) b.classList.add('ok');
    else if (k === i) b.classList.add('bad');
  });
  if (i === cur.answer) { score += 25; playTone(640, 0.14, 'triangle'); }
  else { playTone(210, 0.18, 'sawtooth'); }
  document.getElementById('pts').textContent = '得分 ' + score;
  var tip = document.getElementById('tip');
  tip.textContent = (i === cur.answer ? '✅ 答对了！' : '💡 原来如此：') + cur.tip;
  tip.classList.remove('hide');
  var n = document.getElementById('nxt');
  n.textContent = idx === QS.length - 1 ? '查看段位与排行榜 🏆' : '下一题 →';
  n.classList.remove('hide');
}
function goNext() {
  if (idx < QS.length - 1) { idx++; render(); }
  else {
    document.getElementById('quiz').classList.add('hide');
    document.getElementById('done').classList.remove('hide');
    var player = (window.CardStudio && window.CardStudio.getPlayer) ? window.CardStudio.getPlayer().name : '同学';
    var rank = score >= 100 ? '满分科普大师' : (score >= 75 ? '硬核探索者' : '好奇萌新');
    document.getElementById('final-title').textContent = score + ' 分 · ' + rank;
    document.getElementById('final-sub').textContent = player + ' 已成功上榜！';
    if (window.CardStudio && window.CardStudio.submitScore) {
      window.CardStudio.submitScore({ playerName: player, score: score, label: rank }).then(function (list) {
        var b = document.getElementById('board');
        b.innerHTML = (list || []).slice(0, 8).map(function (r, k) {
          return '<div class="row"><span>#' + (k + 1) + ' ' + r.playerName + '</span><strong>' + r.score + ' 分</strong></div>';
        }).join('');
      });
    }
  }
}
function resetGame() {
  idx = 0; score = 0;
  document.getElementById('done').classList.add('hide');
  document.getElementById('quiz').classList.remove('hide');
  render();
}
render();
</script>
</body>
</html>`;
}

export function renderCustomTopicCard(
  opts: TemplateOptions,
  notes: Array<{ title: string; content: string }> = [],
): string {
  const pal = getPalette(opts.visualTheme, 'science');
  const heroAsset = opts.assets.find((id) => !id.startsWith('bg-')) || opts.assets[0] || '';
  const mergedLines = notes
    .flatMap((n) => n.content.split(/\n+/))
    .map((l) => l.trim())
    .filter((l) => l.length > 3);

  const cards =
    mergedLines.length >= 2
      ? mergedLines.slice(0, 4).map((line, i) => ({
          badge: `核心线索 0${i + 1}`,
          front: line.length > 26 ? line.slice(0, 26) + '…' : line,
          back: line,
        }))
      : [
          {
            badge: '灵感出发点',
            front: `为什么大家会对「${opts.title}」好奇？`,
            back: opts.topicHint || `围绕「${opts.title}」的原创互动卡片，接入真实 DeepSeek 模型后可自动生成更丰富的定制剧情、题库与动效！`,
          },
          {
            badge: '核心拆解',
            front: '点击翻开关键细节',
            back: '提示：你可以把上节课的期末报告思路粘贴到左侧「思路库」，或直接在右上角切到「直连 DeepSeek」体验任意主题的完全自由生成。',
          },
          {
            badge: '互动彩蛋',
            front: '给这张原创主题卡打个分吧！',
            back: '点击下方阵营按钮参与全班实时投票，并领取你的探索积分冲榜！',
          },
        ];

  const pollOptions = opts.funnyMode
    ? ['🔥 太绝了我想催更', '🤯 居然还有这种操作', '👀 我能讲得更离谱']
    : ['👍 讲得很清楚', '✨ 选题超有意思', '💡 学到了新知识'];

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(opts.title)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    background: ${pal.bgAccent};
    color: ${pal.text};
    min-height: 100vh;
    padding: 16px;
    display: flex;
    justify-content: center;
  }
  .wrap { width: 100%; max-width: 480px; display: flex; flex-direction: column; gap: 12px; }
  .hero {
    background: ${pal.cardBg};
    border: 1px solid ${pal.border};
    border-radius: 20px;
    padding: 16px;
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .hero img { width: 62px; height: 62px; border-radius: 14px; object-fit: cover; flex-shrink: 0; }
  .hero h1 { font-size: 18px; line-height: 1.3; }
  .hero p { font-size: 12px; color: ${pal.muted}; margin-top: 4px; }
  .flip-card {
    background: ${pal.cardBg};
    border: 1.5px solid ${pal.border};
    border-radius: 18px;
    padding: 14px;
    cursor: pointer;
    transition: transform .15s, border-color .15s;
  }
  .flip-card:hover { transform: translateY(-2px); border-color: ${pal.primary}; }
  .tag { display: inline-block; font-size: 11px; font-weight: 700; padding: 2px 9px; border-radius: 999px; background: ${pal.soft}; color: ${pal.primary}; }
  .card-title { font-size: 15px; font-weight: 700; margin-top: 8px; line-height: 1.45; }
  .card-detail { font-size: 13px; color: ${pal.muted}; margin-top: 8px; line-height: 1.6; padding-top: 8px; border-top: 1px dashed ${pal.border}; display: none; }
  .flip-card.open .card-detail { display: block; }
  .panel { background: ${pal.cardBg}; border: 1px solid ${pal.border}; border-radius: 18px; padding: 14px; }
  .vote-btn {
    width: 100%; text-align: left; padding: 10px 12px; margin-top: 8px;
    border-radius: 12px; border: 1px solid ${pal.border}; background: ${pal.soft};
    color: ${pal.text}; font-size: 13px; font-weight: 600; cursor: pointer;
    display: flex; justify-content: space-between;
  }
  .btn { width: 100%; margin-top: 10px; padding: 11px; border: none; border-radius: 14px; background: ${pal.primary}; color: ${pal.primaryText}; font-weight: 800; font-size: 13px; cursor: pointer; }
  .row { display: flex; justify-content: space-between; padding: 6px 0; font-size: 12px; border-bottom: 1px dashed ${pal.border}; }
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    ${heroAsset ? `<img src="{{ASSET:${escapeHtml(heroAsset)}}}" alt="封面图" />` : '<div style="width:56px;height:56px;border-radius:14px;background:rgba(255,255,255,0.1);display:flex;align-items:center;justify-content:center;font-size:28px;">✨</div>'}
    <div>
      <h1>${escapeHtml(opts.title)}</h1>
      <p>${notes.length > 0 ? '已结合你的参考思路自动生成 · 点击每张线索卡展开探索' : '原创主题互动卡 · 点击线索卡解锁积分并参与投票'}</p>
    </div>
  </div>

  <div id="cards"></div>

  <div class="panel">
    <div style="font-size:13px;font-weight:700;">🗳️ 看完这张兴趣卡，你的第一反应是？</div>
    <div id="polls"></div>
    <button id="claim-btn" class="btn" onclick="claimScore()">🏆 探索完成，提交积分上全班榜</button>
    <div id="lb" style="margin-top:10px;"></div>
  </div>
</div>
<script>
${SOUND_HELPER_JS}
var CARDS = ${JSON.stringify(cards)};
var POLLS = ${JSON.stringify(pollOptions)};
var opened = {};
var voted = false;
var claimed = false;

function renderCards() {
  var box = document.getElementById('cards');
  box.innerHTML = CARDS.map(function (c, i) {
    return '<div class="flip-card' + (opened[i] ? ' open' : '') + '" onclick="toggleCard(' + i + ')">'
      + '<span class="tag">' + c.badge + (opened[i] ? ' · 已解锁 +25分' : ' · 点击翻开') + '</span>'
      + '<div class="card-title">' + c.front + '</div>'
      + '<div class="card-detail">' + c.back + '</div>'
      + '</div>';
  }).join('');
}

function toggleCard(i) {
  opened[i] = !opened[i];
  playTone(540 + i * 70, 0.12, 'triangle');
  renderCards();
}

function renderPolls(votes) {
  var v = votes || {};
  document.getElementById('polls').innerHTML = POLLS.map(function (opt) {
    var cnt = Number(v[opt] || 0);
    return '<button class="vote-btn" onclick="doVote(' + JSON.stringify(opt) + ')"><span>' + opt + '</span><span>' + cnt + ' 票</span></button>';
  }).join('');
}

function doVote(opt) {
  if (voted) return;
  voted = true;
  playTone(680, 0.14, 'triangle');
  if (window.CardStudio && window.CardStudio.vote) {
    window.CardStudio.vote(opt).then(renderPolls);
  }
}

function claimScore() {
  if (claimed) return;
  claimed = true;
  var score = Math.max(25, Object.keys(opened).filter(function (k) { return opened[k]; }).length * 25 + (voted ? 25 : 0));
  playTone(800, 0.2, 'triangle');
  var player = (window.CardStudio && window.CardStudio.getPlayer) ? window.CardStudio.getPlayer().name : '同学';
  document.getElementById('claim-btn').textContent = '✅ 已提交 ' + score + ' 分到全班榜！';
  if (window.CardStudio && window.CardStudio.submitScore) {
    window.CardStudio.submitScore({ playerName: player, score: score, label: '原创探索者' }).then(renderLB);
  }
}

function renderLB(list) {
  var rows = Array.isArray(list) ? list : [];
  if (!rows.length) return;
  document.getElementById('lb').innerHTML = rows.slice(0, 6).map(function (r, i) {
    return '<div class="row"><span>#' + (i + 1) + ' ' + r.playerName + '</span><strong>' + r.score + ' 分</strong></div>';
  }).join('');
}

renderCards();
renderPolls({});
if (window.CardStudio && window.CardStudio.getVotes) window.CardStudio.getVotes().then(renderPolls);
if (window.CardStudio && window.CardStudio.getLeaderboard) window.CardStudio.getLeaderboard().then(renderLB);
</script>
</body>
</html>`;
}

export function renderArcadeDodgeCard(opts: TemplateOptions): string {
  const pal = getPalette(opts.visualTheme, 'arcade');
  const isMagic = (opts.topicHint || opts.title).includes('扫帚') || (opts.topicHint || opts.title).includes('飞贼');
  const playerEmoji = isMagic ? '🧙' : '🏃';
  const goodEmoji = isMagic ? '✨' : '⭐';
  const badEmoji = isMagic ? '📕' : '📝';
  const duration = opts.hasTimer ? 15 : 25;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(opts.title)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
    background: ${pal.bgAccent};
    color: ${pal.text};
    min-height: 100vh;
    padding: 14px;
    display: flex;
    justify-content: center;
  }
  .wrap { width: 100%; max-width: 440px; display: flex; flex-direction: column; gap: 10px; }
  .hud {
    display: flex; justify-content: space-between; align-items: center;
    background: ${pal.cardBg}; border: 1px solid ${pal.border}; border-radius: 16px; padding: 10px 14px; font-size: 13px; font-weight: 700;
  }
  canvas {
    width: 100%; height: 390px; display: block;
    border-radius: 20px; border: 1.5px solid ${pal.border};
    background: rgba(8, 12, 24, 0.92); touch-action: none;
  }
  .btn {
    width: 100%; padding: 12px; border: none; border-radius: 14px;
    background: ${pal.primary}; color: ${pal.primaryText}; font-weight: 800; font-size: 14px; cursor: pointer;
  }
  .board {
    background: ${pal.cardBg}; border: 1px solid ${pal.border}; border-radius: 16px; padding: 12px; font-size: 12px;
  }
  .row { display: flex; justify-content: space-between; padding: 5px 0; border-bottom: 1px dashed ${pal.border}; }
</style>
</head>
<body>
<div class="wrap">
  <div class="hud">
    <span>${escapeHtml(opts.title)}</span>
    <span>分数: <b id="sc">0</b></span>
    <span>⏱ <b id="tm">${duration}</b>s</span>
  </div>
  <canvas id="cv" width="360" height="420"></canvas>
  <button id="start-btn" class="btn" onclick="startGame()">🚀 开始 ${duration} 秒极速挑战（滑动/方向键移动）</button>
  <div class="board">
    <div style="font-weight:700;margin-bottom:6px;">🏆 全班高分榜（接 ${goodEmoji} +10分，躲开 ${badEmoji} -15分）</div>
    <div id="lb">点击开始创造第一个记录！</div>
  </div>
</div>
<script>
${SOUND_HELPER_JS}
var DURATION = ${duration};
var cv = document.getElementById('cv');
var ctx = cv.getContext('2d');
var running = false, px = 180, score = 0, leftSec = DURATION, items = [], raf = 0, secTimer = null;
var keys = { left: false, right: false };

window.addEventListener('keydown', function (e) {
  if (e.key === 'ArrowLeft' || e.key === 'a') keys.left = true;
  if (e.key === 'ArrowRight' || e.key === 'd') keys.right = true;
});
window.addEventListener('keyup', function (e) {
  if (e.key === 'ArrowLeft' || e.key === 'a') keys.left = false;
  if (e.key === 'ArrowRight' || e.key === 'd') keys.right = false;
});
function moveToClient(clientX) {
  var rect = cv.getBoundingClientRect();
  px = Math.max(24, Math.min(336, ((clientX - rect.left) / rect.width) * 360));
}
cv.addEventListener('mousemove', function (e) { if (running) moveToClient(e.clientX); });
cv.addEventListener('touchmove', function (e) { if (running && e.touches[0]) { e.preventDefault(); moveToClient(e.touches[0].clientX); } }, { passive: false });

function startGame() {
  running = true; px = 180; score = 0; leftSec = DURATION; items = [];
  document.getElementById('sc').textContent = '0';
  document.getElementById('tm').textContent = String(DURATION);
  document.getElementById('start-btn').textContent = '挑战进行中… 接住 ${goodEmoji} 躲开 ${badEmoji}';
  clearInterval(secTimer);
  secTimer = setInterval(function () {
    leftSec--;
    document.getElementById('tm').textContent = String(leftSec);
    if (leftSec <= 0) endGame();
  }, 1000);
  cancelAnimationFrame(raf);
  loop();
}

function loop() {
  if (!running) return;
  if (keys.left) px = Math.max(24, px - 6);
  if (keys.right) px = Math.min(336, px + 6);
  if (Math.random() < 0.085) {
    items.push({ x: 24 + Math.random() * 312, y: -20, vy: 2.8 + Math.random() * 2.8, bad: Math.random() < 0.45 });
  }
  ctx.clearRect(0, 0, 360, 420);
  ctx.font = '32px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('${playerEmoji}', px, 382);

  for (var i = items.length - 1; i >= 0; i--) {
    var it = items[i];
    it.y += it.vy;
    ctx.font = '26px sans-serif';
    ctx.fillText(it.bad ? '${badEmoji}' : '${goodEmoji}', it.x, it.y);
    if (Math.abs(it.x - px) < 28 && Math.abs(it.y - 372) < 28) {
      if (it.bad) { score = Math.max(0, score - 15); playTone(180, 0.14, 'sawtooth'); }
      else { score += 10; playTone(720, 0.1, 'triangle'); }
      document.getElementById('sc').textContent = String(score);
      items.splice(i, 1);
    } else if (it.y > 440) {
      items.splice(i, 1);
    }
  }
  raf = requestAnimationFrame(loop);
}

function endGame() {
  running = false;
  clearInterval(secTimer);
  playTone(820, 0.25, 'triangle');
  document.getElementById('start-btn').textContent = '🎯 本局得分 ' + score + '！点击再来一局';
  var player = (window.CardStudio && window.CardStudio.getPlayer) ? window.CardStudio.getPlayer().name : '同学';
  if (window.CardStudio && window.CardStudio.submitScore) {
    window.CardStudio.submitScore({ playerName: player, score: score }).then(showLB);
  }
}

function showLB(list) {
  var box = document.getElementById('lb');
  if (!list || !list.length) return;
  box.innerHTML = list.slice(0, 5).map(function (r, i) {
    return '<div class="row"><span>#' + (i + 1) + ' ' + r.playerName + '</span><strong>' + r.score + ' 分</strong></div>';
  }).join('');
}
if (window.CardStudio && window.CardStudio.getLeaderboard) {
  window.CardStudio.getLeaderboard().then(showLB);
}
ctx.fillStyle = '#94A3B8'; ctx.font = '15px sans-serif'; ctx.textAlign = 'center';
ctx.fillText('点击下方按钮开始挑战', 180, 210);
</script>
</body>
</html>`;
}
