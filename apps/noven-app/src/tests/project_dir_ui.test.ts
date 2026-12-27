import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createRoot, createSignal } from 'solid-js';
import createModalSource from '../components/project/CreateProjectModal.tsx?raw';
import editModalSource from '../components/project/EditProjectModal.tsx?raw';
import type { Project } from '../types/kanban';

const invokeMock = vi.fn();
const toastErrorMock = vi.fn();
const toastSuccessMock = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

vi.mock('../services/toastStore', () => ({
  toastStore: {
    error: (...args: unknown[]) => toastErrorMock(...args),
    success: (...args: unknown[]) => toastSuccessMock(...args),
    info: vi.fn(),
    warning: vi.fn(),
    add: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
  },
}));

import { invoke } from '@tauri-apps/api/core';
import { toastStore } from '../services/toastStore';

/**
 * Mirrors `handlePickDirectory` and `handleSubmit` directory logic shared by
 * `CreateProjectModal.tsx` and `EditProjectModal.tsx` (verified via `?raw`
 * contract assertions below since `vite-plugin-solid` emits `@solid-refresh`
 * when importing `.tsx` directly under Vitest).
 */
function createProjectDirController(initialDir = '') {
  const [projectDir, setProjectDir] = createSignal(initialDir);
  const [isPickingDir, setIsPickingDir] = createSignal(false);

  const handlePickDirectory = async () => {
    if (isPickingDir()) return;
    setIsPickingDir(true);
    try {
      const selected = await invoke<string | null>('pick_directory');
      if (selected) {
        setProjectDir(selected);
      }
    } catch (err) {
      toastStore.error('Nie udało się otworzyć wyboru folderu.');
      void err;
    } finally {
      setIsPickingDir(false);
    }
  };

  const clearDirectory = () => setProjectDir('');

  const normalizeProjectDir = () => projectDir().trim() || null;

  const submitProject = async (mode: 'create' | 'edit', project?: Project | null) => {
    const normalizedDir = normalizeProjectDir();
    if (mode === 'create') {
      const created = await invoke<{ id?: string }>('create_project', {
        name: 'Demo',
        shortDesc: '',
        coverImage: null,
        projectDir: normalizedDir,
      });
      if (normalizedDir && created?.id) {
        await invoke('export_project_vault', {
          projectId: created.id,
          vaultDir: normalizedDir,
        });
      }
      return normalizedDir;
    }

    if (!project) return null;
    await invoke('update_project', {
      id: project.id,
      name: project.name,
      shortDesc: project.short_desc,
      color: project.color,
      coverImage: project.cover_image ?? null,
      projectDir: normalizedDir,
    });
    if (normalizedDir) {
      await invoke('export_project_vault', {
        projectId: project.id,
        vaultDir: normalizedDir,
      });
    }
    return normalizedDir;
  };

  return {
    projectDir,
    setProjectDir,
    isPickingDir,
    handlePickDirectory,
    clearDirectory,
    normalizeProjectDir,
    submitProject,
  };
}

