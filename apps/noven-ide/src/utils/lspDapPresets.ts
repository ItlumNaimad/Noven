import type { DapSessionConfig, LspSessionConfig } from '../types/ide';

export type OutputChannel = 'all' | 'lsp' | 'dap' | 'bridge' | 'pty';

export interface OutputLogEntry {
  id: string;
  raw: string;
  channel: Exclude<OutputChannel, 'all'>;
  timestamp: string | null;
  message: string;
}

export type LspPresetId = 'rust' | 'godot4' | 'cpp20' | 'go';
export type DapPresetId = 'godot4' | 'cpp20' | 'go';

export interface LspPreset {
  id: LspPresetId;
  label: string;
  description: string;
  config: LspSessionConfig;
}

export interface DapPreset {
  id: DapPresetId;
  label: string;
  description: string;
  config: DapSessionConfig;
}

export const OUTPUT_CHANNELS: ReadonlyArray<{ id: OutputChannel; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'lsp', label: 'LSP' },
  { id: 'dap', label: 'DAP' },
  { id: 'bridge', label: 'Bridge' },
  { id: 'pty', label: 'PTY' },
];

export const LSP_PRESETS: ReadonlyArray<LspPreset> = [
  {
    id: 'rust',
    label: 'Rust (rust-analyzer)',
    description: 'Stdio LSP via rust-analyzer',
    config: {
      session_id: 'lsp-rust',
      language: 'rust',
      transport: {
        kind: 'stdio',
        command: 'rust-analyzer',
        args: [],
      },
    },
  },
  {
    id: 'godot4',
    label: 'Godot 4 LSP (:6005)',
    description: 'TCP LSP on 127.0.0.1:6005',
    config: {
      session_id: 'lsp-godot4',
      language: 'gdscript',
      transport: {
        kind: 'tcp',
        host: '127.0.0.1',
        port: 6005,
      },
    },
  },
  {
    id: 'cpp20',
    label: 'C/C++20 (clangd)',
    description: 'Stdio LSP via clangd --background-index',
    config: {
      session_id: 'lsp-cpp20',
      language: 'cpp',
      transport: {
        kind: 'stdio',
        command: 'clangd',
        args: ['--background-index'],
      },
    },
  },
  {
    id: 'go',
    label: 'Go (gopls)',
    description: 'Stdio LSP via gopls',
    config: {
      session_id: 'lsp-go',
      language: 'go',
      transport: {
        kind: 'stdio',
        command: 'gopls',
        args: [],
      },
    },
  },
];

export const DAP_PRESETS: ReadonlyArray<DapPreset> = [
  {
    id: 'godot4',
    label: 'Godot 4 DAP (:6006)',
    description: 'TCP DAP on 127.0.0.1:6006',
    config: {
      session_id: 'dap-godot4',
      name: 'Godot 4 DAP',
      adapter: 'godot',
      transport: {
        kind: 'tcp',
        host: '127.0.0.1',
        port: 6006,
      },
    },
  },
  {
    id: 'cpp20',
    label: 'C/C++20 (lldb-dap)',
    description: 'Stdio DAP via lldb-dap',
    config: {
      session_id: 'dap-cpp20',
      name: 'C/C++20 lldb-dap',
      adapter: 'lldb',
      transport: {
        kind: 'stdio',
        command: 'lldb-dap',
        args: [],
      },
    },
  },
  {
    id: 'go',
    label: 'Go (dlv dap)',
    description: 'Stdio DAP via dlv dap',
    config: {
      session_id: 'dap-go',
      name: 'Go dlv dap',
      adapter: 'go',
      transport: {
        kind: 'stdio',
        command: 'dlv',
        args: ['dap'],
      },
    },
  },
];

function toFileUri(path: string): string {
  const norm = path.replace(/\\/g, '/');
  if (norm.startsWith('file://')) return norm;
  return norm.startsWith('/') ? `file://${norm}` : `file:///${norm}`;
}

export function buildLspSessionConfig(
  preset: LspPreset,
  workspacePath?: string | null
): LspSessionConfig {
  const base = preset.config;
  const transport =
    base.transport.kind === 'stdio'
      ? {
          kind: 'stdio' as const,
          command: base.transport.command,
          args: base.transport.args ? [...base.transport.args] : [],
          cwd: workspacePath ?? base.transport.cwd ?? null,
        }
      : {
          kind: 'tcp' as const,
          host: base.transport.host,
          port: base.transport.port,
        };

  return {
    session_id: base.session_id ?? null,
    language: base.language,
    root_uri: workspacePath ? toFileUri(workspacePath) : base.root_uri ?? null,
    transport,
  };
}

export function buildDapSessionConfig(
  preset: DapPreset,
  workspacePath?: string | null
): DapSessionConfig {
  const base = preset.config;
  const transport =
    base.transport.kind === 'stdio'
      ? {
          kind: 'stdio' as const,
          command: base.transport.command,
          args: base.transport.args ? [...base.transport.args] : [],
          cwd: workspacePath ?? base.transport.cwd ?? null,
        }
      : {
          kind: 'tcp' as const,
          host: base.transport.host,
          port: base.transport.port,
        };

  return {
    session_id: base.session_id ?? null,
    name: base.name,
    adapter: base.adapter,
    program: base.program ?? null,
    cwd: workspacePath ?? base.cwd ?? null,
    transport,
  };
}

function classifyTag(tag: string): Exclude<OutputChannel, 'all'> {
  const normalized = tag.trim().toLowerCase();
  if (normalized === 'lsp') return 'lsp';
  if (normalized === 'dap') return 'dap';
  if (normalized === 'pty') return 'pty';
  return 'bridge';
}

const KNOWN_CHANNEL_TAGS = new Set([
  'lsp',
  'dap',
  'pty',
  'bridge',
  'sync',
  'conflict',
  'lockguard',
  'workspace',
  'mode',
  'toolchains',
  'cmake',
  'catalyst',
  'marketplace',
]);

export function parseOutputLogEntry(raw: string, index = 0): OutputLogEntry {
  let rest = raw.trim();
  let timestamp: string | null = null;
  let channel: Exclude<OutputChannel, 'all'> = 'bridge';

  const firstBracket = rest.match(/^\[([^\]]+)\]\s*(.*)$/);
  if (firstBracket) {
    const candidate = firstBracket[1].trim();
    if (KNOWN_CHANNEL_TAGS.has(candidate.toLowerCase())) {
      channel = classifyTag(candidate);
      rest = firstBracket[2];
    } else {
      timestamp = candidate;
      rest = firstBracket[2];
      const secondBracket = rest.match(/^\[([^\]]+)\]\s*(.*)$/);
      if (secondBracket) {
        channel = classifyTag(secondBracket[1]);
        rest = secondBracket[2];
      }
    }
  }

  return {
    id: `log-${index}`,
    raw,
    channel,
    timestamp,
    message: rest || raw,
  };
}

export function filterOutputLogs(
  entries: ReadonlyArray<OutputLogEntry | string>,
  channel: OutputChannel,
  query = ''
): OutputLogEntry[] {
  const normalizedQuery = query.trim().toLowerCase();
  const parsed = entries.map((entry, idx) =>
    typeof entry === 'string' ? parseOutputLogEntry(entry, idx) : entry
  );

  return parsed.filter((entry) => {
    if (channel !== 'all' && entry.channel !== channel) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }
    return (
      entry.raw.toLowerCase().includes(normalizedQuery) ||
      entry.message.toLowerCase().includes(normalizedQuery) ||
      entry.channel.toLowerCase().includes(normalizedQuery)
    );
  });
}
