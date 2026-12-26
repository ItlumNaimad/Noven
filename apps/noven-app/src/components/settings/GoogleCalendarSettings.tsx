import { type Component, createSignal, createMemo, onMount, For, Show } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-solid';
import {
  CONFLICT_STRATEGY_OPTIONS,
  DEFAULT_GOOGLE_CALENDAR_SCOPE,
  DEFAULT_GOOGLE_LOOPBACK_PORT,
  GOOGLE_CALENDAR_EVENTS_SCOPE,
  GOOGLE_OAUTH_AUTH_ENDPOINT,
  buildGoogleRedirectUri,
  formatGoogleSyncReadiness,
  validateGoogleOAuthConfig,
  type ConflictResolutionStrategy,
  type GoogleOAuthConfig,
  type GoogleSyncCursor,
} from '../../utils/googleCalendar';
import {
  validateGCalMapping,
  type GoogleCalendarProjectMapping,
  type GoogleCalendarSyncMode,
} from '../../utils/timeBlocking';
import { toastStore } from '../../services/toastStore';

export interface GoogleCalendarSavedConfig extends GoogleOAuthConfig {
  conflict_strategy: ConflictResolutionStrategy;
}

export interface GoogleCalendarAuthSession {
  auth_url: string;
  redirect_uri: string;
  state?: string;
  code_challenge?: string;
  code_challenge_method?: string;
}

export interface GoogleCalendarProjectOption {
  id: string;
  name: string;
}

export interface GoogleCalendarSettingsProps {
  projects?: GoogleCalendarProjectOption[];
  connected?: boolean;
  cursor?: GoogleSyncCursor | null;
  lastError?: string | null;
  initialConfig?: Partial<GoogleCalendarSavedConfig>;
  initialMappings?: GoogleCalendarProjectMapping[];
  onConfigSaved?: (config: GoogleCalendarSavedConfig) => void;
  onMappingsChanged?: (mappings: GoogleCalendarProjectMapping[]) => void;
}

export function isSafeGoogleAuthUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const expected = new URL(GOOGLE_OAUTH_AUTH_ENDPOINT);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === expected.hostname &&
      parsed.pathname === expected.pathname &&
      parsed.search.length > 1
    );
  } catch {
    return false;
  }
}

export function buildGCalConfigPayload(input: {
  clientId: string;
  loopbackPort: number;
  conflictStrategy: ConflictResolutionStrategy;
  includeWriteScope?: boolean;
}): GoogleCalendarSavedConfig {
  const scopes = input.includeWriteScope
    ? [DEFAULT_GOOGLE_CALENDAR_SCOPE, GOOGLE_CALENDAR_EVENTS_SCOPE]
    : [DEFAULT_GOOGLE_CALENDAR_SCOPE];
  return {
    client_id: input.clientId.trim(),
    loopback_port: input.loopbackPort,
    scopes,
    conflict_strategy: input.conflictStrategy,
  };
}

export function toggleMappingSyncMode(
  mapping: GoogleCalendarProjectMapping
): GoogleCalendarProjectMapping {
  const nextMode: GoogleCalendarSyncMode =
    mapping.sync_mode === 'read_write' ? 'read_only' : 'read_write';
  return {
    ...mapping,
    sync_mode: nextMode,
  };
}

export function normalizeAuthSessionResult(
  result: unknown,
  fallbackRedirectUri: string
): GoogleCalendarAuthSession | null {
  if (typeof result === 'string') {
    if (!isSafeGoogleAuthUrl(result)) return null;
    return {
      auth_url: result.trim(),
      redirect_uri: fallbackRedirectUri,
    };
  }
  if (!result || typeof result !== 'object') return null;

  const record = result as Record<string, unknown>;
  const authUrl = typeof record.auth_url === 'string' ? record.auth_url.trim() : '';
  if (!isSafeGoogleAuthUrl(authUrl)) return null;

  return {
    auth_url: authUrl,
    redirect_uri:
      typeof record.redirect_uri === 'string' && record.redirect_uri.trim()
        ? record.redirect_uri.trim()
        : fallbackRedirectUri,
    state: typeof record.state === 'string' ? record.state : undefined,
    code_challenge:
      typeof record.code_challenge === 'string' ? record.code_challenge : undefined,
    code_challenge_method:
      typeof record.code_challenge_method === 'string'
        ? record.code_challenge_method
        : undefined,
  };
}

