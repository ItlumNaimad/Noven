import { describe, it, expect, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import {
  SearchPanel,
  groupSearchHits,
  splitMatchSnippet,
  type WorkspaceSearchHit,
  type WorkspaceSearchResult,
} from '../components/SearchPanel';
import { flushPromises } from './testHelpers';

const SAMPLE_HITS: WorkspaceSearchHit[] = [
  {
    file_path: 'C:/repo/src/lib.rs',
    rel_path: 'src/lib.rs',
    line: 4,
    col: 8,
    line_text: 'pub fn search_workspace() {}',
    match_len: 6,
  },
  {
    file_path: 'C:/repo/src/lib.rs',
    rel_path: 'src/lib.rs',
    line: 12,
    col: 5,
    line_text: 'let search = true;',
    match_len: 6,
  },
  {
    file_path: 'C:/repo/src/ui.tsx',
    rel_path: 'src/ui.tsx',
    line: 20,
    col: 12,
    line_text: '// trigger Search panel',
    match_len: 6,
  },
];

describe('SearchPanel helpers', () => {
  it('groups search hits by rel_path preserving order', () => {
    const groups = groupSearchHits(SAMPLE_HITS);
    expect(groups).toHaveLength(2);
    expect(groups[0].rel_path).toBe('src/lib.rs');
    expect(groups[0].hits).toHaveLength(2);
    expect(groups[1].rel_path).toBe('src/ui.tsx');
    expect(groups[1].hits).toHaveLength(1);
  });

  it('splits match snippets accurately including Unicode and out-of-bounds cases', () => {
    expect(splitMatchSnippet('pub fn search_workspace() {}', 8, 6)).toEqual({
      before: 'pub fn ',
      match: 'search',
      after: '_workspace() {}',
    });

    expect(splitMatchSnippet('Głośne echo w jaskini', 1, 6)).toEqual({
      before: '',
      match: 'Głośne',
      after: ' echo w jaskini',
    });

    expect(splitMatchSnippet('abc', 99, 2)).toEqual({
      before: 'abc',
      match: '',
      after: '',
    });

    expect(splitMatchSnippet('abc', 1, 0)).toEqual({
      before: 'abc',
      match: '',
      after: '',
    });
  });
});

describe('SearchPanel component (Issue #56)', () => {
  it('renders grouped results with highlighted match snippets, truncation notice, and click-to-jump', async () => {
    const onOpenHit = vi.fn();
    const initialResults: WorkspaceSearchResult = {
      hits: SAMPLE_HITS,
      files_scanned: 14,
      truncated: true,
    };

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(SearchPanel, {
          rootPath: 'C:/repo',
          initialResults,
          initialQuery: 'search',
          onOpenHit,
        }),
      container
    );

    const groups = container.querySelectorAll('[data-testid="search-file-group"]');
    expect(groups.length).toBe(2);
    expect(groups[0].getAttribute('data-rel-path')).toBe('src/lib.rs');
    expect(groups[1].getAttribute('data-rel-path')).toBe('src/ui.tsx');

    expect(container.querySelector('[data-testid="workspace-search-summary"]')?.textContent).toContain(
      '3 hits in 2 files'
    );
    expect(container.querySelector('[data-testid="workspace-search-truncated"]')).not.toBeNull();

    const marks = container.querySelectorAll('[data-testid="search-hit-match"]');
    expect(marks.length).toBe(3);
    expect(marks[0].textContent).toBe('search');
    expect(marks[2].textContent).toBe('Search');

    const hitRows = container.querySelectorAll('[data-testid="search-hit-row"]');
    (hitRows[1] as HTMLButtonElement).click();
    expect(onOpenHit).toHaveBeenCalledWith('C:/repo/src/lib.rs', 12, 5);

    // Collapsing first file group hides its 2 hits
    const headers = container.querySelectorAll('[data-testid="search-file-group-header"]');
    (headers[0] as HTMLButtonElement).click();
    await flushPromises();
    expect(container.querySelectorAll('[data-testid="search-hit-row"]').length).toBe(1);

    dispose();
    container.remove();
  });

  it('passes case-sensitive, whole-word, and extension filter options to onSearch', async () => {
    const onSearch = vi.fn(async () => ({
      hits: [SAMPLE_HITS[0]],
      files_scanned: 3,
      truncated: false,
    }));

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(SearchPanel, {
          rootPath: 'C:/repo',
          onOpenHit: vi.fn(),
          onSearch,
          debounceMs: 0,
        }),
      container
    );

    const input = container.querySelector('[data-testid="workspace-search-input"]') as HTMLInputElement;
    const extInput = container.querySelector('[data-testid="workspace-search-ext"]') as HTMLInputElement;
    const caseBtn = container.querySelector('[data-testid="search-toggle-case"]') as HTMLButtonElement;
    const wordBtn = container.querySelector('[data-testid="search-toggle-word"]') as HTMLButtonElement;

    extInput.value = 'rs, ts';
    extInput.dispatchEvent(new Event('input', { bubbles: true }));

    input.value = 'search';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flushPromises(4);

    expect(onSearch).toHaveBeenLastCalledWith({
      rootPath: 'C:/repo',
      query: 'search',
      caseSensitive: false,
      wholeWord: false,
      extensionFilter: 'rs, ts',
      maxResults: 200,
    });

    caseBtn.click();
    await flushPromises(4);
    expect(caseBtn.getAttribute('aria-pressed')).toBe('true');
    expect(onSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ caseSensitive: true, wholeWord: false })
    );

    wordBtn.click();
    await flushPromises(4);
    expect(wordBtn.getAttribute('aria-pressed')).toBe('true');
    expect(onSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ caseSensitive: true, wholeWord: true })
    );

    dispose();
    container.remove();
  });

  it('shows empty workspace guidance when rootPath is absent and displays search errors', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const disposeNoRoot = render(
      () =>
        createComponent(SearchPanel, {
          rootPath: null,
          onOpenHit: vi.fn(),
        }),
      container
    );
    expect(container.textContent).toContain('Open a workspace folder to search files.');
    disposeNoRoot();

    const failingSearch = vi.fn(async () => {
      throw new Error('Permission denied');
    });
    const disposeErr = render(
      () =>
        createComponent(SearchPanel, {
          rootPath: 'C:/repo',
          initialQuery: 'boom',
          onOpenHit: vi.fn(),
          onSearch: failingSearch,
          debounceMs: 0,
        }),
      container
    );
    const input = container.querySelector('[data-testid="workspace-search-input"]') as HTMLInputElement;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await flushPromises(4);
    expect(container.querySelector('[data-testid="workspace-search-error"]')?.textContent).toContain(
      'Permission denied'
    );
    disposeErr();
    container.remove();
  });
});
