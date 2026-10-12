import { createSignal } from 'solid-js';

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

export interface NovusResponse {
  message: string;
  identified_problems: string[];
  related_notes: NovusRelatedNote[];
  related_tasks: NovusRelatedTask[];
  suggested_tasks?: NovusSuggestedTask[];
}

export interface NovusChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  problems?: string[];
  nuts?: NovusRelatedNote[];
  tasks?: NovusRelatedTask[];
  suggested_tasks?: NovusSuggestedTask[];
  timestamp: string;
}

export const [novusMessages, setNovusMessages] = createSignal<NovusChatMessage[]>([]);
export const [isNovusLoading, setIsNovusLoading] = createSignal<boolean>(false);
export const [hasInitialNovusScanned, setHasInitialNovusScanned] = createSignal<boolean>(false);

export function addNovusMessage(msg: NovusChatMessage) {
  setNovusMessages((prev) => [...prev, msg]);
}

export function clearNovusChat() {
  setNovusMessages([]);
  setHasInitialNovusScanned(false);
}
