import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createComponent } from 'solid-js';
import { render } from 'solid-js/web';
import {
  IdeCommandPalette,
  type IdeCommandItem,
} from '../components/IdeCommandPalette';
import type { WorkspaceTreeNode } from '../types/ide';
import {
  filterAndRankItems,
  flattenWorkspaceFiles,
  fuzzyMatch,
  fuzzyScore,
} from '../utils/fuzzySearch';
import {
  flushPromises,
  installJsdomPolyfills,
  makeSampleWorkspaceTree,
} from './testHelpers';

beforeAll(() => {
  installJsdomPolyfills();
});

describe('Issue #47: fuzzySearch utility', () => {
  it('handles empty and whitespace-only queries', () => {
    expect(fuzzyMatch('', 'Toggle Terminal')).toEqual({ score: 0, indices: [] });
    expect(fuzzyScore('   ', 'Toggle Terminal')).toBe(0);
    expect(fuzzyMatch('', '')).toEqual({ score: 0, indices: [] });
  });

  it('returns null when query is not a subsequence or longer than target', () => {
    expect(fuzzyMatch('xyz', 'Terminal')).toBeNull();
    expect(fuzzyScore('longerquery', 'short')).toBeNull();
  });

  it('performs case-insensitive subsequence matching and returns indices', () => {
    const match = fuzzyMatch('NVT', 'docs/00-Architecture.nvt');
    expect(match).not.toBeNull();
    expect(match!.score).toBeGreaterThan(0);
    expect(match!.indices).toEqual([21, 22, 23]);
  });

  it('boosts exact and prefix matches above mid-word matches', () => {
    const exact = fuzzyScore('save', 'Save')!;
    const prefix = fuzzyScore('save', 'Save File')!;
    const inner = fuzzyScore('save', 'Autosave')!;
    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(inner);
  });

  it('boosts camelCase and word-boundary matches', () => {
    const camel = fuzzyScore('pc', 'PlayerController.cs')!;
    const plain = fuzzyScore('pc', 'package.json')!;
    expect(camel).toBeGreaterThan(plain);
  });

  it('boosts consecutive character runs over scattered matches', () => {
    const consec = fuzzyScore('term', 'Terminal')!;
    const scattered = fuzzyScore('term', 't_x_e_x_r_x_m')!;
    expect(consec).toBeGreaterThan(scattered);
  });

  it('flattens nested WorkspaceTreeNode trees and excludes directories', () => {
    const tree: WorkspaceTreeNode[] = [
      ...makeSampleWorkspaceTree(),
      {
        name: 'nested',
        path: 'C:/Projects/LightlessVR/src/nested',
        rel_path: 'src/nested',
        is_dir: true,
        children: [
          {
            name: 'deep.ts',
            path: 'C:/Projects/LightlessVR/src/nested/deep.ts',
            rel_path: 'src/nested/deep.ts',
            is_dir: false,
            children: [],
          },
        ],
      },
    ];

    const files = flattenWorkspaceFiles(tree);
    expect(files).toEqual([
      {
        path: 'C:/Projects/LightlessVR/src/PlayerController.cs',
        relPath: 'src/PlayerController.cs',
        name: 'PlayerController.cs',
        extension: 'cs',
        lockedBy: 'kimi',
      },
      {
        path: 'C:/Projects/LightlessVR/src/SonarEmitter.cs',
        relPath: 'src/SonarEmitter.cs',
        name: 'SonarEmitter.cs',
        extension: 'cs',
        lockedBy: null,
      },
      {
        path: 'C:/Projects/LightlessVR/docs/00-Architecture.nvt',
        relPath: 'docs/00-Architecture.nvt',
        name: '00-Architecture.nvt',
        extension: 'nvt',
        lockedBy: null,
      },
      {
        path: 'C:/Projects/LightlessVR/src/nested/deep.ts',
        relPath: 'src/nested/deep.ts',
        name: 'deep.ts',
        extension: 'ts',
        lockedBy: null,
      },
    ]);
    expect(flattenWorkspaceFiles([])).toEqual([]);
  });

  it('filterAndRankItems preserves order on empty query and ranks matches descending', () => {
    const items = ['Master', 'Toggle Terminal', 'Terminal', 'Build'];
    expect(filterAndRankItems('', items, (x) => x)).toEqual(items);
    const ranked = filterAndRankItems('ter', items, (x) => x);
    expect(ranked[0]).toBe('Terminal');
    expect(ranked).toContain('Toggle Terminal');
    expect(ranked).toContain('Master');
    expect(ranked).not.toContain('Build');
  });
});

