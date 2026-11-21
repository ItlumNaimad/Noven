import { createSignal } from 'solid-js';
import { githubService } from '../services/githubService';
import type { GitHubTaskLink, GitHubIntegrationWithMappings, GitHubAuthStatus, GitHubSyncSummary } from '../types/github';
import { toastStore } from '../services/toastStore';

const [links, setLinks] = createSignal<Record<string, GitHubTaskLink>>({});
const [integration, setIntegration] = createSignal<GitHubIntegrationWithMappings | null>(null);
const [isSyncing, setIsSyncing] = createSignal<boolean>(false);
const [authStatus, setAuthStatus] = createSignal<GitHubAuthStatus | null>(null);

let autoSyncTimer: number | undefined;
let autoSyncProjectId: string | null = null;
let autoSyncIntervalMins = 0;
let onAutoSyncCallback: (() => void) | undefined;

function clearAutoSync() {
  if (autoSyncTimer !== undefined) {
    window.clearInterval(autoSyncTimer);
    autoSyncTimer = undefined;
  }
  autoSyncProjectId = null;
  autoSyncIntervalMins = 0;
}

export const githubStore = {
  links,
  integration,
  isSyncing,
  authStatus,

  conflictCount(): number {
    return Object.values(links()).filter((l) => l.sync_status === 'conflict').length;
  },

  registerSyncCallback(cb?: () => void) {
    onAutoSyncCallback = cb;
  },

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
    if (!projectId) {
      clearAutoSync();
      return;
    }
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

      // Ustaw automatyczną synchronizację w tle jeśli skonfigurowano interwał > 0
      const intervalMins = integData?.integration.auto_sync_interval_mins || 0;
      if (intervalMins > 0) {
        if (
          autoSyncProjectId !== projectId ||
          autoSyncIntervalMins !== intervalMins ||
          autoSyncTimer === undefined
        ) {
          clearAutoSync();
          autoSyncProjectId = projectId;
          autoSyncIntervalMins = intervalMins;
          autoSyncTimer = window.setInterval(async () => {
            if (!isSyncing() && autoSyncProjectId === projectId) {
              try {
                await this.sync(projectId, true);
                onAutoSyncCallback?.();
              } catch (e) {
                console.warn('Background GitHub auto-sync skipped:', e);
              }
            }
          }, intervalMins * 60 * 1000);
        }
      } else {
        clearAutoSync();
      }
    } catch (e) {
      console.error('Failed to load GitHub integration for project', e);
    }
  },

  async sync(projectId: string, silent = false): Promise<GitHubSyncSummary | null> {
    if (!projectId || isSyncing()) return null;
    setIsSyncing(true);
    try {
      const summary = await githubService.syncProject(projectId);
      if (!silent || summary.pulled_issues > 0 || summary.updated_tasks > 0 || summary.conflicts > 0) {
        if (summary.conflicts > 0) {
          toastStore.info(`${summary.message} Kliknij w badge kolizji, aby rozstrzygnąć.`);
        } else {
          toastStore.success(summary.message);
        }
      }
      await this.loadForProject(projectId);
      return summary;
    } catch (e) {
      const msg = String(e);
      if (!silent) {
        toastStore.error(`Błąd synchronizacji z GitHub: ${msg}`);
      }
      throw e;
    } finally {
      setIsSyncing(false);
    }
  },

  getLinkForTask(taskId: string): GitHubTaskLink | undefined {
    return links()[taskId];
  },
};
