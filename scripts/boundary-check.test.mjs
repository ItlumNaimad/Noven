#!/usr/bin/env node

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  DOMAIN_RULES,
  checkBoundaries,
  classifyFileDomain,
  inferBranchDomains,
  loadActiveLocks,
} from './boundary-check.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const scriptPath = path.resolve(__dirname, 'boundary-check.mjs');

function makeTempLocksDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'noven-boundary-locks-'));
}

function runBoundaryCli(args, envOverrides = {}) {
  return spawnSync('node', [scriptPath, ...args], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NOVEN_AGENT: '',
      NOVEN_AGENT_SCOPE: '',
      NOVEN_ALLOW_MULTI_DOMAIN: '',
      NOVEN_ENFORCE_SINGLE_DOMAIN: '',
      ...envOverrides,
    },
  });
}

test('domain rules and classifiers map Noven monorepo files accurately', () => {
  assert.ok(DOMAIN_RULES.length >= 12);
  assert.equal(classifyFileDomain('apps/noven-app/src/App.tsx'), 'noven-app-frontend');
  assert.equal(classifyFileDomain('apps/noven-app/src-tauri/src/main.rs'), 'noven-app-backend');
  assert.equal(classifyFileDomain('apps/noven-ide/src/App.tsx'), 'noven-ide-frontend');
  assert.equal(classifyFileDomain('apps/noven-ide/src-tauri/src/lib.rs'), 'noven-ide-backend');
  assert.equal(classifyFileDomain('apps/noven-photo/src/App.tsx'), 'noven-photo-frontend');
  assert.equal(classifyFileDomain('apps/noven-photo/vitest.config.ts'), 'noven-photo-frontend');
  assert.equal(classifyFileDomain('apps/noven-photo/src-tauri/src/lib.rs'), 'noven-photo-backend');
  assert.equal(classifyFileDomain('crates/noven-nvt-core/src/parser.rs'), 'shared-rust-nvt');
  assert.equal(classifyFileDomain('crates/noven-core/src/locks.rs'), 'shared-rust-core');
  assert.equal(classifyFileDomain('packages/noven-ui-tokens/src/themes.ts'), 'shared-ui-tokens');
  assert.equal(classifyFileDomain('packages/noven-editor/src/NovenEditor.tsx'), 'shared-editor');
  assert.equal(classifyFileDomain('services/marketplace-api/src/lib.rs'), 'marketplace-api');
  assert.equal(classifyFileDomain('mcp-server/index.js'), 'mcp-server');
  assert.equal(classifyFileDomain('scripts/boundary-check.mjs'), 'ci-infra');
  assert.equal(classifyFileDomain('.gitattributes'), 'ci-infra');
  assert.equal(classifyFileDomain('.agents/AGENTS.md'), 'docs-agents');
  assert.equal(classifyFileDomain('LICENSE'), 'docs-agents');
  assert.equal(classifyFileDomain('demo_showcase.nvt'), 'docs-agents');

  assert.deepEqual(inferBranchDomains('ui/kanban-fix'), [
    'noven-app-frontend',
    'noven-ide-frontend',
    'noven-photo-frontend',
    'shared-ui-tokens',
    'shared-editor',
  ]);
  assert.deepEqual(inferBranchDomains('backend/photo-io'), [
    'noven-app-backend',
    'noven-ide-backend',
    'noven-photo-backend',
    'shared-rust-nvt',
    'shared-rust-core',
    'marketplace-api',
  ]);
  assert.deepEqual(inferBranchDomains('kimi/nvt/table-parser'), [
    'shared-rust-nvt',
    'noven-app-backend',
  ]);
  assert.equal(inferBranchDomains('feat/monorepo-migration'), null);
  assert.equal(inferBranchDomains('antigravity/feat/monorepo'), null);
});

test('1. Clean workspace passes with exit status 0', () => {
  const locksDir = makeTempLocksDir();
  try {
    const res = runBoundaryCli(['--files', '', '--branch', 'feat/clean'], {
      NOVEN_LOCKS_DIR: locksDir,
    });
    assert.equal(res.status, 0, res.stderr || res.stdout);

    const report = checkBoundaries({
      files: [],
      branch: 'feat/clean',
      lockDirs: [locksDir],
    });
    assert.equal(report.ok, true);
    assert.equal(report.violations.length, 0);
  } finally {
    fs.rmSync(locksDir, { recursive: true, force: true });
  }
});

