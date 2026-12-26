import { describe, expect, it } from 'vitest';

export interface PhotoLaunchOptions {
  filePath?: string | null;
  projectId?: string | null;
  newSize?: string | null;
}

const SUPPORTED_PHOTO_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.bmp',
  '.gif',
  '.tif',
  '.tiff',
  '.avif',
  '.ico',
  '.psd',
  '.nvp',
]);

/**
 * Mirrors `build_photo_cli_args` in `src-tauri/src/commands/photo_launcher.rs`.
 */
function buildPhotoCliArgs(options: PhotoLaunchOptions): string[] {
  const args: string[] = [];

  const file = options.filePath?.trim();
  if (file) {
    args.push('--open', file);
  }

  const project = options.projectId?.trim();
  if (project) {
    args.push('--project', project);
  }

  const size = options.newSize?.trim();
  if (size) {
    args.push('--new', size);
  }

  return args;
}

function getSafePhotoExtension(filePath: string): string | null {
  const trimmed = filePath.trim();
  if (!trimmed || trimmed.includes('\0')) {
    return null;
  }

  // Extract basename across both POSIX and Windows separators.
  const baseName = trimmed.split(/[\\/]/).pop() ?? '';
  const dotIndex = baseName.lastIndexOf('.');
  if (dotIndex <= 0 || dotIndex === baseName.length - 1) {
    return null;
  }

  return baseName.slice(dotIndex).toLowerCase();
}

function isSafePhotoPath(filePath: string | null | undefined): boolean {
  if (!filePath) {
    return false;
  }
  const ext = getSafePhotoExtension(filePath);
  return ext !== null && SUPPORTED_PHOTO_EXTENSIONS.has(ext);
}

describe('photo_launcher — CLI args contract', () => {
  it('returns empty args when no options are provided', () => {
    expect(buildPhotoCliArgs({})).toEqual([]);
    expect(
      buildPhotoCliArgs({ filePath: null, projectId: undefined, newSize: null }),
    ).toEqual([]);
  });

  it('skips empty and whitespace-only arguments', () => {
    expect(
      buildPhotoCliArgs({ filePath: '', projectId: '   ', newSize: '\t\n' }),
    ).toEqual([]);
  });

  it('emits --open, --project, and --new individually', () => {
    expect(buildPhotoCliArgs({ filePath: 'assets/hero.png' })).toEqual([
      '--open',
      'assets/hero.png',
    ]);
    expect(buildPhotoCliArgs({ projectId: 'proj-42' })).toEqual([
      '--project',
      'proj-42',
    ]);
    expect(buildPhotoCliArgs({ newSize: '1920x1080' })).toEqual([
      '--new',
      '1920x1080',
    ]);
  });

  it('emits flags in canonical order and trims surrounding whitespace', () => {
    expect(
      buildPhotoCliArgs({
        filePath: '  C:\\Images\\banner.webp  ',
        projectId: '  workspace-1 ',
        newSize: ' 1280x720 ',
      }),
    ).toEqual([
      '--open',
      'C:\\Images\\banner.webp',
      '--project',
      'workspace-1',
      '--new',
      '1280x720',
    ]);
  });

  it('handles partial combinations cleanly', () => {
    expect(
      buildPhotoCliArgs({ filePath: 'shot.jpg', projectId: 'p-1', newSize: '   ' }),
    ).toEqual(['--open', 'shot.jpg', '--project', 'p-1']);
    expect(
      buildPhotoCliArgs({ filePath: '', projectId: 'p-1', newSize: '800x600' }),
    ).toEqual(['--project', 'p-1', '--new', '800x600']);
  });
});

describe('photo_launcher — safe path extension filtering', () => {
  it('accepts supported image and project extensions case-insensitively', () => {
    const validPaths = [
      'photo.png',
      'C:\\Users\\dev\\Pictures\\cover.JPG',
      '/home/dev/art/mock.jpeg',
      'assets/banner.WebP',
      'sprite.bmp',
      'anim.gif',
      'scan.tif',
      'scan.tiff',
      'modern.avif',
      'app.ico',
      'layers.psd',
      'canvas.nvp',
    ];

    for (const path of validPaths) {
      expect(isSafePhotoPath(path), path).toBe(true);
    }
  });

  it('rejects executables, scripts, double extensions, and non-image files', () => {
    const rejectedPaths = [
      'malware.exe',
      'run.bat',
      'script.cmd',
      'launch.ps1',
      'hack.sh',
      'installer.msi',
      'payload.js',
      'photo.png.exe',
      'image.jpg.ps1',
      'notes.txt',
      'report.pdf',
      'vector.svg',
      'README',
      '.png',
      'folder.png/file',
      'trailing.',
      'null\0.png',
      '   ',
      '',
      null,
      undefined,
    ];

    for (const path of rejectedPaths) {
      expect(isSafePhotoPath(path), String(path)).toBe(false);
    }
  });
});
