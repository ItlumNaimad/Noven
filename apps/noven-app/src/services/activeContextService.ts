import { invoke } from '@tauri-apps/api/core';

export interface ActiveUiContextPayload {
  project_id: string | null;
  active_view: string | null;
  active_note_id: string | null;
  active_task_id: string | null;
}

export interface NovenEventEnvelope {
  type?: string;
  event_type?: string;
  payload?: Record<string, unknown>;
  source?: string;
  timestamp?: string;
}

export interface AiActivityBanner {
  source: string;
  sourceLabel: string;
  actionLabel: string;
  eventType: string;
  timestamp: string;
}

let pendingTimer: number | undefined;
let lastSerialized = '';

export function reportActiveUiContext(ctx: ActiveUiContextPayload, debounceMs = 150): void {
  const serialized = JSON.stringify(ctx);
  if (serialized === lastSerialized) return;
  lastSerialized = serialized;

  if (pendingTimer !== undefined) {
    window.clearTimeout(pendingTimer);
  }
  pendingTimer = window.setTimeout(() => {
    pendingTimer = undefined;
    void invoke('set_active_ui_context', {
      projectId: ctx.project_id,
      activeView: ctx.active_view,
      activeNoteId: ctx.active_note_id,
      activeTaskId: ctx.active_task_id,
    }).catch(() => {
      // ignore if command unavailable in standalone/test mode
    });
  }, debounceMs);
}

export function resetActiveContextCache(): void {
  lastSerialized = '';
  if (pendingTimer !== undefined) {
    window.clearTimeout(pendingTimer);
    pendingTimer = undefined;
  }
}

export function formatEventSourceLabel(source?: string | null): string {
  const norm = (source || '').trim().toLowerCase();
  switch (norm) {
    case 'mcp':
      return 'AI · MCP';
    case 'novus':
      return 'Novus AI';
    case 'antigravity':
      return 'AI · Antigravity';
    case 'freebuff':
      return 'AI · Freebuff';
    case 'kimi':
      return 'AI · Kimi';
    case 'qodex':
      return 'AI · Qodex';
    case 'noven_ide':
      return 'Noven IDE';
    case 'nvt_editor':
      return 'NVT';
    default:
      return norm ? `AI · ${source}` : 'AI';
  }
}

export function formatEventActionLabel(eventType: string): string {
  switch (eventType) {
    case 'task.created':
      return 'utworzył zadanie';
    case 'task.updated':
      return 'zaktualizował zadanie';
    case 'task.moved':
      return 'przeniósł zadanie';
    case 'task.deleted':
      return 'usunął zadanie';
    case 'task.relations_updated':
      return 'zaktualizował relacje zadania';
    case 'note.created':
      return 'utworzył notatkę';
    case 'note.updated':
      return 'zaktualizował notatkę';
    case 'note.deleted':
      return 'usunął notatkę';
    case 'calendar.created':
    case 'calendar.updated':
    case 'calendar.deleted':
    case 'calendar.imported':
      return 'zaktualizował kalendarz';
    case 'sprint.started':
      return 'uruchomił sprint';
    case 'sprint.ended':
      return 'zakończył sprint';
    case 'vault.changed':
      return 'zsynchronizował Vault';
    default:
      return `zdarzenie: ${eventType}`;
  }
}

export function toAiActivityBanner(ev?: NovenEventEnvelope | null): AiActivityBanner | null {
  if (!ev) return null;
  const source = (ev.source || '').trim().toLowerCase();
  // Ignore local UI echoes (IDEA-007)
  if (!source || source === 'ui') return null;
  const eventType = (ev.type || ev.event_type || '').trim();
  if (!eventType || eventType === 'theme.changed') return null;

  return {
    source,
    sourceLabel: formatEventSourceLabel(source),
    actionLabel: formatEventActionLabel(eventType),
    eventType,
    timestamp: ev.timestamp || new Date().toISOString(),
  };
}

export type CockpitSyncChannel = 'tasks' | 'calendar';

export function classifyCockpitSyncChannel(eventName: string): CockpitSyncChannel | null {
  switch (eventName) {
    case 'calendar-updated':
      return 'calendar';
    case 'task-created':
    case 'task-updated':
    case 'task-moved':
    case 'task-deleted':
    case 'task-relations-updated':
      return 'tasks';
    default:
      return null;
  }
}
