export type ThemeId = 'free' | 'magic-academy' | 'science-museum' | 'campus-fun';

export type AssetCategory = 'character' | 'badge' | 'background' | 'upload';

export interface AssetItem {
  id: string;
  name: string;
  category: AssetCategory;
  themeIds: ThemeId[];
  description: string;
  svg?: string;
  dataUri: string;
  isUserUpload?: boolean;
}

export interface ReferenceNote {
  id: string;
  title: string;
  content: string;
  source: 'rdfz-report' | 'student-input' | 'sample';
  updatedAt: number;
}

export interface CapabilityItem {
  id: 'leaderboard' | 'voting' | 'flip3d' | 'timer' | 'sound';
  name: string;
  shortDesc: string;
  promptHint: string;
  badgeColor: string;
}

export interface StarterIdea {
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  prompt: string;
  recommendedAssets: string[];
  recommendedCapabilities: CapabilityItem['id'][];
}

export interface ThemePreset {
  id: ThemeId;
  name: string;
  tag: string;
  accent: string;
  softBg: string;
  welcomeMessage: string;
  teacherConstraint: string;
  starterIdeas: StarterIdea[];
}

export interface ClassroomThemeConfig {
  presetId: ThemeId;
  customThemeTitle: string;
  customThemeRule: string;
}

export interface CardVersion {
  id: string;
  versionNumber: number;
  title: string;
  summary: string;
  html: string;
  prompt: string;
  usedAssets: string[];
  usedCapabilities: CapabilityItem['id'][];
  usedNoteIds?: string[];
  createdAt: number;
  templateKind?: 'magic-quiz' | 'fortune-flip' | 'science-quiz' | 'arcade-game' | 'custom-topic' | 'custom-ai';
  visualTheme?: 'default' | 'dark-star' | 'parchment' | 'neon';
  hasTimer?: boolean;
  funnyMode?: boolean;
  extraQuestions?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  attachedAssets?: string[];
  attachedCapabilities?: CapabilityItem['id'][];
  attachedNotes?: string[];
  versionId?: string;
  versionNumber?: number;
}

export interface CardProject {
  id: string;
  title: string;
  icon: string;
  description: string;
  themeId: ThemeId;
  messages: ChatMessage[];
  versions: CardVersion[];
  activeVersionId: string | null;
  updatedAt: number;
  publishedGalleryId?: string;
}

export interface GalleryCard {
  id: string;
  projectId?: string;
  title: string;
  icon: string;
  description: string;
  authorName: string;
  themeId: ThemeId;
  html: string;
  likes: number;
  likedByMe?: boolean;
  plays: number;
  publishedAt: number;
  isSample?: boolean;
}

export interface LeaderboardEntry {
  id: string;
  playerName: string;
  score: number;
  group?: string;
  label?: string;
  createdAt: number;
}

export interface CardDatabaseState {
  leaderboard: LeaderboardEntry[];
  votes: Record<string, number>;
}

export interface StudentIdentity {
  id: string;
  name: string;
  className: string;
  source: 'local-mock' | 'rdfz-platform';
}
