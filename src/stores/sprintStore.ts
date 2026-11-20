import { createSignal } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import type { Sprint } from '../types/sprint';
import type { Task } from '../types/kanban';
import { toastStore } from '../services/toastStore';

export const [sprints, setSprints] = createSignal<Sprint[]>([]);
export const [activeSprint, setActiveSprint] = createSignal<Sprint | null>(null);

let latestSprintProjectId: string | null = null;

export async function loadSprints(projectId: string) {
  if (!projectId) {
    setSprints([]);
    setActiveSprint(null);
    return;
  }
  const switching = latestSprintProjectId !== projectId;
  latestSprintProjectId = projectId;
  if (switching) {
    // Wyczyść poprzedni projekt natychmiast, aby uniknąć migotania starych sprintów
    setSprints([]);
    setActiveSprint(null);
  }
  try {
    const data = await invoke<Sprint[]>('list_sprints', { projectId });
    if (latestSprintProjectId !== projectId) return;
    setSprints(data);
    setActiveSprint(data.find((s) => s.is_active) || null);
  } catch (error) {
    console.error('Failed to load sprints:', error);
    toastStore.error('Nie udało się wczytać sprintów');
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
    toastStore.error(`Nie udało się utworzyć sprintu: ${error}`);
  }
}

export async function startSprint(sprintId: string, projectId: string) {
  try {
    await invoke('start_sprint', { sprintId, projectId });
    await loadSprints(projectId);
  } catch (error) {
    console.error('Failed to start sprint:', error);
    toastStore.error(`Nie udało się uruchomić sprintu: ${error}`);
  }
}

export async function endSprint(sprintId: string, projectId: string, velocity: number | null) {
  try {
    await invoke('end_sprint', { sprintId, projectId, velocity });
    await loadSprints(projectId);
  } catch (error) {
    console.error('Failed to end sprint:', error);
    toastStore.error(`Nie udało się zakończyć sprintu: ${error}`);
  }
}

export async function deleteSprint(sprintId: string, projectId: string) {
  try {
    await invoke('delete_sprint', { sprintId });
    await loadSprints(projectId);
  } catch (error) {
    console.error('Failed to delete sprint:', error);
    toastStore.error(`Nie udało się usunąć sprintu: ${error}`);
  }
}

export async function assignTaskToSprint(taskId: string, sprintId: string | null, projectId: string) {
  try {
    await invoke('assign_task_to_sprint', { taskId, sprintId });
    await loadSprints(projectId);
  } catch (error) {
    console.error('Failed to assign task to sprint:', error);
    toastStore.error(`Nie udało się przypisać zadania do sprintu: ${error}`);
  }
}

export async function fetchSprintTasks(sprintId: string): Promise<Task[]> {
  try {
    return await invoke<Task[]>('get_sprint_tasks', { sprintId });
  } catch (error) {
    console.error('Failed to fetch sprint tasks:', error);
    return [];
  }
}
