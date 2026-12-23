function buildStudioBridgeScript(cardId: string, playerName: string): string {
  const safeCardId = JSON.stringify(cardId).replaceAll('<', '\\u003c');
  const safePlayerName = JSON.stringify(playerName).replaceAll('<', '\\u003c');

  return `<script>
(function () {
  var CARD_ID = ${safeCardId};
  var PLAYER_NAME = ${safePlayerName};
  var pending = Object.create(null);
  var seq = 0;

  function reportRuntimeError(msg) {
    try {
      window.parent.postMessage({
        channel: 'INTEREST_CARD_STUDIO_ERROR',
        cardId: CARD_ID,
        message: String(msg || '运行出错').slice(0, 300)
      }, '*');
    } catch (e) {}
  }

  window.addEventListener('error', function (ev) {
    var errObj = ev && ev.error;
    var detail = (errObj && errObj.message) || (ev && ev.message) || '脚本运行出错';
    if (ev && ev.lineno) detail += ' (第 ' + ev.lineno + ' 行)';
    reportRuntimeError(detail);
  });
  window.addEventListener('unhandledrejection', function (ev) {
    var reason = ev && ev.reason;
    reportRuntimeError(reason && reason.message ? reason.message : String(reason || '异步操作出错'));
  });
  window.addEventListener('securitypolicyviolation', function (ev) {
    reportRuntimeError('安全策略拦截：' + (ev && ev.violatedDirective ? ev.violatedDirective : '禁止外部资源'));
  });

  function callHost(action, payload) {
    return new Promise(function (resolve) {
      var reqId = 'cs_' + (++seq) + '_' + Date.now();
      var timer = setTimeout(function () {
        delete pending[reqId];
        resolve(null);
      }, 2500);
      pending[reqId] = function (data) {
        clearTimeout(timer);
        delete pending[reqId];
        resolve(data);
      };
      try {
        window.parent.postMessage({
          channel: 'INTEREST_CARD_STUDIO',
          reqId: reqId,
          cardId: CARD_ID,
          action: action,
          payload: payload || {}
        }, '*');
      } catch (e) {
        clearTimeout(timer);
        delete pending[reqId];
        resolve(null);
      }
    });
  }

  window.addEventListener('message', function (ev) {
    var msg = ev && ev.data;
    if (ev.source !== window.parent || !msg || msg.channel !== 'INTEREST_CARD_STUDIO_REPLY') return;
    var fn = pending[msg.reqId];
    if (fn) fn(msg.data);
  });

  window.CardStudio = {
    getPlayer: function () {
      return { name: PLAYER_NAME };
    },
    submitScore: function (entry) {
      return callHost('submitScore', {
        playerName: (entry && entry.playerName) || PLAYER_NAME,
        score: Number((entry && entry.score) || 0),
        group: (entry && entry.group) || '',
        label: (entry && entry.label) || ''
      });
    },
    getLeaderboard: function () {
      return callHost('getLeaderboard', {}).then(function (list) {
        return Array.isArray(list) ? list : [];
      });
    },
    vote: function (option) {
      return callHost('vote', { option: String(option || '') });
    },
    getVotes: function () {
      return callHost('getVotes', {}).then(function (votes) {
        return votes && typeof votes === 'object' ? votes : {};
      });
    }
  };
})();
</script>`;
}

function buildOfflineFallbackScript(cardId: string): string {
  const storageKey = JSON.stringify(`offline_card_studio_${cardId}`);
  return `<script>
(function () {
  var KEY = ${storageKey};
  var memory = { leaderboard: [], votes: {} };
  function loadState() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return memory;
  }
  function saveState(st) {
    memory = st;
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {}
  }
  var player = '本地玩家';
  try {
    player = localStorage.getItem('offline_card_player_name') || '本地玩家';
  } catch (e) {}

  window.CardStudio = {
    getPlayer: function () {
      return { name: player };
    },
    submitScore: function (entry) {
      var st = loadState();
      var item = {
        id: 'local_' + Date.now(),
        playerName: (entry && entry.playerName) || player,
        score: Number((entry && entry.score) || 0),
        group: (entry && entry.group) || '',
        label: (entry && entry.label) || '',
        createdAt: Date.now()
      };
      st.leaderboard.push(item);
      st.leaderboard.sort(function (a, b) { return b.score - a.score; });
      st.leaderboard = st.leaderboard.slice(0, 30);
      saveState(st);
      return Promise.resolve(st.leaderboard);
    },
    getLeaderboard: function () {
      return Promise.resolve(loadState().leaderboard);
    },
    vote: function (option) {
      var st = loadState();
      var k = String(option || '');
      if (k) st.votes[k] = (st.votes[k] || 0) + 1;
      saveState(st);
      return Promise.resolve(st.votes);
    },
    getVotes: function () {
      return Promise.resolve(loadState().votes);
    }
  };
})();
</script>`;
}

// Keep the same resource restrictions in preview, trial run and downloaded cards.
const policy = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; base-uri 'none'; form-action 'none'">`;

function inject(html: string, script: string) {
  const doc = html.replace(/^<!doctype\s+html>\s*(?:<!--[\s\S]*?-->\s*)*<html\b[^>]*>\s*(?:<!--[\s\S]*?-->\s*)*<head\b[^>]*>/i, (prefix) => prefix + policy + script);
  return doc === html ? '<p>作品格式不完整。</p>' : doc;
}

export function buildIframeSrcDoc(html: string, cardId: string, playerName: string) {
  return inject(html, buildStudioBridgeScript(cardId, playerName));
}

export function buildStandaloneHtmlFile(html: string, cardId: string) {
  const doc = inject(html, buildOfflineFallbackScript(cardId));
  const src = doc.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>兴趣卡</title><style>body{margin:0}iframe{display:block;width:100%;height:100dvh;border:none}</style></head><body><iframe sandbox="allow-scripts" title="兴趣卡" srcdoc="${src}"></iframe></body></html>`;
}

export function trialDocument(html: string) {
  return inject(
    html,
    `<script>
    (() => {
    let firstError = '';
    const recordError = (msg) => { if (!firstError) firstError = String(msg || '脚本启动失败').slice(0, 260); };
    addEventListener("error", (e) => {
      const m = (e && e.error && e.error.message) || (e && e.message) || '脚本语法或运行错误';
      recordError(e && e.lineno ? m + ' (第 ' + e.lineno + ' 行)' : m);
    });
    addEventListener("unhandledrejection", (e) => {
      const r = e && e.reason;
      recordError(r && r.message ? r.message : String(r || '未处理的异步错误'));
    });
    addEventListener("securitypolicyviolation", (e) => {
      recordError('禁止加载外部资源 (' + (e && e.violatedDirective || 'CSP') + ')');
    });
    addEventListener("load", () => setTimeout(() => {
      const visible = document.body && (document.body.innerText.trim() || document.body.querySelector("canvas,svg,img,input,button"));
      if (firstError) {
        parent.postMessage({trial: 'error', error: firstError}, '*');
      } else if (!visible) {
        parent.postMessage({trial: 'error', error: '页面启动后没有渲染任何可见内容'}, '*');
      } else {
        parent.postMessage({trial: 'ready'}, '*');
      }
    }, 150));
    })();
  </script>` + buildOfflineFallbackScript('trial'),
  );
}
