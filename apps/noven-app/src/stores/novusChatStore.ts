import { createSignal } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';

export interface NovusRelatedNote {
  id: string;
  title: string;
  project_name: string;
  snippet: string;
}

export interface NovusRelatedTask {
  id: string;
  short_id: string;
  title: string;
  project_name: string;
  priority: string;
  is_completed: boolean;
}

export interface NovusSuggestedTask {
  title: string;
  description: string;
  priority: string;
  estimated_hours?: number | null;
}

export interface NovusContextStats {
  projects_count: number;
  open_tasks_count: number;
  overdue_tasks_count: number;
  today_tasks_count: number;
  upcoming_events_count: number;
  notes_count: number;
  active_sprint_name?: string | null;
}

export interface NovusResponse {
  message: string;
  identified_problems: string[];
  related_notes: NovusRelatedNote[];
  related_tasks: NovusRelatedTask[];
  suggested_tasks?: NovusSuggestedTask[];
  conversation_id?: string | null;
  model_used?: string | null;
  llm_error?: string | null;
  context_stats?: NovusContextStats | null;
}

export interface NovusChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  problems?: string[];
  nuts?: NovusRelatedNote[];
  tasks?: NovusRelatedTask[];
  suggested_tasks?: NovusSuggestedTask[];
  model_used?: string | null;
  llm_error?: string | null;
  spectrum_mode?: string | null;
  timestamp: string;
}

export interface NovusConversation {
  id: string;
  project_id?: string | null;
  project_name?: string | null;
  title: string;
  spectrum_mode: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

interface NovusStoredMessageDto {
  id: string;
  conversation_id: string;
  role: string;
  content: string;
  problems_json: string;
  related_notes_json: string;
  related_tasks_json: string;
  suggested_tasks_json: string;
  spectrum_mode?: string | null;
  model_name?: string | null;
  created_at: string;
}

export const [novusMessages, setNovusMessages] = createSignal<NovusChatMessage[]>([]);
export const [novusConversations, setNovusConversations] = createSignal<NovusConversation[]>([]);
export const [activeConversationId, setActiveConversationId] = createSignal<string | null>(null);
export const [isNovusLoading, setIsNovusLoading] = createSignal<boolean>(false);
export const [isHistoryLoading, setIsHistoryLoading] = createSignal<boolean>(false);
export const [hasInitialNovusScanned, setHasInitialNovusScanned] = createSignal<boolean>(false);
export const [lastContextStats, setLastContextStats] = createSignal<NovusContextStats | null>(null);

function safeParseJson<T>(raw: string | undefined | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function formatMessageTime(iso?: string): string {
  if (!iso) return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(11, 16) || '';
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function addNovusMessage(msg: NovusChatMessage) {
  setNovusMessages((prev) => [...prev, msg]);
}

export function clearNovusChat() {
  setNovusMessages([]);
  setActiveConversationId(null);
  setHasInitialNovusScanned(false);
}

export async function loadNovusConversations(
  projectId?: string,
  includeGlobal = true
): Promise<NovusConversation[]> {
  setIsHistoryLoading(true);
  try {
    const pid = projectId && projectId !== 'all' ? projectId : null;
    const list = await invoke<NovusConversation[]>('novus_list_conversations', {
      projectId: pid,
      includeGlobal,
    });
    setNovusConversations(list || []);
    return list || [];
  } catch (err) {
    console.warn('Nie udało się pobrać historii rozmów Novus:', err);
    return [];
  } finally {
    setIsHistoryLoading(false);
  }
}

export async function selectNovusConversation(conversationId: string): Promise<NovusChatMessage[]> {
  setIsHistoryLoading(true);
  try {
    const rows = await invoke<NovusStoredMessageDto[]>('novus_get_messages', {
      conversationId,
    });
    const hydrated: NovusChatMessage[] = (rows || []).map((r) => ({
      id: r.id,
      role: r.role === 'user' ? 'user' : 'assistant',
      content: r.content,
      problems: safeParseJson<string[]>(r.problems_json, []),
      nuts: safeParseJson<NovusRelatedNote[]>(r.related_notes_json, []),
      tasks: safeParseJson<NovusRelatedTask[]>(r.related_tasks_json, []),
      suggested_tasks: safeParseJson<NovusSuggestedTask[]>(r.suggested_tasks_json, []),
      model_used: r.model_name || undefined,
      spectrum_mode: r.spectrum_mode || undefined,
      timestamp: formatMessageTime(r.created_at),
    }));
    setActiveConversationId(conversationId);
    setNovusMessages(hydrated);
    setHasInitialNovusScanned(true);
    return hydrated;
  } catch (err) {
    console.error('Błąd wczytywania wiadomości konwersacji:', err);
    return [];
  } finally {
    setIsHistoryLoading(false);
  }
}

export function startNewNovusThread() {
  setActiveConversationId(null);
  setNovusMessages([]);
  setHasInitialNovusScanned(true);
}

export async function renameNovusThread(conversationId: string, title: string): Promise<void> {
  const clean = title.trim();
  if (!clean) return;
  await invoke('novus_rename_conversation', { conversationId, title: clean });
  setNovusConversations((prev) =>
    prev.map((c) => (c.id === conversationId ? { ...c, title: clean } : c))
  );
}

export async function deleteNovusThread(conversationId: string): Promise<void> {
  await invoke('novus_delete_conversation', { conversationId });
  setNovusConversations((prev) => prev.filter((c) => c.id !== conversationId));
  if (activeConversationId() === conversationId) {
    setActiveConversationId(null);
    setNovusMessages([]);
  }
}
