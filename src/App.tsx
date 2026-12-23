import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  Code2,
  Database,
  Download,
  FileText,
  FolderPlus,
  History,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Monitor,
  Plus,
  RotateCcw,
  Send,
  Settings,
  Smartphone,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  UploadCloud,
  Wand2,
  X,
} from 'lucide-react';
import { CardPreviewFrame } from './components/CardPreviewFrame';
import { GalleryView } from './components/GalleryView';
import { CardDataModal, PublishModal } from './components/PublishModal';
import { SettingsModal } from './components/SettingsModal';
import { ASSET_BY_ID, BUILTIN_ASSETS, CAPABILITIES, THEME_BY_ID } from './data/themes-and-assets';
import { generateInterestCard } from './lib/ai-service';
import { buildStandaloneHtmlFile } from './lib/card-sdk';
import {
  fetchCardDb,
  getCardDb,
  loadClassroomTheme,
  loadCustomAssets,
  loadGallery,
  loadProjects,
  loadReferenceNotes,
  loadStudentIdentity,
  publishGalleryCardToServer,
  pushReferenceNoteToServer,
  saveClassroomTheme,
  saveCustomAssets,
  saveGallery,
  saveProjects,
  saveReferenceNotes,
  saveStudentIdentity,
  sendGalleryActionToServer,
  syncGalleryFromServer,
  syncReferenceNotesFromServer,
} from './lib/platform-adapter';
import type {
  AssetItem,
  CapabilityItem,
  CardDatabaseState,
  CardProject,
  CardVersion,
  ChatMessage,
  ClassroomThemeConfig,
  GalleryCard,
  ReferenceNote,
  StarterIdea,
  StudentIdentity,
  ThemeId,
} from './types';

function createEmptyProject(themeId: ThemeId): CardProject {
  const theme = THEME_BY_ID[themeId];
  return {
    id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: '未命名兴趣卡',
    icon: themeId === 'magic-academy' ? '🧙' : themeId === 'science-museum' ? '🧪' : '✨',
    description: '',
    themeId,
    messages: [
      {
        id: `welcome_${Date.now()}`,
        role: 'assistant',
        content: theme.welcomeMessage,
        createdAt: Date.now(),
      },
    ],
    versions: [],
    activeVersionId: null,
    updatedAt: Date.now(),
  };
}

