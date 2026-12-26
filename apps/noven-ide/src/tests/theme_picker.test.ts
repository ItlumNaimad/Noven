import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createComponent } from 'solid-js';
import { render } from 'solid-js/web';
import { themeManager } from '@noven/ui-tokens';
import {
  ThemePickerModal,
  type LocalThemeEntry,
} from '../components/ThemePickerModal';
import { flushPromises, installJsdomPolyfills } from './testHelpers';

beforeAll(() => {
  installJsdomPolyfills();
});

afterEach(() => {
  themeManager.clearCustomThemeTokens();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-nvtheme');
  document.documentElement.removeAttribute('style');
});

const VALID_CUSTOM_THEME: LocalThemeEntry = {
  id: 'solar-slate',
  path: 'C:/themes/solar-slate.nvtheme',
  raw_json: JSON.stringify({
    schema_version: 1,
    id: 'solar-slate',
    name: 'Solar Slate',
    variant: 'dark',
    author: 'Tester',
    ui_tokens: {
      '--bg-primary': '#111827',
      '--bg-secondary': '#1f2937',
      '--accent': '#14b8a6',
      '--text-primary': '#f9fafb',
    },
    syntax_tokens: {
      keyword: '#38bdf8',
    },
  }),
};

const INVALID_CUSTOM_THEME: LocalThemeEntry = {
  id: 'broken-theme',
  path: 'C:/themes/broken-theme.nvtheme',
  raw_json: JSON.stringify({
    schema_version: 99,
    id: 'broken-theme',
    name: 'Broken',
    variant: 'dark',
    ui_tokens: {},
    syntax_tokens: {},
  }),
};

