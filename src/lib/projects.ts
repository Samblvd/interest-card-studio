import type { CardProject, CardVersion, GalleryCard } from '../types';

export function newProject(card?: GalleryCard): CardProject {
  const version =
    card && card.html
      ? {
          id: crypto.randomUUID(),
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

export function appendVersion(project: CardProject, version: CardVersion): CardProject {
  return {
    ...project,
    draft: '',
    activeVersionId: version.id,
    versions: [...project.versions, { ...version, parentId: project.activeVersionId }],
  };
}

export function toggleStarVersion(project: CardProject, versionId: string): CardProject {
  return {
    ...project,
    versions: project.versions.map((v) => (v.id === versionId ? { ...v, starred: !v.starred } : v)),
  };
}

export function isValidProjectList(projects: unknown): projects is CardProject[] {
  return (
    Array.isArray(projects) &&
    projects.every(
      (p) =>
        typeof p?.id === 'string' &&
        typeof p.draft === 'string' &&
        Array.isArray(p.versions) &&
        p.versions.every((v: CardVersion) =>
          ['id', 'prompt', 'summary', 'html', 'title'].every((k) => typeof v?.[k as keyof CardVersion] === 'string'),
        ) &&
        (!p.versions.length || Boolean(current(p))),
    )
  );
}

export function loadProjects(key: string): { projects: CardProject[]; blocked: boolean } {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const projects = JSON.parse(raw);
      if (!isValidProjectList(projects)) {
        throw Error('invalid workspace');
      }
      if (projects.length) return { projects, blocked: false };
    }
    return { projects: [newProject()], blocked: false };
  } catch {
    return { projects: [newProject()], blocked: true };
  }
}
