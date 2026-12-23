import { createAbortScope } from '../shared/abort-scope';
import type {
  AwardCategoryKey,
  BadgeRequestItem,
  CardDatabaseState,
  CardProject,
  ClassAwardsState,
  CritiqueItem,
  GalleryCard,
  GalleryFeedbackItem,
  LeaderboardEntry,
  PulseResponse,
  ScoreSubmitResult,
  TeacherOverview,
  TeacherStudentDetail,
  WorkspaceResponse,
} from '../types';

export function apiBase() {
  return '/api/';
}

export async function request<T>(
  route: string,
  body?: unknown,
  signal?: AbortSignal,
  methodOverride?: 'GET' | 'POST' | 'DELETE',
): Promise<T> {
  const timeoutMs =
    route === 'ai/generate' || /\/fix$/.test(route) ? 125000 : route === 'ai/critique' ? 42000 : 18000;
  const scope = createAbortScope(signal ? [signal] : [], timeoutMs);
  const method = methodOverride ?? (body === undefined ? 'GET' : 'POST');
  try {
    const result = await fetch(apiBase() + route, {
      signal: scope.signal,
      cache: 'no-store',
      method,
      ...(body === undefined ? {} : {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    const data = await result.json();
    if (!result.ok) {
      const rawMsg = typeof data?.error === 'string' ? data.error : '请求失败，请稍后重试。';
      const friendlyMsg =
        result.status === 401 || /student_identity_required/i.test(rawMsg)
          ? '学生登录状态已失效，请点击重新登录。'
          : rawMsg;
      const error = new Error(friendlyMsg);
      throw Object.assign(error, { status: result.status });
    }
    return data;
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (scope.signal.aborted) throw new Error('等待超时，请稍后重试。');
    if (error instanceof TypeError || error instanceof SyntaxError) {
      throw new Error('没有收到工坊服务的回复，请检查网络和课件入口。');
    }
    throw error;
  } finally {
    scope.dispose();
  }
}

export function fetchWorkspace(signal?: AbortSignal) {
  return request<WorkspaceResponse>('workspace', undefined, signal);
}
export function saveWorkspace(projects: CardProject[], baseUpdatedAt: number, signal?: AbortSignal) {
  return request<{ ok: boolean; updatedAt: number }>('workspace', { projects, baseUpdatedAt }, signal);
}
export function fetchWorkspaceVersion(id: string, signal?: AbortSignal) {
  return request<{ id: string; html: string }>('workspace/version/' + encodeURIComponent(id), undefined, signal);
}
export function reportWorkspaceError(error: string, prompt?: string) {
  return request<{ ok: boolean }>('workspace/error', { error, prompt }).catch(() => ({ ok: false }));
}
export function fetchPulse(signal?: AbortSignal) {
  return request<PulseResponse>('pulse', undefined, signal);
}
export function reportBadgeCount(count: number) {
  return request<{ ok: boolean }>('workspace/badges', { count }).catch(() => ({ ok: false }));
}
export function applyTeacherBadge(badgeId: string, reason: string) {
  return request<{ request: BadgeRequestItem; badgeRequests: BadgeRequestItem[] }>('badges/apply', { badgeId, reason });
}
export function requestAiCritique(html: string, title: string, versionNumber: number) {
  return request<{ items: CritiqueItem[] }>('ai/critique', { html, title, versionNumber });
}
export function fetchGalleryDetail(id: string) {
  return request<{ card: GalleryCard }>('gallery/' + encodeURIComponent(id));
}
export function submitGalleryFeedback(id: string, content: string) {
  return request<{ item: GalleryFeedbackItem; feedback: GalleryFeedbackItem[] }>(
    'gallery/' + encodeURIComponent(id) + '/feedback', { content },
  );
}
export function toggleResolveFeedback(cardId: string, fbId: string) {
  return request<{ feedback: GalleryFeedbackItem[] }>(
    'gallery/' + encodeURIComponent(cardId) + '/feedback/' + encodeURIComponent(fbId) + '/resolve', {},
  );
}
export function fetchCardDb(id: string) {
  return request<CardDatabaseState>('cards/' + encodeURIComponent(id) + '/db');
}
export function submitCardScoreDetailed(id: string, entry: Omit<LeaderboardEntry, 'id' | 'createdAt'>) {
  return request<ScoreSubmitResult>('cards/' + encodeURIComponent(id) + '/scores', entry);
}
export async function submitCardScore(id: string, entry: Omit<LeaderboardEntry, 'id' | 'createdAt'>) {
  return (await submitCardScoreDetailed(id, entry)).leaderboard;
}
export async function voteInCard(id: string, option: string) {
  return (await request<CardDatabaseState>('cards/' + encodeURIComponent(id) + '/votes', { option })).votes;
}
export function fetchAwards(signal?: AbortSignal) {
  return request<ClassAwardsState>('awards', undefined, signal);
}
export function castAwardVote(category: AwardCategoryKey, cardId: string) {
  return request<ClassAwardsState>('awards/vote', { category, cardId });
}
export function setTeacherAwardsStatus(status: 'closed' | 'open' | 'revealed', reset = false) {
  return request<{ ok: boolean; awards: ClassAwardsState }>('teacher/awards/status', { status, reset });
}
export function fetchTeacherOverview(signal?: AbortSignal) {
  return request<TeacherOverview>('teacher/overview', undefined, signal);
}
export function fetchTeacherStudentDetail(studentId: string, signal?: AbortSignal) {
  return request<TeacherStudentDetail>('teacher/students/' + encodeURIComponent(studentId), undefined, signal);
}
export function fetchTeacherStudentVersion(studentId: string, versionId: string, signal?: AbortSignal) {
  return request<{ id: string; html: string }>(
    'teacher/students/' + encodeURIComponent(studentId) + '/versions/' + encodeURIComponent(versionId), undefined, signal,
  );
}
export function deleteTeacherGalleryCard(cardId: string) {
  return request<{ cards: GalleryCard[] }>('teacher/gallery/' + encodeURIComponent(cardId), undefined, undefined, 'DELETE');
}
export function deleteTeacherStudent(studentId: string) {
  return request<{ ok: boolean; removedStudentId: string; removedGalleryIds: string[] }>(
    'teacher/students/' + encodeURIComponent(studentId),
    undefined,
    undefined,
    'DELETE',
  );
}
export function deleteTeacherStudentProject(studentId: string, projectId: string) {
  return request<TeacherStudentDetail & { removedPublishedId?: string }>(
    'teacher/students/' + encodeURIComponent(studentId) + '/projects/' + encodeURIComponent(projectId),
    undefined,
    undefined,
    'DELETE',
  );
}
export function publishTeacherStudentProject(
  studentId: string,
  projectId: string,
  options?: { versionId?: string; title?: string; icon?: string; description?: string },
) {
  return request<{ ok: boolean; card: GalleryCard; gallery: GalleryCard[]; student: TeacherStudentDetail }>(
    'teacher/students/' + encodeURIComponent(studentId) + '/projects/' + encodeURIComponent(projectId) + '/publish',
    options || {},
  );
}
export function fixTeacherStudentProject(
  studentId: string,
  projectId: string,
  options?: { versionId?: string; errorDetail?: string },
) {
  return request<{ ok: boolean; version: { id: string; versionNumber: number; title: string; summary: string; html: string }; student: TeacherStudentDetail; card?: GalleryCard }>(
    'teacher/students/' + encodeURIComponent(studentId) + '/projects/' + encodeURIComponent(projectId) + '/fix',
    options || {},
  );
}
export function clearTeacherStudentError(studentId: string) {
  return request<{ ok: boolean }>('teacher/students/' + encodeURIComponent(studentId) + '/clear-error', {});
}
export function deleteTeacherGalleryFeedback(cardId: string, fbId: string) {
  return request<{ feedback: GalleryFeedbackItem[] }>(
    'teacher/gallery/' + encodeURIComponent(cardId) + '/feedback/' + encodeURIComponent(fbId),
    undefined,
    undefined,
    'DELETE',
  );
}
export function reviewTeacherBadgeRequest(requestId: string, action: 'approve' | 'reject') {
  return request<{ ok: boolean; badgeRequests: BadgeRequestItem[] }>('teacher/badges/review', { requestId, action });
}
export function awardTeacherBadge(studentId: string, badgeId: string, note?: string) {
  return request<{ ok: boolean }>('teacher/badges/award', { studentId, badgeId, note });
}
