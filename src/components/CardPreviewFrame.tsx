import { useEffect, useMemo, useRef } from 'react';
import { buildIframeSrcDoc } from '../lib/card-sdk';
import { fetchCardDb, submitCardScoreDetailed, voteInCard } from '../lib/platform-adapter';
import type { ScoreSubmitResult } from '../types';

interface CardPreviewFrameProps {
  html: string;
  cardId: string;
  playerName: string;
  deviceMode: 'phone' | 'desktop';
  reloadNonce: number;
  onRuntimeError?: (message: string) => void;
  onScoreSubmitted?: (result: ScoreSubmitResult & { score: number }) => void;
}

export function CardPreviewFrame({
  html,
  cardId,
  playerName,
  deviceMode,
  reloadNonce,
  onRuntimeError,
  onScoreSubmitted,
}: CardPreviewFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const errorCallbackRef = useRef(onRuntimeError);
  errorCallbackRef.current = onRuntimeError;
  const scoreCallbackRef = useRef(onScoreSubmitted);
  scoreCallbackRef.current = onScoreSubmitted;

  const srcDoc = useMemo(() => {
    if (!html) return '';
    return buildIframeSrcDoc(html, cardId, playerName);
  }, [html, cardId, playerName]);

  useEffect(() => {
    async function handleMessage(ev: MessageEvent) {
      const iframeWin = iframeRef.current?.contentWindow;
      if (!iframeWin || ev.source !== iframeWin) return;
      const msg = ev.data as {
        channel?: string;
        reqId?: string;
        cardId?: string;
        action?: string;
        message?: string;
        payload?: Record<string, unknown>;
      };
      if (!msg) return;

      if (msg.channel === 'INTEREST_CARD_STUDIO_ERROR' && msg.cardId === cardId && typeof msg.message === 'string') {
        errorCallbackRef.current?.(msg.message);
        return;
      }

      if (msg.channel !== 'INTEREST_CARD_STUDIO' || !msg.reqId) return;
      if (msg.cardId !== cardId || typeof msg.reqId !== 'string') return;
      const targetCardId = cardId;
      let result: unknown = null;

      if (msg.action === 'getLeaderboard') {
        result = (await fetchCardDb(targetCardId)).leaderboard;
      } else if (msg.action === 'submitScore') {
        const p = msg.payload || {};
        const score = Number(p.score || 0);
        const detail = await submitCardScoreDetailed(targetCardId, {
          playerName: String(p.playerName || playerName),
          score,
          group: p.group ? String(p.group) : undefined,
          label: p.label ? String(p.label) : undefined,
        });
        result = detail.leaderboard;
        scoreCallbackRef.current?.({ ...detail, score });
      } else if (msg.action === 'getVotes') {
        result = (await fetchCardDb(targetCardId)).votes;
      } else if (msg.action === 'vote') {
        const p = msg.payload || {};
        result = await voteInCard(targetCardId, String(p.option || ''));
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
      void handleMessage(ev).catch(() => undefined);
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [cardId, playerName]);

  return (
    <div className={deviceMode === 'phone' ? 'phone-frame' : 'wide-frame'}>
      <iframe
        key={cardId + '-' + reloadNonce}
        ref={iframeRef}
        title="兴趣卡实时试玩"
        sandbox="allow-scripts allow-downloads"
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        className="h-full w-full border-0 bg-white"
      />
    </div>
  );
}
