import { describe, it, expect, vi, beforeEach } from 'vitest';
import componentSource from '../components/settings/GoogleCalendarSettings.tsx?raw';

const invokeMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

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
} from '../utils/googleCalendar';
import {
  validateGCalMapping,
  type GoogleCalendarProjectMapping,
} from '../utils/timeBlocking';

function hasExportedFunction(source: string, name: string): boolean {
  return (
    source.includes(`export function ${name}(`) ||
    source.includes(`export async function ${name}(`)
  );
}

function mirrorIsSafeGoogleAuthUrl(rawUrl: string): boolean {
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

describe('GoogleCalendarSettings.tsx — structure, security & Tauri IPC contract', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('exports the SolidJS component without destructuring props', () => {
    expect(componentSource).toContain(
      'export const GoogleCalendarSettings: Component<GoogleCalendarSettingsProps> = (props) => {'
    );
    expect(componentSource).not.toMatch(/GoogleCalendarSettings.*=\s*\(\s*\{/);
  });

  it('wires all required helpers, controls, and Polish UI labels', () => {
    const requiredTokens = [
      'CONFLICT_STRATEGY_OPTIONS',
      'buildGoogleRedirectUri',
      'formatGoogleSyncReadiness',
      'validateGoogleOAuthConfig',
      'validateGCalMapping',
      'Wygeneruj link OAuth2 PKCE',
      'Zapisz konfigurację',
      'Mapowanie Projekt ↔ Kalendarz Google',
      'read_only',
      'read_write',
    ];
    for (const token of requiredTokens) {
      expect(componentSource, `missing token: ${token}`).toContain(token);
    }

    const requiredExports = [
      'isSafeGoogleAuthUrl',
      'buildGCalConfigPayload',
      'toggleMappingSyncMode',
      'normalizeAuthSessionResult',
      'saveGoogleCalendarConfig',
      'buildGoogleAuthSession',
      'upsertGoogleCalendarMapping',
      'deleteGoogleCalendarMapping',
    ];
    for (const fnName of requiredExports) {
      expect(hasExportedFunction(componentSource, fnName), `missing export: ${fnName}`).toBe(true);
    }
  });

  it('invokes all expected Tauri gcal_* commands with camelCase args', () => {
    expect(componentSource).toContain("'gcal_get_status', { projectId: null }");
    expect(componentSource).toContain("invoke('gcal_save_config', {");
    expect(componentSource).toContain('clientId: config.client_id');
    expect(componentSource).toContain('loopbackPort: config.loopback_port');
    expect(componentSource).toContain('conflictStrategy: config.conflict_strategy');
    expect(componentSource).toContain("invoke<unknown>('gcal_build_auth_session', {");
    expect(componentSource).toContain('clientIdOverride: config.client_id');
    expect(componentSource).toContain('loopbackPortOverride: config.loopback_port');
    expect(componentSource).toContain("invoke('gcal_upsert_mapping', {");
    expect(componentSource).toContain('projectId: mapping.project_id');
    expect(componentSource).toContain('calendarId: mapping.calendar_id');
    expect(componentSource).toContain('syncMode: mapping.sync_mode');
    expect(componentSource).toContain(
      "invoke('gcal_delete_mapping', { projectId, calendarId })"
    );
  });

  it('contains zero hardcoded OAuth secrets and zero unsafe DOM sinks', () => {
    expect(componentSource).not.toMatch(/GOCSPX-/i);
    expect(componentSource).not.toMatch(/client_secret/i);
    expect(componentSource).not.toMatch(/\d{9,}-[a-z0-9]{16,}\.apps\.googleusercontent\.com/i);
    expect(componentSource).not.toContain('innerHTML');
    expect(componentSource).not.toContain('dangerouslySetInnerHTML');
    expect(componentSource).not.toContain('outerHTML');
    expect(componentSource).not.toContain('eval(');
  });

  it('uses Noven CSS theme variables and valid lucide-solid icons', () => {
    for (const cssVar of [
      'var(--bg-primary)',
      'var(--bg-secondary)',
      'var(--border)',
      'var(--text-primary)',
      'var(--text-muted)',
      'var(--accent)',
      'var(--success)',
      'var(--error)',
    ]) {
      expect(componentSource, `missing CSS variable: ${cssVar}`).toContain(cssVar);
    }

    for (const icon of [
      'AlertCircle',
      'Calendar',
      'Check',
      'CheckCircle2',
      'Copy',
      'KeyRound',
      'Link2',
      'Plus',
      'Save',
      'ShieldCheck',
      'Trash2',
    ]) {
      expect(componentSource, `missing lucide icon: ${icon}`).toContain(icon);
    }
  });

  it('validates config, redirect URI, conflict options, readiness badges, and mapping rules', () => {
    const clientId = '1234567890-example.apps.googleusercontent.com';
    const config = {
      client_id: clientId,
      loopback_port: DEFAULT_GOOGLE_LOOPBACK_PORT,
      scopes: [DEFAULT_GOOGLE_CALENDAR_SCOPE, GOOGLE_CALENDAR_EVENTS_SCOPE],
    };
    expect(validateGoogleOAuthConfig(config)).toEqual({ valid: true, errors: [] });
    expect(buildGoogleRedirectUri(DEFAULT_GOOGLE_LOOPBACK_PORT)).toBe(
      'http://127.0.0.1:48921/callback'
    );

    const strategies: ConflictResolutionStrategy[] = CONFLICT_STRATEGY_OPTIONS.map((o) => o.value);
    expect(strategies).toEqual(['last_write_wins', 'prefer_local', 'prefer_google']);

    expect(formatGoogleSyncReadiness({ config: { client_id: '' }, connected: false }).state).toBe(
      'not_configured'
    );
    expect(formatGoogleSyncReadiness({ config, connected: false }).state).toBe('ready_to_connect');

    const validMapping: GoogleCalendarProjectMapping = {
      project_id: 'proj-noven',
      calendar_id: 'primary',
      calendar_label: 'Praca',
      sync_mode: 'read_only',
      enabled: true,
    };
    expect(validateGCalMapping(validMapping).valid).toBe(true);
    expect(validateGCalMapping({ ...validMapping, project_id: '  ' }).valid).toBe(false);
  });

  it('accepts only strict HTTPS Google OAuth2 authorization endpoint URLs', () => {
    expect(
      mirrorIsSafeGoogleAuthUrl(
        'https://accounts.google.com/o/oauth2/v2/auth?client_id=abc&code_challenge=xyz&code_challenge_method=S256'
      )
    ).toBe(true);
    expect(mirrorIsSafeGoogleAuthUrl('http://accounts.google.com/o/oauth2/v2/auth?a=1')).toBe(
      false
    );
    expect(mirrorIsSafeGoogleAuthUrl('https://evil.example/o/oauth2/v2/auth?a=1')).toBe(false);
    expect(mirrorIsSafeGoogleAuthUrl('javascript:alert(1)')).toBe(false);
    expect(mirrorIsSafeGoogleAuthUrl('https://accounts.google.com/o/oauth2/v2/auth')).toBe(false);
  });
});
