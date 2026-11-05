import { type Component, Show } from 'solid-js';
import { ExternalLink, AlertTriangle } from 'lucide-solid';
import { githubStore } from '../../stores/githubStore';
import { githubService } from '../../services/githubService';

interface GitHubBadgeProps {
  taskId: string;
}

export const GitHubBadge: Component<GitHubBadgeProps> = (props) => {
  const link = () => githubStore.getLinkForTask(props.taskId);

  const handleClick = (e: MouseEvent) => {
    e.stopPropagation();
    const l = link();
    if (l?.github_html_url) {
      githubService.openExternalUrl(l.github_html_url);
    }
  };

  return (
    <Show when={link()}>
      {(l) => (
        <span
          class="github-task-badge"
          title={`GitHub Issue #${l().github_issue_number} (kliknij, aby otworzyć)`}
          onClick={handleClick}
          style={{
            display: 'inline-flex',
            'align-items': 'center',
            gap: '3px',
            'font-size': '10px',
            'font-family': 'monospace',
            padding: '1px 5px',
            'border-radius': '4px',
            background: 'rgba(255, 255, 255, 0.06)',
            color: l().sync_status === 'conflict' ? '#f59e0b' : '#9ca3af',
            border: l().sync_status === 'conflict' ? '1px solid rgba(245, 158, 11, 0.4)' : '1px solid rgba(255, 255, 255, 0.1)',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/>
          </svg>
          <span>#{l().github_issue_number}</span>
          <Show when={l().sync_status === 'conflict'}>
            <AlertTriangle size={9} color="#f59e0b" />
          </Show>
          <ExternalLink size={9} style={{ opacity: 0.6 }} />
        </span>
      )}
    </Show>
  );
};
