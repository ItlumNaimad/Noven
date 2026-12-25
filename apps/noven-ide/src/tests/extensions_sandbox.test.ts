import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent, createSignal } from 'solid-js';
import {
  ExtensionsPermissionsPanel,
  type ExtensionPermission,
  type InstalledExtension,
} from '../components/ExtensionsPermissionsPanel';
import { flushPromises } from './testHelpers';

function makeExtension(overrides: Partial<InstalledExtension> = {}): InstalledExtension {
  return {
    manifest: {
      id: 'noven.sample-wasm',
      name: 'Sample WASM Plugin',
      version: '0.2.1',
      entry_wasm: 'dist/plugin.wasm',
      permissions: ['fs_read', 'fs_write', 'network'],
      description: 'Validates project schemas inside a sandbox.',
    },
    granted_permissions: {
      fs_read: true,
      fs_write: false,
      network: false,
      commands: false,
    },
    audit_trail: [
      {
        timestamp: '2026-12-25T15:00:00Z',
        extension_id: 'noven.sample-wasm',
        permission: 'fs_read',
        action: 'grant',
        allowed: true,
        reason: "Permission 'fs_read' granted by user for 'noven.sample-wasm'",
      },
      {
        timestamp: '2026-12-25T15:01:00Z',
        extension_id: 'noven.sample-wasm',
        permission: 'network',
        action: 'check_deny',
        allowed: false,
        reason: "Permission 'network' is denied or revoked for 'noven.sample-wasm'",
      },
    ],
    enabled: true,
    ...overrides,
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('Issue #39: ExtensionsPermissionsPanel WASM sandbox UI', () => {
  it('renders empty state when no extensions are registered', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () => createComponent(ExtensionsPermissionsPanel, { extensions: [] }),
      container
    );

    expect(container.querySelector('[data-testid="extensions-count-badge"]')?.textContent).toBe(
      '0'
    );
    expect(container.querySelector('[data-testid="extensions-empty-state"]')).not.toBeNull();

    dispose();
    container.remove();
  });

  it('lists extensions, shows warnings for fs_write/network only, and toggles declared permissions', async () => {
    const onTogglePermission = vi.fn();
    const [exts, setExts] = createSignal<InstalledExtension[]>([makeExtension()]);

    const handleToggle = (id: string, perm: ExtensionPermission, granted: boolean) => {
      onTogglePermission(id, perm, granted);
      setExts((prev) =>
        prev.map((e) =>
          e.manifest.id === id
            ? {
                ...e,
                granted_permissions: { ...e.granted_permissions, [perm]: granted },
              }
            : e
        )
      );
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(ExtensionsPermissionsPanel, {
          get extensions() {
            return exts();
          },
          onTogglePermission: handleToggle,
        }),
      container
    );

    const id = 'noven.sample-wasm';
    expect(container.querySelector('[data-testid="extensions-count-badge"]')?.textContent).toBe(
      '1'
    );
    expect(container.querySelector(`[data-testid="ext-card-${id}"]`)?.textContent).toContain(
      'Sample WASM Plugin'
    );
    expect(container.querySelector(`[data-testid="ext-status-${id}"]`)?.textContent).toBe(
      'enabled'
    );

    // Warnings shown ONLY for fs_write and network
    expect(container.querySelector(`[data-testid="ext-warning-${id}-fs_write"]`)).not.toBeNull();
    expect(container.querySelector(`[data-testid="ext-warning-${id}-network"]`)).not.toBeNull();
    expect(container.querySelector(`[data-testid="ext-warning-${id}-fs_read"]`)).toBeNull();
    expect(container.querySelector(`[data-testid="ext-warning-${id}-commands"]`)).toBeNull();

    // High-risk banner hidden while fs_write and network are denied
    expect(container.querySelector(`[data-testid="ext-high-risk-banner-${id}"]`)).toBeNull();

    // Undeclared permission ('commands') toggle is disabled
    const commandsToggle = container.querySelector(
      `[data-testid="ext-toggle-${id}-commands"]`
    ) as HTMLInputElement;
    expect(commandsToggle.disabled).toBe(true);

    // Grant fs_write -> triggers callback and displays high-risk banner
    const fsWriteToggle = container.querySelector(
      `[data-testid="ext-toggle-${id}-fs_write"]`
    ) as HTMLInputElement;
    expect(fsWriteToggle.checked).toBe(false);
    fsWriteToggle.checked = true;
    fsWriteToggle.dispatchEvent(new Event('change', { bubbles: true }));
    await flushPromises();

    expect(onTogglePermission).toHaveBeenCalledWith(id, 'fs_write', true);
    expect(container.querySelector(`[data-testid="ext-high-risk-banner-${id}"]`)).not.toBeNull();
    expect(
      container.querySelector(`[data-testid="ext-warning-${id}-fs_write"]`)?.textContent
    ).toContain('high risk');

    dispose();
    container.remove();
  });

  it('displays audit badge with denial count and expands audit trail entries', async () => {
    const id = 'noven.sample-wasm';
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(ExtensionsPermissionsPanel, {
          extensions: [makeExtension({ enabled: false })],
        }),
      container
    );

    expect(container.querySelector(`[data-testid="ext-status-${id}"]`)?.textContent).toBe(
      'disabled'
    );
    const badge = container.querySelector(
      `[data-testid="ext-audit-badge-${id}"]`
    ) as HTMLButtonElement;
    expect(badge.textContent).toContain('Audit trail: 2');
    expect(container.querySelector(`[data-testid="ext-audit-denied-${id}"]`)?.textContent).toBe(
      '1 denied'
    );
    expect(container.querySelector(`[data-testid="ext-audit-list-${id}"]`)).toBeNull();

    badge.click();
    await flushPromises();

    const entries = container.querySelectorAll(`[data-testid="ext-audit-entry-${id}"]`);
    expect(entries.length).toBe(2);
    expect(entries[0].textContent).toContain('[check_deny] network');
    expect(entries[1].textContent).toContain('[grant] fs_read');

    dispose();
    container.remove();
  });
});
