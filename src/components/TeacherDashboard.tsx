import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  Crown,
  Eye,
  Monitor,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Smartphone,
  Sparkles,
  Star,
  Swords,
  Trash2,
  Trophy,
  Users,
  Vote,
  Wrench,
  X,
} from 'lucide-react';
import {
  awardTeacherBadge,
  clearTeacherStudentError,
  deleteTeacherGalleryCard,
  deleteTeacherGalleryFeedback,
  deleteTeacherStudent,
  deleteTeacherStudentProject,
  fetchGalleryDetail,
  fetchTeacherOverview,
  fetchTeacherStudentDetail,
  fetchTeacherStudentVersion,
  fixTeacherStudentProject,
  publishTeacherStudentProject,
  reviewTeacherBadgeRequest,
  setTeacherAwardsStatus,
} from '../lib/platform-adapter';
import { BADGE_CATALOG, TEACHER_BADGE_CATALOG } from '../lib/badges';
import type {
  CardProject,
  CardVersion,
  GalleryCard,
  Session,
  TeacherOverview,
  TeacherStudentDetail,
  TeacherStudentSummary,
} from '../types';
import { versionCount } from '../lib/projects';
import { CardPreviewFrame } from './CardPreviewFrame';

function formatAgo(timestamp: number) {
  const diffMin = Math.floor(Math.max(0, Date.now() - timestamp) / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return m ? `${h} 小时 ${m} 分钟前` : `${h} 小时前`;
}

function statusCategoryRank(s: TeacherStudentSummary) {
  if (s.needsAttention) return 0; // ⚠️ 报错/需关注
  if (s.lastStatus === 'generating') return 1; // ✨ 生成中
  if (s.publishedCount > 0) return 2; // 🟢 已发布
  if (s.totalVersions > 0) return 3; // 🔵 迭代中
  return 4; // ⚪ 未出第一版
}

export function TeacherDashboard({ session }: { session: Session }) {
  const [overview, setOverview] = useState<TeacherOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [tab, setTab] = useState<'students' | 'gallery' | 'badges' | 'awards'>('students');
  const [filter, setFilter] = useState<'all' | 'attention' | 'published' | 'generating'>('all');
  const [sortBy, setSortBy] = useState<'status' | 'active' | 'versions' | 'badges' | 'name'>('status');
  const [expandedTextIds, setExpandedTextIds] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState('');
  const [lastUpdated, setLastUpdated] = useState(0);
  const [awardsBusy, setAwardsBusy] = useState(false);
  const [publishingStudentId, setPublishingStudentId] = useState('');
  const [fixingStudentId, setFixingStudentId] = useState('');
  const [inspectRuntimeError, setInspectRuntimeError] = useState('');

  // Direct badge award target student
  const [awardStudentId, setAwardStudentId] = useState('');
  const [badgeBusy, setBadgeBusy] = useState('');

  // Student inspector modal
  const [inspecting, setInspecting] = useState<TeacherStudentDetail | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState('');
  const [activeVersionId, setActiveVersionId] = useState('');
  const [versionLoadError, setVersionLoadError] = useState('');
  const [deviceMode, setDeviceMode] = useState<'desktop' | 'phone'>('desktop');
  const [reloadNonce, setReloadNonce] = useState(0);

  // Gallery projector modal
  const [previewCard, setPreviewCard] = useState<GalleryCard | null>(null);

  const badgeById = useMemo(() => new Map(BADGE_CATALOG.map((b) => [b.id, b])), []);

  async function refresh(silent = false) {
    if (!silent) setLoading(true);
    setError('');
    try {
      const data = await fetchTeacherOverview();
      setOverview(data);
      setLastUpdated(Date.now());
      if (!awardStudentId && data.students.length > 0) {
        setAwardStudentId(data.students[0].studentId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取课堂进度失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh(false);
    const timer = setInterval(() => void refresh(true), 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const filteredStudents = useMemo(() => {
    if (!overview) return [];
    const q = query.trim().toLowerCase();
    const list = overview.students.filter((s) => {
      if (filter === 'attention' && !s.needsAttention) return false;
      if (filter === 'published' && s.publishedCount === 0) return false;
      if (filter === 'generating' && s.lastStatus !== 'generating') return false;
      if (!q) return true;
      return (
        s.studentName.toLowerCase().includes(q) ||
        s.currentTitle.toLowerCase().includes(q) ||
        s.lastPrompt.toLowerCase().includes(q) ||
        s.lastError.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'status') {
        const diff = statusCategoryRank(a) - statusCategoryRank(b);
        if (diff !== 0) return diff;
        return Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0);
      }
      if (sortBy === 'versions') {
        return Number(b.totalVersions || 0) - Number(a.totalVersions || 0) || Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0);
      }
      if (sortBy === 'badges') {
        return Number(b.badgeCount || 0) - Number(a.badgeCount || 0) || Number(b.totalVersions || 0) - Number(a.totalVersions || 0);
      }
      if (sortBy === 'name') {
        return a.studentName.localeCompare(b.studentName, 'zh-CN');
      }
      return Number(b.lastActiveAt || 0) - Number(a.lastActiveAt || 0);
    });
  }, [overview, filter, query, sortBy]);

  function toggleExpandText(studentId: string) {
    setExpandedTextIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  }

  const pendingRequests = useMemo(
    () => (overview?.badgeRequests || []).filter((r) => r.status === 'pending'),
    [overview?.badgeRequests],
  );
  const handledRequests = useMemo(
    () => (overview?.badgeRequests || []).filter((r) => r.status !== 'pending').slice(0, 20),
    [overview?.badgeRequests],
  );

  async function openStudent(student: { studentId: string }) {
    setInspectLoading(true);
    setInspectRuntimeError('');
    setError('');
    try {
      const detail = await fetchTeacherStudentDetail(student.studentId);
      setInspecting(detail);
      const firstProj = detail.projects.find((p) => p.versions.length > 0) || detail.projects[0];
      setActiveProjectId(firstProj?.id || '');
      setActiveVersionId(firstProj?.activeVersionId || firstProj?.versions.at(-1)?.id || '');
      setReloadNonce((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : '该学生还没有已保存的版本');
    } finally {
      setInspectLoading(false);
    }
  }

  async function openGalleryPreview(card: GalleryCard) {
    try {
      const { card: full } = await fetchGalleryDetail(card.id);
      setPreviewCard(full);
      setReloadNonce((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : '载入作品失败');
    }
  }

  async function removeGalleryCard(card: GalleryCard) {
    if (!window.confirm(`确定要从展厅彻底删除「${card.title}」（作者：${card.authorName}）吗？其展厅网页和留言都会一并清理。`)) return;
    try {
      const res = await deleteTeacherGalleryCard(card.id);
      setOverview((prev) => (prev ? { ...prev, gallery: res.cards } : prev));
      if (previewCard?.id === card.id) setPreviewCard(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    }
  }

  async function removeStudentRecord(student: { studentId: string; studentName: string }) {
    if (
      !window.confirm(
        `确定清除「${student.studentName}」在本课件中的全部测试/课堂记录吗？\n（将删除该学生在本课件的全部作品、迭代历史和已发布的展厅作品，不影响平台账号，且不可恢复）`,
      )
    ) {
      return;
    }
    try {
      const res = await deleteTeacherStudent(student.studentId);
      if (inspecting?.studentId === student.studentId) setInspecting(null);
      setOverview((prev) => {
        if (!prev) return prev;
        const students = prev.students.filter((s) => s.studentId !== student.studentId);
        const removedSet = new Set(res.removedGalleryIds || []);
        const gallery = prev.gallery.filter((c) => !removedSet.has(c.id));
        const badgeRequests = (prev.badgeRequests || []).filter((r) => r.studentId !== student.studentId);
        return {
          ...prev,
          students,
          gallery,
          badgeRequests,
          summary: {
            totalStudents: students.length,
            activeCount: students.filter((s) => s.idleMinutes <= 15).length,
            publishedCount: students.filter((s) => Number(s.publishedCount || 0) > 0).length,
            galleryCount: gallery.length,
            stuckCount: students.filter((s) => s.needsAttention).length,
            totalVersions: students.reduce((sum, s) => sum + Number(s.totalVersions || 0), 0),
            pendingBadgeRequests: badgeRequests.filter((r) => r.status === 'pending').length,
          },
        };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '清除学生记录失败');
    }
  }

  async function removeStudentProject(student: TeacherStudentDetail, proj: CardProject) {
    const title = proj.versions.at(-1)?.title || proj.draft.slice(0, 20) || '未命名作品';
    const tip = proj.publishedGalleryId
      ? `确定要删除 ${student.studentName} 的作品「${title}」吗？该作品已发布到展厅，也会一并从展厅下架删除。`
      : `确定要删除 ${student.studentName} 的作品「${title}」吗？删除后不可恢复。`;
    if (!window.confirm(tip)) return;
    try {
      const updated = await deleteTeacherStudentProject(student.studentId, proj.id);
      setInspecting(updated);
      const nextProj = updated.projects.find((p) => p.versions.length > 0) || updated.projects[0];
      setActiveProjectId(nextProj?.id || '');
      setActiveVersionId(nextProj?.activeVersionId || nextProj?.versions.at(-1)?.id || '');
      setReloadNonce((n) => n + 1);
      void refresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除学生作品失败');
    }
  }

  async function publishStudentProjectForThem(
    student: { studentId: string; studentName: string },
    projectId: string,
    versionId?: string,
    titleHint?: string,
    alreadyPublished?: boolean,
  ) {
    const label = titleHint ? `「${titleHint}」` : '最新作品';
    const actionText = alreadyPublished ? '更新到全班展厅' : '发布到全班展厅';
    if (!window.confirm(`确定帮 ${student.studentName} 把${label}${actionText}吗？\n（将署名 ${student.studentName} 展示在全班展厅中）`)) {
      return;
    }
    setPublishingStudentId(student.studentId);
    setError('');
    try {
      const res = await publishTeacherStudentProject(student.studentId, projectId, versionId ? { versionId } : {});
      if (inspecting?.studentId === student.studentId && res.student) {
        setInspecting(res.student);
      }
      setToast(`✅ 已帮 ${student.studentName} 把「${res.card.title}」${actionText}！`);
      await refresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '代发布失败，请稍后重试');
    } finally {
      setPublishingStudentId('');
    }
  }

  async function handleFixStudentProject(
    student: { studentId: string; studentName: string },
    projectId: string,
    versionId?: string,
    errorDetail?: string,
  ) {
    if (fixingStudentId) return;
    if (
      !window.confirm(
        `确定让 AI 帮 ${student.studentName} 一键修复这个报错作品吗？\n（将在保留原有玩法的基础上自动生成修复后的新版本，并清除红字报错提示，约需 15–30 秒）`,
      )
    ) {
      return;
    }
    setFixingStudentId(student.studentId);
    setError('');
    try {
      const res = await fixTeacherStudentProject(student.studentId, projectId, {
        ...(versionId ? { versionId } : {}),
        ...(errorDetail ? { errorDetail } : {}),
      });
      setInspectRuntimeError('');
      if (inspecting?.studentId === student.studentId && res.student) {
        setInspecting(res.student);
        const updatedProj =
          res.student.projects.find((p) => p.versions.some((v) => v.id === res.version.id)) || res.student.projects[0];
        if (updatedProj) {
          setActiveProjectId(updatedProj.id);
          setActiveVersionId(res.version.id);
          setReloadNonce((n) => n + 1);
        }
      }
      setToast(`🛠️ 已帮 ${student.studentName} 生成修复版 V${res.version.versionNumber}，报错状态已清除！`);
      await refresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 自动修复失败，请重试');
    } finally {
      setFixingStudentId('');
    }
  }

  async function handleClearStudentError(student: { studentId: string; studentName: string }) {
    try {
      await clearTeacherStudentError(student.studentId);
      setInspectRuntimeError('');
      setToast(`已清除 ${student.studentName} 的红字报错标记`);
      await refresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '清除报错标记失败');
    }
  }

  async function removeFeedbackItem(cardId: string, fbId: string) {
    if (!window.confirm('确定删除这条同学留言吗？')) return;
    try {
      const res = await deleteTeacherGalleryFeedback(cardId, fbId);
      setPreviewCard((prev) => (prev && prev.id === cardId ? { ...prev, feedback: res.feedback, feedbackCount: res.feedback.length } : prev));
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              gallery: prev.gallery.map((c) => (c.id === cardId ? { ...c, feedbackCount: res.feedback.length } : c)),
            }
          : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除留言失败');
    }
  }

  async function handleReviewRequest(requestId: string, action: 'approve' | 'reject') {
    setBadgeBusy(requestId);
    setError('');
    try {
      await reviewTeacherBadgeRequest(requestId, action);
      setToast(action === 'approve' ? '👑 已批准并颁发荣誉徽章，学生端将在 30 秒内弹出庆祝！' : '已暂缓该申请');
      await refresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '审批操作失败');
    } finally {
      setBadgeBusy('');
    }
  }

  async function handleDirectAward(studentId: string, studentName: string, badgeId: string) {
    const key = `${studentId}:${badgeId}`;
    setBadgeBusy(key);
    setError('');
    try {
      await awardTeacherBadge(studentId, badgeId, '老师巡场亲授');
      const def = badgeById.get(badgeId);
      setToast(`👑 已向 ${studentName} 颁发「${def?.icon || ''} ${def?.name || badgeId}」！`);
      await refresh(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '颁发徽章失败');
    } finally {
      setBadgeBusy('');
    }
  }

  async function handleAwardsControl(nextStatus: 'closed' | 'open' | 'revealed', reset = false) {
    if (reset && !window.confirm('确定清空当前所有学生选票并重置终场投票吗？')) return;
    setAwardsBusy(true);
    setError('');
    try {
      const res = await setTeacherAwardsStatus(nextStatus, reset);
      setOverview((prev) => (prev ? { ...prev, awards: res.awards } : prev));
      setToast(
        reset
          ? '🔄 已清空选票并重置终场投票'
          : nextStatus === 'open'
            ? '🗳️ 全班终场投票已开启！学生端将在 30 秒内收到顶部广播'
            : nextStatus === 'revealed'
              ? '🏆 已锁定选票并大屏揭晓终场颁奖台！'
              : '已暂停关闭投票',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '切换投票状态失败');
    } finally {
      setAwardsBusy(false);
    }
  }

  const activeProject: CardProject | undefined = inspecting?.projects.find((p) => p.id === activeProjectId) || inspecting?.projects[0];
  const activeVersion: CardVersion | undefined =
    activeProject?.versions.find((v) => v.id === activeVersionId) || activeProject?.versions.at(-1);
  const inspectingSummary: TeacherStudentSummary | undefined = overview?.students.find((s) => s.studentId === inspecting?.studentId);
  const selectedAwardStudent: TeacherStudentSummary | undefined =
    overview?.students.find((s) => s.studentId === awardStudentId) || overview?.students[0];

  useEffect(() => {
    setVersionLoadError('');
    if (!inspecting || !activeVersion || activeVersion.html) return;
    const sid = inspecting.studentId;
    const vid = activeVersion.id;
    const controller = new AbortController();
    void fetchTeacherStudentVersion(sid, vid, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setInspecting((prev) =>
          prev && prev.studentId === sid
            ? {
                ...prev,
                projects: prev.projects.map((p) => ({
                  ...p,
                  versions: p.versions.map((v) => (v.id === vid ? { ...v, html: res.html } : v)),
                })),
              }
            : prev,
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setVersionLoadError('该版本可能已被学生新迭代自动淘汰，请重新打开查看最新保留版本。');
        }
      });
    return () => controller.abort();
  }, [inspecting?.studentId, activeVersion?.id, activeVersion?.html]);

  return (
    <div className="flex h-screen flex-col bg-[#F6F7FC] text-slate-900">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">兴趣卡工坊 · 教师巡场看板</h1>
            <p className="text-xs text-slate-500">
              {overview?.className || session.className || '当前班级'} · 每 15 秒自动刷新
              {lastUpdated ? ` · 更新于 ${new Date(lastUpdated).toLocaleTimeString('zh-CN', { hour12: false })}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs">
            <button
              onClick={() => setTab('students')}
              className={`rounded-lg px-3 py-1.5 font-semibold ${
                tab === 'students' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              学生巡场（{overview?.summary.totalStudents ?? 0}）
            </button>
            <button
              onClick={() => setTab('gallery')}
              className={`rounded-lg px-3 py-1.5 font-semibold ${
                tab === 'gallery' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
              }`}
            >
              展厅投屏（{overview?.gallery.length ?? 0}）
            </button>
            <button
              onClick={() => setTab('badges')}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold ${
                tab === 'badges' ? 'bg-white text-amber-800 shadow-xs' : 'text-slate-500'
              }`}
            >
              <Crown className="h-3.5 w-3.5 text-amber-500" />
              徽章审批
              {pendingRequests.length > 0 && (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {pendingRequests.length}
                </span>
              )}
            </button>
            <button
              onClick={() => setTab('awards')}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold ${
                tab === 'awards' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500'
              }`}
            >
              <Trophy className="h-3.5 w-3.5 text-amber-500" />
              颁奖台 & 战报
              {overview?.awards?.status === 'open' && (
                <span className="rounded-full bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  投票中
                </span>
              )}
            </button>
          </div>

          <button
            onClick={() => void refresh(false)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>
      </header>

      <div className="mx-auto flex min-h-0 w-full max-w-7xl flex-1 flex-col px-6 py-5">
        {error && <div className="mb-3 rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">{error}</div>}
        {toast && <div className="mb-3 rounded-xl bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-200">{toast}</div>}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">已上线 / 15分钟活跃</div>
            <div className="mt-1.5 text-2xl font-bold text-slate-900">
              {overview?.summary.totalStudents ?? 0}
              <span className="ml-1.5 text-sm font-medium text-emerald-600">
                / {overview?.summary.activeCount ?? 0} 活跃
              </span>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">全班累计迭代版本</div>
            <div className="mt-1.5 text-2xl font-bold text-indigo-600">{overview?.summary.totalVersions ?? 0}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">已发布展厅作品</div>
            <div className="mt-1.5 text-2xl font-bold text-slate-900">
              {overview?.gallery.length ?? 0}
              <span className="ml-1.5 text-xs font-medium text-slate-400">
                （{overview?.summary.publishedCount ?? 0} 人）
              </span>
            </div>
          </div>
          <div
            onClick={() => {
              if (pendingRequests.length > 0 && (overview?.summary.stuckCount ?? 0) === 0) {
                setTab('badges');
              } else {
                setTab('students');
                setFilter((f) => (f === 'attention' ? 'all' : 'attention'));
              }
            }}
            className={`cursor-pointer rounded-2xl border p-4 transition ${
              (overview?.summary.stuckCount ?? 0) > 0 || pendingRequests.length > 0
                ? 'border-amber-300 bg-amber-50/70 hover:bg-amber-50'
                : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs text-amber-800">
              <AlertTriangle className="h-3.5 w-3.5" /> 巡场关注 / 待批徽章
            </div>
            <div className="mt-1.5 text-2xl font-bold text-amber-700">
              {overview?.summary.stuckCount ?? 0} 人
              {pendingRequests.length > 0 && (
                <span className="ml-2 text-sm font-semibold text-indigo-700">· {pendingRequests.length} 申请</span>
              )}
            </div>
          </div>
        </div>

        {tab === 'students' ? (
          <div className="mt-5 flex min-h-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5 text-xs">
                {(
                  [
                    ['all', '全部学生'],
                    ['attention', '需关注（报错/卡顿）'],
                    ['generating', '正在生成'],
                    ['published', '已发布展厅'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setFilter(k)}
                    className={`rounded-full px-3 py-1.5 font-medium transition ${
                      filter === k ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-500">
                  <span>排序：</span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                    className="bg-transparent font-semibold text-slate-800 outline-none"
                  >
                    <option value="status">按状态分类</option>
                    <option value="active">按最近活跃</option>
                    <option value="versions">按迭代版数</option>
                    <option value="badges">按徽章数量</option>
                    <option value="name">按学生姓名</option>
                  </select>
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜姓名、作品、想法或报错…"
                    className="w-56 rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs outline-none focus:border-slate-900"
                  />
                </div>
              </div>
            </div>

            <div className="mt-4 flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white">
              {filteredStudents.length === 0 ? (
                <div className="flex h-48 items-center justify-center text-sm text-slate-400">
                  {loading ? '正在加载课堂数据…' : '暂无符合条件的学生记录'}
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-semibold">
                        <button type="button" onClick={() => setSortBy('name')} className="hover:text-slate-900">
                          学生 {sortBy === 'name' ? '↓' : ''}
                        </button>
                      </th>
                      <th className="px-4 py-3 font-semibold">
                        <button type="button" onClick={() => setSortBy('status')} className="hover:text-slate-900">
                          状态分类 {sortBy === 'status' ? '↓' : ''}
                        </button>
                      </th>
                      <th className="px-4 py-3 font-semibold">当前作品</th>
                      <th className="px-4 py-3 font-semibold">
                        <button
                          type="button"
                          onClick={() => setSortBy(sortBy === 'versions' ? 'badges' : 'versions')}
                          className="hover:text-slate-900"
                        >
                          迭代 / 徽章 {sortBy === 'versions' ? '↓版' : sortBy === 'badges' ? '↓徽' : ''}
                        </button>
                      </th>
                      <th className="min-w-[260px] px-4 py-3 font-semibold">最近一次想法 / 报错（点长文展开）</th>
                      <th className="px-4 py-3 font-semibold">
                        <button type="button" onClick={() => setSortBy('active')} className="hover:text-slate-900">
                          活跃时间 {sortBy === 'active' ? '↓' : ''}
                        </button>
                      </th>
                      <th className="px-4 py-3 text-right font-semibold">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStudents.map((s) => {
                      const isExpanded = expandedTextIds.has(s.studentId);
                      const isLongText = (s.lastPrompt?.length || 0) > 36 || (s.lastError?.length || 0) > 36;
                      return (
                      <tr key={s.studentId} className={s.needsAttention ? 'bg-amber-50/40' : 'hover:bg-slate-50/70'}>
                        <td className="whitespace-nowrap px-4 py-3 align-top font-semibold text-slate-900">
                          <div>{s.studentName}</div>
                          {Array.isArray(s.awardedBadges) && s.awardedBadges.length > 0 && (
                            <div className="mt-0.5 flex flex-wrap gap-0.5">
                              {s.awardedBadges.map((bid) => (
                                <span key={bid} title={badgeById.get(bid)?.name || bid} className="text-xs">
                                  {badgeById.get(bid)?.icon || '👑'}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 align-top">
                          {s.lastStatus === 'generating' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 font-medium text-indigo-700">
                              <Sparkles className="h-3 w-3" /> 生成中
                            </span>
                          ) : s.needsAttention ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 font-medium text-amber-800">
                              <AlertTriangle className="h-3 w-3" /> {s.consecutiveErrors > 0 ? `报错 ${s.consecutiveErrors} 次` : '需关注'}
                            </span>
                          ) : s.publishedCount > 0 ? (
                            <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700">
                              已发布
                            </span>
                          ) : s.totalVersions > 0 ? (
                            <span className="inline-flex rounded-full bg-sky-50 px-2.5 py-0.5 font-medium text-sky-700">
                              迭代中
                            </span>
                          ) : (
                            <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-500">
                              未开动
                            </span>
                          )}
                        </td>
                        <td className="max-w-[180px] truncate px-4 py-3 align-top font-medium text-slate-800" title={s.currentTitle}>
                          {s.currentTitle || <span className="text-slate-400">尚未出第一版</span>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 align-top">
                          <span className="font-bold text-indigo-600">{s.totalVersions}</span> 版
                          <span className="ml-1 text-slate-400">/ {s.totalGenerations} 次</span>
                          {Number(s.badgeCount || 0) > 0 && (
                            <span className="ml-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                              🏅 {s.badgeCount}/{BADGE_CATALOG.length}
                            </span>
                          )}
                        </td>
                        <td className="max-w-[420px] px-4 py-3 align-top">
                          <div
                            onClick={() => isLongText && toggleExpandText(s.studentId)}
                            className={isLongText ? 'cursor-pointer rounded-lg p-0.5 transition hover:bg-slate-100/70' : ''}
                          >
                            {s.lastError ? (
                              <div className="flex flex-wrap items-start justify-between gap-1">
                                <div
                                  className={`flex-1 whitespace-pre-wrap break-words font-medium leading-relaxed text-rose-600 ${
                                    isExpanded ? '' : 'line-clamp-2'
                                  }`}
                                >
                                  报错：{s.lastError}
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleClearStudentError(s);
                                  }}
                                  className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                                  title="若试玩确认已正常，可手动清除该红字预警"
                                >
                                  清除红标
                                </button>
                              </div>
                            ) : null}
                            <div
                              className={`whitespace-pre-wrap break-words leading-relaxed text-slate-600 ${
                                isExpanded ? '' : 'line-clamp-2'
                              }`}
                            >
                              {s.lastPrompt || '—'}
                            </div>
                            {isLongText && (
                              <span className="mt-0.5 inline-block text-[11px] font-semibold text-indigo-600">
                                {isExpanded ? '收起' : '展开全文'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 align-top text-slate-400">{formatAgo(s.lastActiveAt)}</td>
                        <td className="whitespace-nowrap px-4 py-3 align-top text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {s.lastError && s.totalVersions > 0 && (
                              <button
                                disabled={Boolean(fixingStudentId)}
                                onClick={() => void handleFixStudentProject(s, 'latest', undefined, s.lastError)}
                                title={`调用 AI 一键帮 ${s.studentName} 修复报错并保存新版`}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40"
                              >
                                <Wrench className="h-3 w-3" /> {fixingStudentId === s.studentId ? '修复中…' : '帮 AI 修复'}
                              </button>
                            )}
                            {s.totalVersions > 0 && s.publishedCount === 0 && (
                              <button
                                disabled={publishingStudentId === s.studentId}
                                onClick={() =>
                                  void publishStudentProjectForThem(s, 'latest', undefined, s.currentTitle, false)
                                }
                                title={`帮 ${s.studentName} 把当前作品发布到全班展厅`}
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-40"
                              >
                                <Send className="h-3 w-3" /> {publishingStudentId === s.studentId ? '发布中…' : '帮发布'}
                              </button>
                            )}
                            <button
                              disabled={inspectLoading || s.totalVersions === 0}
                              onClick={() => void openStudent(s)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                              <Eye className="h-3.5 w-3.5" /> 过程 & 试玩
                            </button>
                            <button
                              title={`清除 ${s.studentName} 在本课件的全部记录`}
                              onClick={() => void removeStudentRecord(s)}
                              className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-400 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        ) : tab === 'gallery' ? (
          <div className="mt-5 grid flex-1 grid-cols-1 gap-4 overflow-y-auto pb-8 sm:grid-cols-2 lg:grid-cols-3">
            {(overview?.gallery || []).map((card) => (
              <div key={card.id} className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5">
                <div>
                  <div className="flex items-start justify-between">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-2xl">{card.icon}</span>
                    <button
                      onClick={() => void removeGalleryCard(card)}
                      title="彻底删除此展厅作品"
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> 删除
                    </button>
                  </div>
                  <h3 className="mt-3 text-base font-bold text-slate-900">{card.title}</h3>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-500">{card.description}</p>
                  {typeof card.topScore === 'number' && card.topScore > 0 && card.topPlayer && (
                    <div className="mt-2 inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-bold text-amber-900">
                      🥇 榜一：{card.topPlayer} · {card.topScore} 分（{card.scoreCount || 1}人打榜）
                    </div>
                  )}
                </div>
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>作者：{card.authorName}</span>
                    <span>👍 {card.likes} · ▶ {card.plays} · 💬 {card.feedbackCount || 0}</span>
                  </div>
                  <button
                    onClick={() => void openGalleryPreview(card)}
                    className="mt-3 w-full rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    大屏试玩展示
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : tab === 'badges' ? (
          /* 🏅 徽章审批与现场颁发 */
          <div className="mt-5 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pb-8">
            {/* 1. 待审批学生申请 */}
            <section className="rounded-2xl border border-amber-200 bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Crown className="h-4 w-4 text-amber-500" />
                  <h2 className="text-sm font-bold text-slate-900">
                    待审批的荣誉徽章申请（{pendingRequests.length}）
                  </h2>
                </div>
                <span className="text-xs text-slate-400">批准后，学生端 30 秒内自动弹出金色获奖提醒</span>
              </div>

              {pendingRequests.length === 0 ? (
                <div className="rounded-xl bg-slate-50 py-8 text-center text-xs text-slate-400">
                  目前没有待审批的学生申请。学生可在「徽章册 → 老师亲授荣誉」中提交申请，或者您也可以直接在下方主动颁发。
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pendingRequests.map((req) => {
                    const def = badgeById.get(req.badgeId);
                    const busy = badgeBusy === req.id;
                    return (
                      <div
                        key={req.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200/80 bg-amber-50/40 px-4 py-3"
                      >
                        <div className="flex items-start gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-xl">
                            {def?.icon || '👑'}
                          </span>
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <strong className="text-slate-900">{req.studentName || req.studentId}</strong>
                              <span className="text-slate-400">申请</span>
                              <span className="rounded-full bg-amber-200/80 px-2 py-0.5 font-bold text-amber-900">
                                {def?.name || req.badgeId}
                              </span>
                              <span className="text-[11px] text-slate-400">{formatAgo(req.createdAt)}</span>
                            </div>
                            <p className="mt-1 text-xs text-slate-700">自荐理由：「{req.reason}」</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          {req.studentId && (
                            <button
                              type="button"
                              onClick={() => void openStudent({ studentId: req.studentId! })}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3.5 w-3.5" /> 看作品
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewRequest(req.id, 'reject')}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                          >
                            暂缓
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReviewRequest(req.id, 'approve')}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                          >
                            <Check className="h-3.5 w-3.5" /> 批准颁发
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 2. 老师主动现场颁发荣誉徽章 */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-indigo-600" />
                  <h2 className="text-sm font-bold text-slate-900">主动颁发老师亲授荣誉（无需学生申请）</h2>
                </div>
                {overview && overview.students.length > 0 && (
                  <select
                    value={selectedAwardStudent?.studentId || ''}
                    onChange={(e) => setAwardStudentId(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800"
                  >
                    {overview.students.map((s) => (
                      <option key={s.studentId} value={s.studentId}>
                        {s.studentName}（{s.totalVersions} 版 · 🏅 {s.badgeCount || 0}/{BADGE_CATALOG.length}）
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {!selectedAwardStudent ? (
                <p className="text-xs text-slate-400">当前班级还没有学生上线记录。</p>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {TEACHER_BADGE_CATALOG.map((badge) => {
                    const alreadyAwarded = (selectedAwardStudent.awardedBadges || []).includes(badge.id);
                    const busy = badgeBusy === `${selectedAwardStudent.studentId}:${badge.id}`;
                    return (
                      <div
                        key={badge.id}
                        className={`flex items-center justify-between gap-2 rounded-xl border p-3 ${
                          alreadyAwarded ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200 bg-slate-50/50'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-lg">
                            {badge.icon}
                          </span>
                          <div>
                            <div className="text-xs font-bold text-slate-900">{badge.name}</div>
                            <div className="line-clamp-1 text-[11px] text-slate-500">{badge.desc}</div>
                          </div>
                        </div>
                        {alreadyAwarded ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-700">
                            <Check className="h-3 w-3" /> 已颁发
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDirectAward(selectedAwardStudent.studentId, selectedAwardStudent.studentName, badge.id)}
                            className="shrink-0 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-600 disabled:opacity-50"
                          >
                            {busy ? '颁发中…' : '颁发'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 3. 最近已处理记录 */}
            {handledRequests.length > 0 && (
              <section className="rounded-2xl border border-slate-200 bg-white p-5">
                <h3 className="mb-2.5 text-xs font-bold text-slate-500">最近审批记录</h3>
                <div className="divide-y divide-slate-100 text-xs">
                  {handledRequests.map((req) => {
                    const def = badgeById.get(req.badgeId);
                    return (
                      <div key={req.id} className="flex items-center justify-between gap-2 py-2">
                        <span className="text-slate-700">
                          <strong>{req.studentName || req.studentId}</strong> · {def?.icon} {def?.name || req.badgeId}
                          <span className="ml-2 text-slate-400">「{req.reason}」</span>
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            req.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {req.status === 'approved' ? '已批准' : '已暂缓'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        ) : (
          /* 🏆 终场投票颁奖台 + 全班打榜实时战报流 */
          <div className="mt-5 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pb-8">
            <section className="rounded-2xl border border-indigo-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Vote className="h-5 w-5 text-indigo-600" />
                    <h2 className="text-base font-bold text-slate-900">终场全班投票颁奖台</h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        overview?.awards?.status === 'open'
                          ? 'bg-emerald-100 text-emerald-700'
                          : overview?.awards?.status === 'revealed'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {overview?.awards?.status === 'open'
                        ? `投票进行中 · ${overview.awards.totalVoters} 人已投`
                        : overview?.awards?.status === 'revealed'
                          ? `已大屏揭晓 · 共 ${overview.awards.totalVoters} 人投票`
                          : '未开启'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    最后 20 分钟一键开启，全班每人 3 票（不能投自己），投完后点「锁定并大屏揭晓」即可投屏颁奖并一键试玩冠军作品！
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {overview?.awards?.status !== 'open' && (
                    <button
                      type="button"
                      disabled={awardsBusy}
                      onClick={() => void handleAwardsControl('open')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Vote className="h-3.5 w-3.5" /> 开启全班投票
                    </button>
                  )}
                  {overview?.awards?.status !== 'revealed' && (
                    <button
                      type="button"
                      disabled={awardsBusy}
                      onClick={() => void handleAwardsControl('revealed')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      <Crown className="h-3.5 w-3.5" /> 锁定并大屏揭晓
                    </button>
                  )}
                  {overview?.awards?.status !== 'closed' && (
                    <button
                      type="button"
                      disabled={awardsBusy}
                      onClick={() => void handleAwardsControl('closed')}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                    >
                      暂停关闭
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={awardsBusy}
                    onClick={() => void handleAwardsControl('closed', true)}
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    清空重投
                  </button>
                </div>
              </div>

              {/* 三大奖项实时排名 / 揭晓颁奖台 */}
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
                {(overview?.awards?.categories || []).map((cat) => {
                  const winners = overview?.awards?.winners?.[cat.key] || [];
                  return (
                    <div
                      key={cat.key}
                      className="flex flex-col rounded-2xl border border-amber-200/80 bg-gradient-to-b from-amber-50/60 to-white p-4"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                          <span className="text-lg">{cat.icon}</span>
                          <span>{cat.label}</span>
                        </div>
                        <span className="text-[11px] text-slate-400">{cat.desc}</span>
                      </div>

                      <div className="mt-3 flex-1 space-y-2">
                        {winners.length === 0 ? (
                          <div className="rounded-xl bg-slate-50 py-6 text-center text-xs text-slate-400">
                            等待学生投票…
                          </div>
                        ) : (
                          winners.map((w, idx) => {
                            const matchedCard = overview?.gallery.find((c) => c.id === w.cardId);
                            return (
                              <div
                                key={w.cardId}
                                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                                  idx === 0
                                    ? 'border-amber-300 bg-amber-50 font-bold text-slate-900'
                                    : 'border-slate-100 bg-white text-slate-700'
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <span className="shrink-0 text-sm">{idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}</span>
                                  <span className="shrink-0">{w.icon}</span>
                                  <div className="min-w-0">
                                    <div className="truncate">{w.title}</div>
                                    <div className="text-[10px] font-normal text-slate-400">{w.authorName}</div>
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                                    {w.votes} 票
                                  </span>
                                  {matchedCard && (
                                    <button
                                      type="button"
                                      onClick={() => void openGalleryPreview(matchedCard)}
                                      className="rounded-lg bg-slate-900 px-2 py-1 text-[10px] font-semibold text-white hover:bg-indigo-600"
                                    >
                                      大屏试玩
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 🔥 全班打榜破纪录实时战报墙 */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Swords className="h-4 w-4 text-orange-600" />
                  <h2 className="text-sm font-bold text-slate-900">
                    全班打榜破纪录实时战报（{overview?.classEvents?.length || 0}）
                  </h2>
                </div>
                <span className="text-xs text-slate-400">每次全班榜一易主时自动同步到所有学生端顶部播报</span>
              </div>

              {!overview?.classEvents || overview.classEvents.length === 0 ? (
                <div className="rounded-xl bg-slate-50 py-8 text-center text-xs text-slate-400">
                  暂无破纪录战报。当学生试玩带有排行榜的展厅作品并刷新最高分时，这里和全班电脑都会实时播报！
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {overview.classEvents.map((ev) => {
                    const matchedCard = overview.gallery.find((c) => c.id === ev.cardId);
                    return (
                      <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-base">🔥</span>
                          <span className="text-slate-700">
                            <strong className="text-slate-900">{ev.playerName}</strong> 以{' '}
                            <strong className="text-amber-700">{ev.score} 分</strong> 刷新了《{ev.cardIcon} {ev.cardTitle}》全班榜一
                            {ev.prevPlayer && typeof ev.prevScore === 'number' ? (
                              <span className="ml-1 text-slate-400">
                                （原纪录 {ev.prevPlayer} · {ev.prevScore} 分）
                              </span>
                            ) : null}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-400">{formatAgo(ev.createdAt)}</span>
                          {matchedCard && (
                            <button
                              type="button"
                              onClick={() => void openGalleryPreview(matchedCard)}
                              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              大屏试玩
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Student Iteration Inspector Modal */}
      {inspecting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs">
          <div className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl bg-[#F4F5F8] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  {inspecting.studentName} 的创作过程与试玩
                </div>
                <div className="text-xs text-slate-500">
                  共 {inspecting.projects.length} 个作品 · 当前作品累计 {activeProject ? versionCount(activeProject) : 0} 版，保留 {activeProject?.versions.length || 0} 版
                </div>
              </div>

              <div className="flex items-center gap-2">
                {inspecting.projects.length > 1 && (
                  <select
                    value={activeProject?.id || ''}
                    onChange={(e) => {
                      const proj = inspecting.projects.find((p) => p.id === e.target.value);
                      if (proj) {
                        setActiveProjectId(proj.id);
                        setActiveVersionId(proj.activeVersionId || proj.versions.at(-1)?.id || '');
                        setReloadNonce((n) => n + 1);
                      }
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium"
                  >
                    {inspecting.projects.map((p, idx) => (
                      <option key={p.id} value={p.id}>
                        作品 {idx + 1}：{p.versions.at(-1)?.title || '未命名'}（累计 {versionCount(p)} 版）
                      </option>
                    ))}
                  </select>
                )}
                <button
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> 重玩
                </button>
                {activeProject && activeVersion && (
                  <button
                    disabled={publishingStudentId === inspecting.studentId}
                    onClick={() =>
                      void publishStudentProjectForThem(
                        inspecting,
                        activeProject.id,
                        activeVersion.id,
                        `${activeVersion.title} (V${activeVersion.versionNumber})`,
                        Boolean(activeProject.publishedGalleryId),
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {publishingStudentId === inspecting.studentId
                      ? '发布中…'
                      : activeProject.publishedGalleryId
                        ? '帮更新展厅'
                        : '帮发布到展厅'}
                  </button>
                )}
                {activeProject && (
                  <button
                    onClick={() => void removeStudentProject(inspecting, activeProject)}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> 删除此作品
                  </button>
                )}
                <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                  <button
                    onClick={() => setDeviceMode('phone')}
                    className={`rounded-lg px-2 py-1 ${deviceMode === 'phone' ? 'bg-white shadow-xs' : 'text-slate-500'}`}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setDeviceMode('desktop')}
                    className={`rounded-lg px-2 py-1 ${deviceMode === 'desktop' ? 'bg-white shadow-xs' : 'text-slate-500'}`}
                  >
                    <Monitor className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button
                  onClick={() => setInspecting(null)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* 现场快捷颁发荣誉徽章条 */}
            <div className="flex flex-wrap items-center gap-1.5 border-b border-amber-100 bg-amber-50/60 px-5 py-2 text-[11px]">
              <span className="mr-1 inline-flex items-center gap-1 font-bold text-amber-900">
                <Crown className="h-3.5 w-3.5 text-amber-600" /> 现场亲授荣誉：
              </span>
              {TEACHER_BADGE_CATALOG.map((b) => {
                const given = (inspectingSummary?.awardedBadges || []).includes(b.id);
                const busy = badgeBusy === `${inspecting.studentId}:${b.id}`;
                return (
                  <button
                    key={b.id}
                    type="button"
                    disabled={given || busy}
                    onClick={() => void handleDirectAward(inspecting.studentId, inspecting.studentName, b.id)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium transition ${
                      given
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'border border-amber-200 bg-white text-amber-900 hover:bg-amber-100'
                    }`}
                  >
                    <span>{b.icon}</span>
                    <span>{b.name}</span>
                    {given && <Check className="h-3 w-3" />}
                  </button>
                );
              })}
            </div>

            {/* 现场试玩/历史报错一键帮修条 */}
            {(inspectRuntimeError || inspectingSummary?.lastError) && activeProject && activeVersion && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-5 py-2 text-xs text-rose-900">
                <span className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                  {inspectRuntimeError
                    ? `刚才试玩捕获报错：${inspectRuntimeError}`
                    : `学生最近报错：${inspectingSummary?.lastError}`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={Boolean(fixingStudentId)}
                    onClick={() =>
                      void handleFixStudentProject(
                        inspecting,
                        activeProject.id,
                        activeVersion.id,
                        inspectRuntimeError || inspectingSummary?.lastError,
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    {fixingStudentId === inspecting.studentId ? 'AI 正在修复中（约 20 秒）…' : '帮 TA 用 AI 修复'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleClearStudentError(inspecting)}
                    className="rounded-lg px-2 py-1 text-rose-700 hover:bg-rose-100"
                  >
                    忽略红标
                  </button>
                </div>
              </div>
            )}

            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
              <aside className="flex h-56 w-full flex-col overflow-y-auto border-b border-slate-200 bg-white p-4 lg:h-auto lg:w-80 lg:border-b-0 lg:border-r">
                <div className="mb-3 text-xs font-bold text-slate-500">近期版本（点击切换试玩）</div>
                <div className="space-y-3">
                  {(activeProject?.versions || []).map((v) => (
                    <button
                      key={v.id}
                      onClick={() => {
                        setActiveVersionId(v.id);
                        setInspectRuntimeError('');
                        setReloadNonce((n) => n + 1);
                      }}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        v.id === activeVersion?.id
                          ? 'border-indigo-500 bg-indigo-50/50'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                        <span>
                          第 {v.versionNumber} 版 {v.starred ? <Star className="ml-1 inline h-3 w-3 fill-amber-400 text-amber-400" /> : null}
                        </span>
                        <span className="font-normal text-slate-400">{v.title}</span>
                      </div>
                      <p className="mt-1.5 line-clamp-3 rounded-lg bg-slate-100/80 px-2 py-1 text-[11px] text-slate-700">
                        “{v.prompt}”
                      </p>
                      <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{v.summary}</p>
                    </button>
                  ))}
                </div>
              </aside>

              <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
                {activeVersion?.html ? (
                  <CardPreviewFrame
                    key={activeVersion.id}
                    html={activeVersion.html}
                    cardId={activeProject?.publishedGalleryId || activeProject?.id || 'inspect'}
                    playerName="老师演示"
                    deviceMode={deviceMode}
                    reloadNonce={reloadNonce}
                    onRuntimeError={(msg) => setInspectRuntimeError(msg)}
                  />
                ) : activeVersion ? (
                  <p className="text-sm text-slate-400">{versionLoadError || '正在载入该版本网页…'}</p>
                ) : (
                  <p className="text-sm text-slate-400">暂无可试玩的版本</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Gallery Projector Modal */}
      {previewCard && previewCard.html && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-xs">
          <div className="flex h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl bg-[#F4F5F8] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-3">
              <div className="flex items-center gap-2.5">
                <span className="text-2xl">{previewCard.icon}</span>
                <div>
                  <div className="text-base font-bold text-slate-900">{previewCard.title}</div>
                  <div className="text-xs text-slate-500">作者：{previewCard.authorName} · {previewCard.description}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setReloadNonce((n) => n + 1)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> 重玩
                </button>
                <button
                  onClick={() => void removeGalleryCard(previewCard)}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" /> 删除展厅作品
                </button>
                <button
                  onClick={() => setPreviewCard(null)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
              <div className="flex min-h-0 flex-1 items-center justify-center p-4">
                <CardPreviewFrame
                  html={previewCard.html}
                  cardId={previewCard.id}
                  playerName="课堂大屏"
                  deviceMode="desktop"
                  reloadNonce={reloadNonce}
                />
              </div>
              {Array.isArray(previewCard.feedback) && previewCard.feedback.length > 0 && (
                <aside className="flex h-48 w-full flex-col border-t border-slate-200 bg-white p-4 lg:h-auto lg:w-72 lg:border-l lg:border-t-0">
                  <div className="mb-2 text-xs font-bold text-slate-700">同学留言管理（{previewCard.feedback.length}）</div>
                  <div className="flex-1 space-y-2 overflow-y-auto">
                    {previewCard.feedback.map((fb) => (
                      <div key={fb.id} className="rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-700">{fb.authorName}</span>
                          <button
                            onClick={() => void removeFeedbackItem(previewCard.id, fb.id)}
                            className="text-[11px] font-medium text-rose-600 hover:underline"
                          >
                            删除
                          </button>
                        </div>
                        <p className="mt-1 text-slate-600">{fb.content}</p>
                      </div>
                    ))}
                  </div>
                </aside>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
