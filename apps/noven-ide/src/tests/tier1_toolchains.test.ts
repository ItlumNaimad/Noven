import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render } from 'solid-js/web';
import { createComponent } from 'solid-js';
import { CatalystWelcome } from '../components/CatalystWelcome';
import { ideApi } from '../services/ideApi';
import { ideStore } from '../stores/ideStore';
import type { Tier1PackStatus } from '../types/ide';
import {
  flushPromises,
  installJsdomPolyfills,
  resetIdeStoresForTest,
} from './testHelpers';

beforeAll(() => {
  installJsdomPolyfills();
});

beforeEach(async () => {
  await resetIdeStoresForTest();
});

const SAMPLE_PACK_STATUSES: Tier1PackStatus[] = [
  {
    pack: {
      id: 'godot-csharp',
      name: 'noven.pack.godot-csharp',
      display_name: 'Godot / C#',
      languages: ['C#', 'GDScript', '.tscn'],
      file_extensions: ['cs', 'gd', 'tscn'],
      lsp_transport: 'tcp://127.0.0.1:6005',
      dap_transport: 'tcp://127.0.0.1:6006 / netcoredbg',
      required_tools: ['dotnet', 'godot'],
      optional_tools: ['netcoredbg'],
      starter_template_id: 'godot-csharp-starter',
      starter_nvt_doc: '00-Architektura-Gry.nvt',
    },
    readiness: 'partial',
    detected_count: 1,
    total_tools: 3,
    tools: [
      { tool: 'dotnet', installed: true, path: 'C:/dotnet/dotnet.exe', version: '8.0.4' },
      { tool: 'godot', installed: false, path: null, version: null },
      { tool: 'netcoredbg', installed: false, path: null, version: null },
    ],
  },
  {
    pack: {
      id: 'cpp-cmake',
      name: 'noven.pack.cpp-cmake',
      display_name: 'C/C++ CMake',
      languages: ['C/C++23', 'CMake', 'Ninja'],
      file_extensions: ['cpp', 'hpp', 'cmake'],
      lsp_transport: 'stdio: clangd',
      dap_transport: 'stdio: lldb-dap',
      required_tools: ['cmake', 'ninja', 'clangd'],
      optional_tools: ['lldb-dap'],
      starter_template_id: 'cpp20-cmake-starter',
      starter_nvt_doc: '00-Specyfikacja-Native.nvt',
    },
    readiness: 'ready',
    detected_count: 3,
    total_tools: 4,
    tools: [
      { tool: 'cmake', installed: true, path: 'cmake', version: '3.29.0' },
      { tool: 'ninja', installed: true, path: 'ninja', version: '1.12.0' },
      { tool: 'clangd', installed: true, path: 'clangd', version: '18.1.0' },
      { tool: 'lldb-dap', installed: false, path: null, version: null },
    ],
  },
];

describe('Issue #33: Tier-1 pack status cards, compile_commands.json trigger, and starter creator', () => {
  it('renders detected pack readiness chips, triggers CMake compile_commands.json, and scaffolds starter templates', async () => {
    vi.spyOn(ideApi, 'detectTier1Toolchains').mockResolvedValue(SAMPLE_PACK_STATUSES);
    vi.spyOn(ideApi, 'pickWorkspaceFolder').mockResolvedValue('C:/Projects/NewStarter');
    const cmakeSpy = vi.spyOn(ideApi, 'generateCmakeCompileCommands').mockResolvedValue({
      ok: true,
      command_line: 'cmake -S C:/Projects/NewStarter -B C:/Projects/NewStarter/build -DCMAKE_EXPORT_COMPILE_COMMANDS=ON',
      args: ['-S', 'C:/Projects/NewStarter'],
      compile_commands_path: 'C:/Projects/NewStarter/build/compile_commands.json',
      stdout: 'ok',
      stderr: '',
      error: null,
    });
    const scaffoldSpy = vi.spyOn(ideApi, 'scaffoldTier1Starter').mockResolvedValue({
      template_id: 'godot-csharp-starter',
      project_name: 'NewStarter',
      target_dir: 'C:/Projects/NewStarter',
      nvt_doc_path: 'C:/Projects/NewStarter/00-Architektura-Gry.nvt',
      files_created: ['C:/Projects/NewStarter/project.godot', 'C:/Projects/NewStarter/00-Architektura-Gry.nvt'],
    });
    const openWsSpy = vi.spyOn(ideStore, 'openWorkspace').mockResolvedValue(undefined);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const dispose = render(() => createComponent(CatalystWelcome, {}), container);
    await flushPromises(6);

    expect(container.querySelector('[data-testid="tier1-status-godot-csharp"]')?.textContent).toContain('partial (1/3)');
    expect(container.querySelector('[data-testid="tier1-status-cpp-cmake"]')?.textContent).toContain('ready (3/4)');

    // 1-click compile_commands.json trigger
    (container.querySelector('[data-testid="generate-compile-commands-btn"]') as HTMLButtonElement).click();
    await flushPromises(4);
    expect(cmakeSpy).toHaveBeenCalledWith('C:/Projects/NewStarter', undefined, undefined);
    expect(container.querySelector('[data-testid="tier1-pack-feedback"]')?.textContent).toContain('compile_commands.json');

    // Create Starter trigger
    (container.querySelector('[data-testid="create-starter-godot-csharp"]') as HTMLButtonElement).click();
    await flushPromises(4);
    expect(scaffoldSpy).toHaveBeenCalledWith('godot-csharp-starter', 'C:/Projects/NewStarter', undefined);
    expect(openWsSpy).toHaveBeenCalledWith('C:/Projects/NewStarter', null, 'full');

    dispose();
    container.remove();
  });
});
