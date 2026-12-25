import { describe, it, expect, beforeAll, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import {
  MarketplacePanel,
  type MarketplaceItem,
} from '../components/MarketplacePanel';
import { flushPromises, installJsdomPolyfills } from './testHelpers';

beforeAll(() => {
  installJsdomPolyfills();
});

const SAMPLE_ITEMS: MarketplaceItem[] = [
  {
    id: 'noven.pack.godot-csharp',
    name: 'Godot & C# Pack',
    publisher: 'Noven Team',
    version: '1.0.0',
    description: 'GDScript and C# toolchain support',
    category: 'language_pack',
    trust_level: 'verified',
    downloads: 1200,
  },
  {
    id: 'community.theme.obsidian-amber',
    name: 'Obsidian Amber',
    publisher: 'alice',
    version: '0.4.0',
    description: 'Warm dark theme for NovumText',
    category: 'theme',
    trust_level: 'community',
    downloads: 340,
  },
  {
    id: 'local.nord-declarative',
    name: 'Nord Declarative',
    publisher: 'local',
    version: '1.1.0',
    description: 'Imported declarative theme from VSIX',
    category: 'theme',
    trust_level: 'local_unverified',
  },
];

describe('Issue #38: MarketplacePanel search, trust badges, install & declarative VSIX import', () => {
  it('renders trust badges, filters by search and category, and fires install & VSIX import callbacks', async () => {
    const onInstall = vi.fn().mockResolvedValue(undefined);
    const onImportVsix = vi.fn().mockResolvedValue(undefined);
    const onSearch = vi.fn();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(MarketplacePanel, {
          items: SAMPLE_ITEMS,
          installedIds: ['local.nord-declarative'],
          onInstall,
          onImportVsix,
          onSearch,
        }),
      container
    );
    await flushPromises();

    // All 3 items render with exact trust badge labels
    const cards = container.querySelectorAll('[data-testid="marketplace-item-card"]');
    expect(cards.length).toBe(3);

    const badges = Array.from(
      container.querySelectorAll('[data-testid="marketplace-trust-badge"]')
    ).map((el) => el.textContent?.trim());
    expect(badges).toEqual(['Verified', 'Community', 'local_unverified']);

    // Installed item button is disabled and shows Installed
    const localBtn = container.querySelector(
      '[data-testid="marketplace-install-btn"][data-package-id="local.nord-declarative"]'
    ) as HTMLButtonElement;
    expect(localBtn.disabled).toBe(true);
    expect(localBtn.textContent?.trim()).toBe('Installed');

    // Category filter -> Themes shows only 2 items
    (container.querySelector('[data-testid="marketplace-filter-theme"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(container.querySelectorAll('[data-testid="marketplace-item-card"]').length).toBe(2);
    expect(onSearch).toHaveBeenCalledWith('', 'theme');

    // Search input narrows to Obsidian Amber
    const searchInput = container.querySelector(
      '[data-testid="marketplace-search-input"]'
    ) as HTMLInputElement;
    searchInput.value = 'obsidian';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushPromises();
    expect(container.querySelectorAll('[data-testid="marketplace-item-card"]').length).toBe(1);
    expect(onSearch).toHaveBeenCalledWith('obsidian', 'theme');

    // Clicking Install triggers callback with item
    (
      container.querySelector(
        '[data-testid="marketplace-install-btn"][data-package-id="community.theme.obsidian-amber"]'
      ) as HTMLButtonElement
    ).click();
    await flushPromises();
    expect(onInstall).toHaveBeenCalledWith(SAMPLE_ITEMS[1]);
    expect(container.querySelector('[data-testid="marketplace-feedback"]')?.textContent).toContain(
      'Installed Obsidian Amber'
    );

    // Search with no matches shows empty state
    searchInput.value = 'nonexistent-xyz';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    await flushPromises();
    expect(container.querySelector('[data-testid="marketplace-empty"]')).not.toBeNull();

    // Import declarative .vsix button invokes callback
    (container.querySelector('[data-testid="marketplace-import-vsix-btn"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(onImportVsix).toHaveBeenCalledTimes(1);

    dispose();
    container.remove();
  });

  it('surfaces import rejection error feedback cleanly', async () => {
    const onImportVsix = vi
      .fn()
      .mockRejectedValue(new Error('Rejected executable/script file .js'));

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(MarketplacePanel, {
          items: SAMPLE_ITEMS,
          onImportVsix,
        }),
      container
    );
    await flushPromises();

    (container.querySelector('[data-testid="marketplace-import-vsix-btn"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(container.querySelector('[data-testid="marketplace-feedback"]')?.textContent).toContain(
      'Rejected executable/script file .js'
    );

    dispose();
    container.remove();
  });
});