describe('Issue #59: ThemePickerModal built-ins, custom .nvtheme v1, live apply & close', () => {
  it('renders all 4 built-in themes with swatch previews and applies high-contrast live', async () => {
    const onSelectTheme = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);

    const dispose = render(
      () =>
        createComponent(ThemePickerModal, {
          open: true,
          activeThemeId: 'dark',
          customThemes: [],
          onClose: vi.fn(),
          onSelectTheme,
        }),
      container
    );
    await flushPromises();

    for (const id of ['dark', 'midnight', 'light', 'high-contrast']) {
      expect(container.querySelector(`[data-testid="theme-card-${id}"]`)).not.toBeNull();
      const swatches = container.querySelectorAll(`[data-testid="theme-swatches-${id}"] span`);
      expect(swatches.length).toBe(4);
    }

    (container.querySelector('[data-testid="theme-card-high-contrast"]') as HTMLButtonElement).click();
    await flushPromises();

    expect(document.documentElement.getAttribute('data-theme')).toBe('high-contrast');
    expect(document.documentElement.getAttribute('data-nvtheme')).toBe('high-contrast');
    expect(document.documentElement.style.getPropertyValue('--bg-primary')).toBe('#000000');
    expect(document.documentElement.style.getPropertyValue('--border')).toBe('#ffffff');
    expect(onSelectTheme).toHaveBeenCalledWith(
      'high-contrast',
      expect.objectContaining({ id: 'high-contrast', variant: 'high-contrast' })
    );

    dispose();
    container.remove();
  });

  it('loads custom themes, flags invalid .nvtheme, validates editor JSON, saves, applies & deletes', async () => {
    const onLoadLocalThemes = vi
      .fn()
      .mockResolvedValue([VALID_CUSTOM_THEME, INVALID_CUSTOM_THEME]);
    const onSaveLocalTheme = vi.fn().mockImplementation(async (id: string, rawJson: string) => ({
      id,
      path: `C:/themes/${id}.nvtheme`,
      raw_json: rawJson,
    }));
    const onDeleteLocalTheme = vi.fn().mockResolvedValue(true);

    const container = document.createElement('div');
    document.body.appendChild(container);

    const dispose = render(
      () =>
        createComponent(ThemePickerModal, {
          open: true,
          onClose: vi.fn(),
          onLoadLocalThemes,
          onSaveLocalTheme,
          onDeleteLocalTheme,
        }),
      container
    );
    await flushPromises();

    expect(onLoadLocalThemes).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="custom-theme-card-solar-slate"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="custom-theme-invalid-broken-theme"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="custom-theme-apply-broken-theme"]')).toBeNull();

    // Apply loaded custom theme live
    (
      container.querySelector('[data-testid="custom-theme-apply-solar-slate"]') as HTMLButtonElement
    ).click();
    await flushPromises();
    expect(document.documentElement.getAttribute('data-nvtheme')).toBe('solar-slate');
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#14b8a6');

    // Open editor, enter unsafe CSS token, verify rejection disables Save
    (
      container.querySelector('[data-testid="theme-picker-toggle-editor-btn"]') as HTMLButtonElement
    ).click();
    await flushPromises();

    const textarea = container.querySelector(
      '[data-testid="theme-picker-json-input"]'
    ) as HTMLTextAreaElement;
    const saveBtn = container.querySelector(
      '[data-testid="theme-picker-save-btn"]'
    ) as HTMLButtonElement;

    textarea.value = JSON.stringify({
      schema_version: 1,
      id: 'unsafe-theme',
      name: 'Unsafe',
      variant: 'dark',
      ui_tokens: { '--bg-primary': 'url(https://evil.example/x)' },
      syntax_tokens: {},
    });
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await flushPromises();

    expect(container.querySelector('[data-testid="theme-picker-validation-errors"]')?.textContent).toContain(
      'url('
    );
    expect(saveBtn.disabled).toBe(true);

    // Enter valid .nvtheme v1 JSON and save
    const validPayload = JSON.stringify({
      schema_version: 1,
      id: 'nord-mist',
      name: 'Nord Mist',
      variant: 'midnight',
      ui_tokens: {
        '--bg-primary': '#0b1019',
        '--accent': '#88c0d0',
      },
      syntax_tokens: {
        keyword: '#81a1c1',
      },
    });
    textarea.value = validPayload;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await flushPromises();

    expect(saveBtn.disabled).toBe(false);
    expect(container.querySelector('[data-testid="theme-picker-validation-ok"]')?.textContent).toContain(
      'Nord Mist'
    );

    saveBtn.click();
    await flushPromises();

    expect(onSaveLocalTheme).toHaveBeenCalledWith('nord-mist', validPayload);
    expect(document.documentElement.getAttribute('data-nvtheme')).toBe('nord-mist');
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#88c0d0');
    expect(container.querySelector('[data-testid="custom-theme-card-nord-mist"]')).not.toBeNull();

    // Delete custom theme
    (
      container.querySelector('[data-testid="custom-theme-delete-solar-slate"]') as HTMLButtonElement
    ).click();
    await flushPromises();

    expect(onDeleteLocalTheme).toHaveBeenCalledWith('solar-slate');
    expect(container.querySelector('[data-testid="custom-theme-card-solar-slate"]')).toBeNull();

    dispose();
    container.remove();
  });

  it('closes on Escape key and backdrop click, but not on inner modal click', async () => {
    const onClose = vi.fn();
    const container = document.createElement('div');
    document.body.appendChild(container);

    const dispose = render(
      () =>
        createComponent(ThemePickerModal, {
          open: true,
          customThemes: [],
          onClose,
        }),
      container
    );
    await flushPromises();

    const modal = container.querySelector('[data-testid="theme-picker-modal"]') as HTMLElement;
    const backdrop = container.querySelector('[data-testid="theme-picker-backdrop"]') as HTMLElement;

    modal.click();
    expect(onClose).toHaveBeenCalledTimes(0);

    backdrop.click();
    expect(onClose).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onClose).toHaveBeenCalledTimes(2);

    dispose();
    container.remove();
  });
});