export async function saveGoogleCalendarConfig(
  config: GoogleCalendarSavedConfig
): Promise<void> {
  await invoke('gcal_save_config', {
    clientId: config.client_id,
    loopbackPort: config.loopback_port,
    conflictStrategy: config.conflict_strategy,
  });
}

export async function buildGoogleAuthSession(
  config: GoogleCalendarSavedConfig
): Promise<GoogleCalendarAuthSession> {
  const fallbackRedirect = buildGoogleRedirectUri(config.loopback_port);
  const raw = await invoke<unknown>('gcal_build_auth_session', {
    scopes: config.scopes,
    clientIdOverride: config.client_id,
    loopbackPortOverride: config.loopback_port,
  });
  const normalized = normalizeAuthSessionResult(raw, fallbackRedirect);
  if (!normalized) {
    throw new Error('Wygenerowany URL autoryzacji Google OAuth2 jest nieprawidłowy lub niebezpieczny.');
  }
  return normalized;
}

export async function upsertGoogleCalendarMapping(
  mapping: GoogleCalendarProjectMapping
): Promise<void> {
  await invoke('gcal_upsert_mapping', {
    projectId: mapping.project_id,
    calendarId: mapping.calendar_id,
    calendarLabel: mapping.calendar_label,
    syncMode: mapping.sync_mode,
    enabled: mapping.enabled,
  });
}

export async function deleteGoogleCalendarMapping(
  projectId: string,
  calendarId: string
): Promise<void> {
  await invoke('gcal_delete_mapping', { projectId, calendarId });
}

const badgeColor = (state: string): { border: string; color: string; bg: string } => {
  switch (state) {
    case 'connected':
    case 'ready_to_connect':
      return {
        border: 'var(--success)',
        color: 'var(--success)',
        bg: 'var(--bg-secondary)',
      };
    case 'error':
      return {
        border: 'var(--error)',
        color: 'var(--error)',
        bg: 'var(--bg-secondary)',
      };
    case 'needs_full_resync':
      return {
        border: 'var(--accent-border)',
        color: 'var(--accent)',
        bg: 'var(--accent-subtle)',
      };
    default:
      return {
        border: 'var(--border)',
        color: 'var(--text-secondary)',
        bg: 'var(--bg-secondary)',
      };
  }
};

