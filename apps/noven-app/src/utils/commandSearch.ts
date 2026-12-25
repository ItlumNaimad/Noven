export type SearchEntityType = 'task' | 'note';
export type SearchRankBadge = 'BM25' | 'local';

/** Shape returned by backend `db::search_fts::FtsSearchHit`. */
export interface FtsSearchHit {
  entity_type: string;
  id: string;
  title: string;
  snippet: string;
  score: number;
}

export interface SearchableTask {
  id: string;
  project_id?: string;
  title: string;
  description?: string | null;
  short_id?: string | null;
  priority?: string | null;
  completed_at?: string | null;
  projectName?: string;
}

export interface SearchableNote {
  id: string;
  project_id?: string;
  title: string;
  content?: string | null;
  projectName?: string;
}

export interface RankedSearchResult {
  entity_type: SearchEntityType;
  id: string;
  title: string;
  snippet: string;
  score: number;
  rankBadge: SearchRankBadge;
  projectId?: string;
  projectName?: string;
}

const DEFAULT_SNIPPET_CHARS = 140;

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function buildSearchSnippet(
  text: string | null | undefined,
  query: string,
  maxChars: number = DEFAULT_SNIPPET_CHARS
): string {
  if (!text) return '';
  const normalized = normalizeWhitespace(text);
  if (!normalized || maxChars <= 0) return '';

  const qLower = query.trim().toLowerCase();
  const lower = normalized.toLowerCase();
  const matchIdx = qLower ? lower.indexOf(qLower) : -1;

  if (matchIdx >= 0) {
    const contextBefore = Math.floor(Math.max(0, maxChars - qLower.length) / 2);
    let start = Math.max(0, matchIdx - contextBefore);
    const end = Math.min(normalized.length, start + maxChars);
    if (end === normalized.length && normalized.length > maxChars) {
      start = normalized.length - maxChars;
    }
    const prefix = start > 0 ? '...' : '';
    const suffix = end < normalized.length ? '...' : '';
    return `${prefix}${normalized.slice(start, end)}${suffix}`;
  }

  if (normalized.length > maxChars) {
    return `${normalized.slice(0, maxChars)}...`;
  }
  return normalized;
}

function scoreLocalEntry(
  qLower: string,
  terms: string[],
  title: string,
  body: string,
  shortId?: string | null
): number {
  const titleLower = title.toLowerCase();
  const bodyLower = body.toLowerCase();
  const shortLower = (shortId ?? '').toLowerCase();

  if (shortLower && shortLower === qLower) return 3.0;
  if (titleLower === qLower) return 3.0;
  if (titleLower.startsWith(qLower)) return 2.5;
  if (titleLower.includes(qLower) || (shortLower && shortLower.includes(qLower))) return 2.0;
  if (bodyLower.includes(qLower)) return 1.0;

  if (terms.length > 1) {
    const haystack = `${titleLower} ${shortLower} ${bodyLower}`;
    if (terms.every((term) => haystack.includes(term))) {
      const titleHits = terms.filter(
        (term) => titleLower.includes(term) || (shortLower && shortLower.includes(term))
      ).length;
      return 0.8 + titleHits * 0.3;
    }
  }

  return 0;
}

function toEntityType(raw: string): SearchEntityType | null {
  if (raw === 'task' || raw === 'note') return raw;
  return null;
}

function dedupeKey(entityType: SearchEntityType, id: string): string {
  return `${entityType}:${id}`;
}

/**
 * Merges backend SQLite FTS5 BM25 hits with deterministic local scored fallback
 * across tasks and notes. Results are deduplicated by `entity_type + id` (BM25
 * hits take precedence) and annotated with snippet + `'BM25' | 'local'` badge.
 */
export function mergeRankedSearchResults(
  query: string,
  ftsHits: readonly FtsSearchHit[] | null | undefined,
  localTasks: readonly SearchableTask[] = [],
  localNotes: readonly SearchableNote[] = []
): RankedSearchResult[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const qLower = trimmed.toLowerCase();
  const terms = qLower.split(/\s+/).filter(Boolean);

  const taskById = new Map<string, SearchableTask>();
  for (const task of localTasks) {
    if (task.id) taskById.set(task.id, task);
  }

  const noteById = new Map<string, SearchableNote>();
  for (const note of localNotes) {
    if (note.id) noteById.set(note.id, note);
  }

  const merged = new Map<string, RankedSearchResult>();

  if (ftsHits && ftsHits.length > 0) {
    for (const hit of ftsHits) {
      const entityType = toEntityType(hit.entity_type);
      if (!entityType || !hit.id) continue;

      const key = dedupeKey(entityType, hit.id);
      const localTask = entityType === 'task' ? taskById.get(hit.id) : undefined;
      const localNote = entityType === 'note' ? noteById.get(hit.id) : undefined;
      const fallbackText =
        entityType === 'task' ? localTask?.description : localNote?.content;
      const normalizedSnippet = normalizeWhitespace(hit.snippet ?? '');
      const snippet = normalizedSnippet || buildSearchSnippet(fallbackText, trimmed);
      const score = Number.isFinite(hit.score) ? hit.score : 0;

      const existing = merged.get(key);
      if (existing) {
        if (score > existing.score) {
          merged.set(key, {
            ...existing,
            title: hit.title || existing.title,
            snippet: snippet || existing.snippet,
            score,
          });
        } else if (!existing.snippet && snippet) {
          merged.set(key, { ...existing, snippet });
        }
        continue;
      }

      merged.set(key, {
        entity_type: entityType,
        id: hit.id,
        title: hit.title || localTask?.title || localNote?.title || '',
        snippet,
        score,
        rankBadge: 'BM25',
        projectId: localTask?.project_id ?? localNote?.project_id,
        projectName: localTask?.projectName ?? localNote?.projectName,
      });
    }
  }

  for (const task of localTasks) {
    if (!task.id) continue;
    const key = dedupeKey('task', task.id);
    if (merged.has(key)) continue;

    const description = task.description ?? '';
    const score = scoreLocalEntry(qLower, terms, task.title ?? '', description, task.short_id);
    if (score <= 0) continue;

    merged.set(key, {
      entity_type: 'task',
      id: task.id,
      title: task.title,
      snippet: buildSearchSnippet(description, trimmed),
      score,
      rankBadge: 'local',
      projectId: task.project_id,
      projectName: task.projectName,
    });
  }

  for (const note of localNotes) {
    if (!note.id) continue;
    const key = dedupeKey('note', note.id);
    if (merged.has(key)) continue;

    const content = note.content ?? '';
    const score = scoreLocalEntry(qLower, terms, note.title ?? '', content);
    if (score <= 0) continue;

    merged.set(key, {
      entity_type: 'note',
      id: note.id,
      title: note.title,
      snippet: buildSearchSnippet(content, trimmed),
      score,
      rankBadge: 'local',
      projectId: note.project_id,
      projectName: note.projectName,
    });
  }

  return Array.from(merged.values()).sort((a, b) => {
    if (a.rankBadge !== b.rankBadge) {
      return a.rankBadge === 'BM25' ? -1 : 1;
    }
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (a.entity_type !== b.entity_type) {
      return a.entity_type < b.entity_type ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}
