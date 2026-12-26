import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ideApi } from '../services/ideApi';
import { ideStore } from '../stores/ideStore';
import type { WorkspaceTreeNode } from '../types/ide';
import {
  IDE_DEFAULT_TERMINAL_FONT_SIZE,
  IDE_DEFAULT_UI_ZOOM,
  clampIdeUiZoom,
  clampTerminalFontSize,
  loadIdeSessionState,
} from '../utils/idePersistence';
import { detectLanguageAdvisory } from '../utils/languageAdvisor';
import { flushPromises, makeSampleProjectContext, resetIdeStoresForTest } from './testHelpers';

describe('Sprint 7 — Language Advisor, Persistence Clamps & IDE Store', () => {
  beforeEach(async () => {
    await resetIdeStoresForTest();
  });

  describe('detectLanguageAdvisory', () => {
    it('detects Python, Rust, Kotlin, Dockerfile, and shebang scripts accurately', () => {
      const py = detectLanguageAdvisory('src/app.py');
      expect(py).not.toBeNull();
      expect(py?.id).toBe('python');
      expect(py?.supportedByEditor).toBe(false);
      expect(py?.linter.toLowerCase()).toContain('ruff');

      const rs = detectLanguageAdvisory('crates/core/src/lib.rs');
      expect(rs).not.toBeNull();
      expect(rs?.id).toBe('rust');
      expect(rs?.supportedByEditor).toBe(true);
      expect(rs?.compilerOrLsp).toContain('rust-analyzer');

      const kt = detectLanguageAdvisory('android/MainActivity.kt');
      expect(kt).not.toBeNull();
      expect(kt?.id).toBe('kotlin');
      expect(kt?.supportedByEditor).toBe(false);

      const docker = detectLanguageAdvisory('deploy/Dockerfile');
      expect(docker).not.toBeNull();
      expect(docker?.id).toBe('dockerfile');
      expect(docker?.supportedByEditor).toBe(true);
      expect(docker?.recommendedPackId).toBe('go-devops');

      const pyShebang = detectLanguageAdvisory('bin/tool', '#!/usr/bin/env python3\nprint(1)');
      expect(pyShebang?.id).toBe('python');

      const shShebang = detectLanguageAdvisory('scripts/run', '#!/bin/bash\necho ok');
      expect(shShebang?.id).toBe('shell');
    });

    it('detects special build filenames and returns null for unknown binaries', () => {
      expect(detectLanguageAdvisory('CMakeLists.txt')?.id).toBe('cmake');
      expect(detectLanguageAdvisory('Makefile')?.id).toBe('makefile');
      expect(detectLanguageAdvisory('assets/data.bin')).toBeNull();
      expect(detectLanguageAdvisory('assets/sprite.bin', 'binary-bytes')).toBeNull();
    });
  });

  describe('clampIdeUiZoom & clampTerminalFontSize', () => {
    it('clamps UI zoom to 0.8..1.5 and terminal font size to 10..20', () => {
      expect(clampIdeUiZoom(0.2)).toBe(0.8);
      expect(clampIdeUiZoom(1.234)).toBe(1.23);
      expect(clampIdeUiZoom(2.5)).toBe(1.5);
      expect(clampIdeUiZoom(Number.NaN)).toBe(IDE_DEFAULT_UI_ZOOM);

      expect(clampTerminalFontSize(4)).toBe(10);
      expect(clampTerminalFontSize(13.6)).toBe(14);
      expect(clampTerminalFontSize(40)).toBe(20);
      expect(clampTerminalFontSize(Number.POSITIVE_INFINITY)).toBe(
        IDE_DEFAULT_TERMINAL_FONT_SIZE
      );
    });
  });

  describe('openWorkspace & removeRecentWorkspace', () => {
    it('immediately clears stale tree and loads the new tree even when fetchProjectContext rejects', async () => {
      const oldTree: WorkspaceTreeNode[] = [
        {
          name: 'old.rs',
          path: 'C:/Old/old.rs',
          rel_path: 'old.rs',
          is_dir: false,
          children: [],
        },
      ];
      const newTree: WorkspaceTreeNode[] = [
        {
          name: 'main.py',
          path: 'C:/New/main.py',
          rel_path: 'main.py',
          is_dir: false,
          children: [],
        },
      ];

      ideStore.setWorkspacePath('C:/Old');
      vi.spyOn(ideApi, 'listWorkspaceTree').mockImplementation(async (root) =>
        root === 'C:/Old' ? oldTree : newTree
      );
      vi.spyOn(ideApi, 'getWorkspaceGitStatus').mockResolvedValue({
        is_repo: false,
        branch: null,
        modified_files: [],
        untracked_files: [],
        file_statuses: {},
      });
      vi.spyOn(ideApi, 'scanTodoNoven').mockResolvedValue([]);
      vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([]);

      await ideStore.refreshWorkspaceFiles('C:/Old');
      expect(ideStore.workspaceTree()).toEqual(oldTree);

      vi.spyOn(ideApi, 'fetchProjectContext').mockRejectedValue(
        new Error('Noven App offline')
      );

      const revBefore = ideStore.workspaceSwitchRevision();
      const pending = ideStore.openWorkspace('C:/New', 'proj-new', 'full');

      // Stale tree cleared synchronously before async calls finish
      expect(ideStore.workspaceTree()).toEqual([]);
      expect(ideStore.workspaceSwitchRevision()).toBe(revBefore + 1);

      await pending;
      expect(ideStore.workspaceTree()).toEqual(newTree);
    });

    it('loads the new tree even when fetchProjectContext hangs indefinitely', async () => {
      const newTree: WorkspaceTreeNode[] = [
        {
          name: 'index.ts',
          path: 'C:/HangTest/index.ts',
          rel_path: 'index.ts',
          is_dir: false,
          children: [],
        },
      ];

      vi.spyOn(ideApi, 'listWorkspaceTree').mockResolvedValue(newTree);
      vi.spyOn(ideApi, 'getWorkspaceGitStatus').mockResolvedValue({
        is_repo: false,
        branch: null,
        modified_files: [],
        untracked_files: [],
        file_statuses: {},
      });
      vi.spyOn(ideApi, 'scanTodoNoven').mockResolvedValue([]);
      vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([]);
      vi.spyOn(ideApi, 'fetchProjectContext').mockImplementation(
        () => new Promise(() => {})
      );

      void ideStore.openWorkspace('C:/HangTest', 'proj-hang', 'full');
      await flushPromises();

      expect(ideStore.workspacePath()).toBe('C:/HangTest');
      expect(ideStore.workspaceTree()).toEqual(newTree);
    });

    it('discovers project_dir from fetchProjectContext when workspacePath is null', async () => {
      const discoveredTree: WorkspaceTreeNode[] = [
        {
          name: 'PlayerController.cs',
          path: 'C:/Projects/LightlessVR/PlayerController.cs',
          rel_path: 'PlayerController.cs',
          is_dir: false,
          children: [],
        },
      ];

      vi.spyOn(ideApi, 'fetchProjectContext').mockResolvedValue({
        project_id: 'proj-godot-1',
        context: makeSampleProjectContext(),
        sync: {
          status: 'online',
          outbox_count: 0,
          conflict_count: 0,
          api_port: 48901,
          last_error: null,
        },
        conflicts: [],
      });
      vi.spyOn(ideApi, 'listWorkspaceTree').mockResolvedValue(discoveredTree);
      vi.spyOn(ideApi, 'getWorkspaceGitStatus').mockResolvedValue({
        is_repo: false,
        branch: null,
        modified_files: [],
        untracked_files: [],
        file_statuses: {},
      });
      vi.spyOn(ideApi, 'scanTodoNoven').mockResolvedValue([]);
      vi.spyOn(ideApi, 'listActiveLocks').mockResolvedValue([]);

      await ideStore.openWorkspace(null, 'proj-godot-1', 'full');

      expect(ideStore.workspacePath()).toBe('C:/Projects/LightlessVR');
      expect(ideStore.workspaceTree()).toEqual(discoveredTree);
    });

    it('removes a recent workspace case-insensitively and persists the change', () => {
      ideStore.setRecentWorkspaces([
        {
          id: 'ws-a',
          name: 'Alpha',
          path: 'C:\\Projects\\Alpha',
          stack: 'Rust',
          lastOpened: 'Today',
          preferredMode: 'full',
          projectId: null,
        },
        {
          id: 'ws-b',
          name: 'Beta',
          path: 'C:\\Projects\\Beta',
          stack: 'Go',
          lastOpened: 'Yesterday',
          preferredMode: 'lite',
          projectId: null,
        },
      ]);

      ideStore.removeRecentWorkspace('c:/projects/alpha/');

      expect(ideStore.recentWorkspaces()).toHaveLength(1);
      expect(ideStore.recentWorkspaces()[0].id).toBe('ws-b');
      expect(loadIdeSessionState().recentWorkspaces).toHaveLength(1);
      expect(loadIdeSessionState().recentWorkspaces[0].id).toBe('ws-b');
    });
  });

  describe('persisted Sprint 7 settings setters', () => {
    it('clamps and persists uiZoom, editorFontSize, terminalFontSize, and toggles', () => {
      ideStore.setUiZoom(1.8);
      ideStore.setEditorFontSize(24);
      ideStore.setTerminalFontSize(8);
      ideStore.setShowTabs(false);
      ideStore.setShowStatusBar(false);
      ideStore.setEditorWordWrap(false);
      ideStore.setEditorLineNumbers(false);
      ideStore.setTerminalCursorBlink(false);
      ideStore.setShowLanguageSuggestions(false);
      ideStore.setEditorFontFamily('Fira Code');
      ideStore.setTerminalFontFamily('Cascadia Mono');

      expect(ideStore.uiZoom()).toBe(1.5);
      expect(ideStore.editorFontSize()).toBe(24);
      expect(ideStore.terminalFontSize()).toBe(10);

      const saved = loadIdeSessionState();
      expect(saved.uiZoom).toBe(1.5);
      expect(saved.editorFontSize).toBe(24);
      expect(saved.terminalFontSize).toBe(10);
      expect(saved.showTabs).toBe(false);
      expect(saved.showStatusBar).toBe(false);
      expect(saved.editorWordWrap).toBe(false);
      expect(saved.editorLineNumbers).toBe(false);
      expect(saved.terminalCursorBlink).toBe(false);
      expect(saved.showLanguageSuggestions).toBe(false);
      expect(saved.editorFontFamily).toBe('Fira Code');
      expect(saved.terminalFontFamily).toBe('Cascadia Mono');
    });
  });
});
