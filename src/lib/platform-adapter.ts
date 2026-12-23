import { DEFAULT_REFERENCE_NOTES } from '../data/themes-and-assets';
import type {
  AssetItem,
  CardDatabaseState,
  CardProject,
  ClassroomThemeConfig,
  GalleryCard,
  LeaderboardEntry,
  ReferenceNote,
  StudentIdentity,
} from '../types';
import {
  renderArcadeDodgeCard,
  renderFortuneFlipCard,
  renderMagicQuizCard,
  renderScienceQuizCard,
} from './demo-templates';

const KEYS = {
  student: 'ics_v2_student',
  projects: 'ics_v2_projects',
  gallery: 'ics_v2_gallery',
  cardDbPrefix: 'ics_v2_db_',
  customAssets: 'ics_v2_custom_assets',
  referenceNotes: 'ics_v2_ref_notes',
  classroomTheme: 'ics_v2_classroom_theme',
};

/**
 * 兼容子目录部署（含无尾斜杠入口 URL）的相对 API 路径解析
 */
export function resolveApiUrl(relPath: string): string {
  const cleanRel = relPath.replace(/^\/+/, '');
  const base = window.location.pathname.endsWith('/')
    ? window.location.pathname
    : `${window.location.pathname.replace(/\/[^/]*\.[^/]+$/, '')}/`;
  return `${base}${cleanRel}`.replace(/\/{2,}/g, '/');
}

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota error
  }
}

export function loadStudentIdentity(): StudentIdentity {
  return safeRead<StudentIdentity>(KEYS.student, {
    id: 'local_student_01',
    name: '初二体验同学',
    className: '初中科学营',
    source: 'local-mock',
  });
}

export function saveStudentIdentity(identity: StudentIdentity): void {
  safeWrite(KEYS.student, identity);
}

export function loadClassroomTheme(): ClassroomThemeConfig {
  return safeRead<ClassroomThemeConfig>(KEYS.classroomTheme, {
    presetId: 'free',
    customThemeTitle: '',
    customThemeRule: '',
  });
}

export function saveClassroomTheme(config: ClassroomThemeConfig): void {
  safeWrite(KEYS.classroomTheme, config);
}

export function loadCustomAssets(): AssetItem[] {
  return safeRead<AssetItem[]>(KEYS.customAssets, []);
}

export function saveCustomAssets(assets: AssetItem[]): void {
  safeWrite(KEYS.customAssets, assets);
}

export function loadReferenceNotes(): ReferenceNote[] {
  const saved = safeRead<ReferenceNote[] | null>(KEYS.referenceNotes, null);
  if (saved && saved.length > 0) return saved;
  saveReferenceNotes(DEFAULT_REFERENCE_NOTES);
  return DEFAULT_REFERENCE_NOTES;
}

export function saveReferenceNotes(notes: ReferenceNote[]): void {
  safeWrite(KEYS.referenceNotes, notes);
}

export async function syncReferenceNotesFromServer(): Promise<ReferenceNote[] | null> {
  try {
    const res = await fetch(resolveApiUrl('api/notes'));
    if (!res.ok) return null;
    const data = (await res.json()) as { notes?: ReferenceNote[] };
    if (!Array.isArray(data.notes) || data.notes.length === 0) return null;
    const merged = [...data.notes];
    for (const def of DEFAULT_REFERENCE_NOTES) {
      if (!merged.some((n) => n.id === def.id)) merged.push(def);
    }
    saveReferenceNotes(merged);
    return merged;
  } catch {
    return null;
  }
}

export async function pushReferenceNoteToServer(note: ReferenceNote): Promise<void> {
  try {
    await fetch(resolveApiUrl('api/notes'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(note),
    });
  } catch {
    // offline fallback already persisted locally
  }
}

export function loadProjects(): CardProject[] {
  return safeRead<CardProject[]>(KEYS.projects, []);
}

export function saveProjects(projects: CardProject[]): void {
  safeWrite(KEYS.projects, projects);
}

