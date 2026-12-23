import { ASSET_BY_ID } from '../data/themes-and-assets';
import type { AssetItem } from '../types';

/**
 * Replaces {{ASSET:asset-id}} placeholders in generated HTML with offline inline Data URIs
 * (supports both built-in SVG assets and student-uploaded local images).
 */
export function resolveAssetPlaceholders(html: string, customAssets: AssetItem[] = []): string {
  const customMap = new Map<string, string>();
  for (const item of customAssets) {
    customMap.set(item.id.toLowerCase(), item.dataUri);
  }
  return html.replace(/\{\{ASSET:([a-z0-9_-]+)\}\}/gi, (_match, id: string) => {
    const key = id.toLowerCase();
    if (customMap.has(key)) return customMap.get(key)!;
    const found = ASSET_BY_ID[key];
    return found ? found.dataUri : '';
  });
}

function buildStudioBridgeScript(cardId: string, playerName: string): string {
  const safeCardId = JSON.stringify(cardId);
  const safePlayerName = JSON.stringify(playerName);

  return `<script>
(function () {
  var CARD_ID = ${safeCardId};
  var PLAYER_NAME = ${safePlayerName};
  var pending = Object.create(null);
  var seq = 0;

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
    if (!msg || msg.channel !== 'INTEREST_CARD_STUDIO_REPLY') return;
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
  function loadState() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return { leaderboard: [], votes: {} };
  }
  function saveState(st) {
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

function injectBeforeHeadClose(html: string, snippet: string, customAssets: AssetItem[] = []): string {
  const resolved = resolveAssetPlaceholders(html, customAssets);
  if (/<head[^>]*>/i.test(resolved)) {
    return resolved.replace(/<head([^>]*)>/i, `<head$1>\n${snippet}`);
  }
  if (/<html[^>]*>/i.test(resolved)) {
    return resolved.replace(/<html([^>]*)>/i, `<html$1>\n<head>${snippet}</head>`);
  }
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">${snippet}</head><body>${resolved}</body></html>`;
}

export function buildIframeSrcDoc(
  rawHtml: string,
  cardId: string,
  playerName: string,
  customAssets: AssetItem[] = [],
): string {
  return injectBeforeHeadClose(rawHtml, buildStudioBridgeScript(cardId, playerName), customAssets);
}

export function buildStandaloneHtmlFile(
  rawHtml: string,
  cardId: string,
  customAssets: AssetItem[] = [],
): string {
  return injectBeforeHeadClose(rawHtml, buildOfflineFallbackScript(cardId), customAssets);
}
