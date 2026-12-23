export interface Session {
  hosted: boolean;
  authenticated: boolean;
  id: string | null;
  role: string;
  kind: string;
  name: string;
  className?: string;
  classId?: string;
  school?: string;
  dataMode: string;
}

export interface CardVersion {
  id: string;
  parentId?: string;
  versionNumber?: number;
  title: string;
  summary: string;
  nextSteps?: string[];
  html?: string;
  prompt: string;
  createdAt?: number;
  starred?: boolean;
}

export interface PublishedMeta {
  title: string;
  icon: string;
  description: string;
}

export interface CardProject {
  id: string;
  draft: string;
  versions: CardVersion[];
  activeVersionId?: string;
  publishedGalleryId?: string;
  publishedMeta?: PublishedMeta;
}

export interface GalleryFeedbackItem {
  id: string;
  authorId?: string;
  authorName: string;
  content: string;
  createdAt: number;
  resolved?: boolean;
}

export interface GalleryCard {
  id: string;
  title: string;
  icon: string;
  description: string;
  authorName: string;
  authorId?: string;
  versionNumber?: number;
  html?: string;
  feedback?: GalleryFeedbackItem[];
  feedbackCount?: number;
  likes: number;
  likedByMe?: boolean;
  plays: number;
  topScore?: number;
  topPlayer?: string;
  topPlayerId?: string;
  scoreCount?: number;
  publishedAt: number;
}

export interface LeaderboardEntry {
  id: string;
  playerId?: string;
  playerName: string;
  score: number;
  group?: string;
  label?: string;
  createdAt: number;
}

export interface ScoreSubmitResult {
  leaderboard: LeaderboardEntry[];
  isNewRecord?: boolean;
  isPersonalBest?: boolean;
  prevTop?: { playerName: string; score: number } | null;
}

export type AwardCategoryKey = 'best_playable' | 'wildest_idea' | 'most_scientific';

export interface AwardCategoryDef {
  key: AwardCategoryKey;
  icon: string;
  label: string;
  desc: string;
}

export interface AwardPodiumEntry {
  cardId: string;
  title: string;
  icon: string;
  authorName: string;
  votes: number;
  likes: number;
  plays: number;
}

export interface ClassAwardsState {
  status: 'closed' | 'open' | 'revealed';
  categories: AwardCategoryDef[];
  totalVoters: number;
  myVotes: Partial<Record<AwardCategoryKey, string>>;
  tally: Partial<Record<AwardCategoryKey, Record<string, number>>>;
  winners: Partial<Record<AwardCategoryKey, AwardPodiumEntry[]>>;
  openedAt?: number;
  revealedAt?: number;
}

export interface ClassEventItem {
  id: string;
  type: 'record_broken';
  cardId: string;
  cardTitle: string;
  cardIcon: string;
  playerName: string;
  playerId?: string;
  score: number;
  prevScore?: number;
  prevPlayer?: string;
  createdAt: number;
}

export interface CardDatabaseState {
  leaderboard: LeaderboardEntry[];
  votes: Record<string, number>;
}

export interface WorkspaceResponse {
  projects: CardProject[];
  updatedAt: number;
  feedbackByCard: Record<string, GalleryFeedbackItem[]>;
}

export interface PulseCardStats {
  id: string;
  title: string;
  likes: number;
  plays: number;
  feedbackCount: number;
  versionNumber?: number;
  topScore?: number;
  topPlayer?: string;
}

export interface BadgeRequestItem {
  id: string;
  studentId?: string;
  studentName?: string;
  badgeId: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
}

export interface CritiqueItem {
  tag: string;
  text: string;
}

export interface PulseResponse {
  galleryCount: number;
  myCards: PulseCardStats[];
  feedbackByCard: Record<string, GalleryFeedbackItem[]>;
  awardedBadges?: string[];
  badgeRequests?: BadgeRequestItem[];
  classEvents?: ClassEventItem[];
  awardsStatus?: 'closed' | 'open' | 'revealed';
  myAwardVotes?: Partial<Record<AwardCategoryKey, string>>;
  myStats: {
    feedbackGivenCount: number;
    feedbackAdoptedCount: number;
    peersPlayedCount: number;
    peersLikedCount: number;
  };
}

export interface StreamProgress {
  stage: 'thinking' | 'writing_summary' | 'writing_code' | 'validating';
  chars: number;
  summaryPreview: string;
}

export interface TeacherStudentSummary {
  studentId: string;
  studentName: string;
  className: string;
  projectCount: number;
  currentTitle: string;
  currentVersionCount: number;
  totalVersions: number;
  totalGenerations: number;
  consecutiveErrors: number;
  lastPrompt: string;
  lastError: string;
  lastStatus: 'idle' | 'generating' | 'error' | 'published';
  lastActiveAt: number;
  idleMinutes: number;
  needsAttention: boolean;
  publishedCount: number;
  publishedCardIds: string[];
  feedbackGivenCount?: number;
  feedbackAdoptedCount?: number;
  badgeCount?: number;
  awardedBadges?: string[];
}

export interface TeacherOverview {
  className: string;
  students: TeacherStudentSummary[];
  gallery: GalleryCard[];
  badgeRequests?: BadgeRequestItem[];
  awards?: ClassAwardsState;
  classEvents?: ClassEventItem[];
  summary: {
    totalStudents: number;
    activeCount: number;
    publishedCount: number;
    galleryCount: number;
    stuckCount: number;
    totalVersions: number;
    pendingBadgeRequests?: number;
  };
}

export interface TeacherStudentDetail {
  studentId: string;
  studentName: string;
  className: string;
  updatedAt: number;
  projects: CardProject[];
}