describe('Issue #47: IdeCommandPalette component', () => {
  const createCommands = (): IdeCommandItem[] => [
    {
      id: 'switch-lite',
      label: 'Switch Lite ↔ Full Mode',
      description: 'Toggle workspace layout mode',
      shortcut: 'Ctrl+Shift+L',
      action: vi.fn(),
    },
    {
      id: 'toggle-terminal',
      label: 'Toggle Terminal',
      description: 'Show or focus bottom terminal panel',
      shortcut: 'Ctrl+`',
      action: vi.fn(),
    },
    {
      id: 'sync-context',
      label: 'Sync Noven Context',
      description: 'Refresh project context from Noven App',
      action: vi.fn(),
    },
  ];

  it('does not render modal when open is false', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(IdeCommandPalette, {
          open: false,
          mode: 'commands',
          commands: createCommands(),
          files: makeSampleWorkspaceTree(),
          onClose: vi.fn(),
          onSelectFile: vi.fn(),
        }),
      container
    );

    expect(container.querySelector('[data-testid="ide-command-palette"]')).toBeNull();
    dispose();
    container.remove();
  });

  it('filters commands, navigates with ArrowUp/ArrowDown, runs Enter, and renders shortcut', async () => {
    const commands = createCommands();
    const onClose = vi.fn();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(IdeCommandPalette, {
          open: true,
          mode: 'commands',
          commands,
          files: makeSampleWorkspaceTree(),
          onClose,
          onSelectFile: vi.fn(),
        }),
      container
    );
    await flushPromises();

    expect(
      container.querySelector('[data-testid="ide-palette-mode-badge"]')?.textContent?.trim()
    ).toBe('Commands');
    expect(container.querySelectorAll('[data-testid="ide-palette-item"]').length).toBe(3);
    expect(container.querySelector('[data-testid="ide-palette-shortcut"]')?.textContent).toBe(
      'Ctrl+Shift+L'
    );

    const input = container.querySelector('[data-testid="ide-palette-input"]') as HTMLInputElement;
    // ArrowDown moves to index 1 (Toggle Terminal)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await flushPromises();
    let active = container.querySelector('[data-testid="ide-palette-item"][data-active="true"]');
    expect(active?.getAttribute('data-item-id')).toBe('cmd:toggle-terminal');

    // ArrowUp wraps back to 0 -> ArrowUp again wraps to last (sync-context)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    await flushPromises();
    active = container.querySelector('[data-testid="ide-palette-item"][data-active="true"]');
    expect(active?.getAttribute('data-item-id')).toBe('cmd:sync-context');

    // Filter down to Toggle Terminal and execute with Enter
    input.value = 'term';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushPromises();
    expect(container.querySelectorAll('[data-testid="ide-palette-item"]').length).toBe(1);

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flushPromises();
    expect(commands[1].action).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    dispose();
    container.remove();
  });

  it('supports Quick Open files mode, shows lock badge, and selects file', async () => {
    const onClose = vi.fn();
    const onSelectFile = vi.fn();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(IdeCommandPalette, {
          open: true,
          mode: 'files',
          commands: [],
          files: makeSampleWorkspaceTree(),
          onClose,
          onSelectFile,
        }),
      container
    );
    await flushPromises();

    expect(
      container.querySelector('[data-testid="ide-palette-mode-badge"]')?.textContent?.trim()
    ).toBe('Quick Open');
    expect(container.querySelectorAll('[data-testid="ide-palette-item"]').length).toBe(3);
    expect(
      container.querySelector('[data-testid="ide-palette-lock-badge"]')?.textContent?.trim()
    ).toBe('kimi');

    const input = container.querySelector('[data-testid="ide-palette-input"]') as HTMLInputElement;
    input.value = 'pc';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushPromises();
    const first = container.querySelector('[data-testid="ide-palette-item"]') as HTMLButtonElement;
    expect(first.getAttribute('data-item-id')).toBe(
      'file:C:/Projects/LightlessVR/src/PlayerController.cs'
    );

    first.click();
    await flushPromises();
    expect(onSelectFile).toHaveBeenCalledWith({
      path: 'C:/Projects/LightlessVR/src/PlayerController.cs',
      relPath: 'src/PlayerController.cs',
      name: 'PlayerController.cs',
      extension: 'cs',
      lockedBy: 'kimi',
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    dispose();
    container.remove();
  });

  it('closes on Escape and backdrop click, ignores modal click, and shows empty state', async () => {
    const onClose = vi.fn();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(IdeCommandPalette, {
          open: true,
          mode: 'commands',
          commands: createCommands(),
          files: [],
          onClose,
          onSelectFile: vi.fn(),
        }),
      container
    );
    await flushPromises();

    const modal = container.querySelector('[data-testid="ide-command-palette"]') as HTMLElement;
    const backdrop = container.querySelector(
      '[data-testid="ide-command-palette-backdrop"]'
    ) as HTMLElement;
    const input = container.querySelector('[data-testid="ide-palette-input"]') as HTMLInputElement;

    // Clicking inside modal does not close
    modal.click();
    expect(onClose).not.toHaveBeenCalled();

    // Backdrop click closes
    backdrop.click();
    expect(onClose).toHaveBeenCalledTimes(1);

    // Non-matching query shows empty state and Enter does not close again
    input.value = 'zzzz-no-match';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushPromises();
    expect(container.querySelector('[data-testid="ide-palette-empty"]')).not.toBeNull();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Escape closes
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(2);

    dispose();
    container.remove();
  });
});
