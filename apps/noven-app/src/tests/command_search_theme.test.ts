import { describe, it, expect } from 'vitest';
import {
  ANSI_16_KEYS,
  THEMES,
  applyNvThemeTokens,
  serializeNvTheme,
  validateNvThemeV1,
  type NvThemeV1,
} from '@noven/ui-tokens';
import {
  buildSearchSnippet,
  mergeRankedSearchResults,
  type FtsSearchHit,
  type SearchableNote,
  type SearchableTask,
} from '../utils/commandSearch';

function makeValidAnsi16(): Record<string, string> {
  const palette: Record<string, string> = {};
  for (const key of ANSI_16_KEYS) {
    palette[key] = '#112233';
  }
  return palette;
}

function makeValidTheme(overrides: Partial<NvThemeV1> = {}): NvThemeV1 {
  return {
    schema_version: 1,
    id: 'noven-forest',
    name: 'Noven Forest',
    variant: 'dark',
    ui_tokens: { '--accent': '#10b981', '--bg-primary': '#0c1612' },
    syntax_tokens: { keyword: '#34d399' },
    terminal_ansi: makeValidAnsi16(),
    ...overrides,
  };
}

describe('commandSearch — mergeRankedSearchResults', () => {
  const tasks: SearchableTask[] = [
    {
      id: 't-1',
      project_id: 'p-1',
      projectName: 'Core',
      title: 'FTS5 Indexing Pipeline',
      short_id: 'fts-1',
      description: 'Integrate BM25 ranking into command palette search',
    },
    {
      id: 't-2',
      project_id: 'p-1',
      projectName: 'Core',
      title: 'Theme Token Audit',
      description: 'Check FTS5 error banners and CSS variable tokens',
    },
  ];

  const notes: SearchableNote[] = [
    {
      id: 't-1', // Same id as task t-1; must NOT collide across entity_type
      project_id: 'p-1',
      projectName: 'Docs',
      title: 'FTS5 Architecture Note',
      content: 'Detailed note describing sqlite fts5 unicode61 tokenization and snippets.',
    },
    {
      id: 'n-2',
      project_id: 'p-2',
      projectName: 'UI',
      title: 'Palette UX',
      content: 'Fallback snippet when local search matches FTS5 keyword inside body text.',
    },
  ];

  it('returns empty array for blank query', () => {
    const fts: FtsSearchHit[] = [
      { entity_type: 'note', id: 'n-2', title: 'Palette UX', snippet: 'hit', score: 1.5 },
    ];
    expect(mergeRankedSearchResults('   ', fts, tasks, notes)).toEqual([]);
  });

  it('merges BM25 and local results, ranks BM25 ahead, and deduplicates by entity_type + id', () => {
    const ftsHits: FtsSearchHit[] = [
      { entity_type: 'task', id: 't-1', title: 'FTS5 Indexing Pipeline', snippet: '[FTS5] BM25', score: 2.1 },
      { entity_type: 'task', id: 't-1', title: 'FTS5 Duplicate Lower', snippet: '', score: 0.4 },
      { entity_type: 'note', id: 't-1', title: 'FTS5 Architecture Note', snippet: '', score: 4.2 },
    ];

    const merged = mergeRankedSearchResults('fts5', ftsHits, tasks, notes);

    expect(merged.map((r) => `${r.entity_type}:${r.id}:${r.rankBadge}`)).toEqual([
      'note:t-1:BM25',
      'task:t-1:BM25',
      'note:n-2:local',
      'task:t-2:local',
    ]);

    // Empty BM25 snippet falls back to local note content
    expect(merged[0].snippet).toContain('sqlite fts5 unicode61');
    expect(merged[0].projectName).toBe('Docs');
    // Duplicate BM25 keeps higher score hit
    expect(merged[1].score).toBe(2.1);
    expect(merged[1].snippet).toBe('[FTS5] BM25');
  });

  it('falls back to deterministic local scoring when FTS5 hits are absent', () => {
    const merged = mergeRankedSearchResults('fts5', null, tasks, notes);
    expect(merged.every((r) => r.rankBadge === 'local')).toBe(true);
    // Title prefix matches (score 2.5) rank above body-only matches (score 1.0)
    expect(merged[0].score).toBeGreaterThan(merged[merged.length - 1].score);
    expect(merged.slice(0, 2).map((r) => `${r.entity_type}:${r.id}`)).toEqual([
      'note:t-1',
      'task:t-1',
    ]);
  });

  it('builds truncated snippet centered around match', () => {
    const text = 'Alpha '.repeat(20) + 'TARGET_TOKEN' + ' Omega'.repeat(20);
    const snippet = buildSearchSnippet(text, 'target_token', 40);
    expect(snippet).toContain('TARGET_TOKEN');
    expect(snippet.startsWith('...')).toBe(true);
    expect(snippet.endsWith('...')).toBe(true);
  });
});

