import { describe, it, expect } from 'vitest';
import type { MarketplaceItem } from '../components/MarketplacePanel';

type MarketplaceSyncSource = 'remote' | 'cache_304' | 'offline_cache';

interface MarketplaceSyncResult {
  source: MarketplaceSyncSource;
  not_modified: boolean;
  items: MarketplaceItem[];
  etag?: string | null;
  warning?: string | null;
}

const DEFAULT_MARKETPLACE_URL = 'http://127.0.0.1:48910/v1/packages';
const FORBIDDEN_CODE_EXTENSIONS = [
  'js', 'mjs', 'cjs', 'ts', 'mts', 'cts', 'jsx', 'tsx',
  'exe', 'dll', 'so', 'dylib', 'wasm', 'node', 'sh', 'bat', 'cmd', 'ps1', 'py',
];

function resolveMarketplaceBaseUrl(envValue?: string | null): string {
  const trimmed = envValue?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_MARKETPLACE_URL;
}

function formatSyncBadge(result: MarketplaceSyncResult): {
  label: string;
  tone: 'ok' | 'muted' | 'warn';
  detail: string;
} {
  if (result.source === 'remote') {
    return {
      label: 'Synced',
      tone: 'ok',
      detail: `${result.items.length} packages${result.etag ? ` (${result.etag})` : ''}`,
    };
  }
  if (result.source === 'cache_304') {
    return {
      label: 'Up to date (304)',
      tone: 'muted',
      detail: `Reused cache (${result.items.length} packages)`,
    };
  }
  return {
    label: 'Offline Cache',
    tone: 'warn',
    detail: result.warning ?? `Showing ${result.items.length} cached packages`,
  };
}

function validateSafePackageId(packageId: string): { ok: true; id: string } | { ok: false; error: string } {
  const trimmed = packageId.trim();
  if (!trimmed) return { ok: false, error: 'Invalid package_id: must not be empty' };
  if (trimmed.length > 128) return { ok: false, error: 'Invalid package_id: exceeds 128 chars' };
  if (/[\0\x01-\x1f\x7f]/.test(trimmed)) {
    return { ok: false, error: 'Invalid package_id: contains control/NUL characters' };
  }
  if (trimmed.includes('..') || /[\\/:]/.test(trimmed) || trimmed.startsWith('.')) {
    return { ok: false, error: 'Invalid package_id: path traversal or separator forbidden' };
  }
  if (!/^[A-Za-z0-9._-]+$/.test(trimmed)) {
    return { ok: false, error: 'Invalid package_id: unsupported characters' };
  }
  return { ok: true, id: trimmed };
}

function detectUnsafeCss(value: unknown): string | null {
  if (typeof value === 'string') {
    const lower = value.toLowerCase();
    if (/(?:^|[^a-z0-9_-])url\s*\(/.test(lower)) return 'url(';
    if (/(?:^|[^a-z0-9_-])expression\s*\(/.test(lower)) return 'expression(';
    for (const pat of ['@import', '<script', 'javascript:', 'vbscript:', 'behavior:', '-moz-binding']) {
      if (lower.includes(pat)) return pat;
    }
    return null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = detectUnsafeCss(item);
      if (hit) return hit;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const keyHit = detectUnsafeCss(k);
      if (keyHit) return keyHit;
      const valHit = detectUnsafeCss(v);
      if (valHit) return valHit;
    }
  }
  return null;
}

function validateExtensionMetadata(payload: Record<string, unknown>): string | null {
  for (const key of ['main', 'browser', 'module']) {
    const val = payload[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return `Rejected '${key}' entrypoint`;
    }
  }
  if (Array.isArray(payload.activationEvents) && payload.activationEvents.some((e) => typeof e === 'string' && e.trim().length > 0)) {
    return 'Rejected activationEvents hook';
  }
  for (const listKey of ['files', 'entry_paths', 'entries']) {
    const list = payload[listKey];
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const rawPath = typeof entry === 'string' ? entry : (entry as { path?: string })?.path ?? '';
      if (rawPath.includes('..') || rawPath.startsWith('/') || /^[A-Za-z]:/.test(rawPath)) {
        return `Rejected unsafe path '${rawPath}'`;
      }
      const ext = rawPath.toLowerCase().split('.').pop() ?? '';
      if (rawPath.includes('.') && FORBIDDEN_CODE_EXTENSIONS.includes(ext)) {
        return `Rejected executable/script '.${ext}'`;
      }
    }
  }
  return null;
}