const QUICK_REFINEMENTS = [
  '换成暗黑星空配色',
  '换成复古羊皮卷风格',
  '加一个 15 秒倒计时',
  '把文案改得更搞笑一点',
  '再加两道更难的进阶题',
];

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('无法解析该图片'));
      img.onload = () => {
        const maxSide = 480;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/webp', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const [student, setStudent] = useState<StudentIdentity>(() => loadStudentIdentity());
  const [classroomTheme, setClassroomTheme] = useState<ClassroomThemeConfig>(() => loadClassroomTheme());
  const [customAssets, setCustomAssets] = useState<AssetItem[]>(() => loadCustomAssets());
  const [referenceNotes, setReferenceNotes] = useState<ReferenceNote[]>(() => loadReferenceNotes());

  const [activeTab, setActiveTab] = useState<'studio' | 'gallery'>('studio');
  const [sidebarSection, setSidebarSection] = useState<'notes' | 'assets' | 'skills' | 'projects'>('notes');

  const [projects, setProjects] = useState<CardProject[]>(() => {
    const saved = loadProjects();
    if (saved.length > 0) return saved;
    const first = createEmptyProject(loadClassroomTheme().presetId);
    saveProjects([first]);
    return [first];
  });
  const [activeProjectId, setActiveProjectId] = useState<string>(() => projects[0]?.id ?? '');
  const [gallery, setGallery] = useState<GalleryCard[]>(() => loadGallery());

  const [draftPrompt, setDraftPrompt] = useState('');
  const [selectedAssets, setSelectedAssets] = useState<string[]>(['bg-starfield']);
  const [selectedCapabilities, setSelectedCapabilities] = useState<CapabilityItem['id'][]>([
    'leaderboard',
    'sound',
  ]);
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progressStage, setProgressStage] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [deviceMode, setDeviceMode] = useState<'phone' | 'desktop'>('phone');
  const [previewTab, setPreviewTab] = useState<'preview' | 'code'>('preview');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [dbRefreshTick, setDbRefreshTick] = useState(0);

  const [publishOpen, setPublishOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [addNoteOpen, setAddNoteOpen] = useState(false);
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteContent, setNewNoteContent] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const noteFileInputRef = useRef<HTMLInputElement | null>(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId],
  );

  const activeTheme = THEME_BY_ID[classroomTheme.presetId] ?? THEME_BY_ID.free;
  const displayThemeTitle = classroomTheme.customThemeTitle || activeTheme.name;
  const displayThemeRule = classroomTheme.customThemeRule || activeTheme.teacherConstraint;

  const activeVersion = useMemo(
    () =>
      activeProject.versions.find((v) => v.id === activeProject.activeVersionId) ??
      activeProject.versions[activeProject.versions.length - 1] ??
      null,
    [activeProject],
  );

  const activeCardDbId = activeProject.publishedGalleryId || activeProject.id;
  const [activeCardDb, setActiveCardDb] = useState<CardDatabaseState>(() => getCardDb(activeCardDbId));

  useEffect(() => {
    let alive = true;
    void fetchCardDb(activeCardDbId).then((db) => {
      if (alive) setActiveCardDb(db);
    });
    return () => {
      alive = false;
    };
  }, [activeCardDbId, dbRefreshTick]);

  useEffect(() => {
    void syncGalleryFromServer().then((remote) => {
      if (remote) setGallery(remote);
    });
    void syncReferenceNotesFromServer().then((remote) => {
      if (remote) setReferenceNotes(remote);
    });
  }, []);

  const allAssetMap = useMemo(() => {
    const map: Record<string, AssetItem> = { ...ASSET_BY_ID };
    for (const a of customAssets) map[a.id] = a;
    return map;
  }, [customAssets]);

  const noteById = useMemo(
    () => Object.fromEntries(referenceNotes.map((n) => [n.id, n])),
    [referenceNotes],
  );

  const displayAssets = useMemo(() => {
    const prioritized = BUILTIN_ASSETS.filter((a) => a.themeIds.includes(classroomTheme.presetId));
    const others = BUILTIN_ASSETS.filter((a) => !a.themeIds.includes(classroomTheme.presetId));
    return [...customAssets, ...prioritized, ...others];
  }, [customAssets, classroomTheme.presetId]);

  useEffect(() => {
    saveProjects(projects);
  }, [projects]);

  useEffect(() => {
    saveGallery(gallery);
  }, [gallery]);

  useEffect(() => {
    saveCustomAssets(customAssets);
  }, [customAssets]);

  useEffect(() => {
    saveReferenceNotes(referenceNotes);
  }, [referenceNotes]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeProject.messages.length, isGenerating]);

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast((cur) => (cur === message ? null : cur)), 2800);
  }

  function updateActiveProject(updater: (proj: CardProject) => CardProject) {
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProject.id ? updater({ ...p, updatedAt: Date.now() }) : p)),
    );
  }

  function handleCreateNewProject(themeId: ThemeId = classroomTheme.presetId) {
    const fresh = createEmptyProject(themeId);
    setProjects((prev) => [fresh, ...prev]);
    setActiveProjectId(fresh.id);
    setPreviewTab('preview');
    setErrorMsg(null);
    setActiveTab('studio');
  }

  function handleDeleteProject(projId: string) {
    if (projects.length <= 1) {
      handleCreateNewProject(classroomTheme.presetId);
      setProjects((prev) => prev.filter((p) => p.id !== projId));
      return;
    }
    const rest = projects.filter((p) => p.id !== projId);
    setProjects(rest);
    if (activeProjectId === projId) {
      setActiveProjectId(rest[0].id);
    }
  }

  function toggleAsset(id: string) {
    setSelectedAssets((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleCapability(id: CapabilityItem['id']) {
    setSelectedCapabilities((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleNote(id: string) {
    setSelectedNoteIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUri = await compressImageToDataUrl(file);
      const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 12) || '我的图片';
      const newAsset: AssetItem = {
        id: `upload_${Date.now().toString(36)}`,
        name: baseName,
        category: 'upload',
        themeIds: ['free', 'magic-academy', 'science-museum', 'campus-fun'],
        description: `学生本地上传的图片素材：${baseName}`,
        dataUri,
        isUserUpload: true,
      };
      setCustomAssets((prev) => [newAsset, ...prev]);
      setSelectedAssets((prev) => [newAsset.id, ...prev]);
      showToast(`已导入本地图片「${baseName}」，离线导出也会自动打包！`);
    } catch {
      showToast('图片读取失败，请换一张 PNG/JPG 重试');
    }
  }

  function handleNoteFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '').trim();
      if (!text) return;
      const title = file.name.replace(/\.[^.]+$/, '').slice(0, 22) || '导入的思路';
      const note: ReferenceNote = {
        id: `note_${Date.now().toString(36)}`,
        title,
        content: text.slice(0, 2000),
        source: 'student-input',
        updatedAt: Date.now(),
      };
      setReferenceNotes((prev) => [note, ...prev]);
      setSelectedNoteIds((prev) => [note.id, ...prev]);
      void pushReferenceNoteToServer(note);
      showToast(`已导入思路文档「${title}」，现在直接让 AI 把它做成兴趣卡吧！`);
    };
    reader.readAsText(file, 'utf-8');
  }

  function handleAddManualNote() {
    if (!newNoteTitle.trim() || !newNoteContent.trim()) return;
    const note: ReferenceNote = {
      id: `note_${Date.now().toString(36)}`,
      title: newNoteTitle.trim(),
      content: newNoteContent.trim(),
      source: 'student-input',
      updatedAt: Date.now(),
    };
    setReferenceNotes((prev) => [note, ...prev]);
    setSelectedNoteIds((prev) => [note.id, ...prev]);
    void pushReferenceNoteToServer(note);
    setNewNoteTitle('');
    setNewNoteContent('');
    setAddNoteOpen(false);
    showToast('思路已加入参考库并自动附带到对话框！');
  }

  async function submitPrompt(
    rawText: string,
    overrideAssets?: string[],
    overrideCaps?: CapabilityItem['id'][],
    overrideNoteIds?: string[],
  ) {
    const text = rawText.trim();
    if (!text || isGenerating) return;

    const assetsToUse = overrideAssets ?? selectedAssets;
    const capsToUse = overrideCaps ?? selectedCapabilities;
    const noteIdsToUse = overrideNoteIds ?? selectedNoteIds;
    const attachedNotes = noteIdsToUse.map((id) => noteById[id]).filter(Boolean);

    setErrorMsg(null);
    setDraftPrompt('');

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: Date.now(),
      attachedAssets: assetsToUse,
      attachedCapabilities: capsToUse,
      attachedNotes: attachedNotes.map((n) => n.title),
    };

    updateActiveProject((p) => ({
      ...p,
      messages: [...p.messages, userMsg],
    }));

    setIsGenerating(true);
    setProgressStage('正在构思互动卡…');

    try {
      const result = await generateInterestCard({
        prompt: text,
        themeId: classroomTheme.presetId,
        customThemeRule: classroomTheme.customThemeRule,
        selectedAssets: assetsToUse,
        customAssets,
        selectedCapabilities: capsToUse,
        attachedNotes,
        previousVersion: activeVersion,
        onProgress: (stage) => setProgressStage(stage),
      });

      const nextNum = activeProject.versions.length + 1;
      const newVersion: CardVersion = {
        id: `ver_${Date.now()}`,
        versionNumber: nextNum,
        title: result.title,
        summary: result.summary,
        html: result.html,
        prompt: text,
        usedAssets: assetsToUse,
        usedCapabilities: capsToUse,
        usedNoteIds: noteIdsToUse,
        createdAt: Date.now(),
        templateKind: result.templateKind,
        visualTheme: result.visualTheme,
        hasTimer: result.hasTimer,
        funnyMode: result.funnyMode,
        extraQuestions: result.extraQuestions,
      };

      const aiMsg: ChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: result.reply,
        createdAt: Date.now(),
        versionId: newVersion.id,
        versionNumber: nextNum,
      };

      updateActiveProject((p) => ({
        ...p,
        title: result.title,
        description: p.description || result.summary,
        messages: [...p.messages, aiMsg],
        versions: [...p.versions, newVersion],
        activeVersionId: newVersion.id,
      }));
      setReloadNonce((n) => n + 1);
      setPreviewTab('preview');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '生成出错，请再试一次';
      setErrorMsg(msg);
      updateActiveProject((p) => ({
        ...p,
        messages: [
          ...p.messages,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            content: `刚才生成遇到一点小问题：${msg}`,
            createdAt: Date.now(),
          },
        ],
      }));
    } finally {
      setIsGenerating(false);
      setProgressStage('');
    }
  }

  function handleStarterClick(idea: StarterIdea) {
    setSelectedAssets(idea.recommendedAssets);
    setSelectedCapabilities(idea.recommendedCapabilities);
    void submitPrompt(idea.prompt, idea.recommendedAssets, idea.recommendedCapabilities);
  }

  function handleUseNoteDirectly(note: ReferenceNote) {
    const nextIds = selectedNoteIds.includes(note.id) ? selectedNoteIds : [note.id, ...selectedNoteIds];
    setSelectedNoteIds(nextIds);
    void submitPrompt(
      `请基于我选择的思路「${note.title}」，帮我做一张好玩的互动兴趣卡，让同学点开就能边玩边懂核心要点！`,
      selectedAssets,
      selectedCapabilities,
      nextIds,
    );
  }

  function handleDownloadStandalone() {
    if (!activeVersion) return;
    const standalone = buildStandaloneHtmlFile(activeVersion.html, activeCardDbId, customAssets);
    const blob = new Blob([standalone], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.title.replace(/[\\/:*?"<>|]/g, '_')}_V${activeVersion.versionNumber}.html`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('已下载单文件 HTML！双击浏览器即可离线玩，无需部署');
  }

  function handleConfirmPublish(payload: { title: string; icon: string; description: string }) {
    if (!activeVersion) return;
    const galleryId = activeProject.publishedGalleryId || `gal_${Date.now()}`;
    const existing = gallery.find((g) => g.id === galleryId);

    const nextCard: GalleryCard = {
      id: galleryId,
      projectId: activeProject.id,
      title: payload.title,
      icon: payload.icon,
      description: payload.description,
      authorName: student.name,
      themeId: activeProject.themeId,
      html: activeVersion.html,
      likes: existing?.likes ?? 0,
      likedByMe: existing?.likedByMe ?? false,
      plays: existing?.plays ?? 0,
      publishedAt: Date.now(),
    };

    setGallery((prev) => [nextCard, ...prev.filter((g) => g.id !== galleryId)]);
    void publishGalleryCardToServer(nextCard);
    updateActiveProject((p) => ({
      ...p,
      title: payload.title,
      icon: payload.icon,
      description: payload.description,
      publishedGalleryId: galleryId,
    }));
    setPublishOpen(false);
    showToast('发布成功！全班同学现在可以在「全班展厅」里试玩你的兴趣卡了');
  }

  function handleToggleGalleryLike(cardId: string) {
    let delta = 1;
    setGallery((prev) =>
      prev.map((c) => {
        if (c.id !== cardId) return c;
        const nextLiked = !c.likedByMe;
        delta = nextLiked ? 1 : -1;
        return {
          ...c,
          likedByMe: nextLiked,
          likes: Math.max(0, c.likes + delta),
        };
      }),
    );
    void sendGalleryActionToServer(cardId, 'like', delta);
  }

  function handleRecordGalleryPlay(cardId: string) {
    setGallery((prev) => prev.map((c) => (c.id === cardId ? { ...c, plays: c.plays + 1 } : c)));
    void sendGalleryActionToServer(cardId, 'play', 1);
  }

  function handleRemixCard(card: GalleryCard) {
    const remixVer: CardVersion = {
      id: `ver_remix_${Date.now()}`,
      versionNumber: 1,
      title: `${card.title}（我的改编版）`,
      summary: `改编自 ${card.authorName} 的作品`,
      html: card.html,
      prompt: `改编「${card.title}」`,
      usedAssets: [],
      usedCapabilities: ['leaderboard'],
      createdAt: Date.now(),
      templateKind: 'custom-ai',
      visualTheme: 'default',
    };
    const forked: CardProject = {
      id: `proj_${Date.now()}`,
      title: `${card.title}（改编版）`,
      icon: card.icon,
      description: card.description,
      themeId: card.themeId,
      messages: [
        {
          id: `remix_msg_${Date.now()}`,
          role: 'assistant',
          content: `已经帮你复制了「${card.title}」到工作台！右边现在就能试玩，直接告诉我你想怎么改（比如换配色、换题目、加倒计时或改得更搞笑）！`,
          createdAt: Date.now(),
          versionId: remixVer.id,
          versionNumber: 1,
        },
      ],
      versions: [remixVer],
      activeVersionId: remixVer.id,
      updatedAt: Date.now(),
    };
    setProjects((prev) => [forked, ...prev]);
    setActiveProjectId(forked.id);
    setActiveTab('studio');
    setReloadNonce((n) => n + 1);
    showToast('已复制到你的工坊，现在可以自由二创！');
  }

  function handleSaveSettings(next: {
    student: StudentIdentity;
    classroomTheme: ClassroomThemeConfig;
  }) {
    setStudent(next.student);
    saveStudentIdentity(next.student);
    setClassroomTheme(next.classroomTheme);
    saveClassroomTheme(next.classroomTheme);

    if (next.classroomTheme.presetId !== activeProject.themeId && activeProject.versions.length === 0) {
      const theme = THEME_BY_ID[next.classroomTheme.presetId];
      updateActiveProject((p) => ({
        ...p,
        themeId: next.classroomTheme.presetId,
        messages: [
          {
            id: `welcome_${Date.now()}`,
            role: 'assistant',
            content: theme.welcomeMessage,
            createdAt: Date.now(),
          },
        ],
      }));
    }
    showToast('课堂设置已保存');
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F6F7F9] text-[#17181C]">
      {/* Hidden File Inputs */}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        className="hidden"
        onChange={handleImageUpload}
      />
      <input
        ref={noteFileInputRef}
        type="file"
        accept=".txt,.md"
        className="hidden"
        onChange={handleNoteFileUpload}
      />

      {/* Top Header */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#17181C] text-white">
              <Sparkles className="h-4 w-4" />
            </div>
            <span className="text-sm font-extrabold tracking-tight text-slate-900">AI 兴趣卡工坊</span>
          </div>

          <button
            onClick={() => setSettingsOpen(true)}
            className="hidden max-w-[260px] items-center gap-1.5 truncate rounded-full px-3 py-1 text-xs font-semibold transition hover:opacity-85 md:inline-flex"
            style={{ background: activeTheme.softBg, color: activeTheme.accent }}
          >
            <span className="truncate">{displayThemeTitle}</span>
          </button>
        </div>

        {/* Center Main Navigation */}
        <nav className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
          <button
            onClick={() => setActiveTab('studio')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === 'studio'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Wand2 className="h-3.5 w-3.5" />
            创作工坊
          </button>
          <button
            onClick={() => setActiveTab('gallery')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              activeTab === 'gallery'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            全班展厅
            <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
              {gallery.length}
            </span>
          </button>
        </nav>

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <span>{student.name}</span>
            <Settings className="h-3.5 w-3.5 text-slate-400" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      {activeTab === 'gallery' ? (
        <GalleryView
          cards={gallery}
          playerName={student.name}
          customAssets={customAssets}
          onToggleLike={handleToggleGalleryLike}
          onRecordPlay={handleRecordGalleryPlay}
          onRemixCard={handleRemixCard}
        />
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left Sidebar: Notes + Assets + Skills + Projects */}
          <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-white">
            <div className="p-3">
              <button
                onClick={() => handleCreateNewProject()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#17181C] px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800"
              >
                <Plus className="h-4 w-4" />
                新建兴趣卡
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1 border-b border-slate-100 px-2.5 pb-2.5 text-[11px] font-semibold">
              {[
                { id: 'notes', label: '思路', icon: FileText },
                { id: 'assets', label: '素材', icon: ImageIcon },
                { id: 'skills', label: '玩法', icon: Layers },
                { id: 'projects', label: '作品', icon: FolderPlus },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = sidebarSection === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setSidebarSection(tab.id as typeof sidebarSection)}
                    className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 transition ${
                      active ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {/* Tab 1: Previous PPT / Report Reference Notes */}
              {sidebarSection === 'notes' && (
                <div className="space-y-2.5">
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    把科学营之前在平台上传的期末报告 / PPT 思路，一键变成互动兴趣卡：
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() => setAddNoteOpen(true)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-2 py-2 text-[11px] font-semibold text-slate-700 hover:border-slate-500 hover:bg-white"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      粘贴思路
                    </button>
                    <button
                      onClick={() => noteFileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-2 py-2 text-[11px] font-semibold text-slate-700 hover:border-slate-500 hover:bg-white"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      导入文档
                    </button>
                  </div>

                  <div className="space-y-2 pt-1">
                    {referenceNotes.map((note) => {
                      const picked = selectedNoteIds.includes(note.id);
                      return (
                        <div
                          key={note.id}
                          className={`rounded-xl border p-2.5 transition ${
                            picked
                              ? 'border-slate-900 bg-slate-900/5 ring-1 ring-slate-900/15'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-1.5">
                            <button
                              onClick={() => toggleNote(note.id)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="line-clamp-1 text-xs font-bold text-slate-800">
                                {note.title}
                              </div>
                              <div className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-slate-500">
                                {note.content}
                              </div>
                            </button>
                          </div>
                          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-1.5">
                            <span className="text-[10px] text-slate-400">
                              {note.source === 'rdfz-report' ? '平台报告参考' : '本地导入'}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => toggleNote(note.id)}
                                className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                  picked
                                    ? 'bg-slate-900 text-white'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                              >
                                {picked ? '已引用' : '引用'}
                              </button>
                              <button
                                onClick={() => handleUseNoteDirectly(note)}
                                className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-100"
                              >
                                直接生成
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tab 2: Assets + Student Image Upload */}
              {sidebarSection === 'assets' && (
                <div>
                  <button
                    onClick={() => imageInputRef.current?.click()}
                    className="mb-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-500 hover:bg-white"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    上传我的图片素材
                  </button>
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    可传自己找的图，也可直接点选下方通用背景与默认图标（或留空让 AI 现场画）：
                  </p>
                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    {displayAssets.map((asset) => {
                      const picked = selectedAssets.includes(asset.id);
                      return (
                        <button
                          key={asset.id}
                          onClick={() => toggleAsset(asset.id)}
                          className={`group relative flex flex-col items-center rounded-xl border p-1.5 text-center transition ${
                            picked
                              ? 'border-slate-900 bg-slate-900/5 ring-1 ring-slate-900/20'
                              : 'border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          {picked && (
                            <span className="absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-slate-900 text-white">
                              <Check className="h-2.5 w-2.5" />
                            </span>
                          )}
                          <img
                            src={asset.dataUri}
                            alt={asset.name}
                            className="h-12 w-full rounded-lg object-cover"
                          />
                          <span className="mt-1 line-clamp-1 text-[10px] font-semibold text-slate-700">
                            {asset.isUserUpload ? `📷 ${asset.name}` : asset.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Tab 3: Capabilities */}
              {sidebarSection === 'skills' && (
                <div className="space-y-2">
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    想给兴趣卡加什么互动功能？直接勾选，AI 会自动帮你装好：
                  </p>
                  {CAPABILITIES.map((cap) => {
                    const active = selectedCapabilities.includes(cap.id);
                    return (
                      <button
                        key={cap.id}
                        onClick={() => toggleCapability(cap.id)}
                        className={`flex w-full items-start justify-between gap-2 rounded-xl border p-2.5 text-left transition ${
                          active
                            ? 'border-slate-900 bg-slate-900/5'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div>
                          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ background: cap.badgeColor }}
                            />
                            {cap.name}
                          </div>
                          <div className="mt-1 text-[11px] leading-snug text-slate-500">
                            {cap.shortDesc}
                          </div>
                        </div>
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            active
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {active && <Check className="h-3 w-3" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Tab 4: Projects */}
              {sidebarSection === 'projects' && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-400">
                    我的兴趣卡（{projects.length}）
                  </div>
                  {projects.map((p) => {
                    const isCur = p.id === activeProject.id;
                    return (
                      <div
                        key={p.id}
                        onClick={() => setActiveProjectId(p.id)}
                        className={`group flex cursor-pointer items-center justify-between rounded-xl px-2.5 py-2 text-xs transition ${
                          isCur
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span>{p.icon}</span>
                          <div className="min-w-0">
                            <div className="truncate font-semibold">{p.title}</div>
                            <div
                              className={`text-[10px] ${
                                isCur ? 'text-slate-300' : 'text-slate-400'
                              }`}
                            >
                              {p.versions.length > 0 ? `共 ${p.versions.length} 个版本` : '空白草稿'}
                            </div>
                          </div>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteProject(p.id);
                          }}
                          className={`rounded-lg p-1 opacity-0 transition group-hover:opacity-100 ${
                            isCur ? 'hover:bg-white/15' : 'hover:bg-slate-200'
                          }`}
                          title="删除作品"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom Live Data Summary */}
            <div className="border-t border-slate-100 bg-slate-50/70 p-3 text-[11px] text-slate-500">
              <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                <Database className="h-3.5 w-3.5 text-slate-500" />
                当前卡片互动数据
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px]">
                <span>排行 {activeCardDb.leaderboard.length} 条</span>
                <span>投票 {Object.values(activeCardDb.votes).reduce((a, b) => a + b, 0)} 票</span>
              </div>
            </div>
          </aside>

          {/* Center Column: Zero-Code AI Chat */}
          <section className="flex min-w-[300px] flex-1 flex-col border-r border-slate-200 bg-white lg:max-w-[420px]">
            {/* Project Bar */}
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-base">{activeProject.icon}</span>
                <span className="truncate text-sm font-bold text-slate-900">
                  {activeProject.title}
                </span>
              </div>
              {activeVersion && (
                <div className="flex items-center gap-1 text-[11px] text-slate-500">
                  <History className="h-3.5 w-3.5" />
                  <span>当前 V{activeVersion.versionNumber}</span>
                </div>
              )}
            </div>

            {/* Messages Area */}
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {/* Theme Rule Banner */}
              <div
                className="rounded-2xl border p-3 text-xs leading-relaxed"
                style={{
                  background: activeTheme.softBg,
                  borderColor: `${activeTheme.accent}28`,
                  color: '#334155',
                }}
              >
                <div className="font-bold" style={{ color: activeTheme.accent }}>
                  🎯 {displayThemeTitle}
                </div>
                <div className="mt-1">{displayThemeRule}</div>
              </div>

              {activeProject.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#17181C] text-white'
                        : 'border border-slate-200/80 bg-slate-50 text-slate-700'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>

                    {((msg.attachedAssets && msg.attachedAssets.length > 0) ||
                      (msg.attachedNotes && msg.attachedNotes.length > 0)) && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {msg.attachedNotes?.map((nt) => (
                          <span key={nt} className="rounded-md bg-blue-500/25 px-1.5 py-0.5 text-[10px]">
                            📄 {nt}
                          </span>
                        ))}
                        {msg.attachedAssets?.map((id) => {
                          const a = allAssetMap[id];
                          return a ? (
                            <span
                              key={id}
                              className="rounded-md bg-white/15 px-1.5 py-0.5 text-[10px]"
                            >
                              🎨 {a.name}
                            </span>
                          ) : null;
                        })}
                      </div>
                    )}

                    {msg.versionId && (
                      <button
                        onClick={() => {
                          updateActiveProject((p) => ({ ...p, activeVersionId: msg.versionId! }));
                          setReloadNonce((n) => n + 1);
                        }}
                        className={`mt-2.5 flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                          activeVersion?.id === msg.versionId
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <span className="font-bold">✨ 兴趣卡版本 V{msg.versionNumber}</span>
                        <span className="text-[10px] font-semibold">
                          {activeVersion?.id === msg.versionId ? '正在预览' : '切回此版本'}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {/* Starter Ideas */}
              {activeProject.versions.length === 0 && !isGenerating && (
                <div className="space-y-2 pt-1">
                  <div className="text-[11px] font-bold text-slate-400">
                    可以直接输入任何脑洞，也可以点左侧「思路库」或下面任意灵感开干：
                  </div>
                  {activeTheme.starterIdeas.map((idea) => (
                    <button
                      key={idea.id}
                      onClick={() => handleStarterClick(idea)}
                      className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left transition hover:border-slate-400 hover:bg-slate-50"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xl">
                        {idea.emoji}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900">{idea.title}</div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">
                          {idea.subtitle}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-lg bg-slate-900 px-2.5 py-1 text-[10px] font-semibold text-white">
                        一键生成
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {isGenerating && (
                <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-600">
                  <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-800" />
                  <span className="font-medium">{progressStage || '正在生成兴趣卡…'}</span>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-600">
                  {errorMsg}
                </div>
              )}

              <div ref={chatEndRef} />
            </div>

            {/* Quick Refinement Chips */}
            {activeVersion && !isGenerating && (
              <div className="flex flex-wrap gap-1.5 border-t border-slate-100 px-3.5 py-2">
                {QUICK_REFINEMENTS.map((chip) => (
                  <button
                    key={chip}
                    onClick={() => void submitPrompt(chip)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-slate-400 hover:bg-white hover:text-slate-900"
                  >
                    + {chip}
                  </button>
                ))}
              </div>
            )}

            {/* Composer Box */}
            <div className="border-t border-slate-200 bg-white p-3">
              {(selectedNoteIds.length > 0 ||
                selectedAssets.length > 0 ||
                selectedCapabilities.length > 0) && (
                <div className="mb-2 flex flex-wrap items-center gap-1">
                  {selectedNoteIds.map((id) => {
                    const n = noteById[id];
                    return n ? (
                      <button
                        key={id}
                        onClick={() => toggleNote(id)}
                        className="inline-flex max-w-[180px] items-center gap-1 truncate rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        📄 <span className="truncate">{n.title}</span> ×
                      </button>
                    ) : null;
                  })}
                  {selectedAssets.slice(0, 3).map((id) => {
                    const a = allAssetMap[id];
                    return a ? (
                      <button
                        key={id}
                        onClick={() => toggleAsset(id)}
                        className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-200"
                      >
                        🎨 {a.name} ×
                      </button>
                    ) : null;
                  })}
                  {selectedAssets.length > 3 && (
                    <span className="text-[10px] text-slate-400">
                      +{selectedAssets.length - 3} 素材
                    </span>
                  )}
                  {selectedCapabilities.map((id) => {
                    const c = CAPABILITIES.find((x) => x.id === id);
                    return c ? (
                      <button
                        key={id}
                        onClick={() => toggleCapability(id)}
                        className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-2 py-0.5 text-[10px] font-semibold text-violet-700 hover:bg-violet-100"
                      >
                        ⚡ {c.name} ×
                      </button>
                    ) : null;
                  })}
                </div>
              )}

              <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-2 focus-within:border-slate-900 focus-within:bg-white">
                <textarea
                  value={draftPrompt}
                  rows={2}
                  disabled={isGenerating}
                  onChange={(e) => setDraftPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void submitPrompt(draftPrompt);
                    }
                  }}
                  placeholder={
                    activeVersion
                      ? '说出你想怎么改（比如：换配色、加倒计时、加难题、改搞笑一点…）'
                      : '用大白话输入任何主题与玩法（比如：三体知识问答、NBA 射门游戏、或引用左侧思路）'
                  }
                  className="max-h-28 flex-1 resize-none bg-transparent px-1.5 py-1 text-xs leading-relaxed text-slate-800 outline-none placeholder:text-slate-400"
                />
                <button
                  disabled={!draftPrompt.trim() || isGenerating}
                  onClick={() => void submitPrompt(draftPrompt)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#17181C] text-white transition hover:bg-slate-800 disabled:opacity-35"
                  title="发送生成"
                >
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </div>
          </section>

          {/* Right Column: Live Interactive Preview Stage */}
          <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {/* Preview Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2">
              <div className="flex items-center gap-1.5">
                <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  <button
                    onClick={() => setPreviewTab('preview')}
                    className={`rounded-lg px-3 py-1 font-semibold transition ${
                      previewTab === 'preview' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    实时试玩
                  </button>
                  <button
                    onClick={() => setPreviewTab('code')}
                    disabled={!activeVersion}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition disabled:opacity-40 ${
                      previewTab === 'code' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    HTML 源码
                  </button>
                </div>

                {previewTab === 'preview' && (
                  <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
                    <button
                      onClick={() => setDeviceMode('phone')}
                      title="手机竖屏模式"
                      className={`rounded-lg p-1.5 transition ${
                        deviceMode === 'phone' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                      }`}
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => setDeviceMode('desktop')}
                      title="电脑宽屏模式"
                      className={`rounded-lg p-1.5 transition ${
                        deviceMode === 'desktop' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                      }`}
                    >
                      <Monitor className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {activeVersion && previewTab === 'preview' && (
                  <button
                    onClick={() => setReloadNonce((n) => n + 1)}
                    title="重新开始试玩"
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    重玩
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {activeVersion && (
                  <>
                    <button
                      onClick={() => {
                        setDbRefreshTick((t) => t + 1);
                        setDataOpen(true);
                      }}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Trophy className="h-3.5 w-3.5 text-amber-500" />
                      榜单数据
                    </button>
                    <button
                      onClick={handleDownloadStandalone}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      下载网页 (.html)
                    </button>
                    <button
                      onClick={() => setPublishOpen(true)}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl bg-[#17181C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <UploadCloud className="h-3.5 w-3.5" />
                      {activeProject.publishedGalleryId ? '更新展厅' : '发布展厅'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Stage Canvas */}
            <div className="bg-dot-grid flex-1 overflow-y-auto p-6">
              {previewTab === 'preview' ? (
                <CardPreviewFrame
                  html={activeVersion?.html ?? null}
                  cardId={activeCardDbId}
                  playerName={student.name}
                  deviceMode={deviceMode}
                  reloadNonce={reloadNonce}
                  customAssets={customAssets}
                  onDataChange={() => setDbRefreshTick((t) => t + 1)}
                />
              ) : (
                <div className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-[#0F172A] shadow-lg">
                  <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs text-slate-300">
                    <span>单文件 HTML（零外部依赖 · 下载后双击即可本地打开）</span>
                    <button
                      onClick={() => {
                        if (activeVersion) {
                          void navigator.clipboard.writeText(
                            buildStandaloneHtmlFile(activeVersion.html, activeCardDbId, customAssets),
                          );
                          showToast('已复制完整单文件 HTML 代码');
                        }
                      }}
                      className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20"
                    >
                      复制源码
                    </button>
                  </div>
                  <pre className="max-h-[620px] overflow-auto p-4 font-mono text-[11px] leading-relaxed text-slate-200">
                    {activeVersion?.html}
                  </pre>
                </div>
              )}
            </div>
          </main>
        </div>
      )}

      {/* Add Manual Note Modal */}
      {addNoteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">粘贴你的期末报告 / 思路提纲</h3>
              <button
                onClick={() => setAddNoteOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              把之前在课堂上整理的 PPT 文字思路粘进来，AI 就能直接帮你做成互动兴趣卡！
            </p>
            <div className="mt-4 space-y-3">
              <input
                value={newNoteTitle}
                maxLength={30}
                onChange={(e) => setNewNoteTitle(e.target.value)}
                placeholder="思路标题（如：我的足球射门原理解读）"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm outline-none focus:border-slate-900"
              />
              <textarea
                value={newNoteContent}
                rows={6}
                onChange={(e) => setNewNoteContent(e.target.value)}
                placeholder="粘贴你的核心问题、要点 1/2/3 或冷知识…"
                className="w-full resize-none rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs leading-relaxed outline-none focus:border-slate-900"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setAddNoteOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                disabled={!newNoteTitle.trim() || !newNoteContent.trim()}
                onClick={handleAddManualNote}
                className="rounded-xl bg-[#17181C] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
              >
                保存并引用
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <PublishModal
        open={publishOpen}
        initialTitle={activeProject.title}
        initialIcon={activeProject.icon}
        initialDesc={activeProject.description}
        versionNumber={activeVersion?.versionNumber ?? 1}
        onClose={() => setPublishOpen(false)}
        onConfirm={handleConfirmPublish}
      />

      <CardDataModal
        open={dataOpen}
        cardTitle={activeProject.title}
        dbState={activeCardDb}
        onClose={() => setDataOpen(false)}
      />

      <SettingsModal
        open={settingsOpen}
        student={student}
        classroomTheme={classroomTheme}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-[#17181C] px-4 py-2 text-xs font-semibold text-white shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
