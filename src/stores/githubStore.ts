import { createSignal } from 'solid-js';
import { githubService } from '../services/githubService';
import type { GitHubTaskLink, GitHubIntegrationWithMappings, GitHubAuthStatus, GitHubSyncSummary } from '../types/github';
import { toastStore } from '../services/toastStore';

const [links, setLinks] = createSignal<Record<string, GitHubTaskLink>>({});
const [integration, setIntegration] = createSignal<GitHubIntegrationWithMappings | null>(null);
const [isSyncing, setIsSyncing] = createSignal<boolean>(false);
const [authStatus, setAuthStatus] = createSignal<GitHubAuthStatus | null>(null);

export const githubStore = {
  links,
  integration,
  isSyncing,
  authStatus,

  async refreshAuth() {
    try {
      const status = await githubService.checkAuth();
      setAuthStatus(status);
      return status;
    } catch (e) {
      console.error('Failed to check GitHub auth', e);
      setAuthStatus({
        is_authenticated: false,
        error: String(e),
      });
      return null;
    }
  },

  async loadForProject(projectId: string) {
    if (!projectId) return;
    try {
      const [integData, linkList] = await Promise.all([
        githubService.getProjectIntegration(projectId),
        githubService.getProjectLinks(projectId),
      ]);

      setIntegration(integData);

      const map: Record<string, GitHubTaskLink> = {};
      for (const link of linkList) {
        map[link.task_id] = link;
      }
      setLinks(map);
    } catch (e) {
      console.error('Failed to load GitHub integration for project', e);
    }
  },

  async sync(projectId: string): Promise<GitHubSyncSummary | null> {
    if (!projectId || isSyncing()) return null;
    setIsSyncing(true);
    try {
      const summary = await githubService.syncProject(projectId);
      toastStore.success(summary.message);
      await this.loadForProject(projectId);
      return summary;
    } catch (e) {
      const msg = String(e);
      toastStore.error(`Błąd synchronizacji z GitHub: ${msg}`);
      throw e;
    } finally {
      setIsSyncing(false);
    }
  },

  getLinkForTask(taskId: string): GitHubTaskLink | undefined {
    return links()[taskId];
  },
};
