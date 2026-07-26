import { createSignal } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import type { Sprint } from '../types/sprint';

export const [sprints, setSprints] = createSignal<Sprint[]>([]);
export const [activeSprint, setActiveSprint] = createSignal<Sprint | null>(null);

export async function loadSprints(projectId: string) {
  try {
    const data = await invoke<Sprint[]>('list_sprints', { projectId });
    setSprints(data);
    setActiveSprint(data.find(s => s.is_active) || null);
  } catch (error) {
    console.error('Failed to load sprints:', error);
  }
}

export async function createSprint(projectId: string, name: string, goal: string, startDate: string, endDate: string) {
  const newSprint: Sprint = {
    id: crypto.randomUUID(),
    project_id: projectId,
    name,
    goal,
    start_date: startDate,
    end_date: endDate,
    is_active: false,
    is_completed: false,
    velocity: null,
    created_at: new Date().toISOString(),
  };
  try {
    await invoke('create_sprint', { sprint: newSprint });
    await loadSprints(projectId);
  } catch (error) {
    console.error('Failed to create sprint:', error);
  }
}

export async function startSprint(sprintId: string, projectId: string) {
  try {
    await invoke('start_sprint', { sprintId, projectId });
    await loadSprints(projectId);
  } catch (error) {
    console.error('Failed to start sprint:', error);
  }
}

export async function endSprint(sprintId: string, projectId: string, velocity: number | null) {
  try {
    await invoke('end_sprint', { sprintId, projectId, velocity });
    await loadSprints(projectId);
  } catch (error) {
    console.error('Failed to end sprint:', error);
  }
}
