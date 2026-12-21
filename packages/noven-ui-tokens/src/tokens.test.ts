import { describe, it, expect, beforeEach } from 'vitest';
import {
  THEMES,
  ACCENT_PRESETS,
  themeManager,
  validateNvThemeV1,
  type NvThemeV1,
} from './index.ts';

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

  it('validates safe .nvtheme v1 payloads', () => {
    const res = validateNvThemeV1({
      schema_version: 1,
      id: 'noven-catalyst',
      name: 'Noven Catalyst',
      variant: 'dark',
      author: 'Noven Team',
      ui_tokens: {
        '--bg-primary': '#0f1016',
        '--accent': '#6366f1',
      },
      syntax_tokens: {
        keyword: '#c084fc',
        string: '#34d399',
      },
      terminal_ansi: {
        black: '#000000',
      },
      icon_overrides: {
        folder: 'folder-open',
      },
    });

    expect(res.valid).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.theme?.id).toBe('noven-catalyst');
  });

  it('rejects unsafe .nvtheme payloads with url(, <script, expression(, or invalid schema/variant', () => {
    const urlRes = validateNvThemeV1({
      schema_version: 1,
      id: 'evil-url',
      name: 'Evil URL',
      variant: 'dark',
      ui_tokens: { '--bg-primary': 'url(https://evil.example/track.png)' },
      syntax_tokens: {},
    });
    expect(urlRes.valid).toBe(false);
    expect(urlRes.errors.some((e) => e.includes('url('))).toBe(true);

    const scriptRes = validateNvThemeV1({
      schema_version: 1,
      id: 'evil-script',
      name: 'Evil Script',
      variant: 'light',
      ui_tokens: {},
      syntax_tokens: { comment: '<script>alert(1)</script>' },
    });
    expect(scriptRes.valid).toBe(false);
    expect(scriptRes.errors.some((e) => e.includes('<script'))).toBe(true);

    const exprRes = validateNvThemeV1({
      schema_version: 1,
      id: 'evil-expr',
      name: 'Evil Expr',
      variant: 'midnight',
      ui_tokens: { '--bg-primary': 'expression(alert(1))' },
      syntax_tokens: {},
    });
    expect(exprRes.valid).toBe(false);
    expect(exprRes.errors.some((e) => e.includes('expression('))).toBe(true);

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
});
