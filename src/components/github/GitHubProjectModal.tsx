import { type Component, createSignal, onMount, For, Show } from 'solid-js';
import { X, RefreshCw, Check, Key } from 'lucide-solid';
import { githubStore } from '../../stores/githubStore';
import { githubService } from '../../services/githubService';
import { toastStore } from '../../services/toastStore';
import type { KanbanColumn } from '../../types/kanban';
import type { GitHubRepoInfo, GitHubColumnMappingInput, GitHubColumnMapping } from '../../types/github';

interface GitHubProjectModalProps {
  projectId: string;
  projectName: string;
  columns: KanbanColumn[];
  isOpen: boolean;
  onClose: () => void;
  onSyncCompleted?: () => void;
}

export const GitHubProjectModal: Component<GitHubProjectModalProps> = (props) => {
  const [patInput, setPatInput] = createSignal('');
  const [isVerifyingAuth, setIsVerifyingAuth] = createSignal(false);
  const [repos, setRepos] = createSignal<GitHubRepoInfo[]>([]);


  const [selectedRepo, setSelectedRepo] = createSignal(''); // "owner/repo"
  const [syncDirection, setSyncDirection] = createSignal<'bidirectional' | 'pull_only' | 'push_only'>('bidirectional');
  const [mappings, setMappings] = createSignal<Record<string, { state: 'open' | 'closed'; statusLabel: string }>>({});
  const [isSaving, setIsSaving] = createSignal(false);

  const integration = () => githubStore.integration()?.integration;

  const initMappings = () => {
    const existing = githubStore.integration()?.mappings || [];
    const map: Record<string, { state: 'open' | 'closed'; statusLabel: string }> = {};

    for (const col of props.columns) {
      const found = existing.find((m: GitHubColumnMapping) => m.column_id === col.id);
      if (found) {
        map[col.id] = {
          state: found.github_state,
          statusLabel: found.status_label || '',
        };
      } else {
        const isDone = col.is_done;
        let defaultLabel = '';
        const nameLower = col.name.toLowerCase();
        if (nameLower.includes('w trakcie') || nameLower.includes('progress')) {
          defaultLabel = 'status:in-progress';
        } else if (nameLower.includes('review')) {
          defaultLabel = 'status:in-review';
        }

        map[col.id] = {
          state: isDone ? 'closed' : 'open',
          statusLabel: defaultLabel,
        };
      }
    }
    setMappings(map);
  };

  const loadData = async () => {
    setIsVerifyingAuth(true);
    try {
      const auth = await githubStore.refreshAuth();
      await githubStore.loadForProject(props.projectId);

      const integ = githubStore.integration()?.integration;
      if (integ) {
        setSelectedRepo(`${integ.repo_owner}/${integ.repo_name}`);
        setSyncDirection(integ.sync_direction);
      }

      initMappings();

      if (auth?.is_authenticated) {
        // loading repos
        try {
          const r = await githubService.listRepos();
          setRepos(r);
        } catch (e) {
          console.warn('Could not load user repos:', e);
        } finally {
          // loaded repos
        }
      }
    } finally {
      setIsVerifyingAuth(false);
    }
  };

  onMount(() => {
    if (props.isOpen) {
      loadData();
    }
  });

  const handleSavePat = async () => {
    if (!patInput().trim()) return;
    setIsVerifyingAuth(true);
    try {
      const status = await githubService.savePat(patInput().trim());
      await githubStore.refreshAuth();
      if (status.is_authenticated) {
        toastStore.success(`Zalogowano pomyślnie jako ${status.username}!`);
        setPatInput('');
        // loading repos
        const r = await githubService.listRepos();
        setRepos(r);
        // loaded repos
      } else {
        toastStore.error(status.error || 'Błąd autoryzacji tokena GitHub');
      }
    } catch (e) {
      toastStore.error(`Błąd: ${e}`);
    } finally {
      setIsVerifyingAuth(false);
    }
  };

  const handleSaveIntegration = async () => {
    const repoStr = selectedRepo().trim();
    if (!repoStr || !repoStr.includes('/')) {
      toastStore.error('Wybierz lub wprowadź repozytorium w formacie: właściciel/nazwa');
      return;
    }

    const [owner, name] = repoStr.split('/');
    setIsSaving(true);

    try {
      const currentMaps = mappings();
      const colInputs: GitHubColumnMappingInput[] = props.columns.map((col) => {
        const m = currentMaps[col.id] || { state: col.is_done ? 'closed' : 'open', statusLabel: '' };
        return {
          column_id: col.id,
          github_status_name: col.name,
          github_state: m.state,
          status_label: m.statusLabel.trim() ? m.statusLabel.trim() : null,
        };
      });

      await githubService.setupProjectIntegration(
        props.projectId,
        owner,
        name,
        colInputs,
        syncDirection()
      );

      await githubStore.loadForProject(props.projectId);
      toastStore.success(`Połączono projekt z repozytorium ${repoStr}!`);
    } catch (e) {
      toastStore.error(`Błąd zapisu integracji: ${e}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSyncNow = async () => {
    try {
      await githubStore.sync(props.projectId);
      if (props.onSyncCompleted) {
        props.onSyncCompleted();
      }
    } catch (e) {
      // toast shown in store
    }
  };

  const handleDisconnect = async () => {
    if (!confirm('Czy na pewno chcesz odłączyć to repozytorium? Lokalne zadania pozostaną nienaruszone.')) return;
    try {
      await githubService.disconnectProject(props.projectId);
      await githubStore.loadForProject(props.projectId);
      toastStore.info('Odłączono integrację z GitHub.');
    } catch (e) {
      toastStore.error(`Błąd odłączania: ${e}`);
    }
  };

  const updateMapping = (colId: string, state: 'open' | 'closed', statusLabel: string) => {
    setMappings((prev) => ({
      ...prev,
      [colId]: { state, statusLabel },
    }));
  };

  if (!props.isOpen) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: '0',
        'z-index': 1000,
        background: 'rgba(0, 0, 0, 0.75)',
        'backdrop-filter': 'blur(4px)',
        display: 'flex',
        'align-items': 'center',
        'justify-content': 'center',
        padding: '20px',
      }}
      onClick={props.onClose}
    >
      <div
        style={{
          background: '#16161d',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          'border-radius': '14px',
          width: '680px',
          'max-width': '95vw',
          'max-height': '90vh',
          display: 'flex',
          'flex-direction': 'column',
          'box-shadow': '0 20px 40px rgba(0, 0, 0, 0.6)',
          overflow: 'hidden',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            'border-bottom': '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            'align-items': 'center',
            'justify-content': 'space-between',
            background: 'rgba(255, 255, 255, 0.02)',
          }}
        >
          <div style={{ display: 'flex', 'align-items': 'center', gap: '10px' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                'border-radius': '8px',
                background: 'rgba(255, 255, 255, 0.1)',
                display: 'flex',
                'align-items': 'center',
                'justify-content': 'center',
              }}
            >
              <svg width="18" height="18" viewBox="0 0 16 16" fill="white">
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/>
              </svg>
            </div>
            <div>
              <h2 style={{ margin: 0, 'font-size': '16px', 'font-weight': '600', color: '#f8fafc' }}>
                Integracja z GitHub Issues
              </h2>
              <div style={{ 'font-size': '12px', color: '#94a3b8' }}>
                Projekt: <strong style={{ color: '#cbd5e1' }}>{props.projectName}</strong>
              </div>
            </div>
          </div>

          <button
            onClick={props.onClose}
            style={{
              background: 'none',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              padding: '6px',
              'border-radius': '6px',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Content */}
        <div style={{ padding: '20px', 'overflow-y': 'auto', flex: 1, display: 'flex', 'flex-direction': 'column', gap: '20px' }}>
          {/* Auth section */}
          <div
            style={{
              padding: '14px 16px',
              'border-radius': '10px',
              background: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
            }}
          >
            <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between', 'margin-bottom': '10px' }}>
              <span style={{ 'font-size': '13px', 'font-weight': '600', color: '#e2e8f0' }}>Status Konta GitHub</span>
              <Show when={githubStore.authStatus()?.is_authenticated}>
                <span
                  style={{
                    display: 'inline-flex',
                    'align-items': 'center',
                    gap: '4px',
                    'font-size': '11px',
                    color: '#10b981',
                    background: 'rgba(16, 185, 129, 0.1)',
                    padding: '2px 8px',
                    'border-radius': '12px',
                  }}
                >
                  <Check size={12} /> Zalogowano
                </span>
              </Show>
            </div>

            <Show
              when={githubStore.authStatus()?.is_authenticated}
              fallback={
                <div>
                  <p style={{ 'font-size': '12px', color: '#94a3b8', 'margin-bottom': '12px' }}>
                    Podaj Personal Access Token (PAT) z uprawnieniami <code>repo</code> lub zaloguj się w terminalu przez <code>gh auth login</code>.
                  </p>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="password"
                      placeholder="github_pat_... lub ghp_..."
                      value={patInput()}
                      onInput={(e) => setPatInput(e.currentTarget.value)}
                      style={{
                        flex: 1,
                        background: 'rgba(0, 0, 0, 0.4)',
                        border: '1px solid rgba(255, 255, 255, 0.15)',
                        'border-radius': '6px',
                        padding: '8px 12px',
                        color: 'white',
                        'font-size': '13px',
                      }}
                    />
                    <button
                      onClick={handleSavePat}
                      disabled={isVerifyingAuth() || !patInput().trim()}
                      style={{
                        padding: '8px 16px',
                        background: '#6366f1',
                        color: 'white',
                        border: 'none',
                        'border-radius': '6px',
                        'font-size': '12px',
                        'font-weight': '600',
                        cursor: 'pointer',
                        display: 'flex',
                        'align-items': 'center',
                        gap: '6px',
                      }}
                    >
                      <Key size={14} /> Połącz
                    </button>
                  </div>
                </div>
              }
            >
              <div style={{ display: 'flex', 'align-items': 'center', 'justify-content': 'space-between' }}>
                <div style={{ display: 'flex', 'align-items': 'center', gap: '10px' }}>
                  <Show when={githubStore.authStatus()?.avatar_url}>
                    <img
                      src={githubStore.authStatus()!.avatar_url!}
                      alt="Avatar"
                      style={{ width: '32px', height: '32px', 'border-radius': '50%' }}
                    />
                  </Show>
                  <div>
                    <div style={{ 'font-size': '13px', 'font-weight': '600', color: '#f1f5f9' }}>
                      @{githubStore.authStatus()?.username}
                    </div>
                    <div style={{ 'font-size': '11px', color: '#64748b' }}>
                      Metoda: {githubStore.authStatus()?.auth_method === 'cli' ? 'GitHub CLI (gh)' : 'Token PAT'}
                    </div>
                  </div>
                </div>
                <button
                  onClick={async () => {
                    await githubService.savePat(null);
                    await githubStore.refreshAuth();
                  }}
                  style={{
                    background: 'transparent',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    color: '#94a3b8',
                    padding: '4px 10px',
                    'border-radius': '6px',
                    'font-size': '11px',
                    cursor: 'pointer',
                  }}
                >
                  Zmień token
                </button>
              </div>
            </Show>
          </div>

          {/* Repo selector & Direction */}
          <div style={{ display: 'flex', 'flex-direction': 'column', gap: '8px' }}>
            <label style={{ 'font-size': '13px', 'font-weight': '600', color: '#e2e8f0' }}>
              Repozytorium GitHub
            </label>
            <div style={{ display: 'flex', gap: '10px' }}>
              <Show
                when={repos().length > 0}
                fallback={
                  <input
                    type="text"
                    placeholder="np. ItlumNaimad/moj-projekt"
                    value={selectedRepo()}
                    onInput={(e) => setSelectedRepo(e.currentTarget.value)}
                    style={{
                      flex: 1,
                      background: 'rgba(0, 0, 0, 0.3)',
                      border: '1px solid rgba(255, 255, 255, 0.15)',
                      'border-radius': '6px',
                      padding: '8px 12px',
                      color: 'white',
                      'font-size': '13px',
                    }}
                  />
                }
              >
                <select
                  value={selectedRepo()}
                  onChange={(e) => setSelectedRepo(e.currentTarget.value)}
                  style={{
                    flex: 1,
                    background: '#1e1e28',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    'border-radius': '6px',
                    padding: '8px 12px',
                    color: 'white',
                    'font-size': '13px',
                  }}
                >
                  <option value="">-- Wybierz repozytorium z konta --</option>
                  <For each={repos()}>
                    {(r) => (
                      <option value={r.full_name}>
                        {r.full_name} {r.is_private ? '🔒' : ''} ({r.open_issues_count} open)
                      </option>
                    )}
                  </For>
                </select>
              </Show>

              <select
                value={syncDirection()}
                onChange={(e) => setSyncDirection(e.currentTarget.value as any)}
                style={{
                  background: '#1e1e28',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  'border-radius': '6px',
                  padding: '8px 12px',
                  color: 'white',
                  'font-size': '13px',
                  width: '180px',
                }}
              >
                <option value="bidirectional">Dwukierunkowa</option>
                <option value="pull_only">Tylko pobieraj (PULL)</option>
                <option value="push_only">Tylko wysyłaj (PUSH)</option>
              </select>
            </div>
          </div>

          {/* Column mappings */}
          <div>
            <div style={{ 'font-size': '13px', 'font-weight': '600', color: '#e2e8f0', 'margin-bottom': '4px' }}>
              Mapowanie Kolumn Kanbanu i Etykiet Statusu
            </div>
            <div style={{ 'font-size': '12px', color: '#94a3b8', 'margin-bottom': '12px' }}>
              Ustal, czy dana kolumna oznacza zamknięcie zadania oraz jaka etykieta GitHub jest do niej przypisywana.
            </div>

            <div
              style={{
                display: 'flex',
                'flex-direction': 'column',
                gap: '8px',
                background: 'rgba(0, 0, 0, 0.25)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                'border-radius': '8px',
                padding: '12px',
              }}
            >
              <For each={props.columns}>
                {(col) => {
                  const m = () => mappings()[col.id] || { state: col.is_done ? 'closed' : 'open', statusLabel: '' };
                  return (
                    <div
                      style={{
                        display: 'flex',
                        'align-items': 'center',
                        'justify-content': 'space-between',
                        gap: '12px',
                        padding: '6px 0',
                        'border-bottom': '1px solid rgba(255, 255, 255, 0.04)',
                      }}
                    >
                      <div style={{ width: '140px', 'font-size': '13px', color: '#f1f5f9', 'font-weight': '500' }}>
                        {col.name}
                      </div>

                      {/* State switch */}
                      <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
                        <select
                          value={m().state}
                          onChange={(e) => updateMapping(col.id, e.currentTarget.value as any, m().statusLabel)}
                          style={{
                            background: '#121218',
                            border: '1px solid rgba(255, 255, 255, 0.1)',
                            'border-radius': '4px',
                            color: m().state === 'closed' ? '#10b981' : '#38bdf8',
                            padding: '4px 8px',
                            'font-size': '12px',
                          }}
                        >
                          <option value="open">Issue Open</option>
                          <option value="closed">Issue Closed (Zrobione)</option>
                        </select>
                      </div>

                      {/* Status label input */}
                      <div style={{ flex: 1, display: 'flex', 'align-items': 'center', gap: '6px' }}>
                        <input
                          type="text"
                          placeholder="np. status:in-progress (opcjonalnie)"
                          value={m().statusLabel}
                          onInput={(e) => updateMapping(col.id, m().state, e.currentTarget.value)}
                          style={{
                            width: '100%',
                            background: 'rgba(255, 255, 255, 0.04)',
                            border: '1px solid rgba(255, 255, 255, 0.1)',
                            'border-radius': '4px',
                            padding: '4px 8px',
                            color: '#cbd5e1',
                            'font-size': '12px',
                            'font-family': 'monospace',
                          }}
                        />
                      </div>
                    </div>
                  );
                }}
              </For>
            </div>
          </div>

          {/* Sync Stats if already linked */}
          <Show when={integration()}>
            {(integ) => (
              <div
                style={{
                  padding: '12px 16px',
                  'border-radius': '8px',
                  background: 'rgba(99, 102, 241, 0.08)',
                  border: '1px solid rgba(99, 102, 241, 0.2)',
                  display: 'flex',
                  'align-items': 'center',
                  'justify-content': 'space-between',
                }}
              >
                <div>
                  <div style={{ 'font-size': '12px', color: '#c7d2fe', 'font-weight': '600' }}>
                    Połączono: {integ().repo_owner}/{integ().repo_name}
                  </div>
                  <div style={{ 'font-size': '11px', color: '#94a3b8' }}>
                    Ostatnia synchronizacja: {integ().last_synced_at ? new Date(integ().last_synced_at!).toLocaleString() : 'Nigdy'}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    onClick={handleSyncNow}
                    disabled={githubStore.isSyncing()}
                    style={{
                      padding: '6px 12px',
                      background: '#6366f1',
                      color: 'white',
                      border: 'none',
                      'border-radius': '6px',
                      'font-size': '12px',
                      cursor: 'pointer',
                      display: 'flex',
                      'align-items': 'center',
                      gap: '6px',
                    }}
                  >
                    <RefreshCw size={12} class={githubStore.isSyncing() ? 'spin' : ''} />
                    Synchronizuj teraz
                  </button>

                  <button
                    onClick={handleDisconnect}
                    style={{
                      padding: '6px 12px',
                      background: 'rgba(239, 68, 68, 0.1)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      color: '#f87171',
                      'border-radius': '6px',
                      'font-size': '12px',
                      cursor: 'pointer',
                    }}
                  >
                    Odłącz
                  </button>
                </div>
              </div>
            )}
          </Show>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '14px 20px',
            'border-top': '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            'justify-content': 'flex-end',
            gap: '10px',
            background: 'rgba(255, 255, 255, 0.02)',
          }}
        >
          <button
            onClick={props.onClose}
            style={{
              padding: '8px 16px',
              background: 'transparent',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              color: '#cbd5e1',
              'border-radius': '6px',
              'font-size': '13px',
              cursor: 'pointer',
            }}
          >
            Zamknij
          </button>
          <button
            onClick={handleSaveIntegration}
            disabled={isSaving()}
            style={{
              padding: '8px 18px',
              background: '#6366f1',
              color: 'white',
              border: 'none',
              'border-radius': '6px',
              'font-size': '13px',
              'font-weight': '600',
              cursor: 'pointer',
            }}
          >
            Zapisz i Połącz
          </button>
        </div>
      </div>
    </div>
  );
};