test('2. Expired lock (until / expires_at in past) is ignored and pruned', () => {
  const locksDir = makeTempLocksDir();
  try {
    const expired1 = path.join(locksDir, 'expired_resource.lock.json');
    const expired2 = path.join(locksDir, 'expired_path.lock');
    fs.writeFileSync(
      expired1,
      JSON.stringify({
        resource: 'crates/noven-nvt-core/',
        locked_by: 'kimi',
        until: '2020-01-01T00:00:00Z',
      })
    );
    fs.writeFileSync(
      expired2,
      JSON.stringify({
        path: 'apps/noven-app/src/',
        locked_by: 'freebuff',
        expires_at: '2021-05-01T00:00:00Z',
        files: ['apps/noven-app/src/App.tsx'],
      })
    );

    const active = loadActiveLocks({ lockDirs: [locksDir] });
    assert.equal(active.length, 0);
    assert.equal(fs.existsSync(expired1), false);
    assert.equal(fs.existsSync(expired2), false);

    const res = runBoundaryCli(
      ['--files', 'crates/noven-nvt-core/src/parser.rs', '--branch', 'kimi/nvt/fix', '--agent', 'antigravity'],
      { NOVEN_LOCKS_DIR: locksDir }
    );
    assert.equal(res.status, 0, res.stderr || res.stdout);
  } finally {
    fs.rmSync(locksDir, { recursive: true, force: true });
  }
});

test('3. Active lock using { resource, locked_by, until } fails deterministically on overlap', () => {
  const locksDir = makeTempLocksDir();
  try {
    fs.writeFileSync(
      path.join(locksDir, 'crates_noven-core.lock.json'),
      JSON.stringify({
        resource: 'crates/noven-core/',
        locked_by: 'antigravity',
        until: '2099-12-31T23:59:59Z',
      })
    );

    const resFail = runBoundaryCli(
      [
        '--files',
        'crates/noven-core/src/locks.rs',
        '--branch',
        'feat/core-update',
        '--agent',
        'kimi',
      ],
      { NOVEN_LOCKS_DIR: locksDir }
    );
    assert.equal(resFail.status, 1);
    assert.match(resFail.stderr, /LOCK_CONFLICT/);
    assert.match(resFail.stderr, /antigravity/);

    // Same actor holding the lock should succeed
    const resSelf = runBoundaryCli(
      [
        '--files',
        'crates/noven-core/src/locks.rs',
        '--branch',
        'feat/core-update',
        '--agent',
        'antigravity',
      ],
      { NOVEN_LOCKS_DIR: locksDir }
    );
    assert.equal(resSelf.status, 0, resSelf.stderr || resSelf.stdout);
  } finally {
    fs.rmSync(locksDir, { recursive: true, force: true });
  }
});

test('4. Active lock using { path, locked_by, expires_at, files } fails deterministically on files or path prefix', () => {
  const locksDir = makeTempLocksDir();
  try {
    fs.writeFileSync(
      path.join(locksDir, 'agent_schema.lock'),
      JSON.stringify({
        path: 'apps/noven-app/src-tauri/src/',
        locked_by: 'kimi',
        expires_at: '2099-12-31T23:59:59Z',
        files: ['apps/noven-app/src-tauri/Cargo.toml'],
      })
    );

    const resFileMatch = runBoundaryCli(
      [
        '--files',
        'apps/noven-app/src-tauri/Cargo.toml',
        '--branch',
        'feat/cargo-check',
        '--agent',
        'freebuff',
      ],
      { NOVEN_LOCKS_DIR: locksDir }
    );
    assert.equal(resFileMatch.status, 1);
    assert.match(resFileMatch.stderr, /LOCK_CONFLICT/);

    const resPrefixMatch = runBoundaryCli(
      [
        '--files',
        'apps/noven-app/src-tauri/src/main.rs',
        '--branch',
        'feat/main-check',
        '--agent',
        'freebuff',
      ],
      { NOVEN_LOCKS_DIR: locksDir }
    );
    assert.equal(resPrefixMatch.status, 1);
    assert.match(resPrefixMatch.stderr, /LOCK_CONFLICT/);
  } finally {
    fs.rmSync(locksDir, { recursive: true, force: true });
  }
});

