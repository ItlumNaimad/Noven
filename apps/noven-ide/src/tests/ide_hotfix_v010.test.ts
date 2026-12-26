import { afterEach, describe, expect, it } from 'vitest';
import { themeManager } from '@noven/ui-tokens';
import tauriConfRaw from '../../src-tauri/tauri.conf.json?raw';
import editorThemeRaw from '../../../../packages/noven-editor/src/theme.ts?raw';

async function readLocalText(relativePath: string): Promise<string> {
  const fsSpecifier = ['node', 'fs'].join(':');
  const fsMod = (await import(/* @vite-ignore */ fsSpecifier)) as {
    readFileSync: (path: URL, encoding: 'utf8') => string;
  };
  return fsMod.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

afterEach(() => {
  themeManager.clearCustomThemeTokens();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-theme-type');
  document.documentElement.removeAttribute('data-nvtheme');
  document.documentElement.removeAttribute('style');
});

describe('Issue #75 hotfix: CM6 CSP style-src, Light theme Debugger & Terminal', () => {
  it('disables Tauri asset CSP modification for style-src in tauri.conf.json', () => {
    const conf = JSON.parse(tauriConfRaw) as {
      app?: {
        security?: {
          dangerousDisableAssetCspModification?: string[];
        };
      };
    };
    const disabled = conf.app?.security?.dangerousDisableAssetCspModification;
    expect(Array.isArray(disabled)).toBe(true);
    expect(disabled).toContain('style-src');
  });

  it('imports @noven/editor/editor-base.css and has zero undefined --bg-surface references in ide.css', async () => {
    const ideCssRaw = await readLocalText('../styles/ide.css');
    expect(ideCssRaw).toContain("@import '@noven/editor/editor-base.css';");
    expect(ideCssRaw).not.toContain('--bg-surface');
  });

  it('sets colorScheme and dataset.themeType when switching between light and dark themes', () => {
    themeManager.applyTheme('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
    expect(document.documentElement.dataset.themeType).toBe('light');

    themeManager.applyTheme('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(document.documentElement.dataset.themeType).toBe('dark');
  });

  it('does not hardcode #e2e8f0 on tags.monospace in @noven/editor theme', () => {
    const monospaceLine = editorThemeRaw
      .split(/\r?\n/)
      .find((line) => line.includes('tags.monospace'));
    expect(monospaceLine).toBeDefined();
    expect(monospaceLine).not.toContain('#e2e8f0');
    expect(monospaceLine).toContain('var(--text-primary');
  });
});