export const GoogleCalendarSettings: Component<GoogleCalendarSettingsProps> = (props) => {
  const [clientId, setClientId] = createSignal(props.initialConfig?.client_id ?? '');
  const [loopbackPort, setLoopbackPort] = createSignal(
    props.initialConfig?.loopback_port ?? DEFAULT_GOOGLE_LOOPBACK_PORT
  );
  const [conflictStrategy, setConflictStrategy] = createSignal<ConflictResolutionStrategy>(
    props.initialConfig?.conflict_strategy ?? 'last_write_wins'
  );
  const [includeWriteScope, setIncludeWriteScope] = createSignal(
    Boolean(props.initialConfig?.scopes?.includes(GOOGLE_CALENDAR_EVENTS_SCOPE))
  );

  const [mappings, setMappings] = createSignal<GoogleCalendarProjectMapping[]>(
    props.initialMappings ?? []
  );
  const [newProjectId, setNewProjectId] = createSignal('');
  const [newCalendarId, setNewCalendarId] = createSignal('primary');
  const [newCalendarLabel, setNewCalendarLabel] = createSignal('');
  const [newSyncMode, setNewSyncMode] = createSignal<GoogleCalendarSyncMode>('read_only');

  const [authSession, setAuthSession] = createSignal<GoogleCalendarAuthSession | null>(null);
  const [isSavingConfig, setIsSavingConfig] = createSignal(false);
  const [isGeneratingAuth, setIsGeneratingAuth] = createSignal(false);
  const [isMutatingMapping, setIsMutatingMapping] = createSignal(false);
  const [copiedField, setCopiedField] = createSignal<'redirect' | 'authUrl' | null>(null);
  const [feedback, setFeedback] = createSignal<{ kind: 'success' | 'error'; message: string } | null>(
    null
  );

  const currentConfig = createMemo<GoogleCalendarSavedConfig>(() =>
    buildGCalConfigPayload({
      clientId: clientId(),
      loopbackPort: loopbackPort(),
      conflictStrategy: conflictStrategy(),
      includeWriteScope: includeWriteScope(),
    })
  );

  const validation = createMemo(() => validateGoogleOAuthConfig(currentConfig()));
  const redirectUri = createMemo(() => buildGoogleRedirectUri(loopbackPort()));
  const readiness = createMemo(() =>
    formatGoogleSyncReadiness({
      config: currentConfig(),
      connected: Boolean(props.connected),
      cursor: props.cursor ?? null,
      lastError: props.lastError ?? null,
    })
  );

  const activeStrategyDescription = createMemo(
    () =>
      CONFLICT_STRATEGY_OPTIONS.find((opt) => opt.value === conflictStrategy())?.description ?? ''
  );

  onMount(async () => {
    if (props.initialConfig && props.initialMappings) return;
    try {
      const status = await invoke<{
        configured?: boolean;
        client_id?: string;
        loopback_port?: number;
        conflict_strategy?: string;
        mappings?: GoogleCalendarProjectMapping[];
      } | null>('gcal_get_status', { projectId: null });
      if (!status) return;

      if (!props.initialConfig) {
        if (typeof status.client_id === 'string') setClientId(status.client_id);
        if (typeof status.loopback_port === 'number' && Number.isInteger(status.loopback_port)) {
          setLoopbackPort(status.loopback_port);
        }
        if (
          status.conflict_strategy === 'last_write_wins' ||
          status.conflict_strategy === 'prefer_local' ||
          status.conflict_strategy === 'prefer_google'
        ) {
          setConflictStrategy(status.conflict_strategy);
        }
      }

      if (!props.initialMappings && Array.isArray(status.mappings)) {
        setMappings(status.mappings);
      }
    } catch {
      // Backend command may be unavailable in preview/tests or before registration.
    }
  });

  const copyText = async (value: string, field: 'redirect' | 'authUrl', label: string) => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      setCopiedField(field);
      toastStore.success(`Skopiowano ${label}`);
      setTimeout(() => {
        if (copiedField() === field) setCopiedField(null);
      }, 1800);
    } catch {
      toastStore.info(`Zaznacz i skopiuj ${label} ręcznie.`);
    }
  };

  const handleSaveConfig = async () => {
    const cfg = currentConfig();
    const res = validateGoogleOAuthConfig(cfg);
    if (!res.valid) {
      setFeedback({ kind: 'error', message: res.errors[0] });
      toastStore.error(res.errors[0]);
      return;
    }

    setIsSavingConfig(true);
    setFeedback(null);
    try {
      await saveGoogleCalendarConfig(cfg);
      setFeedback({ kind: 'success', message: 'Zapisano konfigurację Google Calendar.' });
      toastStore.success('Konfiguracja Google Calendar zapisana.');
      props.onConfigSaved?.(cfg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'error', message: `Błąd zapisu konfiguracji: ${msg}` });
      toastStore.error(`Błąd zapisu konfiguracji: ${msg}`);
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleGenerateAuthSession = async () => {
    const cfg = currentConfig();
    const res = validateGoogleOAuthConfig(cfg);
    if (!res.valid) {
      setFeedback({ kind: 'error', message: res.errors[0] });
      toastStore.error(res.errors[0]);
      return;
    }

    setIsGeneratingAuth(true);
    setFeedback(null);
    try {
      const session = await buildGoogleAuthSession(cfg);
      setAuthSession(session);
      setFeedback({
        kind: 'success',
        message: 'Wygenerowano link autoryzacyjny OAuth 2.0 PKCE (S256).',
      });
      toastStore.success('Wygenerowano link OAuth2 PKCE.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'error', message: `Błąd generowania sesji PKCE: ${msg}` });
      toastStore.error(`Błąd generowania sesji PKCE: ${msg}`);
    } finally {
      setIsGeneratingAuth(false);
    }
  };

  const handleAddMapping = async () => {
    const candidate: GoogleCalendarProjectMapping = {
      project_id: newProjectId().trim(),
      calendar_id: newCalendarId().trim(),
      calendar_label: newCalendarLabel().trim() || newCalendarId().trim(),
      sync_mode: newSyncMode(),
      enabled: true,
    };

    const res = validateGCalMapping(candidate);
    if (!res.valid) {
      setFeedback({ kind: 'error', message: res.errors[0] });
      toastStore.error(res.errors[0]);
      return;
    }

    setIsMutatingMapping(true);
    setFeedback(null);
    try {
      await upsertGoogleCalendarMapping(candidate);
      const next = [
        ...mappings().filter(
          (m) => !(m.project_id === candidate.project_id && m.calendar_id === candidate.calendar_id)
        ),
        candidate,
      ];
      setMappings(next);
      setNewCalendarLabel('');
      setFeedback({ kind: 'success', message: `Zapisano mapowanie dla „${candidate.calendar_label}”.` });
      props.onMappingsChanged?.(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'error', message: `Nie udało się zapisać mapowania: ${msg}` });
      toastStore.error(`Błąd mapowania: ${msg}`);
    } finally {
      setIsMutatingMapping(false);
    }
  };

  const handleToggleSyncMode = async (mapping: GoogleCalendarProjectMapping) => {
    const updated = toggleMappingSyncMode(mapping);
    setIsMutatingMapping(true);
    setFeedback(null);
    try {
      await upsertGoogleCalendarMapping(updated);
      const next = mappings().map((m) =>
        m.project_id === updated.project_id && m.calendar_id === updated.calendar_id ? updated : m
      );
      setMappings(next);
      props.onMappingsChanged?.(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'error', message: `Błąd zmiany trybu synchronizacji: ${msg}` });
      toastStore.error(`Błąd zmiany trybu: ${msg}`);
    } finally {
      setIsMutatingMapping(false);
    }
  };

  const handleDeleteMapping = async (mapping: GoogleCalendarProjectMapping) => {
    setIsMutatingMapping(true);
    setFeedback(null);
    try {
      await deleteGoogleCalendarMapping(mapping.project_id, mapping.calendar_id);
      const next = mappings().filter(
        (m) => !(m.project_id === mapping.project_id && m.calendar_id === mapping.calendar_id)
      );
      setMappings(next);
      setFeedback({ kind: 'success', message: `Usunięto mapowanie „${mapping.calendar_label}”.` });
      props.onMappingsChanged?.(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setFeedback({ kind: 'error', message: `Nie udało się usunąć mapowania: ${msg}` });
      toastStore.error(`Błąd usuwania mapowania: ${msg}`);
    } finally {
      setIsMutatingMapping(false);
    }
  };

  const projectLabel = (projectId: string) => {
    const match = props.projects?.find((p) => p.id === projectId);
    return match ? match.name : projectId;
  };

  return (
    <div
      class="settings-group"
      style={{
        'margin-top': '16px',
        'background-color': 'var(--bg-primary)',
        padding: '16px',
        'border-radius': 'var(--radius-md)',
        border: '1px solid var(--border)',
        display: 'flex',
        'flex-direction': 'column',
        gap: '12px',
      }}
    >
      {/* Header + readiness badge */}
      <div
        style={{
          display: 'flex',
          'align-items': 'center',
          'justify-content': 'space-between',
          gap: '10px',
          'flex-wrap': 'wrap',
        }}
      >
        <div style={{ display: 'flex', 'align-items': 'center', gap: '8px' }}>
          <Calendar size={16} style={{ color: 'var(--accent)', 'flex-shrink': 0 }} />
          <div>
            <div class="settings-row-label" style={{ 'font-size': '14px' }}>
              Google Calendar (OAuth 2.0 PKCE S256)
            </div>
            <div class="settings-row-hint">
              Bezpieczna konfiguracja Desktop OAuth — zero zapisanych sekretów klienta w aplikacji
            </div>
          </div>
        </div>

        <span
          data-testid="gcal-readiness-badge"
          style={{
            display: 'inline-flex',
            'align-items': 'center',
            gap: '5px',
            'font-size': '11px',
            'font-family': 'var(--font-mono)',
            padding: '3px 9px',
            'border-radius': 'var(--radius-sm)',
            border: `1px solid ${badgeColor(readiness().state).border}`,
            color: badgeColor(readiness().state).color,
            'background-color': badgeColor(readiness().state).bg,
          }}
        >
          <Show
            when={readiness().state === 'connected' || readiness().state === 'ready_to_connect'}
            fallback={<AlertCircle size={12} />}
          >
            <CheckCircle2 size={12} />
          </Show>
          {readiness().label}
        </span>
      </div>

      {/* Client ID */}
      <div class="settings-row" style={{ padding: '10px 0' }}>
        <div class="settings-row-info">
          <span class="settings-row-label">OAuth Client ID (Desktop App)</span>
          <span class="settings-row-hint">
            Wprowadź wyłącznie publiczny identyfikator klienta z Google Cloud Console
          </span>
        </div>
        <input
          type="text"
          class="form-control"
          aria-label="Google OAuth Client ID"
          placeholder="...apps.googleusercontent.com"
          value={clientId()}
          onInput={(e) => {
            setClientId(e.currentTarget.value);
            setFeedback(null);
          }}
          style={{
            width: '280px',
            'font-family': 'var(--font-mono)',
            'font-size': '12px',
          }}
        />
      </div>

      {/* Loopback port + copyable Redirect URI */}
      <div class="settings-row" style={{ padding: '10px 0' }}>
        <div class="settings-row-info">
          <span class="settings-row-label">Port Loopback i Redirect URI</span>
          <span
            class="settings-row-hint"
            style={{
              display: 'inline-flex',
              'align-items': 'center',
              gap: '6px',
              'flex-wrap': 'wrap',
              'margin-top': '2px',
            }}
          >
            <code
              style={{
                'font-family': 'var(--font-mono)',
                'font-size': '11px',
                padding: '2px 6px',
                'border-radius': 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
                'background-color': 'var(--bg-secondary)',
                color: 'var(--text-primary)',
              }}
            >
              {redirectUri()}
            </code>
            <button
              type="button"
              onClick={() => copyText(redirectUri(), 'redirect', 'Redirect URI')}
              aria-label="Kopiuj Redirect URI"
              style={{
                display: 'inline-flex',
                'align-items': 'center',
                gap: '4px',
                padding: '2px 7px',
                'font-size': '11px',
                'border-radius': 'var(--radius-sm)',
                border: '1px solid var(--border)',
                'background-color': 'var(--bg-tertiary)',
                color: 'var(--text-primary)',
                cursor: 'pointer',
              }}
            >
              <Show when={copiedField() === 'redirect'} fallback={<Copy size={11} />}>
                <Check size={11} style={{ color: 'var(--success)' }} />
              </Show>
              {copiedField() === 'redirect' ? 'Skopiowano' : 'Kopiuj'}
            </button>
          </span>
        </div>
        <input
          type="number"
          class="form-control"
          aria-label="Port loopback OAuth"
          min={1}
          max={65535}
          value={loopbackPort()}
          onInput={(e) => {
            const parsed = parseInt(e.currentTarget.value, 10);
            if (!Number.isNaN(parsed)) {
              setLoopbackPort(parsed);
              setFeedback(null);
            }
          }}
          style={{
            width: '110px',
            'font-family': 'var(--font-mono)',
            'font-size': '12px',
          }}
        />
      </div>

      {/* Conflict strategy */}
      <div class="settings-row" style={{ padding: '10px 0' }}>
        <div class="settings-row-info">
          <span class="settings-row-label">Strategia konfliktów</span>
          <span class="settings-row-hint">{activeStrategyDescription()}</span>
        </div>
        <select
          class="form-control"
          aria-label="Strategia rozwiązywania konfliktów Google Calendar"
          value={conflictStrategy()}
          onChange={(e) => {
            setConflictStrategy(e.currentTarget.value as ConflictResolutionStrategy);
            setFeedback(null);
          }}
          style={{ width: '240px' }}
        >
          <For each={CONFLICT_STRATEGY_OPTIONS}>
            {(opt) => <option value={opt.value}>{opt.label}</option>}
          </For>
        </select>
      </div>

      {/* Optional write scope toggle */}
      <div class="settings-row" style={{ padding: '10px 0' }}>
        <div class="settings-row-info">
          <span class="settings-row-label">Zakres zapisu (calendar.events)</span>
          <span class="settings-row-hint">
            Wymagany tylko dla mapowań w trybie dwukierunkowym (read_write)
          </span>
        </div>
        <label class="switch">
          <input
            type="checkbox"
            checked={includeWriteScope()}
            onChange={(e) => setIncludeWriteScope(e.currentTarget.checked)}
          />
          <span class="slider"></span>
        </label>
      </div>

      {/* Config actions */}
      <div style={{ display: 'flex', 'align-items': 'center', gap: '8px', 'flex-wrap': 'wrap' }}>
        <button
          type="button"
          class="btn btn-primary"
          disabled={!validation().valid || isSavingConfig()}
          onClick={handleSaveConfig}
          style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px', 'font-size': '12px' }}
        >
          <Save size={13} />
          {isSavingConfig() ? 'Zapisywanie...' : 'Zapisz konfigurację'}
        </button>

        <button
          type="button"
          class="btn btn-secondary"
          disabled={!validation().valid || isGeneratingAuth()}
          onClick={handleGenerateAuthSession}
          style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px', 'font-size': '12px' }}
        >
          <KeyRound size={13} />
          {isGeneratingAuth() ? 'Generowanie...' : 'Wygeneruj link OAuth2 PKCE'}
        </button>

        <span
          style={{
            'font-size': '11.5px',
            color: validation().valid ? 'var(--success)' : 'var(--text-muted)',
          }}
        >
          {readiness().detail}
        </span>
      </div>

      {/* Generated OAuth2 PKCE URL */}
      <Show when={authSession()}>
        {(session) => (
          <div
            style={{
              padding: '10px',
              'border-radius': 'var(--radius-sm)',
              border: '1px solid var(--accent-border)',
              'background-color': 'var(--bg-secondary)',
              display: 'flex',
              'flex-direction': 'column',
              gap: '6px',
            }}
          >
            <div
              style={{
                display: 'flex',
                'align-items': 'center',
                'justify-content': 'space-between',
                gap: '8px',
                'font-size': '11.5px',
                color: 'var(--accent)',
                'font-weight': 600,
              }}
            >
              <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '5px' }}>
                <ShieldCheck size={13} />
                Link autoryzacyjny PKCE (S256)
              </span>
              <button
                type="button"
                onClick={() => copyText(session().auth_url, 'authUrl', 'link OAuth2 PKCE')}
                style={{
                  display: 'inline-flex',
                  'align-items': 'center',
                  gap: '4px',
                  padding: '3px 8px',
                  'font-size': '11px',
                  'border-radius': 'var(--radius-sm)',
                  border: '1px solid var(--accent-border)',
                  'background-color': 'var(--accent-subtle)',
                  color: 'var(--accent)',
                  cursor: 'pointer',
                }}
              >
                <Show when={copiedField() === 'authUrl'} fallback={<Copy size={11} />}>
                  <Check size={11} />
                </Show>
                {copiedField() === 'authUrl' ? 'Skopiowano' : 'Kopiuj link'}
              </button>
            </div>
            <input
              type="text"
              readOnly
              aria-label="Wygenerowany URL autoryzacji Google OAuth2 PKCE"
              value={session().auth_url}
              style={{
                width: '100%',
                'box-sizing': 'border-box',
                padding: '6px 8px',
                'font-family': 'var(--font-mono)',
                'font-size': '11px',
                'border-radius': 'var(--radius-sm)',
                border: '1px solid var(--border)',
                'background-color': 'var(--bg-primary)',
                color: 'var(--text-primary)',
              }}
            />
          </div>
        )}
      </Show>

      {/* Feedback message */}
      <Show when={feedback()}>
        {(fb) => (
          <div
            role={fb().kind === 'error' ? 'alert' : 'status'}
            style={{
              'font-size': '12px',
              color: fb().kind === 'success' ? 'var(--success)' : 'var(--error)',
            }}
          >
            {fb().message}
          </div>
        )}
      </Show>

      {/* Project <-> Calendar mappings */}
      <div
        style={{
          'border-top': '1px solid var(--border-subtle)',
          'padding-top': '12px',
          display: 'flex',
          'flex-direction': 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', 'align-items': 'center', gap: '6px' }}>
          <Link2 size={14} style={{ color: 'var(--accent)' }} />
          <span class="settings-row-label" style={{ 'font-size': '13px' }}>
            Mapowanie Projekt ↔ Kalendarz Google
          </span>
        </div>

        <Show
          when={mappings().length > 0}
          fallback={
            <div style={{ 'font-size': '12px', color: 'var(--text-muted)' }}>
              Brak zdefiniowanych mapowań. Dodaj pierwsze powiązanie poniżej.
            </div>
          }
        >
          <table class="shortcuts-table" style={{ 'font-size': '12px' }}>
            <thead>
              <tr>
                <th>Projekt</th>
                <th>Kalendarz (ID)</th>
                <th>Etykieta</th>
                <th>Tryb</th>
                <th style={{ 'text-align': 'right' }}>Akcja</th>
              </tr>
            </thead>
            <tbody>
              <For each={mappings()}>
                {(mapping) => (
                  <tr>
                    <td>{projectLabel(mapping.project_id)}</td>
                    <td style={{ 'font-family': 'var(--font-mono)', 'font-size': '11px' }}>
                      {mapping.calendar_id}
                    </td>
                    <td>{mapping.calendar_label}</td>
                    <td>
                      <button
                        type="button"
                        disabled={isMutatingMapping()}
                        onClick={() => handleToggleSyncMode(mapping)}
                        title="Przełącz tryb read_only / read_write"
                        style={{
                          padding: '2px 8px',
                          'font-size': '11px',
                          'font-family': 'var(--font-mono)',
                          'border-radius': 'var(--radius-sm)',
                          border:
                            mapping.sync_mode === 'read_write'
                              ? '1px solid var(--accent-border)'
                              : '1px solid var(--border)',
                          'background-color':
                            mapping.sync_mode === 'read_write'
                              ? 'var(--accent-subtle)'
                              : 'var(--bg-secondary)',
                          color:
                            mapping.sync_mode === 'read_write'
                              ? 'var(--accent)'
                              : 'var(--text-secondary)',
                          cursor: 'pointer',
                        }}
                      >
                        {mapping.sync_mode}
                      </button>
                    </td>
                    <td style={{ 'text-align': 'right' }}>
                      <button
                        type="button"
                        disabled={isMutatingMapping()}
                        onClick={() => handleDeleteMapping(mapping)}
                        aria-label={`Usuń mapowanie ${mapping.calendar_label}`}
                        style={{
                          display: 'inline-flex',
                          'align-items': 'center',
                          padding: '4px 7px',
                          'border-radius': 'var(--radius-sm)',
                          border: '1px solid var(--border)',
                          'background-color': 'var(--bg-tertiary)',
                          color: 'var(--error)',
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Show>

        {/* Add mapping row */}
        <div
          style={{
            display: 'grid',
            'grid-template-columns': '1.1fr 1fr 1.1fr auto auto',
            gap: '8px',
            'align-items': 'center',
          }}
        >
          <Show
            when={props.projects && props.projects.length > 0}
            fallback={
              <input
                type="text"
                class="form-control"
                aria-label="ID projektu"
                placeholder="project_id"
                value={newProjectId()}
                onInput={(e) => setNewProjectId(e.currentTarget.value)}
                style={{ 'font-size': '12px', 'font-family': 'var(--font-mono)' }}
              />
            }
          >
            <select
              class="form-control"
              aria-label="Wybierz projekt"
              value={newProjectId()}
              onChange={(e) => setNewProjectId(e.currentTarget.value)}
              style={{ 'font-size': '12px' }}
            >
              <option value="">Wybierz projekt...</option>
              <For each={props.projects}>
                {(p) => <option value={p.id}>{p.name}</option>}
              </For>
            </select>
          </Show>

          <input
            type="text"
            class="form-control"
            aria-label="ID kalendarza Google"
            placeholder="primary"
            value={newCalendarId()}
            onInput={(e) => setNewCalendarId(e.currentTarget.value)}
            style={{ 'font-size': '12px', 'font-family': 'var(--font-mono)' }}
          />

          <input
            type="text"
            class="form-control"
            aria-label="Etykieta kalendarza"
            placeholder="Etykieta (np. Praca)"
            value={newCalendarLabel()}
            onInput={(e) => setNewCalendarLabel(e.currentTarget.value)}
            style={{ 'font-size': '12px' }}
          />

          <select
            class="form-control"
            aria-label="Tryb synchronizacji nowego mapowania"
            value={newSyncMode()}
            onChange={(e) => setNewSyncMode(e.currentTarget.value as GoogleCalendarSyncMode)}
            style={{ 'font-size': '12px' }}
          >
            <option value="read_only">read_only</option>
            <option value="read_write">read_write</option>
          </select>

          <button
            type="button"
            class="btn btn-secondary"
            disabled={isMutatingMapping()}
            onClick={handleAddMapping}
            style={{
              display: 'inline-flex',
              'align-items': 'center',
              gap: '5px',
              'font-size': '12px',
              'white-space': 'nowrap',
            }}
          >
            <Plus size={13} />
            Dodaj
          </button>
        </div>
      </div>
    </div>
  );
};