describe('.nvtheme v1 validation & CSS injection defense', () => {
  it('accepts valid .nvtheme v1 JSON and rejects invalid schema/id/variant', () => {
    const valid = makeValidTheme();
    const parsed = validateNvThemeV1(JSON.parse(JSON.stringify(valid)));
    expect(parsed.valid).toBe(true);
    expect(parsed.theme?.id).toBe('noven-forest');

    const badVersion = validateNvThemeV1(
      makeValidTheme({ schema_version: 2 as unknown as 1 })
    );
    expect(badVersion.valid).toBe(false);
    expect(badVersion.errors[0]).toContain('schema_version');

    const badId = validateNvThemeV1(makeValidTheme({ id: 'bad id with spaces!' }));
    expect(badId.valid).toBe(false);
    expect(badId.errors.some((e) => e.includes('id must be'))).toBe(true);

    const nonObject = validateNvThemeV1('not-an-object');
    expect(nonObject.valid).toBe(false);
  });

  it('rejects CSS injection patterns in ui_tokens and syntax_tokens', () => {
    const payloads = [
      'url(https://evil.test/x.png)',
      'expression(alert(1))',
      '@import url(x)',
      '<script>alert(1)</script>',
      'javascript:alert(1)',
      '#fff; background: red',
      '{color:red}',
    ];

    for (const value of payloads) {
      const uiRes = validateNvThemeV1(makeValidTheme({ ui_tokens: { '--bg-primary': value } }));
      expect(uiRes.valid, `expected ui_tokens rejection for ${value}`).toBe(false);
      expect(uiRes.errors.some((e) => e.includes('disallowed unsafe token'))).toBe(true);

      const syntaxRes = validateNvThemeV1(makeValidTheme({ syntax_tokens: { keyword: value } }));
      expect(syntaxRes.valid, `expected syntax_tokens rejection for ${value}`).toBe(false);
      expect(syntaxRes.errors.some((e) => e.includes('disallowed unsafe token'))).toBe(true);
    }
  });

  it('rejects incomplete or non-hex ANSI 16 terminal palettes', () => {
    const missing = makeValidTheme({ terminal_ansi: { black: '#000000' } });
    const missingRes = validateNvThemeV1(missing);
    expect(missingRes.valid).toBe(false);
    expect(missingRes.errors.some((e) => e.includes('terminal_ansi.red'))).toBe(true);

    const badAnsi = makeValidAnsi16();
    badAnsi.cyan = 'not-a-hex';
    const badHexRes = validateNvThemeV1(makeValidTheme({ terminal_ansi: badAnsi }));
    expect(badHexRes.valid).toBe(false);
    expect(badHexRes.errors.some((e) => e.includes('terminal_ansi.cyan'))).toBe(true);
  });

  it('serializes built-in theme payload canonically and applies tokens safely', () => {
    const base = THEMES.dark;
    const payload: NvThemeV1 = {
      schema_version: 1,
      id: `noven-${base.id}`,
      name: base.name,
      variant: 'dark',
      ui_tokens: { ...base.colors, '--accent': '#10b981' },
      syntax_tokens: {},
    };
    const json = serializeNvTheme(payload);
    const roundTrip = validateNvThemeV1(JSON.parse(json));
    expect(roundTrip.valid).toBe(true);
    expect(roundTrip.theme?.ui_tokens['--accent']).toBe('#10b981');

    const root = document.createElement('div');
    applyNvThemeTokens(roundTrip.theme!, 'dark', root);
    expect(root.getAttribute('data-nvtheme')).toBe('noven-dark');
    expect(root.style.getPropertyValue('--accent')).toBe('#10b981');

    expect(() =>
      applyNvThemeTokens(
        makeValidTheme({ ui_tokens: { '--accent': 'url(https://evil.test)' } }),
        'dark',
        root
      )
    ).toThrow(/Invalid NvThemeV1/);
  });
});
