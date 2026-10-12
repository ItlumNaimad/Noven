import { createSignal } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import type { TeamMember } from '../types/kanban';

export const [teamMembers, setTeamMembers] = createSignal<TeamMember[]>([]);
export const [isLoadingTeam, setIsLoadingTeam] = createSignal(false);

export async function loadTeamMembers() {
  setIsLoadingTeam(true);
  try {
    const data = await invoke<TeamMember[]>('list_team_members');
    setTeamMembers(data || []);
  } catch (error) {
    console.error('Failed to load team members:', error);
  } finally {
    setIsLoadingTeam(false);
  }
}

export async function addTeamMember(
  name: string,
  role: string,
  email?: string,
  avatarColor: string = '#6366f1',
  avatarUrl?: string
) {
  try {
    const newMember = await invoke<TeamMember>('create_team_member', {
      name,
      role,
      email: email || null,
      avatarColor,
      avatarUrl: avatarUrl || null,
    });
    setTeamMembers((prev) => [...prev, newMember]);
    return newMember;
  } catch (error) {
    console.error('Failed to create team member:', error);
    throw error;
  }
}

export async function editTeamMember(
  id: string,
  name: string,
  role: string,
  email?: string,
  avatarColor: string = '#6366f1',
  avatarUrl?: string
) {
  try {
    await invoke('update_team_member', {
      id,
      name,
      role,
      email: email || null,
      avatarColor,
      avatarUrl: avatarUrl || null,
    });
    setTeamMembers((prev) =>
      prev.map((m) =>
        m.id === id
          ? { ...m, name, role, email: email || null, avatar_color: avatarColor, avatar_url: avatarUrl || null }
          : m
      )
    );
  } catch (error) {
    console.error('Failed to update team member:', error);
    throw error;
  }
}

export async function removeTeamMember(id: string) {
  try {
    await invoke('delete_team_member', { id });
    setTeamMembers((prev) => prev.filter((m) => m.id !== id));
  } catch (error) {
    console.error('Failed to delete team member:', error);
    throw error;
  }
}

export function getTeamMember(id: string | null | undefined): TeamMember | undefined {
  if (!id) return undefined;
  return teamMembers().find((m) => m.id === id);
}

export function getInitials(name: string): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