test('5. Declared --scope / NOVEN_AGENT_SCOPE cross-boundary violation fails deterministically', () => {
  const locksDir = makeTempLocksDir();
  try {
    const resFail = runBoundaryCli(
      [
        '--files',
        'apps/noven-app/src-tauri/src/main.rs',
        '--branch',
        'feat/scope-test',
        '--scope',
        'noven-app-frontend,shared-ui-tokens',
      ],
      { NOVEN_LOCKS_DIR: locksDir }
    );
    assert.equal(resFail.status, 1);
    assert.match(resFail.stderr, /SCOPE_VIOLATION/);

    // Allowed domain + docs-agents should pass
    const resPass = runBoundaryCli(
      [
        '--files',
        'packages/noven-ui-tokens/src/themes.ts,docs/ARCHITECTURE.md',
        '--branch',
        'feat/scope-test',
      ],
      {
        NOVEN_LOCKS_DIR: locksDir,
        NOVEN_AGENT_SCOPE: 'noven-app-frontend,shared-ui-tokens',
      }
    );
    assert.equal(resPass.status, 0, resPass.stderr || resPass.stdout);
  } finally {
    fs.rmSync(locksDir, { recursive: true, force: true });
  }
});

test('6. Branch-implied domain (ui/kanban-fix touching backend) fails deterministically', () => {
  const locksDir = makeTempLocksDir();
  try {
    const resFail = runBoundaryCli(
      [
        '--files',
        'apps/noven-app/src-tauri/src/main.rs',
        '--branch',
        'ui/kanban-fix',
      ],
      { NOVEN_LOCKS_DIR: locksDir }
    );
    assert.equal(resFail.status, 1);
    assert.match(resFail.stderr, /BRANCH_DOMAIN_VIOLATION/);

    // 3-segment tool branch also enforced
    const resToolBranchFail = runBoundaryCli(
      [
        '--files',
        'apps/noven-app/src/App.tsx',
        '--branch',
        'kimi/nvt/table-fix',
      ],
      { NOVEN_LOCKS_DIR: locksDir }
    );
    assert.equal(resToolBranchFail.status, 1);
    assert.match(resToolBranchFail.stderr, /BRANCH_DOMAIN_VIOLATION/);

    // Override with --allow-multi-domain passes
    const resOverride = runBoundaryCli(
      [
        '--files',
        'apps/noven-app/src-tauri/src/main.rs',
        '--branch',
        'ui/kanban-fix',
        '--allow-multi-domain',
      ],
      { NOVEN_LOCKS_DIR: locksDir }
    );
    assert.equal(resOverride.status, 0, resOverride.stderr || resOverride.stdout);
  } finally {
    fs.rmSync(locksDir, { recursive: true, force: true });
  }
});

test('7. --enforce-single-domain fails deterministically when spanning noven-app-frontend and noven-ide-frontend', () => {
  const locksDir = makeTempLocksDir();
  try {
    const resFail = runBoundaryCli(
      [
        '--files',
        'apps/noven-app/src/App.tsx,apps/noven-ide/src/App.tsx',
        '--branch',
        'feat/multi-ui',
        '--enforce-single-domain',
      ],
      { NOVEN_LOCKS_DIR: locksDir }
    );
    assert.equal(resFail.status, 1);
    assert.match(resFail.stderr, /MULTI_DOMAIN_VIOLATION/);

    // Single code domain + docs-agents passes even with --enforce-single-domain
    const resPass = runBoundaryCli(
      [
        '--files',
        'apps/noven-app/src/App.tsx,README.md',
        '--branch',
        'feat/single-ui',
      ],
      {
        NOVEN_LOCKS_DIR: locksDir,
        NOVEN_ENFORCE_SINGLE_DOMAIN: '1',
      }
    );
    assert.equal(resPass.status, 0, resPass.stderr || resPass.stdout);
  } finally {
    fs.rmSync(locksDir, { recursive: true, force: true });
  }
});

test('8. Existing Noven IDE vitest.config.ts belongs to noven-ide-frontend (not unknown)', () => {
  assert.equal(classifyFileDomain('apps/noven-ide/vitest.config.ts'), 'noven-ide-frontend');
  const locksDir = makeTempLocksDir();
  try {
    const res = runBoundaryCli(
      ['--files', 'apps/noven-ide/vitest.config.ts', '--branch', 'ui/ide-tests'],
      { NOVEN_LOCKS_DIR: locksDir }
    );
    assert.equal(res.status, 0, res.stderr || res.stdout);
  } finally {
    fs.rmSync(locksDir, { recursive: true, force: true });
  }
});
