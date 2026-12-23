import type { CardProject, CardVersion, GalleryCard } from '../types';

export function newProject(card?: GalleryCard): CardProject {
  const version =
    card && card.html
      ? {
          id: crypto.randomUUID(),
          versionNumber: 1,
          html: card.html,
          title: card.title,
          prompt: '从展厅复制「' + card.title + '」',
          summary: '副本已就绪，可以继续按你的想法修改。',
          createdAt: Date.now(),
        }
      : undefined;
  return {
    id: crypto.randomUUID(),
    draft: '',
    versions: version ? [version] : [],
    activeVersionId: version?.id,
  };
}

export function current(project: CardProject) {
  return project.versions.find((v) => v.id === project.activeVersionId);
}

export const HISTORY_LIMIT = 5;

export function versionCount(p: CardProject) {
  return p.versions.at(-1)?.versionNumber ?? p.versions.length;
}

// Keep the original numbers even when an older selection sits outside the recent window.
export function retainRecent(p: CardProject): CardProject {
  const start = p.versions.length - HISTORY_LIMIT;
  const versions = p.versions.flatMap((v, i) =>
    i < start && v.id !== p.activeVersionId ? [] : [{ ...v, versionNumber: v.versionNumber ?? i + 1 }],
  );
  const ids = new Set(versions.map((v) => v.id));
  for (const v of versions) {
    if (v.parentId && !ids.has(v.parentId)) delete v.parentId;
  }
  return { ...p, versions };
}

export function appendVersion(project: CardProject, version: CardVersion): CardProject {
  const next = { ...version, parentId: project.activeVersionId, versionNumber: versionCount(project) + 1 };
  return retainRecent({ ...project, draft: '', activeVersionId: version.id, versions: [...project.versions, next] });
}

export function toggleStarVersion(project: CardProject, versionId: string): CardProject {
  return {
    ...project,
    versions: project.versions.map((v) => (v.id === versionId ? { ...v, starred: !v.starred } : v)),
  };
}

export function versionIds(projects: CardProject[]) {
  return new Set(projects.flatMap((p) => p.versions.map((v) => v.id)));
}

// Include unconfirmed HTML until the server acknowledges it. The local cache also keeps the
// active pages of the first two projects, so a failed sync cannot discard the new page.
export function compactProjects(projects: CardProject[], confirmed: Set<string>, local = false): CardProject[] {
  return projects.map((p, idx) => ({
    ...p,
    versions: p.versions.map((v) => {
      if (!confirmed.has(v.id) || (local && idx < 2 && v.id === p.activeVersionId)) return v;
      const { html: _drop, ...meta } = v;
      return meta;
    }),
  }));
}

export function isValidProjectList(projects: unknown): projects is CardProject[] {
  return (
    Array.isArray(projects) &&
    projects.every(
      (p) =>
        typeof p?.id === 'string' &&
        typeof p.draft === 'string' &&
        Array.isArray(p.versions) &&
        p.versions.every(
          (v: CardVersion) =>
            ['id', 'prompt', 'summary', 'title'].every((k) => typeof v?.[k as keyof CardVersion] === 'string') &&
            (v.html === undefined || typeof v.html === 'string'),
        ) &&
        (!p.versions.length || Boolean(current(p))),
    )
  );
}

export function loadProjects(key: string): { projects: CardProject[]; blocked: boolean; pendingBase?: number } {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const projects = JSON.parse(raw);
      if (!isValidProjectList(projects)) {
        throw Error('invalid workspace');
      }
      if (projects.length) {
        const [first, ...rest] = projects;
        const { pendingBase, ...project } = first as CardProject & { pendingBase?: number };
        return { projects: [project, ...rest].map(retainRecent), blocked: false, pendingBase };
      }
    }
    return { projects: [newProject()], blocked: false };
  } catch {
    return { projects: [newProject()], blocked: true };
  }
}
