export interface Session {
  hosted: boolean;
  authenticated: boolean;
  id: string | null;
  role: string;
  kind: string;
  name: string;
  classId?: string;
  school?: string;
  dataMode: string;
}

export interface CardVersion {
  id: string;
  parentId?: string;
  title: string;
  summary: string;
  html: string;
  prompt: string;
}

export interface CardProject {
  id: string;
  draft: string;
  versions: CardVersion[];
  activeVersionId?: string;
  publishedGalleryId?: string;
}

export interface GalleryCard {
  id: string;
  title: string;
  icon: string;
  description: string;
  authorName: string;
  html: string;
  likes: number;
  likedByMe?: boolean;
  plays: number;
  publishedAt: number;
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