function buildInitialSampleGallery(): GalleryCard[] {
  const now = Date.now();
  return [
    {
      id: 'sample_hp_academy',
      title: '霍格沃茨四学院闯关赛',
      icon: '🧙',
      description: '选出你的魔法学院，答对 5 道魔法冷知识为学院刷榜！',
      authorName: '示例作品 · 林同学',
      themeId: 'magic-academy',
      html: renderMagicQuizCard({
        title: '霍格沃茨四学院闯关赛',
        visualTheme: 'dark-star',
        hasTimer: false,
        funnyMode: false,
        extraQuestions: 0,
        capabilities: ['leaderboard', 'voting', 'sound'],
        assets: ['sorting-hat', 'crest-lion', 'crest-serpent', 'crest-eagle', 'crest-badger'],
      }),
      likes: 18,
      plays: 42,
      publishedAt: now - 3600_000 * 5,
      isSample: true,
    },
    {
      id: 'sample_daily_fortune',
      title: '每日校园幸运签',
      icon: '🎋',
      description: '轻触 3D 翻面揭晓今日运势签，看看全班欧皇比例。',
      authorName: '示例作品 · 陈同学',
      themeId: 'campus-fun',
      html: renderFortuneFlipCard({
        title: '每日校园幸运签',
        visualTheme: 'parchment',
        hasTimer: false,
        funnyMode: true,
        extraQuestions: 0,
        capabilities: ['flip3d', 'voting', 'sound'],
        assets: ['lucky-ticket', 'bg-parchment'],
      }),
      likes: 15,
      plays: 36,
      publishedAt: now - 3600_000 * 3,
      isSample: true,
    },
    {
      id: 'sample_bacteria_science',
      title: '细菌生命周期大揭秘',
      icon: '🦠',
      description: '20 分钟翻倍的微观世界有多疯狂？闯关测测你的段位！',
      authorName: '示例作品 · 周同学',
      themeId: 'science-museum',
      html: renderScienceQuizCard({
        title: '细菌生命周期大揭秘',
        visualTheme: 'default',
        hasTimer: false,
        funnyMode: false,
        extraQuestions: 0,
        capabilities: ['leaderboard', 'sound'],
        assets: ['bacteria-buddy'],
        topicHint: '细菌',
      }),
      likes: 11,
      plays: 25,
      publishedAt: now - 3600_000 * 2,
      isSample: true,
    },
    {
      id: 'sample_broom_arcade',
      title: '飞天扫帚接星大挑战',
      icon: '⚡',
      description: '极速手速挑战！接住星光躲避失控魔法书冲榜。',
      authorName: '示例作品 · 吴同学',
      themeId: 'free',
      html: renderArcadeDodgeCard({
        title: '飞天扫帚接星大挑战',
        visualTheme: 'neon',
        hasTimer: false,
        funnyMode: false,
        extraQuestions: 0,
        capabilities: ['leaderboard', 'timer', 'sound'],
        assets: ['bg-cyber'],
        topicHint: '扫帚飞贼',
      }),
      likes: 14,
      plays: 31,
      publishedAt: now - 3600_000,
      isSample: true,
    },
  ];
}

export function loadGallery(): GalleryCard[] {
  const existing = safeRead<GalleryCard[] | null>(KEYS.gallery, null);
  if (existing && existing.length > 0) return existing;
  const seeded = buildInitialSampleGallery();
  saveGallery(seeded);
  seedDefaultCardDb('sample_hp_academy', {
    leaderboard: [
      { id: 's1', playerName: '赫敏学姐', score: 115, group: '格兰芬多', label: '首席级长', createdAt: Date.now() - 500000 },
      { id: 's2', playerName: '拉文克劳课代表', score: 95, group: '拉文克劳', label: '首席级长', createdAt: Date.now() - 400000 },
      { id: 's3', playerName: '斯莱特林小王', score: 85, group: '斯莱特林', label: '优秀巫师', createdAt: Date.now() - 300000 },
    ],
    votes: { '格兰芬多 · 狮院': 5, '拉文克劳 · 鹰院': 4, '斯莱特林 · 蛇院': 3, '赫奇帕奇 · 獾院': 2 },
  });
  seedDefaultCardDb('sample_daily_fortune', {
    leaderboard: [],
    votes: { '隐藏彩蛋签': 2, '上上签 · 大吉': 7, '中吉': 12, '小吉': 8 },
  });
  return seeded;
}

export function saveGallery(cards: GalleryCard[]): void {
  safeWrite(KEYS.gallery, cards);
}

