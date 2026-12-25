/**
 * Google Calendar OAuth 2.0 (PKCE S256) configuration & sync readiness helpers.
 * Mirrors `apps/noven-app/src-tauri/src/services/google_calendar.rs`.
 * Strictly contains NO hardcoded OAuth secrets or tokens.
 */

export const GOOGLE_OAUTH_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const DEFAULT_GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
export const GOOGLE_CALENDAR_EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
export const DEFAULT_GOOGLE_LOOPBACK_PORT = 48921;

export type ConflictResolutionStrategy = 'last_write_wins' | 'prefer_local' | 'prefer_google';

export interface GoogleOAuthConfig {
  client_id: string;
  loopback_port: number;
  scopes: string[];
}

export interface GoogleSyncCursor {
  calendar_id: string;
  sync_token: string | null;
  last_synced_at: string | null;
}

export interface GoogleConfigValidationResult {
  valid: boolean;
  errors: string[];
}

export type GoogleSyncReadinessState =
  | 'not_configured'
  | 'ready_to_connect'
  | 'connected'
  | 'needs_full_resync'
  | 'error';

export interface GoogleSyncReadinessStatus {
  state: GoogleSyncReadinessState;
  label: string;
  detail: string;
  ready: boolean;
}

export interface ConflictStrategyOption {
  value: ConflictResolutionStrategy;
  label: string;
  description: string;
}

export const CONFLICT_STRATEGY_OPTIONS: ConflictStrategyOption[] = [
  {
    value: 'last_write_wins',
    label: 'Ostatnia zmiana wygrywa (LWW)',
    description: 'Porównuje znaczniki czasu RFC 3339; remis zachowuje wersję lokalną.',
  },
  {
    value: 'prefer_local',
    label: 'Preferuj lokalne (Noven)',
    description: 'Zmiany w Noven zawsze mają pierwszeństwo nad Google Calendar.',
  },
  {
    value: 'prefer_google',
    label: 'Preferuj Google Calendar',
    description: 'Zmiany z Google Calendar zawsze nadpisują wersję lokalną.',
  },
];

export function getConflictStrategyLabel(strategy: ConflictResolutionStrategy): string {
  switch (strategy) {
    case 'last_write_wins':
      return 'Ostatnia zmiana wygrywa (LWW)';
    case 'prefer_local':
      return 'Preferuj lokalne (Noven)';
    case 'prefer_google':
      return 'Preferuj Google Calendar';
  }
}

export function buildGoogleRedirectUri(loopbackPort: number): string {
  return `http://127.0.0.1:${loopbackPort}/callback`;
}

export function validateGoogleOAuthConfig(
  config: Partial<GoogleOAuthConfig>
): GoogleConfigValidationResult {
  const errors: string[] = [];
  const clientId = (config.client_id ?? '').trim();

  if (!clientId) {
    errors.push('client_id nie może być puste.');
  } else if (/\s/.test(clientId)) {
    errors.push('client_id nie może zawierać spacji.');
  } else if (clientId.startsWith('GOCSPX-')) {
    errors.push('Wprowadzono sekret klienta (GOCSPX-*) zamiast OAuth Client ID.');
  }

  const port = config.loopback_port;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
    errors.push('loopback_port musi być liczbą całkowitą z zakresu 1–65535.');
  }

  const scopes = config.scopes;
  if (!Array.isArray(scopes) || scopes.length === 0) {
    errors.push('Wymagany jest co najmniej jeden zakres (scope) OAuth.');
  } else {
    const hasInvalidScope = scopes.some((s) => typeof s !== 'string' || !s.trim() || /\s/.test(s.trim()));
    if (hasInvalidScope) {
      errors.push('Każdy zakres OAuth musi być niepustym tekstem bez spacji.');
    }
  }

  return { valid: errors.length === 0, errors };
}

export interface GoogleSyncReadinessInput {
  config: Partial<GoogleOAuthConfig>;
  connected: boolean;
  cursor?: GoogleSyncCursor | null;
  lastError?: string | null;
}

export function formatGoogleSyncReadiness(
  input: GoogleSyncReadinessInput
): GoogleSyncReadinessStatus {
  const errorText = input.lastError?.trim();
  if (errorText) {
    return {
      state: 'error',
      label: 'Błąd synchronizacji',
      detail: errorText,
      ready: false,
    };
  }

  const validation = validateGoogleOAuthConfig(input.config);
  if (!validation.valid) {
    return {
      state: 'not_configured',
      label: 'Nieskonfigurowano',
      detail: validation.errors[0],
      ready: false,
    };
  }

  if (!input.connected) {
    return {
      state: 'ready_to_connect',
      label: 'Gotowe do połączenia',
      detail: `PKCE S256 -> ${buildGoogleRedirectUri(input.config.loopback_port!)}`,
      ready: false,
    };
  }

  const cursor = input.cursor;
  if (cursor && cursor.last_synced_at && !cursor.sync_token?.trim()) {
    return {
      state: 'needs_full_resync',
      label: 'Wymagana pełna synchronizacja',
      detail: `Kalendarz "${cursor.calendar_id}" nie ma aktywnego tokenu przyrostowego.`,
      ready: true,
    };
  }

  if (cursor && cursor.sync_token?.trim()) {
    const syncedSuffix = cursor.last_synced_at ? ` (ostatnio: ${cursor.last_synced_at})` : '';
    return {
      state: 'connected',
      label: 'Połączono (sync przyrostowy)',
      detail: `Kalendarz "${cursor.calendar_id}"${syncedSuffix}`,
      ready: true,
    };
  }

  return {
    state: 'connected',
    label: 'Połączono',
    detail: 'Oczekuje na pierwszą synchronizację.',
    ready: true,
  };
}
