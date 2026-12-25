import { describe, it, expect } from 'vitest';
import {
  CONFLICT_STRATEGY_OPTIONS,
  DEFAULT_GOOGLE_CALENDAR_SCOPE,
  DEFAULT_GOOGLE_LOOPBACK_PORT,
  buildGoogleRedirectUri,
  formatGoogleSyncReadiness,
  getConflictStrategyLabel,
  validateGoogleOAuthConfig,
  type GoogleOAuthConfig,
} from '../utils/googleCalendar';

function validConfig(): GoogleOAuthConfig {
  return {
    client_id: '1234567890-example.apps.googleusercontent.com',
    loopback_port: DEFAULT_GOOGLE_LOOPBACK_PORT,
    scopes: [DEFAULT_GOOGLE_CALENDAR_SCOPE],
  };
}

describe('Google Calendar OAuth2 & Sync Helpers', () => {
  it('validates a proper runtime OAuth config and builds loopback redirect URI', () => {
    const cfg = validConfig();
    expect(validateGoogleOAuthConfig(cfg)).toEqual({ valid: true, errors: [] });
    expect(buildGoogleRedirectUri(cfg.loopback_port)).toBe('http://127.0.0.1:48921/callback');
  });

  it('rejects empty, whitespace, and secret-shaped client_id values', () => {
    expect(validateGoogleOAuthConfig({ ...validConfig(), client_id: '   ' }).valid).toBe(false);
    expect(validateGoogleOAuthConfig({ ...validConfig(), client_id: 'bad id' }).valid).toBe(false);

    const secretCheck = validateGoogleOAuthConfig({
      ...validConfig(),
      client_id: 'GOCSPX-fake-client-secret',
    });
    expect(secretCheck.valid).toBe(false);
    expect(secretCheck.errors[0]).toContain('GOCSPX-');
  });

  it('rejects invalid loopback ports and scopes', () => {
    expect(validateGoogleOAuthConfig({ ...validConfig(), loopback_port: 0 }).valid).toBe(false);
    expect(validateGoogleOAuthConfig({ ...validConfig(), loopback_port: 70000 }).valid).toBe(false);
    expect(validateGoogleOAuthConfig({ ...validConfig(), loopback_port: 4892.5 }).valid).toBe(false);
    expect(validateGoogleOAuthConfig({ ...validConfig(), scopes: [] }).valid).toBe(false);
    expect(
      validateGoogleOAuthConfig({ ...validConfig(), scopes: ['https://example.com/a b'] }).valid
    ).toBe(false);
  });

  it('provides Polish labels for all conflict resolution strategies', () => {
    expect(CONFLICT_STRATEGY_OPTIONS.map((o) => o.value)).toEqual([
      'last_write_wins',
      'prefer_local',
      'prefer_google',
    ]);
    expect(getConflictStrategyLabel('last_write_wins')).toBe('Ostatnia zmiana wygrywa (LWW)');
    expect(getConflictStrategyLabel('prefer_local')).toBe('Preferuj lokalne (Noven)');
    expect(getConflictStrategyLabel('prefer_google')).toBe('Preferuj Google Calendar');
  });

  it('formats all sync readiness states accurately', () => {
    expect(
      formatGoogleSyncReadiness({ config: { client_id: '' }, connected: false }).state
    ).toBe('not_configured');

    const readyToConnect = formatGoogleSyncReadiness({ config: validConfig(), connected: false });
    expect(readyToConnect.state).toBe('ready_to_connect');
    expect(readyToConnect.detail).toContain('http://127.0.0.1:48921/callback');

    const incremental = formatGoogleSyncReadiness({
      config: validConfig(),
      connected: true,
      cursor: {
        calendar_id: 'primary',
        sync_token: 'sync_tok_1',
        last_synced_at: '2026-12-25T20:00:00Z',
      },
    });
    expect(incremental.state).toBe('connected');
    expect(incremental.ready).toBe(true);
    expect(incremental.label).toContain('przyrostowy');

    const resync = formatGoogleSyncReadiness({
      config: validConfig(),
      connected: true,
      cursor: {
        calendar_id: 'primary',
        sync_token: null,
        last_synced_at: '2026-12-25T20:00:00Z',
      },
    });
    expect(resync.state).toBe('needs_full_resync');

    const err = formatGoogleSyncReadiness({
      config: validConfig(),
      connected: true,
      lastError: 'HTTP 401 unauthorized',
    });
    expect(err.state).toBe('error');
    expect(err.ready).toBe(false);
  });

  it('cross-checks RFC 7636 Appendix B PKCE S256 vector via Web Crypto', async () => {
    const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(verifier)
    );
    const bytes = new Uint8Array(digest);
    const challenge = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
});
