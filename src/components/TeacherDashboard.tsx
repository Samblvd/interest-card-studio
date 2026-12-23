import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Monitor,
  RefreshCw,
  RotateCcw,
  Search,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  deleteTeacherGalleryCard,
  deleteTeacherGalleryFeedback,
  deleteTeacherStudentProject,
  fetchGalleryDetail,
  fetchTeacherOverview,
  fetchTeacherStudentDetail,
  fetchTeacherStudentVersion,
} from '../lib/platform-adapter';
import { BADGE_CATALOG } from '../lib/badges';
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

export function TeacherDashboard({ session }: { session: Session }) {
  const [overview, setOverview] = useState<TeacherOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'students' | 'gallery'>('students');
  const [filter, setFilter] = useState<'all' | 'attention' | 'published' | 'generating'>('all');
  const [query, setQuery] = useState('');
  const [lastUpdated, setLastUpdated] = useState(0);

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

  async function refresh(silent = false) {
    if (!silent) setLoading(true);
    setError('');
    try {
      const data = await fetchTeacherOverview();
      setOverview(data);
      setLastUpdated(Date.now());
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

  const filteredStudents = useMemo(() => {
    if (!overview) return [];
    const q = query.trim().toLowerCase();
    return overview.students.filter((s) => {
      if (filter === 'attention' && !s.needsAttention) return false;
      if (filter === 'published' && s.publishedCount === 0) return false;
      if (filter === 'generating' && s.lastStatus !== 'generating') return false;
      if (!q) return true;
      return (
        s.studentName.toLowerCase().includes(q) ||
        s.currentTitle.toLowerCase().includes(q) ||
        s.lastPrompt.toLowerCase().includes(q)
      );
    });
  }, [overview, filter, query]);

  async function openStudent(student: TeacherStudentSummary) {
    setInspectLoading(true);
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

  const activeProject: CardProject | undefined = inspecting?.projects.find((p) => p.id === activeProjectId) || inspecting?.projects[0];
  const activeVersion: CardVersion | undefined =
    activeProject?.versions.find((v) => v.id === activeVersionId) || activeProject?.versions.at(-1);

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
        {error && <div className="mb-4 rounded-xl bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">{error}</div>}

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
              setTab('students');
              setFilter((f) => (f === 'attention' ? 'all' : 'attention'));
            }}
            className={`cursor-pointer rounded-2xl border p-4 transition ${
              (overview?.summary.stuckCount ?? 0) > 0
                ? 'border-amber-300 bg-amber-50/70 hover:bg-amber-50'
                : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex items-center gap-1.5 text-xs text-amber-800">
              <AlertTriangle className="h-3.5 w-3.5" /> 建议优先巡场关注
            </div>
            <div className="mt-1.5 text-2xl font-bold text-amber-700">{overview?.summary.stuckCount ?? 0} 人</div>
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
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜姓名、作品或提示词…"
                  className="w-56 rounded-xl border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs outline-none focus:border-slate-900"
                />
              </div>
            </div>

            <div className="mt-4 flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white">
              {filteredStudents.length === 0 ? (
                <div className="flex h-48 items-center justify-center text-sm text-slate-400">
                  {loading ? '正在加载课堂数据…' : '暂无符合条件的学生记录'}
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-semibold">学生</th>
                      <th className="px-4 py-3 font-semibold">状态</th>
                      <th className="px-4 py-3 font-semibold">当前作品</th>
                      <th className="px-4 py-3 font-semibold">迭代 / 徽章</th>
                      <th className="px-4 py-3 font-semibold">最近一次想法 / 报错</th>
                      <th className="px-4 py-3 font-semibold">活跃时间</th>
                      <th className="px-4 py-3 text-right font-semibold">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStudents.map((s) => (
                      <tr key={s.studentId} className={s.needsAttention ? 'bg-amber-50/40' : 'hover:bg-slate-50/70'}>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-900">{s.studentName}</td>
                        <td className="whitespace-nowrap px-4 py-3">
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
                          ) : (
                            <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600">
                              迭代中
                            </span>
                          )}
                        </td>
                        <td className="max-w-[180px] truncate px-4 py-3 font-medium text-slate-800">
                          {s.currentTitle || <span className="text-slate-400">尚未出第一版</span>}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <span className="font-bold text-indigo-600">{s.totalVersions}</span> 版
                          <span className="ml-1 text-slate-400">/ {s.totalGenerations} 次</span>
                          {Number(s.badgeCount || 0) > 0 && (
                            <span className="ml-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                              🏅 {s.badgeCount}/{BADGE_CATALOG.length}
                            </span>
                          )}
                        </td>
                        <td className="max-w-[280px] px-4 py-3">
                          {s.lastError ? (
                            <div className="truncate font-medium text-rose-600" title={s.lastError}>
                              报错：{s.lastError}
                            </div>
                          ) : null}
                          <div className="truncate text-slate-500" title={s.lastPrompt}>
                            {s.lastPrompt || '—'}
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-400">{formatAgo(s.lastActiveAt)}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <button
                            disabled={inspectLoading || s.totalVersions === 0}
                            onClick={() => void openStudent(s)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            <Eye className="h-3.5 w-3.5" /> 过程 & 试玩
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        ) : (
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

            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
              <aside className="flex h-56 w-full flex-col overflow-y-auto border-b border-slate-200 bg-white p-4 lg:h-auto lg:w-80 lg:border-b-0 lg:border-r">
                <div className="mb-3 text-xs font-bold text-slate-500">近期版本（点击切换试玩）</div>
                <div className="space-y-3">
                  {(activeProject?.versions || []).map((v) => (
                    <button
                      key={v.id}
                      onClick={() => {
                        setActiveVersionId(v.id);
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
