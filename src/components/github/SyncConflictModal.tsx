import { type Component, createSignal, createEffect, For, Show } from 'solid-js';
import { AlertTriangle, ExternalLink, Laptop, CloudDownload } from 'lucide-solid';
import { Modal } from '../common/Modal';
import { githubService } from '../../services/githubService';
import { githubStore } from '../../stores/githubStore';
import { toastStore } from '../../services/toastStore';
import type { GitHubConflictDetail } from '../../types/github';
import '../../styles/github.css';

interface SyncConflictModalProps {
  projectId: string;
  isOpen: boolean;
  onClose: () => void;
  onResolved?: () => void;
}

export const SyncConflictModal: Component<SyncConflictModalProps> = (props) => {
  const [conflicts, setConflicts] = createSignal<GitHubConflictDetail[]>([]);
  const [isLoading, setIsLoading] = createSignal(false);
  const [resolvingId, setResolvingId] = createSignal<string | null>(null);

  const loadConflicts = async () => {
    setIsLoading(true);
    try {
      const list = await githubService.getConflicts(props.projectId);
      setConflicts(list);
    } catch (e) {
      toastStore.error(`Nie udało się pobrać listy konfliktów: ${e}`);
    } finally {
      setIsLoading(false);
    }
  };

  createEffect(() => {
    if (props.isOpen) {
      loadConflicts();
    }
  });

  const handleResolve = async (taskId: string, resolution: 'keep_local' | 'use_github') => {
    setResolvingId(taskId);
    try {
      await githubService.resolveConflict(taskId, resolution);
      toastStore.success(
        resolution === 'keep_local'
          ? 'Zachowano wersję lokalną i zaktualizowano GitHub Issue'
          : 'Pobrano wersję z GitHuba do lokalnej bazy'
      );
      await githubStore.loadForProject(props.projectId);
      setConflicts((prev) => prev.filter((c) => c.task_id !== taskId));
      props.onResolved?.();
    } catch (e) {
      toastStore.error(`Błąd rozstrzygania konfliktu: ${e}`);
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <Modal
      isOpen={props.isOpen}
      onClose={props.onClose}
      title="Rozwiązywanie Konfliktów GitHub"
      headerIcon={<AlertTriangle size={18} color="#f59e0b" />}
      width="760px"
      footer={
        <button type="button" class="btn btn-secondary" onClick={props.onClose}>
          Zamknij
        </button>
      }
    >
      <Show
        when={!isLoading()}
        fallback={<p style={{ color: 'var(--text-muted)', 'font-size': '13px' }}>Pobieranie aktualnych danych z GitHuba...</p>}
      >
        <Show
          when={conflicts().length > 0}
          fallback={
            <div style={{ padding: '24px 0', 'text-align': 'center', color: 'var(--text-muted)' }}>
              Wszystkie konflikty w tym projekcie zostały rozstrzygnięte.
            </div>
          }
        >
          <div style={{ display: 'flex', 'flex-direction': 'column', gap: '14px' }}>
            <For each={conflicts()}>
              {(c) => (
                <div class="gh-conflict-item">
                  <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', gap: '8px' }}>
                    <strong style={{ 'font-size': '13px', color: 'var(--warning, #fbbf24)' }}>
                      Kolizja edycji • Issue #{c.github_issue_number}
                    </strong>
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm"
                      onClick={() => githubService.openExternalUrl(c.github_html_url)}
                    >
                      Otwórz na GitHub <ExternalLink size={12} />
                    </button>
                  </div>

                  <div class="gh-conflict-sides">
                    {/* Wersja lokalna Noven */}
                    <div class="gh-conflict-side">
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'font-size': '11px', color: 'var(--accent)', 'font-weight': 700, 'text-transform': 'uppercase' }}>
                        <Laptop size={13} /> Wersja Noven ({c.local_column_name})
                      </div>
                      <div style={{ 'font-size': '13.5px', 'font-weight': 600, color: 'var(--text-primary)' }}>
                        {c.local_title}
                      </div>
                      <Show when={c.local_description}>
                        <div class="gh-conflict-desc">{c.local_description}</div>
                      </Show>
                      <button
                        type="button"
                        class="btn btn-primary btn-sm"
                        style={{ 'margin-top': 'auto' }}
                        disabled={resolvingId() === c.task_id}
                        onClick={() => handleResolve(c.task_id, 'keep_local')}
                      >
                        Zachowaj wersję z Novena (Push)
                      </button>
                    </div>

                    {/* Wersja zdalna GitHub */}
                    <div class="gh-conflict-side">
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'font-size': '11px', color: '#38bdf8', 'font-weight': 700, 'text-transform': 'uppercase' }}>
                        <CloudDownload size={13} /> Wersja GitHub ({c.remote_state.toUpperCase()})
                      </div>
                      <div style={{ 'font-size': '13.5px', 'font-weight': 600, color: 'var(--text-primary)' }}>
                        {c.remote_title}
                      </div>
                      <Show when={c.remote_description}>
                        <div class="gh-conflict-desc">{c.remote_description}</div>
                      </Show>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        style={{ 'margin-top': 'auto' }}
                        disabled={resolvingId() === c.task_id}
                        onClick={() => handleResolve(c.task_id, 'use_github')}
                      >
                        Pobierz wersję z GitHuba (Pull)
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </For>
          </div>
        </Show>
      </Show>
    </Modal>
  );
};
