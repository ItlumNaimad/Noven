import { describe, expect, it } from 'vitest';
import appSource from '../App.tsx?raw';
import studioSource from '../components/StudioWorkspace.tsx?raw';
import toolOptionsSource from '../components/ToolOptionsBar.tsx?raw';

async function readPhotoCss(): Promise<string> {
  const fsSpec = 'node:fs';
  const pathSpec = 'node:path';
  const fs = (await import(/* @vite-ignore */ fsSpec)) as {
    readFileSync(path: string, encoding: 'utf-8'): string;
  };
  const path = (await import(/* @vite-ignore */ pathSpec)) as {
    resolve(...segments: string[]): string;
  };
  const cssRel = 'src/styles/photo.css';
  return fs.readFileSync(path.resolve(cssRel), 'utf-8');
}

describe('Photo shortcuts, selection, and settings regression (#81)', () => {
  it('photo.css defines slate, dark, and light themes with brighter Slate surround #181a20', async () => {
    const css = await readPhotoCss();

    expect(css).toMatch(/\[data-photo-theme=['"]slate['"]\]/);
    expect(css).toMatch(/\[data-photo-theme=['"]dark['"]\]/);
    expect(css).toMatch(/\[data-photo-theme=['"]light['"]\]/);
    expect(css).toContain('#181a20');
  });

  it('StudioWorkspace.tsx handles selection delete, drag, arrow nudge, brush brackets, and Ctrl shortcuts', () => {
    expect(studioSource).toContain('Delete');
    expect(studioSource).toContain('Backspace');
    expect(studioSource).toContain('handleDeleteSelection');
    expect(studioSource).toContain('KeyV');
    expect(studioSource).toContain('KeyM');
    expect(studioSource).toContain('move');
    expect(studioSource).toContain('marquee');
    expect(studioSource).toContain('isPointInSelection');
    expect(studioSource).toContain('ArrowUp');
    expect(studioSource).toContain('BracketLeft');
    expect(studioSource).toContain('BracketRight');
    expect(studioSource).toMatch(/KeyA|'a'|'A'/);
    expect(studioSource).toMatch(/KeyD|'d'|'D'/);
    expect(studioSource).toMatch(/KeyE|'e'|'E'/);
    expect(studioSource).toMatch(/KeyS|'s'|'S'/);
  });

  it('ToolOptionsBar.tsx renders photo-delete-selection-btn', () => {
    expect(toolOptionsSource).toContain('data-testid="photo-delete-selection-btn"');
  });

  it('App.tsx mounts PhotoSettingsModal, toggles it via Ctrl+Comma, and wires data-photo-theme and data-checkerboard', () => {
    expect(appSource).toContain('<PhotoSettingsModal');
    expect(appSource).toMatch(/Comma|','/);
    expect(appSource).toContain('!photoSettingsOpen()');
    expect(appSource).toContain('data-photo-theme');
    expect(appSource).toContain('data-checkerboard');
  });
});
