import { describe, it, expect, beforeEach } from 'vitest';
import { toastStore } from '../services/toastStore';
import { THEMES, ACCENT_PRESETS } from '../services/themeManager';
import { DEFAULT_SHORTCUTS, getShortcutKey, updateShortcutKey, matchesShortcut } from '../stores/shortcutStore';

describe('Toast Store', () => {
  beforeEach(() => {
    toastStore.clear();
  });

  it('adds and removes toasts with proper IDs and types', () => {
    const id = toastStore.success('Zadanie zapisane');
    expect(id).toBeDefined();

    const currentToasts = toastStore.toasts();
    expect(currentToasts.some((t) => t.id === id && t.type === 'success')).toBe(true);

    toastStore.remove(id);
    expect(toastStore.toasts().some((t) => t.id === id)).toBe(false);
  });

  it('supports error, info, and warning shortcuts', () => {
    const errId = toastStore.error('Błąd połączenia');
    const infoId = toastStore.info('Powiadomienie');
    const warnId = toastStore.warning('Ostrzeżenie');

    const list = toastStore.toasts();
    expect(list.find((t) => t.id === errId)?.type).toBe('error');
    expect(list.find((t) => t.id === infoId)?.type).toBe('info');
    expect(list.find((t) => t.id === warnId)?.type).toBe('warning');

    toastStore.clear();
    expect(toastStore.toasts().length).toBe(0);
  });
});

describe('Theme Manager Definitions', () => {
  it('defines dark, light, and midnight themes with core color tokens', () => {
    expect(THEMES.dark).toBeDefined();
    expect(THEMES.light).toBeDefined();
    expect(THEMES.midnight).toBeDefined();

    const dark = THEMES.dark;
    expect(dark.colors['--bg-primary']).toBe('#131316');
    expect(dark.colors['--text-primary']).toBeDefined();
  });

  it('has consistent accent color presets', () => {
    expect(ACCENT_PRESETS.length).toBeGreaterThanOrEqual(6);
    for (const preset of ACCENT_PRESETS) {
      expect(preset.color).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(preset.subtle).toContain('rgba');
    }
  });
});

describe('Shortcut Store', () => {
  it('provides default shortcuts for key features', () => {
    const paletteDef = DEFAULT_SHORTCUTS.find((s) => s.id === 'open_command_palette');
    expect(paletteDef?.defaultKey).toBe('Ctrl+K');
    const paletteKey = getShortcutKey('open_command_palette');
    expect(paletteKey).toBe('Ctrl+K');

    const quickTaskKey = getShortcutKey('open_quick_task');
    expect(quickTaskKey).toBe('Ctrl+Shift+N');
  });

  it('updates shortcuts dynamically', () => {
    updateShortcutKey('open_command_palette', 'Ctrl+P');
    expect(getShortcutKey('open_command_palette')).toBe('Ctrl+P');

    // Restore default
    updateShortcutKey('open_command_palette', 'Ctrl+K');
    expect(getShortcutKey('open_command_palette')).toBe('Ctrl+K');
  });

  it('matches keyboard events accurately against shortcuts', () => {
    const eventCtrlK = new KeyboardEvent('keydown', {
      key: 'k',
      ctrlKey: true,
      shiftKey: false,
      altKey: false,
    });
    expect(matchesShortcut(eventCtrlK, 'open_command_palette')).toBe(true);

    const eventCtrlJ = new KeyboardEvent('keydown', {
      key: 'j',
      ctrlKey: true,
      shiftKey: false,
      altKey: false,
    });
    expect(matchesShortcut(eventCtrlJ, 'open_command_palette')).toBe(false);
  });
});
