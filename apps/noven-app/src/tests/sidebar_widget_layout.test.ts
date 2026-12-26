/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const testsDir = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(testsDir, '..', '..');

const readAppFile = (relPath: string): string =>
  readFileSync(resolve(appRoot, relPath), 'utf8');

describe('Issue #74 sidebar, detached timer widget & CSP layout regressions', () => {
  it('DetachedTimerWindow uses single onMouseDown drag handler and ellipsized title', () => {
    const tsx = readAppFile('src/components/timer/DetachedTimerWindow.tsx');

    expect(tsx).not.toContain('data-tauri-drag-region');
    expect(tsx).not.toContain('onPointerDown');
    expect(tsx).toContain('timer-title-text');
    expect(tsx).toContain('title={fullTitle()}');
    expect(tsx).toContain('class="timer-detached-container" onMouseDown={handleDragStart}');
    expect(tsx).toContain('GripHorizontal');
    expect(tsx).toContain('timer-header-actions');
    expect(tsx).toContain('onMouseDown={(e) => e.stopPropagation()}');
  });

  it('timer.css ellipsizes long titles cleanly', () => {
    const css = readAppFile('src/styles/timer.css');

    expect(css).toContain('text-overflow: ellipsis');
    expect(css).toContain('white-space: nowrap');
  });

  it('sidebar.css bounds height and adds compact viewport rules', () => {
    const css = readAppFile('src/styles/sidebar.css');

    expect(css).toContain('max-height: 100vh');
    expect(css).toContain('min-height: 0');
    expect(css).toContain('@media (max-height: 760px)');
  });

  it('tauri.conf.json disables style-src asset CSP modification for CodeMirror styles', () => {
    const conf = JSON.parse(readAppFile('src-tauri/tauri.conf.json')) as {
      app?: {
        security?: {
          dangerousDisableAssetCspModification?: string[];
        };
      };
    };

    expect(conf.app?.security?.dangerousDisableAssetCspModification).toContain('style-src');
  });
});