describe('CreateProjectModal & EditProjectModal — Project Dir UX contract', () => {
  it('mentions Noven IDE in label/helper and preserves SolidJS & icon conventions', () => {
    for (const [name, source] of [
      ['CreateProjectModal', createModalSource],
      ['EditProjectModal', editModalSource],
    ] as const) {
      expect(source, `${name} label`).toContain(
        'Katalog Projektu (Vault / Git / Noven IDE)'
      );
      expect(source, `${name} helper text`).toContain('Noven IDE');
      expect(source, `${name} clear Show guard`).toContain(
        '<Show when={projectDir().trim()}>'
      );
      expect(source, `${name} clear button label`).toContain('Wyczyść');
      expect(source, `${name} clear action`).toContain("onClick={() => setProjectDir('')}");
      expect(source, `${name} picking guard signal`).toContain(
        'const [isPickingDir, setIsPickingDir] = createSignal(false);'
      );
      expect(source, `${name} double-open guard`).toContain('if (isPickingDir()) return;');
      expect(source, `${name} disabled browse button`).toContain(
        'disabled={isPickingDir()}'
      );
      expect(source, `${name} error toast`).toContain(
        "toastStore.error('Nie udało się otworzyć wyboru folderu.');"
      );
      expect(source, `${name} trimmed normalizedDir`).toContain(
        'const normalizedDir = projectDir().trim() || null;'
      );
      expect(source, `${name} submits normalizedDir`).toContain(
        'projectDir: normalizedDir,'
      );
      expect(source, `${name} exports normalizedDir`).toContain(
        'vaultDir: normalizedDir,'
      );
      expect(source, `${name} FolderOpen icon`).toContain('FolderOpen');
      expect(source, `${name} X icon`).toContain('X');
      expect(source, `${name} no props destructuring`).not.toMatch(
        /Modal:\s*Component<[^>]+>\s*=\s*\(\s*\{/
      );
      expect(source, `${name} no unsafe innerHTML`).not.toContain('innerHTML');
    }
  });

  it('guards export_project_vault on normalizedDir and resets EditProjectModal when project is null', () => {
    expect(createModalSource).toContain('if (normalizedDir && created?.id)');
    expect(editModalSource).toContain('if (normalizedDir) {');
    expect(editModalSource).toMatch(/else\s*\{[\s\S]*?setProjectDir\(''\);/);
  });
});

describe('Project Dir reactive behavior (mocked Tauri invoke & toastStore)', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    toastErrorMock.mockReset();
    toastSuccessMock.mockReset();
  });

  it('picking directory updates state and prevents double-opening native dialog', async () => {
    await createRoot(async (dispose) => {
      const ctrl = createProjectDirController('');
      let resolvePick!: (val: string | null) => void;
      invokeMock.mockImplementationOnce(
        () =>
          new Promise<string | null>((resolve) => {
            resolvePick = resolve;
          })
      );

      const first = ctrl.handlePickDirectory();
      const second = ctrl.handlePickDirectory();
      expect(ctrl.isPickingDir()).toBe(true);
      expect(invokeMock).toHaveBeenCalledTimes(1);
      expect(invokeMock).toHaveBeenCalledWith('pick_directory');

      resolvePick('  C:\\Projects\\NovenDemo  ');
      await Promise.all([first, second]);

      expect(ctrl.isPickingDir()).toBe(false);
      expect(ctrl.projectDir()).toBe('  C:\\Projects\\NovenDemo  ');
      expect(ctrl.normalizeProjectDir()).toBe('C:\\Projects\\NovenDemo');
      dispose();
    });
  });

  it('clearing directory removes it and submitting empty/whitespace sends null without vault export', async () => {
    await createRoot(async (dispose) => {
      const ctrl = createProjectDirController('C:\\Old\\Path');
      ctrl.clearDirectory();
      expect(ctrl.projectDir()).toBe('');

      ctrl.setProjectDir('   ');
      invokeMock.mockResolvedValueOnce({ id: 'p-1' });
      const createdDir = await ctrl.submitProject('create');
      expect(createdDir).toBeNull();
      expect(invokeMock).toHaveBeenCalledWith('create_project', {
        name: 'Demo',
        shortDesc: '',
        coverImage: null,
        projectDir: null,
      });
      expect(invokeMock).not.toHaveBeenCalledWith(
        'export_project_vault',
        expect.anything()
      );

      invokeMock.mockReset();
      const proj: Project = {
        id: 'proj-1',
        name: 'Noven',
        short_desc: 'Test',
        color: '#6366f1',
        project_dir: 'C:\\Old\\Path',
        cover_image: null,
      };
      invokeMock.mockResolvedValueOnce(undefined);
      const editedDir = await ctrl.submitProject('edit', proj);
      expect(editedDir).toBeNull();
      expect(invokeMock).toHaveBeenCalledWith('update_project', {
        id: 'proj-1',
        name: 'Noven',
        shortDesc: 'Test',
        color: '#6366f1',
        coverImage: null,
        projectDir: null,
      });
      expect(invokeMock).not.toHaveBeenCalledWith(
        'export_project_vault',
        expect.anything()
      );
      dispose();
    });
  });

  it('submitting non-empty path passes trimmed projectDir and triggers export_project_vault', async () => {
    await createRoot(async (dispose) => {
      const ctrl = createProjectDirController('  C:\\Repos\\NovenIDE  ');
      invokeMock.mockResolvedValueOnce({ id: 'p-42' });
      invokeMock.mockResolvedValueOnce(undefined);

      await ctrl.submitProject('create');
      expect(invokeMock).toHaveBeenNthCalledWith(1, 'create_project', {
        name: 'Demo',
        shortDesc: '',
        coverImage: null,
        projectDir: 'C:\\Repos\\NovenIDE',
      });
      expect(invokeMock).toHaveBeenNthCalledWith(2, 'export_project_vault', {
        projectId: 'p-42',
        vaultDir: 'C:\\Repos\\NovenIDE',
      });
      dispose();
    });
  });

  it('surfaces toast error when pick_directory throws without crashing or sticking guard', async () => {
    await createRoot(async (dispose) => {
      const ctrl = createProjectDirController('');
      invokeMock.mockRejectedValueOnce(new Error('dialog crashed'));

      await expect(ctrl.handlePickDirectory()).resolves.toBeUndefined();
      expect(toastErrorMock).toHaveBeenCalledTimes(1);
      expect(toastErrorMock).toHaveBeenCalledWith(
        'Nie udało się otworzyć wyboru folderu.'
      );
      expect(ctrl.isPickingDir()).toBe(false);
      expect(ctrl.projectDir()).toBe('');
      dispose();
    });
  });
});
