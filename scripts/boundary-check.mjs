#!/usr/bin/env node

/**
 * Noven Monorepo Boundary & Lock Conflict Checker
 *
 * Enforces:
 * 1. Active file/directory locks in NOVEN_LOCKS_DIR / ~/.noven/locks / %APPDATA%/noven/locks
 *    (supporting both { resource, until } and { path, expires_at, files } schemas + expired pruning).
 * 2. Declared agent scope (--scope / NOVEN_AGENT_SCOPE).
 * 3. Branch-implied domain isolation (ui/*, nvt/*, backend/*, mcp/*, docs/* and {tool}/{type}/*)
 *    unless --allow-multi-domain / NOVEN_ALLOW_MULTI_DOMAIN=1.
 * 4. Optional strict single-domain enforcement (--enforce-single-domain / NOVEN_ENFORCE_SINGLE_DOMAIN=1).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const DOMAIN_RULES = [
  {
    id: 'noven-app-backend',
    description: 'Noven App Tauri v2 / Rust backend',
    lockPrefix: 'apps/noven-app/src-tauri/',
    patterns: [/^apps\/noven-app\/src-tauri\/.+$/],
  },
  {
    id: 'noven-app-frontend',
    description: 'Noven App SolidJS frontend',
    lockPrefix: 'apps/noven-app/src/',
    patterns: [
      /^apps\/noven-app\/src\/.+$/,
      /^apps\/noven-app\/public\/.+$/,
      /^apps\/noven-app\/index\.html$/,
      /^apps\/noven-app\/vite\.config\.ts$/,
      /^apps\/noven-app\/vitest\.config\.ts$/,
      /^apps\/noven-app\/tsconfig(\.[^/]+)?\.json$/,
      /^apps\/noven-app\/package\.json$/,
    ],
  },
  {
    id: 'noven-ide-backend',
    description: 'Noven IDE Tauri v2 / Rust backend',
    lockPrefix: 'apps/noven-ide/src-tauri/',
    patterns: [/^apps\/noven-ide\/src-tauri\/.+$/],
  },
  {
    id: 'noven-ide-frontend',
    description: 'Noven IDE SolidJS frontend',
    lockPrefix: 'apps/noven-ide/src/',
    patterns: [
      /^apps\/noven-ide\/src\/.+$/,
      /^apps\/noven-ide\/public\/.+$/,
      /^apps\/noven-ide\/index\.html$/,
      /^apps\/noven-ide\/vite\.config\.ts$/,
      /^apps\/noven-ide\/vitest\.config\.ts$/,
      /^apps\/noven-ide\/tsconfig(\.[^/]+)?\.json$/,
      /^apps\/noven-ide\/package\.json$/,
    ],
  },
  {
    id: 'noven-photo-backend',
    description: 'Noven Photo Tauri v2 / Rust backend',
    lockPrefix: 'apps/noven-photo/src-tauri/',
    patterns: [/^apps\/noven-photo\/src-tauri\/.+$/],
  },
  {
    id: 'noven-photo-frontend',
    description: 'Noven Photo SolidJS frontend',
    lockPrefix: 'apps/noven-photo/src/',
    patterns: [
      /^apps\/noven-photo\/src\/.+$/,
      /^apps\/noven-photo\/public\/.+$/,
      /^apps\/noven-photo\/index\.html$/,
      /^apps\/noven-photo\/vite\.config\.ts$/,
      /^apps\/noven-photo\/vitest\.config\.ts$/,
      /^apps\/noven-photo\/tsconfig(\.[^/]+)?\.json$/,
      /^apps\/noven-photo\/package\.json$/,
    ],
  },
  {
    id: 'shared-rust-nvt',
    description: 'Shared NovumText parser/renderer Rust crate',
    lockPrefix: 'crates/noven-nvt-core/',
    patterns: [/^crates\/noven-nvt-core\/.+$/],
  },
  {
    id: 'shared-rust-core',
    description: 'Shared core contracts, locks, outbox & RO-SQLite Rust crate',
    lockPrefix: 'crates/noven-core/',
    patterns: [/^crates\/noven-core\/.+$/],
  },
  {
    id: 'shared-ui-tokens',
    description: 'Shared design tokens & .nvtheme validator package',
    lockPrefix: 'packages/noven-ui-tokens/',
    patterns: [/^packages\/noven-ui-tokens\/.+$/],
  },
  {
    id: 'shared-editor',
    description: 'Shared CodeMirror 6 NovenEditor package',
    lockPrefix: 'packages/noven-editor/',
    patterns: [/^packages\/noven-editor\/.+$/],
  },
  {
    id: 'marketplace-api',
    description: 'Noven Marketplace Axum API service',
    lockPrefix: 'services/marketplace-api/',
    patterns: [/^services\/marketplace-api\/.+$/],
  },
  {
    id: 'mcp-server',
    description: 'Noven MCP Server',
    lockPrefix: 'mcp-server/',
    patterns: [/^mcp-server\/.+$/],
  },
  {
    id: 'ci-infra',
    description: 'CI/CD workflows, hooks, verification scripts & root workspace manifests',
    lockPrefix: 'scripts/',
    patterns: [
      /^\.github\/.+$/,
      /^scripts\/.+$/,
      /^\.githooks\/.+$/,
      /^Cargo\.toml$/,
      /^Cargo\.lock$/,
      /^package\.json$/,
      /^package-lock\.json$/,
      /^tsconfig\.base\.json$/,
      /^\.gitignore$/,
      /^\.gitattributes$/,
    ],
  },
  {
    id: 'docs-agents',
    description: 'Documentation, agent protocols & NovumText documents',
    lockPrefix: 'docs/',
    patterns: [
      /^docs\/.+$/,
      /^\.agents\/.+$/,
      /^README\.md$/,
      /^CHANGELOG\.md$/,
      /^LICENSE$/,
      /^[^/]+\.md$/,
      /^.*\.nvt$/,
      /^.*\.md$/,
    ],
  },
];

const AGENT_TOOLS = new Set(['antigravity', 'freebuff', 'kimi', 'qodex']);

const SINGLE_DOMAIN_BRANCH_MAP = {
  ui: [
    'noven-app-frontend',
    'noven-ide-frontend',
    'noven-photo-frontend',
    'shared-ui-tokens',
    'shared-editor',
  ],
  nvt: ['shared-rust-nvt', 'noven-app-backend'],
  backend: [
    'noven-app-backend',
    'noven-ide-backend',
    'noven-photo-backend',
    'shared-rust-nvt',
    'shared-rust-core',
    'marketplace-api',
  ],
  mcp: ['mcp-server'],
  docs: ['docs-agents'],
};

export function normalizeRepoPath(input) {
  return String(input || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
}

export function classifyFileDomain(filePath) {
  const norm = normalizeRepoPath(filePath);
  if (!norm) {
    return 'unknown';
  }

  // Non-code markdown/NVT documentation & root LICENSE belong to docs-agents across the repository
  if (
    norm === 'LICENSE' ||
    norm.startsWith('docs/') ||
    norm.startsWith('.agents/') ||
    norm.endsWith('.md') ||
    norm.endsWith('.nvt')
  ) {
    return 'docs-agents';
  }

  for (const rule of DOMAIN_RULES) {
    if (rule.id === 'docs-agents') continue;
    if (rule.patterns.some((re) => re.test(norm))) {
      return rule.id;
    }
  }

  return 'unknown';
}

export function inferBranchDomains(branchName) {
  const branch = String(branchName || '').trim();
  if (!branch || branch === 'main' || branch === 'HEAD') {
    return null;
  }

  const parts = branch.split('/').filter(Boolean);
  if (parts.length < 2) {
    return null;
  }

  const domainToken = AGENT_TOOLS.has(parts[0]) && parts.length >= 3 ? parts[1] : parts[0];
  return SINGLE_DOMAIN_BRANCH_MAP[domainToken] ? [...SINGLE_DOMAIN_BRANCH_MAP[domainToken]] : null;
}

export function resolveLocksDirs(explicitLockDirs) {
  if (Array.isArray(explicitLockDirs) && explicitLockDirs.length > 0) {
    return explicitLockDirs.map((d) => path.resolve(d));
  }

  const envLocksDir = process.env.NOVEN_LOCKS_DIR?.trim();
  if (envLocksDir) {
    return [path.resolve(envLocksDir)];
  }

  const dirs = [];
  const pushUnique = (dir) => {
    const resolved = path.resolve(dir);
    if (!dirs.includes(resolved)) {
      dirs.push(resolved);
    }
  };

  if (process.env.NOVEN_HOME?.trim()) {
    pushUnique(path.join(process.env.NOVEN_HOME.trim(), 'locks'));
  }

  pushUnique(path.join(os.homedir(), '.noven', 'locks'));

  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    pushUnique(path.join(appData, 'noven', 'locks'));
  } else {
    const xdgData = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
    pushUnique(path.join(xdgData, 'noven', 'locks'));
  }

  return dirs;
}

export function loadActiveLocks(options = {}) {
  const { lockDirs: explicitLockDirs, now = Date.now(), pruneExpired = true } = options;
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const dirs = resolveLocksDirs(explicitLockDirs);
  const activeLocks = [];
  const seenKeys = new Set();

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      continue;
    }

    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!entry.name.endsWith('.lock.json') && !entry.name.endsWith('.lock')) continue;

      const filePath = path.join(dir, entry.name);
      let raw;
      try {
        raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      } catch {
        continue;
      }

      if (!raw || typeof raw !== 'object') continue;

      const resource = String(raw.resource ?? raw.path ?? '').trim();
      const until = String(raw.until ?? raw.expires_at ?? '').trim();
      const lockedBy = String(raw.locked_by ?? '').trim();
      const files = Array.isArray(raw.files)
        ? raw.files.map((f) => String(f).trim()).filter(Boolean)
        : [];

      const untilMs = Date.parse(until);
      if (!until || Number.isNaN(untilMs) || untilMs <= nowMs) {
        if (pruneExpired) {
          try {
            fs.unlinkSync(filePath);
          } catch {
            // Ignore race on removal
          }
        }
        continue;
      }

      const dedupeKey = `${resource}|${lockedBy}|${until}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      activeLocks.push({
        resource,
        locked_by: lockedBy,
        until,
        expires_at: until,
        files,
        purpose: raw.purpose ?? null,
        filePath,
      });
    }
  }

  return activeLocks;
}

function pathOverlaps(targetPath, lockPath) {
  const target = normalizeRepoPath(targetPath);
  const locked = normalizeRepoPath(lockPath);
  if (!target || !locked) return false;
  return (
    target === locked ||
    target.startsWith(`${locked}/`) ||
    locked.startsWith(`${target}/`)
  );
}

export function doesLockMatchFile(lock, filePath) {
  if (lock.resource && pathOverlaps(filePath, lock.resource)) {
    return true;
  }
  if (Array.isArray(lock.files)) {
    return lock.files.some((lockedFile) => pathOverlaps(filePath, lockedFile));
  }
  return false;
}

function runGit(args, cwd) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return {
    status: res.status ?? 1,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
  };
}

export function getChangedFiles({ cwd = process.cwd(), staged = false } = {}) {
  const files = new Set();

  if (staged) {
    const stagedRes = runGit(['diff', '--cached', '--name-only', '--diff-filter=ACMRD'], cwd);
    if (stagedRes.status === 0 && stagedRes.stdout) {
      for (const line of stagedRes.stdout.split(/\r?\n/)) {
        const norm = normalizeRepoPath(line);
        if (norm) files.add(norm);
      }
    }
    return [...files];
  }

  const headExists = runGit(['rev-parse', '--verify', 'HEAD'], cwd).status === 0;
  const diffArgs = headExists
    ? ['diff', '--name-only', 'HEAD']
    : ['diff', '--cached', '--name-only'];
  const diffRes = runGit(diffArgs, cwd);
  if (diffRes.status === 0 && diffRes.stdout) {
    for (const line of diffRes.stdout.split(/\r?\n/)) {
      const norm = normalizeRepoPath(line);
      if (norm) files.add(norm);
    }
  }

  const stagedRes = runGit(['diff', '--cached', '--name-only'], cwd);
  if (stagedRes.status === 0 && stagedRes.stdout) {
    for (const line of stagedRes.stdout.split(/\r?\n/)) {
      const norm = normalizeRepoPath(line);
      if (norm) files.add(norm);
    }
  }

  const untrackedRes = runGit(['ls-files', '--others', '--exclude-standard'], cwd);
  if (untrackedRes.status === 0 && untrackedRes.stdout) {
    for (const line of untrackedRes.stdout.split(/\r?\n/)) {
      const norm = normalizeRepoPath(line);
      if (norm) files.add(norm);
    }
  }

  return [...files];
}

export function getCurrentBranch(cwd = process.cwd()) {
  const res = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
  return res.status === 0 ? res.stdout : '';
}

function parseScopeList(scopeInput) {
  if (Array.isArray(scopeInput)) {
    return scopeInput.map((s) => String(s).trim()).filter(Boolean);
  }
  if (typeof scopeInput === 'string') {
    return scopeInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function checkBoundaries(options = {}) {
  const cwd = options.cwd || process.cwd();
  const staged = Boolean(options.staged);
  const agent = String(options.agent ?? process.env.NOVEN_AGENT ?? '').trim();
  const scope = parseScopeList(options.scope ?? process.env.NOVEN_AGENT_SCOPE ?? '');
  const allowMultiDomain = Boolean(
    options.allowMultiDomain ?? process.env.NOVEN_ALLOW_MULTI_DOMAIN === '1'
  );
  const enforceSingleDomain = Boolean(
    options.enforceSingleDomain ?? process.env.NOVEN_ENFORCE_SINGLE_DOMAIN === '1'
  );
  const ignoreLocks = Boolean(options.ignoreLocks);
  const branch =
    options.branch !== undefined ? String(options.branch).trim() : getCurrentBranch(cwd);

  const rawFiles =
    options.files !== undefined
      ? options.files
      : getChangedFiles({ cwd, staged });
  const changedFiles = [...new Set(rawFiles.map(normalizeRepoPath).filter(Boolean))];

  const activeLocks = ignoreLocks
    ? []
    : loadActiveLocks({
        lockDirs: options.lockDirs,
        now: options.now,
        pruneExpired: options.pruneExpired ?? true,
      });

  const violations = [];
  const fileDomains = changedFiles.map((file) => ({
    file,
    domain: classifyFileDomain(file),
  }));
  const touchedDomains = [...new Set(fileDomains.map((item) => item.domain))];

  // 1. Active lock checks (always enforced unless ignoreLocks)
  if (!ignoreLocks) {
    for (const { file } of fileDomains) {
      for (const lock of activeLocks) {
        const sameActor = agent !== '' && lock.locked_by === agent;
        if (!sameActor && doesLockMatchFile(lock, file)) {
          violations.push({
            type: 'LOCK_CONFLICT',
            file,
            resource: lock.resource || lock.files.join(', '),
            locked_by: lock.locked_by || 'unknown',
            until: lock.until,
            message: `Lock conflict on '${file}': locked by '${lock.locked_by || 'unknown'}' (resource '${lock.resource || lock.files.join(', ')}') until ${lock.until}.`,
          });
        }
      }
    }
  }

  // 2. Declared agent scope check (--scope / NOVEN_AGENT_SCOPE)
  if (scope.length > 0) {
    for (const { file, domain } of fileDomains) {
      if (domain !== 'docs-agents' && !scope.includes(domain)) {
        violations.push({
          type: 'SCOPE_VIOLATION',
          file,
          domain,
          allowedDomains: scope,
          message: `Scope violation on '${file}' (domain '${domain}'): declared scope allows [${scope.join(', ')}] (+ docs-agents).`,
        });
      }
    }
  }

  // 3. Branch-implied domain check (unless --allow-multi-domain)
  const branchDomains = inferBranchDomains(branch);
  if (!allowMultiDomain && branchDomains !== null) {
    for (const { file, domain } of fileDomains) {
      if (domain !== 'docs-agents' && !branchDomains.includes(domain)) {
        violations.push({
          type: 'BRANCH_DOMAIN_VIOLATION',
          file,
          domain,
          branch,
          allowedDomains: branchDomains,
          message: `Branch boundary violation on '${branch}': '${file}' belongs to '${domain}', allowed domains for this branch are [${branchDomains.join(', ')}] (+ docs-agents). Pass --allow-multi-domain or NOVEN_ALLOW_MULTI_DOMAIN=1 to override.`,
        });
      }
    }
  }

  // 4. Optional strict single-domain check (--enforce-single-domain)
  if (enforceSingleDomain) {
    const nonDocDomains = touchedDomains.filter((d) => d !== 'docs-agents');
    if (nonDocDomains.length > 1) {
      violations.push({
        type: 'MULTI_DOMAIN_VIOLATION',
        domains: nonDocDomains,
        files: changedFiles,
        message: `Single-domain violation: modified files span multiple code domains [${nonDocDomains.join(', ')}] while --enforce-single-domain is active.`,
      });
    }
  }

  return {
    ok: violations.length === 0,
    branch,
    agent,
    scope,
    changedFiles,
    touchedDomains,
    activeLocks,
    violations,
  };
}

function parseCliArgs(argv) {
  const opts = {
    staged: false,
    allowMultiDomain: process.env.NOVEN_ALLOW_MULTI_DOMAIN === '1',
    enforceSingleDomain: process.env.NOVEN_ENFORCE_SINGLE_DOMAIN === '1',
    ignoreLocks: false,
    json: false,
    quiet: false,
    agent: process.env.NOVEN_AGENT || '',
    scope: process.env.NOVEN_AGENT_SCOPE || '',
    branch: undefined,
    files: undefined,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--staged') {
      opts.staged = true;
    } else if (arg === '--allow-multi-domain') {
      opts.allowMultiDomain = true;
    } else if (arg === '--enforce-single-domain') {
      opts.enforceSingleDomain = true;
    } else if (arg === '--ignore-locks') {
      opts.ignoreLocks = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--quiet') {
      opts.quiet = true;
    } else if (arg === '--agent' && argv[i + 1] !== undefined) {
      opts.agent = argv[++i];
    } else if (arg.startsWith('--agent=')) {
      opts.agent = arg.slice('--agent='.length);
    } else if (arg === '--scope' && argv[i + 1] !== undefined) {
      opts.scope = argv[++i];
    } else if (arg.startsWith('--scope=')) {
      opts.scope = arg.slice('--scope='.length);
    } else if (arg === '--branch' && argv[i + 1] !== undefined) {
      opts.branch = argv[++i];
    } else if (arg.startsWith('--branch=')) {
      opts.branch = arg.slice('--branch='.length);
    } else if (arg === '--files') {
      if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) {
        const val = argv[++i];
        opts.files = val === '' ? [] : val.split(',').map((s) => s.trim()).filter(Boolean);
      } else {
        opts.files = [];
      }
    } else if (arg.startsWith('--files=')) {
      const val = arg.slice('--files='.length);
      opts.files = val === '' ? [] : val.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }

  return opts;
}

function runCli() {
  const opts = parseCliArgs(process.argv.slice(2));
  const result = checkBoundaries(opts);

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!opts.quiet) {
    if (result.ok) {
      const domainSummary =
        result.touchedDomains.length > 0 ? result.touchedDomains.join(', ') : 'none (clean)';
      console.log(
        `✅ Boundary & lock check passed (${result.changedFiles.length} file(s), domains: ${domainSummary}, active locks: ${result.activeLocks.length}).`
      );
    } else {
      console.error(`✖ Boundary & lock check failed with ${result.violations.length} violation(s):`);
      for (const v of result.violations) {
        console.error(`  - [${v.type}] ${v.message}`);
      }
    }
  }

  process.exit(result.ok ? 0 : 1);
}

const selfPath = path.resolve(fileURLToPath(import.meta.url));
const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isMain =
  entryPath !== '' &&
  (process.platform === 'win32'
    ? entryPath.toLowerCase() === selfPath.toLowerCase()
    : entryPath === selfPath);

if (isMain) {
  runCli();
}
