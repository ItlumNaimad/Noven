import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import {
  GitPanel,
  type GitChangesSummary,
  type GitPanelActions,
} from '../components/GitPanel';
import {
  flushPromises,
  installJsdomPolyfills,
  resetIdeStoresForTest,
} from './testHelpers';

function makeSummary(overrides: Partial<GitChangesSummary> = {}): GitChangesSummary {
  return {
    is_repo: true,
    branch: 'feat/git-panel',
    staged: [
      {
        rel_path: 'src/staged.ts',
        index_status: 'M',
        worktree_status: ' ',
        staged: true,
        untracked: false,
      },
    ],
    unstaged: [
      {
        rel_path: 'src/app.ts',
        index_status: ' ',
        worktree_status: 'M',
        staged: false,
        untracked: false,
      },
    ],
    untracked: [
      {
        rel_path: 'notes/new.nvt',
        index_status: '?',
        worktree_status: '?',
        staged: false,
        untracked: true,
      },
    ],
    ...overrides,
  };
}

function makeActions(summary: GitChangesSummary): GitPanelActions {
  return {
    listChanges: vi.fn(async () => summary),
    stageFile: vi.fn(async () => {}),
    unstageFile: vi.fn(async () => {}),
    discardFile: vi.fn(async () => {}),
    commitStaged: vi.fn(async () => 'abc1234'),
  };
}

beforeAll(() => {
  installJsdomPolyfills();
});

beforeEach(async () => {
  await resetIdeStoresForTest();
});

describe('Issue #57: GitPanel source control UI', () => {
  it('renders branch header, staged section, changes section, and refreshes on click', async () => {
    const initial = makeSummary();
    const refreshed = makeSummary({ branch: 'main', untracked: [] });
    const actions = makeActions(refreshed);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(GitPanel, {
          rootPath: 'C:/Projects/Noven',
          initialSummary: initial,
          actions,
        }),
      container
    );
    await flushPromises();

    expect(container.querySelector('[data-testid="git-branch-label"]')?.textContent).toContain(
      'feat/git-panel'
    );
    expect(container.querySelectorAll('[data-testid="git-staged-row"]').length).toBe(1);
    expect(container.querySelectorAll('[data-testid="git-change-row"]').length).toBe(2);

    (container.querySelector('[data-testid="git-refresh-btn"]') as HTMLButtonElement).click();
    await flushPromises();

    expect(actions.listChanges).toHaveBeenCalledWith('C:/Projects/Noven');
    expect(container.querySelector('[data-testid="git-branch-label"]')?.textContent).toContain(
      'main'
    );
    expect(container.querySelectorAll('[data-testid="git-change-row"]').length).toBe(1);

    dispose();
    container.remove();
  });

  it('invokes stage, unstage, discard, and diff callbacks with expected rel_path', async () => {
    const summary = makeSummary();
    const actions = makeActions(summary);
    const onOpenDiff = vi.fn();

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(GitPanel, {
          rootPath: 'C:/Projects/Noven',
          initialSummary: summary,
          actions,
          onOpenDiff,
        }),
      container
    );
    await flushPromises();

    const stagedRow = container.querySelector('[data-testid="git-staged-row"]')!;
    (stagedRow.querySelector('[data-testid="git-diff-btn"]') as HTMLButtonElement).click();
    expect(onOpenDiff).toHaveBeenCalledWith('src/staged.ts', true);

    (stagedRow.querySelector('[data-testid="git-unstage-btn"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(actions.unstageFile).toHaveBeenCalledWith('C:/Projects/Noven', 'src/staged.ts');

    const changeRow = container.querySelector('[data-testid="git-change-row"]')!;
    (changeRow.querySelector('[data-testid="git-diff-btn"]') as HTMLButtonElement).click();
    expect(onOpenDiff).toHaveBeenCalledWith('src/app.ts', false);

    (changeRow.querySelector('[data-testid="git-discard-btn"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(actions.discardFile).toHaveBeenCalledWith('C:/Projects/Noven', 'src/app.ts');

    (changeRow.querySelector('[data-testid="git-stage-btn"]') as HTMLButtonElement).click();
    await flushPromises();
    expect(actions.stageFile).toHaveBeenCalledWith('C:/Projects/Noven', 'src/app.ts');

    dispose();
    container.remove();
  });

  it('gates commit button, commits staged files, clears message, and refreshes', async () => {
    const actions = makeActions(makeSummary({ staged: [] }));
    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(GitPanel, {
          rootPath: 'C:/Projects/Noven',
          initialSummary: makeSummary(),
          actions,
        }),
      container
    );
    await flushPromises();

    const commitBtn = container.querySelector('[data-testid="git-commit-btn"]') as HTMLButtonElement;
    const input = container.querySelector('[data-testid="git-commit-input"]') as HTMLTextAreaElement;
    expect(commitBtn.disabled).toBe(true);

    input.value = 'feat: wire git panel';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushPromises();
    expect(commitBtn.disabled).toBe(false);

    commitBtn.click();
    await flushPromises();

    expect(actions.commitStaged).toHaveBeenCalledWith(
      'C:/Projects/Noven',
      'feat: wire git panel'
    );
    expect(input.value).toBe('');
    expect(container.querySelector('[data-testid="git-status-message"]')?.textContent).toContain(
      'Committed abc1234'
    );
    expect(commitBtn.disabled).toBe(true);

    dispose();
    container.remove();
  });

  it('shows error banner on action failure and renders non-repo fallback cleanly', async () => {
    const failingActions = makeActions(makeSummary());
    failingActions.commitStaged = vi.fn(async () => {
      throw new Error('pre-commit hook rejected');
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(
      () =>
        createComponent(GitPanel, {
          rootPath: 'C:/Projects/Noven',
          initialSummary: makeSummary(),
          actions: failingActions,
        }),
      container
    );
    await flushPromises();

    const input = container.querySelector('[data-testid="git-commit-input"]') as HTMLTextAreaElement;
    input.value = 'chore: test fail';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flushPromises();

    (container.querySelector('[data-testid="git-commit-btn"]') as HTMLButtonElement).click();
    await flushPromises();

    expect(container.querySelector('[data-testid="git-status-message"]')?.textContent).toContain(
      'pre-commit hook rejected'
    );

    dispose();
    container.remove();

    const nonRepoContainer = document.createElement('div');
    document.body.appendChild(nonRepoContainer);
    const disposeNonRepo = render(
      () =>
        createComponent(GitPanel, {
          rootPath: 'C:/Projects/NotARepo',
          initialSummary: {
            is_repo: false,
            branch: null,
            staged: [],
            unstaged: [],
            untracked: [],
          },
        }),
      nonRepoContainer
    );
    await flushPromises();

    expect(nonRepoContainer.querySelector('[data-testid="git-non-repo"]')).not.toBeNull();
    disposeNonRepo();
    nonRepoContainer.remove();
  });
});
