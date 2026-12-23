import { createAbortScope } from '../shared/abort-scope';
import type { CardDatabaseState, LeaderboardEntry } from '../types';

export function apiBase() {
  const path = location.pathname.replace(/\/index\.html$/, '').replace(/\/$/, '');
  return path + '/api/';
}

export async function request<T>(route: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const scope = createAbortScope(signal ? [signal] : [], route === 'ai/generate' ? 125000 : 15000);
  try {
    const result = await fetch(apiBase() + route, {
      signal: scope.signal,
      cache: 'no-store',
      ...(body === undefined ? {} : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      }),
    });
    const data = await result.json();
    if (!result.ok) throw new Error(typeof data?.error === 'string' ? data.error : '请求失败，请稍后重试。');
    return data;
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (scope.signal.aborted) throw new Error('等待超时，请稍后重试。');
    if (error instanceof TypeError || error instanceof SyntaxError) throw new Error('没有收到工坊服务的回复，请检查网络和课件入口。');
    throw error;
  } finally {
    scope.dispose();
  }
}

export function fetchCardDb(id: string) {
  return request<CardDatabaseState>('cards/' + encodeURIComponent(id) + '/db');
}

export async function submitCardScore(id: string, entry: Omit<LeaderboardEntry, 'id' | 'createdAt'>) {
  return (await request<CardDatabaseState>('cards/' + encodeURIComponent(id) + '/scores', entry)).leaderboard;
}

export async function voteInCard(id: string, option: string) {
  return (await request<CardDatabaseState>('cards/' + encodeURIComponent(id) + '/votes', { option })).votes;
}