export async function syncGalleryFromServer(): Promise<GalleryCard[] | null> {
  try {
    const res = await fetch(resolveApiUrl('api/gallery'));
    if (!res.ok) return null;
    const data = (await res.json()) as { cards?: GalleryCard[] };
    if (!Array.isArray(data.cards)) return null;
    const samples = buildInitialSampleGallery();
    const merged: GalleryCard[] = [...data.cards];
    for (const s of samples) {
      if (!merged.some((c) => c.id === s.id)) merged.push(s);
    }
    saveGallery(merged);
    return merged;
  } catch {
    return null;
  }
}

export async function publishGalleryCardToServer(card: GalleryCard): Promise<void> {
  try {
    await fetch(resolveApiUrl('api/gallery'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(card),
    });
  } catch {
    // local cache fallback
  }
}

export async function sendGalleryActionToServer(
  cardId: string,
  action: 'like' | 'play',
  delta = 1,
): Promise<void> {
  try {
    await fetch(resolveApiUrl(`api/gallery/${encodeURIComponent(cardId)}/${action}`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delta }),
    });
  } catch {
    // local cache fallback
  }
}

function seedDefaultCardDb(cardId: string, state: CardDatabaseState): void {
  const key = KEYS.cardDbPrefix + cardId;
  if (!localStorage.getItem(key)) {
    safeWrite(key, state);
  }
}

export function getCardDb(cardId: string): CardDatabaseState {
  return safeRead<CardDatabaseState>(KEYS.cardDbPrefix + cardId, {
    leaderboard: [],
    votes: {},
  });
}

export async function fetchCardDb(cardId: string): Promise<CardDatabaseState> {
  try {
    const res = await fetch(resolveApiUrl(`api/cards/${encodeURIComponent(cardId)}/db`));
    if (res.ok) {
      const remote = (await res.json()) as CardDatabaseState;
      if (remote && Array.isArray(remote.leaderboard)) {
        const local = getCardDb(cardId);
        if (remote.leaderboard.length > 0 || Object.keys(remote.votes || {}).length > 0) {
          safeWrite(KEYS.cardDbPrefix + cardId, remote);
          return remote;
        }
        return local;
      }
    }
  } catch {
    // fallback to local
  }
  return getCardDb(cardId);
}

export async function submitCardScore(
  cardId: string,
  entry: Omit<LeaderboardEntry, 'id' | 'createdAt'>,
): Promise<LeaderboardEntry[]> {
  try {
    const res = await fetch(resolveApiUrl(`api/cards/${encodeURIComponent(cardId)}/scores`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry),
    });
    if (res.ok) {
      const data = (await res.json()) as { leaderboard?: LeaderboardEntry[] };
      if (Array.isArray(data.leaderboard)) {
        const db = getCardDb(cardId);
        db.leaderboard = data.leaderboard;
        safeWrite(KEYS.cardDbPrefix + cardId, db);
        return data.leaderboard;
      }
    }
  } catch {
    // fallback to local
  }

  const db = getCardDb(cardId);
  const item: LeaderboardEntry = {
    ...entry,
    id: `score_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    createdAt: Date.now(),
  };
  db.leaderboard.push(item);
  db.leaderboard.sort((a, b) => b.score - a.score || a.createdAt - b.createdAt);
  db.leaderboard = db.leaderboard.slice(0, 50);
  safeWrite(KEYS.cardDbPrefix + cardId, db);
  return db.leaderboard;
}

export async function voteInCard(cardId: string, option: string): Promise<Record<string, number>> {
  try {
    const res = await fetch(resolveApiUrl(`api/cards/${encodeURIComponent(cardId)}/votes`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ option }),
    });
    if (res.ok) {
      const data = (await res.json()) as { votes?: Record<string, number> };
      if (data.votes && typeof data.votes === 'object') {
        const db = getCardDb(cardId);
        db.votes = data.votes;
        safeWrite(KEYS.cardDbPrefix + cardId, db);
        return data.votes;
      }
    }
  } catch {
    // fallback to local
  }

  const db = getCardDb(cardId);
  const clean = option.trim();
  if (clean) {
    db.votes[clean] = (db.votes[clean] || 0) + 1;
    safeWrite(KEYS.cardDbPrefix + cardId, db);
  }
  return db.votes;
}
