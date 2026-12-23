import { useEffect, useMemo, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import { buildIframeSrcDoc } from '../lib/card-sdk';
import { fetchCardDb, submitCardScore, voteInCard } from '../lib/platform-adapter';
import type { AssetItem } from '../types';

interface CardPreviewFrameProps {
  html: string | null;
  cardId: string;
  playerName: string;
  deviceMode: 'phone' | 'desktop';
  reloadNonce: number;
  customAssets?: AssetItem[];
  onDataChange?: () => void;
}

export function CardPreviewFrame({
  html,
  cardId,
  playerName,
  deviceMode,
  reloadNonce,
  customAssets = [],
  onDataChange,
}: CardPreviewFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const srcDoc = useMemo(() => {
    if (!html) return '';
    return buildIframeSrcDoc(html, cardId, playerName, customAssets);
  }, [html, cardId, playerName, customAssets]);

  useEffect(() => {
    async function handleMessage(ev: MessageEvent) {
      const iframeWin = iframeRef.current?.contentWindow;
      if (!iframeWin || ev.source !== iframeWin) return;
      const msg = ev.data as {
        channel?: string;
        reqId?: string;
        cardId?: string;
        action?: string;
        payload?: Record<string, unknown>;
      };
      if (!msg || msg.channel !== 'INTEREST_CARD_STUDIO' || !msg.reqId) return;

      const targetCardId = msg.cardId || cardId;
      let result: unknown = null;

      if (msg.action === 'getLeaderboard') {
        result = (await fetchCardDb(targetCardId)).leaderboard;
      } else if (msg.action === 'submitScore') {
        const p = msg.payload || {};
        result = await submitCardScore(targetCardId, {
          playerName: String(p.playerName || playerName),
          score: Number(p.score || 0),
          group: p.group ? String(p.group) : undefined,
          label: p.label ? String(p.label) : undefined,
        });
        onDataChange?.();
      } else if (msg.action === 'getVotes') {
        result = (await fetchCardDb(targetCardId)).votes;
      } else if (msg.action === 'vote') {
        const p = msg.payload || {};
        result = await voteInCard(targetCardId, String(p.option || ''));
        onDataChange?.();
      }

      iframeWin.postMessage(
        {
          channel: 'INTEREST_CARD_STUDIO_REPLY',
          reqId: msg.reqId,
          data: result,
        },
        '*',
      );
    }

    const listener = (ev: MessageEvent) => {
      void handleMessage(ev);
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [cardId, playerName, onDataChange]);

  if (!html) {
    return (
      <div
        className={
          deviceMode === 'phone'
            ? 'relative mx-auto flex h-[610px] w-[332px] max-w-full flex-col items-center justify-center rounded-[40px] border-[8px] border-[#1F2329] bg-white px-8 text-center shadow-xl'
            : 'mx-auto flex h-full min-h-[540px] w-full max-w-[780px] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-8 text-center shadow-sm'
        }
      >
        {deviceMode === 'phone' && (
          <div className="absolute top-2.5 h-5 w-24 rounded-full bg-[#1F2329]" />
        )}
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
          <Sparkles className="h-7 w-7" />
        </div>
        <p className="mt-4 text-sm font-semibold text-slate-700">还没有可预览的兴趣卡</p>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
          在中间对话框说出你的想法，或者点一个灵感卡片，几秒钟就能在这里直接试玩！
        </p>
      </div>
    );
  }

  if (deviceMode === 'phone') {
    return (
      <div className="relative mx-auto flex h-[620px] w-[336px] max-w-full flex-col overflow-hidden rounded-[40px] border-[8px] border-[#1B1E24] bg-[#0B1020] shadow-2xl">
        <div className="pointer-events-none absolute left-1/2 top-2 z-10 h-5 w-24 -translate-x-1/2 rounded-full bg-[#1B1E24]" />
        <iframe
          key={`${cardId}-${reloadNonce}`}
          ref={iframeRef}
          title="兴趣卡实时预览"
          sandbox="allow-scripts"
          srcDoc={srcDoc}
          className="h-full w-full flex-1 border-0 bg-white pt-4"
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-full min-h-[560px] w-full max-w-[820px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg">
      <div className="flex items-center gap-1.5 border-b border-slate-100 bg-slate-50 px-3.5 py-2">
        <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
        <span className="ml-2 text-[11px] text-slate-400">单文件网页实时沙箱预览（无需部署）</span>
      </div>
      <iframe
        key={`${cardId}-${reloadNonce}`}
        ref={iframeRef}
        title="兴趣卡宽屏预览"
        sandbox="allow-scripts"
        srcDoc={srcDoc}
        className="h-full w-full flex-1 border-0 bg-white"
      />
    </div>
  );
}