const SAMPLE_ITEMS: MarketplaceItem[] = [
  {
    id: 'noven.pack.godot-csharp',
    name: 'Godot & C# Pack',
    publisher: 'Noven Team',
    version: '1.0.0',
    description: 'GDScript and C# toolchain support',
    category: 'language_pack',
    trust_level: 'verified',
    downloads: 1420,
  },
  {
    id: 'community.theme.obsidian-amber',
    name: 'Obsidian Amber',
    publisher: 'community',
    version: '0.4.0',
    description: 'Warm dark theme for NovumText',
    category: 'theme',
    trust_level: 'community',
    downloads: 310,
  },
];

describe('Issue #58: Marketplace remote sync formatting & package validation', () => {
  it('resolves marketplace URL from NOVEN_MARKETPLACE_URL or falls back to localhost default', () => {
    expect(resolveMarketplaceBaseUrl(undefined)).toBe(DEFAULT_MARKETPLACE_URL);
    expect(resolveMarketplaceBaseUrl('   ')).toBe(DEFAULT_MARKETPLACE_URL);
    expect(resolveMarketplaceBaseUrl('  https://market.noven.app/v1/packages  ')).toBe(
      'https://market.noven.app/v1/packages'
    );
  });

  it('formats remote, 304 cache reuse, and offline fallback sync badges accurately', () => {
    const remoteBadge = formatSyncBadge({
      source: 'remote',
      not_modified: false,
      items: SAMPLE_ITEMS,
      etag: '"cat-v2"',
    });
    expect(remoteBadge).toEqual({
      label: 'Synced',
      tone: 'ok',
      detail: '2 packages ("cat-v2")',
    });

    const cache304Badge = formatSyncBadge({
      source: 'cache_304',
      not_modified: true,
      items: SAMPLE_ITEMS,
      etag: '"cat-v2"',
    });
    expect(cache304Badge).toEqual({
      label: 'Up to date (304)',
      tone: 'muted',
      detail: 'Reused cache (2 packages)',
    });

    const offlineBadge = formatSyncBadge({
      source: 'offline_cache',
      not_modified: false,
      items: SAMPLE_ITEMS,
      etag: '"cat-v1"',
      warning: 'Marketplace unreachable (connection refused)',
    });
    expect(offlineBadge).toEqual({
      label: 'Offline Cache',
      tone: 'warn',
      detail: 'Marketplace unreachable (connection refused)',
    });
  });

  it('accepts safe package IDs and rejects traversal, separators, control chars, and invalid lengths', () => {
    expect(validateSafePackageId('noven.pack.godot-csharp')).toEqual({
      ok: true,
      id: 'noven.pack.godot-csharp',
    });
    expect(validateSafePackageId('obsidian_amber-1')).toEqual({
      ok: true,
      id: 'obsidian_amber-1',
    });

    for (const badId of [
      '',
      '   ',
      '../secret',
      'org/pkg',
      'org\\pkg',
      'pkg\0name',
      '.hidden',
      'C:drive',
      'a..b',
      'bad id with spaces',
      'x'.repeat(129),
    ]) {
      expect(validateSafePackageId(badId).ok, `expected rejection for ${JSON.stringify(badId)}`).toBe(false);
    }
  });

  it('detects raw CSS injection vectors in theme payloads and accepts clean tokens', () => {
    expect(
      detectUnsafeCss({
        schema_version: 1,
        ui_tokens: { '--bg-primary': '#0a0a10', '--accent': '#f59e0b' },
      })
    ).toBeNull();

    for (const bad of [
      'url(https://evil.test/a.png)',
      'URL (data:image/svg+xml,evil)',
      '@import "https://evil.test/x.css";',
      'expression(alert(1))',
      '<script>alert(1)</script>',
      'javascript:alert(1)',
      'behavior:url(x.htc)',
      '-moz-binding:none',
    ]) {
      expect(
        detectUnsafeCss({ ui_tokens: { '--bg': bad } }),
        `expected CSS injection detection for ${JSON.stringify(bad)}`
      ).not.toBeNull();
    }
  });

  it('rejects JS/executable entries and traversal paths in extension & pack metadata', () => {
    expect(
      validateExtensionMetadata({
        id: 'noven.pack.godot-csharp',
        activationEvents: [],
        files: ['syntaxes/gdscript.tmLanguage.json', 'themes/dark.json'],
      })
    ).toBeNull();

    expect(validateExtensionMetadata({ main: './out/ext.js' })).toContain('main');
    expect(validateExtensionMetadata({ browser: './dist/web.js' })).toContain('browser');
    expect(validateExtensionMetadata({ activationEvents: ['onStartupFinished'] })).toContain(
      'activationEvents'
    );
    expect(validateExtensionMetadata({ files: ['bin/tool.exe'] })).toContain('.exe');
    expect(validateExtensionMetadata({ entry_paths: ['../escape.json'] })).toContain('unsafe path');
  });
});
