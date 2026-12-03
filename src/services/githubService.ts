import { invoke } from '@tauri-apps/api/core';
import type {
  GitHubAuthStatus,
  GitHubRepoInfo,
  GitHubProjectV2Info,
  GitHubProjectV2StatusField,
  GitHubIntegration,
  GitHubColumnMappingInput,
  GitHubIntegrationWithMappings,
  GitHubSyncSummary,
  GitHubTaskLink,
  GitHubConflictDetail,
} from '../types/github';

export const githubService = {
  async checkAuth(): Promise<GitHubAuthStatus> {
    return invoke<GitHubAuthStatus>('check_github_auth');
  },

  async savePat(pat: string | null): Promise<GitHubAuthStatus> {
    return invoke<GitHubAuthStatus>('save_github_pat', { pat });
  },

  async setCliDisabled(disabled: boolean): Promise<GitHubAuthStatus> {
    return invoke<GitHubAuthStatus>('set_github_cli_disabled', { disabled });
  },

  async listRepos(): Promise<GitHubRepoInfo[]> {
    return invoke<GitHubRepoInfo[]>('list_github_repos');
  },

  async listProjectsV2(): Promise<GitHubProjectV2Info[]> {
    return invoke<GitHubProjectV2Info[]>('list_github_projects_v2');
  },

  async getProjectV2Statuses(projectNodeId: string): Promise<GitHubProjectV2StatusField | null> {
    return invoke<GitHubProjectV2StatusField | null>('get_github_project_v2_statuses', {
      projectNodeId,
    });
  },

  async getProjectIntegration(projectId: string): Promise<GitHubIntegrationWithMappings | null> {
    return invoke<GitHubIntegrationWithMappings | null>('get_project_github_integration', {
      projectId,
    });
  },

  async setupProjectIntegration(
    projectId: string,
    repoOwner: string,
    repoName: string,
    columnMappings: GitHubColumnMappingInput[],
    syncDirection: 'bidirectional' | 'pull_only' | 'push_only' = 'bidirectional',
    options?: {
      projectV2Number?: number | null;
      projectV2NodeId?: string | null;
      autoSyncIntervalMins?: number;
      syncMilestones?: boolean;
    }
  ): Promise<GitHubIntegration> {
    return invoke<GitHubIntegration>('setup_project_github_integration', {
      projectId,
      repoOwner,
      repoName,
      columnMappings,
      syncDirection,
      projectV2Number: options?.projectV2Number ?? null,
      projectV2NodeId: options?.projectV2NodeId ?? null,
      autoSyncIntervalMins: options?.autoSyncIntervalMins ?? 0,
      syncMilestones: options?.syncMilestones ?? true,
    });
  },

  async disconnectProject(projectId: string): Promise<void> {
    return invoke<void>('disconnect_project_github', { projectId });
  },

  async syncProject(projectId: string): Promise<GitHubSyncSummary> {
    return invoke<GitHubSyncSummary>('sync_project_github', { projectId });
  },

  async getProjectLinks(projectId: string): Promise<GitHubTaskLink[]> {
    return invoke<GitHubTaskLink[]>('get_project_github_links', { projectId });
  },

  async getConflicts(projectId: string): Promise<GitHubConflictDetail[]> {
    return invoke<GitHubConflictDetail[]>('get_github_conflicts', { projectId });
  },

  async resolveConflict(taskId: string, resolution: 'keep_local' | 'use_github'): Promise<void> {
    return invoke<void>('resolve_github_conflict', { taskId, resolution });
  },

  async openExternalUrl(url: string): Promise<void> {
    return invoke<void>('open_external_url', { url });
  },
};
