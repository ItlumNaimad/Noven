import { type Component, createSignal, createEffect, For, Show } from 'solid-js';
import { RefreshCw, Check, Key, AlertTriangle, KanbanSquare, Milestone, Clock, Terminal, LogOut, X, Copy } from 'lucide-solid';
import { githubStore } from '../../stores/githubStore';
import { githubService } from '../../services/githubService';
import { toastStore } from '../../services/toastStore';
import { confirmAction } from '../../stores/confirmStore';
import { formatProjectsV2Warning } from '../../utils/githubErrorHint';
import { Modal } from '../common/Modal';
import type { KanbanColumn } from '../../types/kanban';
import type {
  GitHubRepoInfo,
  GitHubProjectV2Info,
  GitHubProjectV2StatusField,
  GitHubColumnMappingInput,
  GitHubColumnMapping,
} from '../../types/github';
import '../../styles/github.css';

interface GitHubProjectModalProps {
  projectId: string;
  projectName: string;
  columns: KanbanColumn[];
  isOpen: boolean;
  onClose: () => void;
  onSyncCompleted?: () => void;
  onOpenConflicts?: () => void;
}

export const GitHubProjectModal: Component<GitHubProjectModalProps> = (props) => {
  const [patInput, setPatInput] = createSignal('');
  const [isEditingToken, setIsEditingToken] = createSignal(false);
  const [isVerifyingAuth, setIsVerifyingAuth] = createSignal(false);
  const [isRefreshingLists, setIsRefreshingLists] = createSignal(false);
  const [repos, setRepos] = createSignal<GitHubRepoInfo[]>([]);
  const [projectsV2, setProjectsV2] = createSignal<GitHubProjectV2Info[]>([]);
  const [projectsV2Error, setProjectsV2Error] = createSignal<string | null>(null);
  let patInputEl: HTMLInputElement | undefined;
  const [manualRepoMode, setManualRepoMode] = createSignal(false);
  const [v2StatusField, setV2StatusField] = createSignal<GitHubProjectV2StatusField | null>(null);

  const [selectedRepo, setSelectedRepo] = createSignal('');
  const [selectedProjectV2NodeId, setSelectedProjectV2NodeId] = createSignal('');
  const [syncDirection, setSyncDirection] = createSignal<'bidirectional' | 'pull_only' | 'push_only'>('bidirectional');
  const [autoSyncMins, setAutoSyncMins] = createSignal<number>(0);
  const [syncMilestones, setSyncMilestones] = createSignal<boolean>(true);
  const [mappings, setMappings] = createSignal<Record<string, { state: 'open' | 'closed'; statusLabel: string; fieldOptionId: string }>>({});
  const [isSaving, setIsSaving] = createSignal(false);

  const integration = () => githubStore.integration()?.integration;

  const initMappings = () => {
    const existing = githubStore.integration()?.mappings || [];
    const map: Record<string, { state: 'open' | 'closed'; statusLabel: string; fieldOptionId: string }> = {};

    for (const col of props.columns) {
      const found = existing.find((m: GitHubColumnMapping) => m.column_id === col.id);
      if (found) {
        map[col.id] = {
          state: found.github_state,
          statusLabel: found.status_label || '',
          fieldOptionId: found.github_field_option_id || '',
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
          fieldOptionId: '',
        };
      }
    }
    setMappings(map);
  };

  const loadProjectsV2Options = async (nodeId: string) => {
    if (!nodeId) {
      setV2StatusField(null);
      return;
    }
    try {
      const field = await githubService.getProjectV2Statuses(nodeId);
      setV2StatusField(field);
      if (field) {
        // Automatycznie dopasuj kolumny po nazwie, jeśli jeszcze nie przypisano ID opcji
        setMappings((prev) => {
          const next = { ...prev };
          for (const col of props.columns) {
            const cur = next[col.id];
            if (cur && !cur.fieldOptionId) {
              const colNorm = col.name.toLowerCase();
              const matched = field.options.find(
                (o) =>
                  o.name.toLowerCase() === colNorm ||
                  (col.is_done && o.name.toLowerCase().includes('done')) ||
                  (colNorm.includes('w trakcie') && o.name.toLowerCase().includes('progress'))
              );
              if (matched) {
                next[col.id] = { ...cur, fieldOptionId: matched.id };
              }
            }
          }
          return next;
        });
      }
    } catch (e) {
      console.warn('Could not load Project v2 status options:', e);
      setV2StatusField(null);
    }
  };

  const loadAccountLists = async () => {
    setProjectsV2Error(null);
    setIsRefreshingLists(true);
    try {
      const [reposRes, pv2Res] = await Promise.allSettled([
        githubService.listRepos(),
        githubService.listProjectsV2(),
      ]);

      if (reposRes.status === 'fulfilled') {
        setRepos(reposRes.value);
      } else {
        console.warn('Could not load repos:', reposRes.reason);
      }

      if (pv2Res.status === 'fulfilled') {
        setProjectsV2(pv2Res.value);
      } else {
        console.warn('Could not load Projects v2:', pv2Res.reason);
        setProjectsV2([]);
        setProjectsV2Error(String(pv2Res.reason || 'Nie udało się pobrać tablic Projects v2'));
      }
    } finally {
      setIsRefreshingLists(false);
    }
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
        setAutoSyncMins(integ.auto_sync_interval_mins || 0);
        setSyncMilestones(integ.sync_milestones ?? true);
        setSelectedProjectV2NodeId(integ.project_v2_node_id || '');
      }

      initMappings();

      if (auth?.is_authenticated) {
        await loadAccountLists();
        if (integ?.project_v2_node_id) {
          await loadProjectsV2Options(integ.project_v2_node_id);
        }
      }
    } finally {
      setIsVerifyingAuth(false);
    }
  };

  createEffect(() => {
    if (props.isOpen) {
      setIsEditingToken(false);
      setPatInput('');
      loadData();
    }
  });

  const openTokenEditor = () => {
    setPatInput('');
    setIsEditingToken(true);
    queueMicrotask(() => {
      patInputEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      patInputEl?.focus();
    });
  };

  const handleCopyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      toastStore.success('Skopiowano komendę do schowka');
    } catch {
      toastStore.info(`Wpisz w terminalu: ${cmd}`);
    }
  };

  const projectsV2Warning = () =>
    formatProjectsV2Warning(projectsV2Error(), githubStore.authStatus()?.auth_method);

  const handleSavePat = async () => {
    const trimmed = patInput().trim();
    if (!trimmed) return;
    setIsVerifyingAuth(true);
    try {
      const status = await githubService.savePat(trimmed);
      if (status.is_authenticated) {
        await githubStore.refreshAuth();
        toastStore.success(`Zalogowano pomyślnie jako ${status.username}!`);
        setPatInput('');
        setIsEditingToken(false);
        await loadAccountLists();
        if (selectedProjectV2NodeId()) {
          await loadProjectsV2Options(selectedProjectV2NodeId());
        }
      } else {
        toastStore.error(status.error || 'Błąd autoryzacji tokena GitHub');
      }
    } catch (e) {
      toastStore.error(`Błąd: ${e}`);
    } finally {
      setIsVerifyingAuth(false);
    }
  };

  const handleUseCliAuth = async () => {
    setIsVerifyingAuth(true);
    try {
      await githubService.savePat(null);
      const status = await githubService.setCliDisabled(false);
      await githubStore.refreshAuth();
      setPatInput('');
      if (status.is_authenticated) {
        setIsEditingToken(false);
        toastStore.success(`Połączono przez GitHub CLI (@${status.username})`);
        await loadAccountLists();
        if (selectedProjectV2NodeId()) {
          await loadProjectsV2Options(selectedProjectV2NodeId());
        }
      } else {
        toastStore.error(status.error || 'Nie wykryto aktywnej sesji GitHub CLI (gh).');
      }
    } catch (e) {
      toastStore.error(`Błąd: ${e}`);
    } finally {
      setIsVerifyingAuth(false);
    }
  };

  const handleDisconnectAuth = async () => {
    setIsVerifyingAuth(true);
    try {
      await githubService.savePat(null);
      await githubService.setCliDisabled(true);
      await githubStore.refreshAuth();
      setPatInput('');
      setIsEditingToken(false);
      setRepos([]);
      setProjectsV2([]);
      setProjectsV2Error(null);
      setV2StatusField(null);
      toastStore.success('Rozłączono konto GitHub');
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
        const m = currentMaps[col.id] || { state: col.is_done ? 'closed' : 'open', statusLabel: '', fieldOptionId: '' };
        return {
          column_id: col.id,
          github_status_name: col.name,
          github_state: m.state,
          status_label: m.statusLabel.trim() ? m.statusLabel.trim() : null,
          github_field_option_id: m.fieldOptionId || null,
        };
      });

      const pv2 = projectsV2().find((p) => p.id === selectedProjectV2NodeId());

      await githubService.setupProjectIntegration(
        props.projectId,
        owner,
        name,
        colInputs,
        syncDirection(),
        {
          projectV2Number: pv2?.number ?? integration()?.project_v2_number ?? null,
          projectV2NodeId: selectedProjectV2NodeId() || null,
          autoSyncIntervalMins: autoSyncMins(),
          syncMilestones: syncMilestones(),
        }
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
      props.onSyncCompleted?.();
    } catch {
      // toast shown in store
    }
  };

  const handleDisconnect = async () => {
    const confirmed = await confirmAction({
      title: 'Odłącz repozytorium GitHub',
      message: 'Czy na pewno chcesz odłączyć to repozytorium? Lokalne zadania i notatki w Novenie pozostaną nienaruszone.',
      confirmLabel: 'Odłącz repozytorium',
      variant: 'danger',
    });
    if (!confirmed) return;

    try {
      await githubService.disconnectProject(props.projectId);
      await githubStore.loadForProject(props.projectId);
      setSelectedRepo('');
      setSelectedProjectV2NodeId('');
      toastStore.info('Odłączono integrację z GitHub.');
    } catch (e) {
      toastStore.error(`Błąd odłączania: ${e}`);
    }
  };

  const updateMapping = (colId: string, patch: Partial<{ state: 'open' | 'closed'; statusLabel: string; fieldOptionId: string }>) => {
    setMappings((prev) => {
      const cur = prev[colId] || { state: 'open', statusLabel: '', fieldOptionId: '' };
      return {
        ...prev,
        [colId]: { ...cur, ...patch },
      };
    });
  };

  return (
    <Modal
      isOpen={props.isOpen}
      onClose={props.onClose}
      title={`Integracja GitHub — ${props.projectName}`}
      headerIcon={
        <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor">
          <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/>
        </svg>
      }
      width="740px"
      footer={
        <>
          <button type="button" class="btn btn-secondary" onClick={props.onClose}>
            Zamknij
          </button>
          <button
            type="button"
            class="btn btn-primary"
            onClick={handleSaveIntegration}
            disabled={isSaving()}
          >
            {isSaving() ? 'Zapisywanie...' : 'Zapisz i Połącz'}
          </button>
        </>
      }
    >
      {/* 1. Autoryzacja GitHub */}
      <div class="gh-section-card">
        <div class="gh-section-header">
          <span class="gh-section-title">Status Konta GitHub</span>
          <Show when={githubStore.authStatus()?.is_authenticated}>
            <span class="gh-auth-badge">
              <Check size={12} /> Zalogowano
            </span>
          </Show>
        </div>

        <Show
          when={githubStore.authStatus()?.is_authenticated && !isEditingToken()}
          fallback={
            <div>
              <Show when={githubStore.authStatus()?.is_authenticated && githubStore.authStatus()?.auth_method === 'cli'}>
                <div
                  style={{
                    'font-size': '12px',
                    color: 'var(--text-secondary)',
                    background: 'rgba(59, 130, 246, 0.08)',
                    border: '1px solid rgba(59, 130, 246, 0.25)',
                    'border-radius': '8px',
                    padding: '8px 10px',
                    'margin-bottom': '10px',
                    'line-height': '1.45',
                  }}
                >
                  Wykryto lokalną sesję GitHub CLI (<code>@{githubStore.authStatus()?.username}</code>). Wklej własny Personal Access Token (PAT) poniżej, aby ją nadpisać (np. gdy token <code>gh</code> nie ma uprawnień <code>project</code>).
                </div>
              </Show>
              <p style={{ 'font-size': '12px', color: 'var(--text-muted)', 'margin-bottom': '10px', 'line-height': '1.5' }}>
                Podaj Personal Access Token (PAT) z uprawnieniami <code>repo</code> oraz <code>project</code> (dla Projects v2 w Fine-grained PAT: <strong>Issues: R/W</strong> + <strong>Account → Projects: R/W</strong>) lub zaloguj się przez CLI:{' '}
                <code>gh auth login</code> + <code>gh auth refresh -s project</code>.
              </p>
              <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap' }}>
                <input
                  ref={(el) => { patInputEl = el; }}
                  type="password"
                  class="form-input"
                  style={{ flex: 1, 'min-width': '220px' }}
                  placeholder="github_pat_... lub ghp_..."
                  value={patInput()}
                  onInput={(e) => setPatInput(e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && patInput().trim() && !isVerifyingAuth()) {
                      handleSavePat();
                    }
                  }}
                />
                <button
                  type="button"
                  class="btn btn-primary"
                  onClick={handleSavePat}
                  disabled={isVerifyingAuth() || !patInput().trim()}
                >
                  <Key size={14} /> Połącz
                </button>
                <Show when={githubStore.authStatus()?.is_authenticated}>
                  <button
                    type="button"
                    class="btn btn-secondary"
                    onClick={() => {
                      setIsEditingToken(false);
                      setPatInput('');
                    }}
                    disabled={isVerifyingAuth()}
                  >
                    <X size={14} /> Anuluj
                  </button>
                </Show>
              </div>
              <Show when={githubStore.authStatus()?.auth_method !== 'cli'}>
                <div style={{ 'margin-top': '8px', display: 'flex', 'align-items': 'center', gap: '8px' }}>
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    onClick={handleUseCliAuth}
                    disabled={isVerifyingAuth()}
                    title="Wykryj i użyj tokena z lokalnego narzędzia GitHub CLI (gh auth token)"
                  >
                    <Terminal size={12} /> Użyj GitHub CLI (gh)
                  </button>
                </div>
              </Show>
            </div>
          }
        >
          <div class="gh-user-row">
            <div class="gh-user-meta">
              <Show when={githubStore.authStatus()?.avatar_url}>
                <img src={githubStore.authStatus()!.avatar_url!} alt="Avatar" class="gh-avatar" />
              </Show>
              <div>
                <div style={{ 'font-size': '13px', 'font-weight': '600', color: 'var(--text-primary)' }}>
                  @{githubStore.authStatus()?.username}
                </div>
                <div style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
                  Metoda: {githubStore.authStatus()?.auth_method === 'cli' ? 'GitHub CLI (gh)' : 'Token PAT'}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap' }}>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                onClick={loadAccountLists}
                disabled={isRefreshingLists()}
                title="Odśwież listę repozytoriów i tablic Projects v2"
              >
                <RefreshCw size={12} class={isRefreshingLists() ? 'spin' : ''} /> Odśwież listy
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                onClick={openTokenEditor}
                title="Wprowadź inny Personal Access Token (PAT)"
              >
                <Key size={12} /> Zmień token
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                onClick={handleDisconnectAuth}
                disabled={isVerifyingAuth()}
                title={
                  githubStore.authStatus()?.auth_method === 'cli'
                    ? 'Wyłącz automatyczne logowanie przez GitHub CLI (gh)'
                    : 'Wyloguj i usuń zapisany token PAT'
                }
              >
                <LogOut size={12} />{' '}
                {githubStore.authStatus()?.auth_method === 'cli' ? 'Wyłącz CLI' : 'Wyloguj'}
              </button>
            </div>
          </div>
        </Show>
      </div>

      {/* 2. Repozytorium & Kierunek Syncu */}
      <div class="form-group">
        <div style={{ display: 'flex', 'justify-content': 'space-between', 'align-items': 'center', 'margin-bottom': '6px' }}>
          <label class="form-label" style={{ margin: 0 }}>Repozytorium GitHub i Kierunek Synchronizacji</label>
          <Show when={repos().length > 0}>
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              style={{ padding: '2px 8px', 'font-size': '11px' }}
              onClick={() => setManualRepoMode((v) => !v)}
            >
              {manualRepoMode() ? 'Wybierz z listy konta' : 'Wpisz ręcznie owner/repo'}
            </button>
          </Show>
        </div>
        <div class="gh-grid-2">
          <Show
            when={repos().length > 0 && !manualRepoMode()}
            fallback={
              <input
                type="text"
                class="form-input"
                placeholder="np. ItlumNaimad/Noven"
                value={selectedRepo()}
                onInput={(e) => setSelectedRepo(e.currentTarget.value)}
              />
            }
          >
            <select
              class="form-select"
              value={selectedRepo()}
              onChange={(e) => setSelectedRepo(e.currentTarget.value)}
            >
              <option value="">-- Wybierz repozytorium z konta --</option>
              <Show when={selectedRepo() && !repos().some((r) => r.full_name === selectedRepo())}>
                <option value={selectedRepo()}>{selectedRepo()} [Poza listą top-100]</option>
              </Show>
              <For each={repos()}>
                {(r) => (
                  <option value={r.full_name}>
                    {r.full_name} {r.is_private ? '[Prywatne]' : ''} ({r.open_issues_count} open)
                  </option>
                )}
              </For>
            </select>
          </Show>

          <select
            class="form-select"
            value={syncDirection()}
            onChange={(e) => setSyncDirection(e.currentTarget.value as any)}
          >
            <option value="bidirectional">Dwukierunkowa</option>
            <option value="pull_only">Tylko pobieraj (PULL)</option>
            <option value="push_only">Tylko wysyłaj (PUSH)</option>
          </select>
        </div>
      </div>

      {/* 3. Opcje Fazy 2: GitHub Projects v2, Milestones <-> Sprinty, Auto-Sync */}
      <div class="gh-section-card">
        <div class="gh-section-header">
          <span class="gh-section-title" style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px' }}>
            <KanbanSquare size={15} color="var(--accent)" />
            GitHub Projects v2 (GraphQL) i Automatyzacja
          </span>
        </div>

        <div class="gh-options-grid">
          <div class="form-group">
            <label class="form-label">Tablica Projects v2 (opcjonalnie)</label>
            <select
              class="form-select form-select-sm"
              value={selectedProjectV2NodeId()}
              onChange={(e) => {
                const val = e.currentTarget.value;
                setSelectedProjectV2NodeId(val);
                loadProjectsV2Options(val);
              }}
            >
              <option value="">(Tylko repozytorium Issues)</option>
              <For each={projectsV2()}>
                {(p) => (
                  <option value={p.id}>
                    #{p.number} {p.title} ({p.owner_login})
                  </option>
                )}
              </For>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label">
              <Clock size={12} /> Auto-sync w tle
            </label>
            <select
              class="form-select form-select-sm"
              value={String(autoSyncMins())}
              onChange={(e) => setAutoSyncMins(Number(e.currentTarget.value) || 0)}
            >
              <option value="0">Wyłączony (tylko ręcznie)</option>
              <option value="5">Co 5 minut</option>
              <option value="10">Co 10 minut</option>
              <option value="30">Co 30 minut</option>
            </select>
          </div>
        </div>

        <Show when={projectsV2Warning()}>
          {(warning) => (
            <div class="gh-warning-banner" role="alert">
              <div class="gh-warning-header">
                <AlertTriangle size={14} class="gh-warning-icon" />
                <span>{warning().title}</span>
              </div>
              <div class="gh-warning-text">{warning().actionSummary}</div>
              <Show when={warning().cliCommand}>
                {(cmd) => (
                  <div class="gh-warning-cmd-row">
                    <code class="gh-inline-cmd">{cmd()}</code>
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      onClick={() => handleCopyCommand(cmd())}
                      title="Skopiuj komendę do schowka"
                    >
                      <Copy size={12} /> Kopiuj
                    </button>
                  </div>
                )}
              </Show>
              <div class="gh-warning-actions">
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  onClick={loadAccountLists}
                  disabled={isRefreshingLists()}
                >
                  <RefreshCw size={12} class={isRefreshingLists() ? 'spin' : ''} />
                  {isRefreshingLists() ? 'Odświeżanie...' : 'Odśwież listy'}
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  onClick={openTokenEditor}
                >
                  <Key size={12} />
                  {githubStore.authStatus()?.auth_method === 'pat' ? 'Zmień Token PAT' : 'Podaj własny Token PAT'}
                </button>
              </div>
            </div>
          )}
        </Show>

        <label class="gh-toggle-row" style={{ 'margin-top': '10px' }}>
          <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '8px', 'font-size': '12.5px', color: 'var(--text-secondary)' }}>
            <Milestone size={14} color="var(--accent)" />
            Synchronizuj GitHub Milestones jako Sprinty (Iskry) w Novenie
          </span>
          <input
            type="checkbox"
            checked={syncMilestones()}
            onChange={(e) => setSyncMilestones(e.currentTarget.checked)}
          />
        </label>
      </div>

      {/* 4. Mapowanie kolumn Kanbanu */}
      <div class="form-group">
        <label class="form-label">Mapowanie Kolumn Kanbanu, Etykiet i Opcji Projects v2</label>
        <div class="gh-mapping-table">
          <For each={props.columns}>
            {(col) => {
              const m = () => mappings()[col.id] || { state: col.is_done ? 'closed' : 'open', statusLabel: '', fieldOptionId: '' };
              return (
                <div class="gh-mapping-row">
                  <div class="gh-mapping-col-name" title={col.name}>{col.name}</div>

                  <select
                    class="form-select form-select-sm"
                    style={{ width: '165px' }}
                    value={m().state}
                    onChange={(e) => updateMapping(col.id, { state: e.currentTarget.value as 'open' | 'closed' })}
                  >
                    <option value="open">Issue Open</option>
                    <option value="closed">Issue Closed (Done)</option>
                  </select>

                  <input
                    type="text"
                    class="form-input"
                    style={{ flex: 1, 'min-width': '160px', padding: '5px 10px', 'font-size': '12px', 'font-family': 'var(--font-mono)' }}
                    placeholder="np. status:in-progress"
                    value={m().statusLabel}
                    onInput={(e) => updateMapping(col.id, { statusLabel: e.currentTarget.value })}
                  />

                  <Show when={v2StatusField()}>
                    {(field) => (
                      <select
                        class="form-select form-select-sm"
                        style={{ width: '160px' }}
                        value={m().fieldOptionId}
                        onChange={(e) => updateMapping(col.id, { fieldOptionId: e.currentTarget.value })}
                        title={`Kolumna w tablicy GitHub (${field().field_name})`}
                      >
                        <option value="">-- Project v2 --</option>
                        <For each={field().options}>
                          {(opt) => <option value={opt.id}>{opt.name}</option>}
                        </For>
                      </select>
                    )}
                  </Show>
                </div>
              );
            }}
          </For>
        </div>
      </div>

      {/* 5. Baner aktywnej integracji + Akcje Sync / Konflikty */}
      <Show when={integration()}>
        {(integ) => (
          <div class="gh-sync-status-banner">
            <div>
              <div style={{ 'font-size': '12.5px', color: 'var(--text-primary)', 'font-weight': '600' }}>
                Połączono: {integ().repo_owner}/{integ().repo_name}
                <Show when={integ().project_v2_number}>
                  <span style={{ 'margin-left': '8px', 'font-size': '11px', color: 'var(--accent)' }}>
                    • Project #{integ().project_v2_number}
                  </span>
                </Show>
              </div>
              <div style={{ 'font-size': '11px', color: 'var(--text-muted)' }}>
                Ostatnia synchronizacja: {integ().last_synced_at ? new Date(integ().last_synced_at!).toLocaleString() : 'Nigdy'}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', 'flex-wrap': 'wrap' }}>
              <Show when={githubStore.conflictCount() > 0 && props.onOpenConflicts}>
                <button
                  type="button"
                  class="btn btn-sm"
                  style={{
                    background: 'rgba(245, 158, 11, 0.16)',
                    border: '1px solid rgba(245, 158, 11, 0.45)',
                    color: '#fbbf24',
                  }}
                  onClick={() => {
                    props.onClose();
                    props.onOpenConflicts?.();
                  }}
                >
                  <AlertTriangle size={12} />
                  Konflikty ({githubStore.conflictCount()})
                </button>
              </Show>

              <button
                type="button"
                class="btn btn-primary btn-sm"
                onClick={handleSyncNow}
                disabled={githubStore.isSyncing()}
              >
                <RefreshCw size={12} class={githubStore.isSyncing() ? 'spin' : ''} />
                Synchronizuj teraz
              </button>

              <button
                type="button"
                class="btn btn-danger btn-sm"
                onClick={handleDisconnect}
              >
                Odłącz
              </button>
            </div>
          </div>
        )}
      </Show>
    </Modal>
  );
};
