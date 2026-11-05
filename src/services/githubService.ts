import { invoke } from '@tauri-apps/api/core';
import type {
  GitHubAuthStatus,
  GitHubRepoInfo,
  GitHubIntegration,
  GitHubColumnMappingInput,
  GitHubIntegrationWithMappings,
  GitHubSyncSummary,
  GitHubTaskLink,
} from '../types/github';

export const githubService = {
  async checkAuth(): Promise<GitHubAuthStatus> {
    return invoke<GitHubAuthStatus>('check_github_auth');
  },

  async savePat(pat: string | null): Promise<GitHubAuthStatus> {
    return invoke<GitHubAuthStatus>('save_github_pat', { pat });
  },

  async listRepos(): Promise<GitHubRepoInfo[]> {
    return invoke<GitHubRepoInfo[]>('list_github_repos');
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
    syncDirection: 'bidirectional' | 'pull_only' | 'push_only' = 'bidirectional'
  ): Promise<GitHubIntegration> {
    return invoke<GitHubIntegration>('setup_project_github_integration', {
      projectId,
      repoOwner,
      repoName,
      columnMappings,
      syncDirection,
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

  async openExternalUrl(url: string): Promise<void> {
    return invoke<void>('open_external_url', { url });
  },
};
