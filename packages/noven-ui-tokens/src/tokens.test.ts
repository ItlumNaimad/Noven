import { describe, it, expect, beforeEach } from 'vitest';
import {
  THEMES,
  ACCENT_PRESETS,
  themeManager,
  validateNvThemeV1,
  type NvThemeV1,
} from './index.ts';
import { ANSI_16_KEYS, NVTHEME_VARIANTS, serializeNvTheme } from './nvtheme.ts';
import { applyNvThemeTokens } from './themeManager.ts';

const VALID_ANSI_16: Record<string, string> = {
  black: '#000000',
  red: '#ef4444',
  green: '#10b981',
  yellow: '#f59e0b',
  blue: '#3b82f6',
  magenta: '#a855f7',
  cyan: '#06b6d4',
  white: '#e5e7eb',
  brightBlack: '#4b5563',
  brightRed: '#f87171',
  brightGreen: '#34d399',
  brightYellow: '#fbbf24',
  brightBlue: '#60a5fa',
  brightMagenta: '#c084fc',
  brightCyan: '#22d3ee',
  brightWhite: '#ffffff',
};

describe('@noven/ui-tokens', () => {
  beforeEach(() => {
    localStorage.clear();
    themeManager.clearCustomThemeTokens();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-nvtheme');
    document.documentElement.style.cssText = '';
  });

  it('defines dark, light, and midnight themes with core color tokens', () => {
    expect(THEMES.dark).toBeDefined();
    expect(THEMES.light).toBeDefined();
    expect(THEMES.midnight).toBeDefined();

    expect(THEMES.dark.colors['--bg-primary']).toBe('#131316');
    expect(THEMES.light.colors['--bg-primary']).toBe('#f8f9fa');
    expect(THEMES.midnight.colors['--bg-primary']).toBe('#000000');
  });

  it('has consistent accent color presets', () => {
    expect(ACCENT_PRESETS.length).toBeGreaterThanOrEqual(6);
    for (const preset of ACCENT_PRESETS) {
      expect(preset.color).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(preset.hover).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(preset.subtle).toContain('rgba');
    }
  });

  it('applies theme, accent, font size, and animations via themeManager', () => {
    themeManager.applyAppearance({
      theme: 'midnight',
      accent_color: '#10b981',
      font_size_base: 16,
      animations_enabled: false,
    });

    expect(document.documentElement.getAttribute('data-theme')).toBe('midnight');
    expect(document.documentElement.style.getPropertyValue('--bg-primary')).toBe('#000000');
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#10b981');
    expect(document.documentElement.style.getPropertyValue('--font-size-base')).toBe('16px');
    expect(document.documentElement.dataset.animations).toBe('false');

    expect(themeManager.getCurrentTheme()).toBe('midnight');
    expect(themeManager.getCurrentAccent()).toBe('#10b981');
    expect(themeManager.getCurrentFontSizeBase()).toBe(16);
    expect(themeManager.getAnimationsEnabled()).toBe(false);
  });

  it('validates safe 4-section .nvtheme v1 payloads across all variants including high-contrast', () => {
    expect(NVTHEME_VARIANTS).toEqual(['dark', 'light', 'midnight', 'high-contrast']);
    expect(ANSI_16_KEYS).toHaveLength(16);

    for (const variant of NVTHEME_VARIANTS) {
      const res = validateNvThemeV1({
        schema_version: 1,
        id: `noven-catalyst-${variant}`,
        name: `Noven Catalyst (${variant})`,
        variant,
        author: 'Noven Team',
        ui_tokens: {
          '--bg-primary': '#0f1016',
          '--accent': '#6366f1',
        },
        syntax_tokens: {
          keyword: '#c084fc',
          string: '#34d399',
        },
        terminal_ansi: { ...VALID_ANSI_16 },
        icon_overrides: {
          folder: 'folder-open',
        },
      });

      expect(res.valid).toBe(true);
      expect(res.errors).toEqual([]);
      expect(res.theme?.id).toBe(`noven-catalyst-${variant}`);
      expect(res.theme?.variant).toBe(variant);
    }
  });

  it('rejects incomplete or invalid terminal_ansi 16-color palettes when present', () => {
    const partialAnsi = { ...VALID_ANSI_16 };
    delete partialAnsi.brightWhite;

    const missingKeyRes = validateNvThemeV1({
      schema_version: 1,
      id: 'partial-ansi',
      name: 'Partial ANSI',
      variant: 'dark',
      ui_tokens: { '--bg-primary': '#000000' },
      syntax_tokens: { keyword: '#ffffff' },
      terminal_ansi: partialAnsi,
    });
    expect(missingKeyRes.valid).toBe(false);
    expect(missingKeyRes.errors.some((e) => e.includes('terminal_ansi.brightWhite'))).toBe(true);

    const invalidHexRes = validateNvThemeV1({
      schema_version: 1,
      id: 'bad-hex-ansi',
      name: 'Bad Hex ANSI',
      variant: 'dark',
      ui_tokens: { '--bg-primary': '#000000' },
      syntax_tokens: { keyword: '#ffffff' },
      terminal_ansi: { ...VALID_ANSI_16, red: 'not-a-hex' },
    });
    expect(invalidHexRes.valid).toBe(false);
    expect(invalidHexRes.errors.some((e) => e.includes('terminal_ansi.red'))).toBe(true);
  });

  it('rejects CSS injection patterns including url(, expression(, @import, <script, javascript:, ;, {, and }', () => {
    const cases: Array<{ value: string; label: string; section?: 'ui_tokens' | 'syntax_tokens' | 'icon_overrides' }> = [
      { value: 'url(https://evil.example/track.png)', label: 'url(' },
      { value: 'expression(alert(1))', label: 'expression(' },
      { value: '@import "https://evil.example/x.css"', label: '@import' },
      { value: '<script>alert(1)</script>', label: '<script', section: 'syntax_tokens' },
      { value: 'javascript:alert(1)', label: 'javascript:', section: 'icon_overrides' },
      { value: '#000000; background: red', label: ';' },
      { value: '#000000 { color: red', label: '{' },
      { value: '#000000 } body', label: '}' },
    ];

    for (const tc of cases) {
      const section = tc.section ?? 'ui_tokens';
      const res = validateNvThemeV1({
        schema_version: 1,
        id: 'evil-theme',
        name: 'Evil Theme',
        variant: 'dark',
        ui_tokens: section === 'ui_tokens' ? { '--bg-primary': tc.value } : {},
        syntax_tokens: section === 'syntax_tokens' ? { comment: tc.value } : {},
        ...(section === 'icon_overrides' ? { icon_overrides: { folder: tc.value } } : {}),
      });
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes(tc.label))).toBe(true);
    }

    const badSchemaRes = validateNvThemeV1({
      schema_version: 2,
      id: 'v2-theme',
      name: 'Future',
      variant: 'invalid-variant',
      ui_tokens: {},
      syntax_tokens: {},
    });
    expect(badSchemaRes.valid).toBe(false);
    expect(badSchemaRes.errors.length).toBeGreaterThanOrEqual(2);
  });

  it('serializes .nvtheme v1 canonically and round-trips through validateNvThemeV1', () => {
    const themeA: NvThemeV1 = {
      schema_version: 1,
      id: 'canonical-demo',
      name: 'Canonical Demo',
      variant: 'high-contrast',
      author: 'Noven',
      ui_tokens: { '--text-primary': '#ffffff', '--bg-primary': '#000000' },
      syntax_tokens: { string: '#34d399', keyword: '#60a5fa' },
      terminal_ansi: { ...VALID_ANSI_16 },
      icon_overrides: { file: 'file-code', folder: 'folder-open' },
    };

    const themeB: NvThemeV1 = {
      icon_overrides: { folder: 'folder-open', file: 'file-code' },
      terminal_ansi: Object.fromEntries(Object.entries(VALID_ANSI_16).reverse()),
      syntax_tokens: { keyword: '#60a5fa', string: '#34d399' },
      ui_tokens: { '--bg-primary': '#000000', '--text-primary': '#ffffff' },
      author: 'Noven',
      variant: 'high-contrast',
      name: 'Canonical Demo',
      id: 'canonical-demo',
      schema_version: 1,
    };

    const jsonA = serializeNvTheme(themeA);
    const jsonB = serializeNvTheme(themeB);
    expect(jsonA).toBe(jsonB);

    const parsed = validateNvThemeV1(JSON.parse(jsonA));
    expect(parsed.valid).toBe(true);
    expect(parsed.theme).toEqual(themeA);
    expect(() =>
      serializeNvTheme({
        ...themeA,
        ui_tokens: { '--bg-primary': '#000; color: red' },
      })
    ).toThrow(/Invalid NvThemeV1/);
  });

  it('applies valid NvThemeV1 tokens, exposes terminal_ansi, and cleans up on clear or standard theme switch', () => {
    const customTheme: NvThemeV1 = {
      schema_version: 1,
      id: 'obsidian-emerald',
      name: 'Obsidian Emerald',
      variant: 'midnight',
      ui_tokens: {
        '--bg-primary': '#05080a',
        '--accent': '#10b981',
        '--ide-hud-glow': 'rgba(16, 185, 129, 0.2)',
      },
      syntax_tokens: {
        keyword: '#34d399',
      },
      terminal_ansi: {
        ...VALID_ANSI_16,
        background: '#05080a',
        foreground: '#ecfdf5',
        green: '#10b981',
      },
    };

    themeManager.applyNvTheme(customTheme);

    expect(document.documentElement.style.getPropertyValue('--bg-primary')).toBe('#05080a');
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#10b981');
    expect(document.documentElement.style.getPropertyValue('--ide-hud-glow')).toBe('rgba(16, 185, 129, 0.2)');
    expect(document.documentElement.getAttribute('data-theme')).toBe('midnight');
    expect(document.documentElement.getAttribute('data-nvtheme')).toBe('obsidian-emerald');
    expect(themeManager.getActiveTerminalAnsi()).toEqual({
      ...VALID_ANSI_16,
      background: '#05080a',
      foreground: '#ecfdf5',
      green: '#10b981',
    });

    // Switching back to standard theme removes custom tokens and clears terminal_ansi
    themeManager.applyTheme('light', '#6366f1');
    expect(document.documentElement.style.getPropertyValue('--bg-primary')).toBe('#f8f9fa');
    expect(document.documentElement.style.getPropertyValue('--ide-hud-glow')).toBe('');
    expect(document.documentElement.getAttribute('data-nvtheme')).toBeNull();
    expect(themeManager.getActiveTerminalAnsi()).toBeNull();

    // Rejects invalid/unsafe NvThemeV1
    expect(() =>
      themeManager.applyNvTheme({
        schema_version: 1,
        id: 'bad',
        name: 'Bad',
        variant: 'dark',
        ui_tokens: { '--bg-primary': 'url(https://bad.test)' },
        syntax_tokens: {},
      })
    ).toThrow(/Invalid NvThemeV1/);
  });

  it('supports live-sync applyNvThemeTokens on custom root without mutating documentElement', () => {
    const customTheme: NvThemeV1 = {
      schema_version: 1,
      id: 'hc-preview',
      name: 'High Contrast Preview',
      variant: 'high-contrast',
      ui_tokens: {
        '--bg-primary': '#000000',
        '--text-primary': '#ffff00',
        'ide-border-focus': '#00ffff',
      },
      syntax_tokens: { keyword: '#00ffff' },
      terminal_ansi: { ...VALID_ANSI_16 },
      icon_overrides: { folder: 'folder-open' },
    };

    const previewEl = document.createElement('div');
    applyNvThemeTokens(customTheme, 'high-contrast', previewEl);

    expect(previewEl.getAttribute('data-theme')).toBe('high-contrast');
    expect(previewEl.getAttribute('data-nvtheme')).toBe('hc-preview');
    expect(previewEl.style.getPropertyValue('--bg-primary')).toBe('#000000');
    expect(previewEl.style.getPropertyValue('--text-primary')).toBe('#ffff00');
    expect(previewEl.style.getPropertyValue('--ide-border-focus')).toBe('#00ffff');

    // Global document root stays untouched
    expect(document.documentElement.getAttribute('data-nvtheme')).toBeNull();
    expect(themeManager.getActiveNvTheme()).toBeNull();

    // Rejects invalid variant
    expect(() =>
      applyNvThemeTokens(customTheme, 'sepia' as never, previewEl)
    ).toThrow(/Invalid NvThemeVariant/);
  });
});
