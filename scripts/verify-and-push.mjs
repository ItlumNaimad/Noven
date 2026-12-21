#!/usr/bin/env node

/**
 * Noven Monorepo Quality Gate & Auto-Push Runner
 *
 * Uruchamia pełen pakiet weryfikacji monorepo:
 * 0/7 Boundary & lock check (scripts/boundary-check.mjs)
 * 1/7 Workspace TypeScript typecheck (npm run typecheck)
 * 2/7 Workspace Tests + Boundary Test Suite (npm test + boundary-check.test.mjs)
 * 3/7 Workspace Production Build (npm run build)
 * 4/7 MCP Server stdio JSON-RPC & Lock Guard validation (mcp-server/test-mcp.js)
 * 5/7 Rust Workspace Clippy strict mode (cargo clippy --workspace --all-targets -- -D warnings)
 * 6/7 Rust Workspace Library Tests (cargo test --workspace --lib)
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const rawArgs = process.argv.slice(2);
const args = new Set(rawArgs);
const SHOULD_PUSH = args.has('--push');
const HOOK_MODE = args.has('--hook');
const ALLOW_MAIN = args.has('--allow-main');
const REQUIRE_CLEAN = args.has('--require-clean');
const CHECK_FMT = args.has('--fmt');
const ALLOW_MULTI_DOMAIN = args.has('--allow-multi-domain');
const ENFORCE_SINGLE_DOMAIN = args.has('--enforce-single-domain');
const IGNORE_LOCKS = args.has('--ignore-locks');

function readFlagValue(flagName) {
  const eqPrefix = `${flagName}=`;
  for (let i = 0; i < rawArgs.length; i++) {
    if (rawArgs[i] === flagName && rawArgs[i + 1] !== undefined) {
      return rawArgs[i + 1];
    }
    if (rawArgs[i].startsWith(eqPrefix)) {
      return rawArgs[i].slice(eqPrefix.length);
    }
  }
  return '';
}

const AGENT_ARG = readFlagValue('--agent');
const SCOPE_ARG = readFlagValue('--scope');

const ROOT_DIR = process.cwd();

const ALLOWED_BRANCH_REGEX =
  /^(main|((antigravity|freebuff|kimi|qodex)\/)?(ui|backend|nvt|sync|mcp|ci|docs|feat|fix|refactor|test|release)\/[a-z0-9._-]+)$/;
const CONVENTIONAL_COMMIT_REGEX =
  /^(\[(antigravity|freebuff|kimi|qodex)\]\s+(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert):\s+.+|(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9_,-]+\))?!?: .+)/;

function runSpawn(cmd, cmdArgs, options) {
  const isWin = process.platform === 'win32';
  // Na Windows npm/npx są skryptami .cmd; przekazanie pełnego stringa do shell:true unika DEP0190.
  if (isWin && (cmd === 'npm' || cmd === 'npx')) {
    const quoted = [cmd, ...cmdArgs].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ');
    return spawnSync(quoted, { ...options, shell: true });
  }
  return spawnSync(cmd, cmdArgs, { ...options, shell: false });
}

function runCapture(cmd, cmdArgs, cwd = ROOT_DIR) {
  const res = runSpawn(cmd, cmdArgs, {
    cwd,
    encoding: 'utf8',
  });
  return {
    status: res.status ?? 1,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
  };
}

const SANITIZED_GIT_ENV_VARS = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_COMMON_DIR',
  'GIT_PREFIX',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
];

function buildSanitizedTestEnv() {
  const env = { ...process.env };
  for (const key of SANITIZED_GIT_ENV_VARS) {
    delete env[key];
  }
  return env;
}

function runStreaming(label, cmd, cmdArgs, cwd = ROOT_DIR, extraOptions = {}) {
  const started = Date.now();
  console.log(`\n▶ ${label}...`);
  const res = runSpawn(cmd, cmdArgs, {
    cwd,
    stdio: 'inherit',
    ...extraOptions,
  });
  const sec = ((Date.now() - started) / 1000).toFixed(1);
  if (res.status !== 0) {
    console.error(`✖ [FAIL] ${label} (${sec}s)`);
    process.exit(res.status ?? 1);
  }
  console.log(`✔ [PASS] ${label} (${sec}s)`);
}

function readHookTargetRefs() {
  if (!HOOK_MODE || process.stdin.isTTY) {
    return [];
  }
  try {
    const input = fs.readFileSync(0, 'utf8');
    return input
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.split(/\s+/)[2])
      .filter(Boolean);
  } catch {
    return [];
  }
}

function checkGitBranchAndCommits() {
  const branchRes = runCapture('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branchRes.status !== 0) {
    console.error('✖ Nie udało się odczytać nazwy gałęzi Git.');
    process.exit(1);
  }
  const branch = branchRes.stdout;
  const hookRefs = readHookTargetRefs();
  const isTagOnlyHookPush =
    HOOK_MODE && hookRefs.length > 0 && hookRefs.every((ref) => ref.startsWith('refs/tags/'));
  console.log(`🌿 Bieżąca gałąź: ${branch}`);

  if (!ALLOWED_BRANCH_REGEX.test(branch)) {
    console.warn(
      `⚠ Nazwa gałęzi '${branch}' nie pasuje do konwencji kategorii ani konwencji agenta (np. ui/<opis>, backend/<opis>, nvt/<opis>, freebuff/feat/<opis>, kimi/fix/<opis>).`
    );
  }

  const pushesMain = hookRefs.includes('refs/heads/main') || (!HOOK_MODE && branch === 'main');
  const blockedOnMainHook =
    HOOK_MODE &&
    !isTagOnlyHookPush &&
    (hookRefs.length === 0 ? branch === 'main' : hookRefs.includes('refs/heads/main'));
  if ((SHOULD_PUSH || HOOK_MODE) && (pushesMain || blockedOnMainHook) && !ALLOW_MAIN) {
    console.error(
      '✖ Bezpośredni push na gałąź `main` jest zablokowany przez workflow. Użyj gałęzi kategorii/agenta (np. ui/..., backend/..., antigravity/feat/...) lub flagi --allow-main wyłącznie świadomie.'
    );
    process.exit(1);
  }

  const dirty = runCapture('git', ['status', '--porcelain']);
  if (dirty.stdout.length > 0) {
    if (REQUIRE_CLEAN) {
      console.error(
        '✖ Drzewo robocze zawiera niezacommitowane zmiany (--require-clean). Zrób atomowe commity przed pushem.'
      );
      process.exit(1);
    }
    console.warn(
      '⚠ Wykryto niezacommitowane pliki w katalogu roboczym — upewnij się, że nie zostały pominięte przed pushem.'
    );
  }

  const baseRefCheck = runCapture('git', ['rev-parse', '--verify', 'origin/main']);
  const range = baseRefCheck.status === 0 ? 'origin/main..HEAD' : 'HEAD~5..HEAD';
  const commitsRes = runCapture('git', ['log', range, '--pretty=format:%H|%s']);

  if (commitsRes.status === 0 && commitsRes.stdout) {
    const lines = commitsRes.stdout.split('\n').filter(Boolean);
    for (const line of lines) {
      const [hash, subject] = line.split('|');
      const shortHash = (hash || '').slice(0, 7);
      if (!CONVENTIONAL_COMMIT_REGEX.test(subject || '')) {
        console.warn(
          `⚠ Commit ${shortHash} nie używa konwencji Conventional Commits ani [{tool}] {typ}: {opis}: "${subject}"`
        );
      }

      const filesRes = runCapture('git', ['diff-tree', '--no-commit-id', '--name-only', '-r', hash]);
      const changedFiles = filesRes.stdout.split('\n').filter(Boolean);
      if (changedFiles.length > 15) {
        console.warn(
          `⚠ Commit ${shortHash} zmienia aż ${changedFiles.length} plików ("${subject}"). Rozważ dzielenie na mniejsze atomowe commity (UI / backend / parser / docs).`
        );
      }
    }
  }

  return branch;
}

function buildBoundaryArgs() {
  const boundaryArgs = ['scripts/boundary-check.mjs'];
  if (ALLOW_MULTI_DOMAIN) boundaryArgs.push('--allow-multi-domain');
  if (ENFORCE_SINGLE_DOMAIN) boundaryArgs.push('--enforce-single-domain');
  if (IGNORE_LOCKS) boundaryArgs.push('--ignore-locks');
  if (AGENT_ARG) boundaryArgs.push('--agent', AGENT_ARG);
  if (SCOPE_ARG) boundaryArgs.push('--scope', SCOPE_ARG);
  return boundaryArgs;
}

function main() {
  if (HOOK_MODE && process.env.NOVEN_SKIP_VERIFY === '1') {
    console.log('↷ NOVEN_SKIP_VERIFY=1 — pomijam powtórną weryfikację w hooku pre-push.');
    process.exit(0);
  }

  console.log('====================================================');
  console.log(' 🛡️  Noven Monorepo CI/CD Local Verification Gate');
  console.log('====================================================');

  const branch = checkGitBranchAndCommits();

  // 0/7 Boundary & Lock Check
  runStreaming('0/7 Monorepo Boundary & Lock Check (boundary-check.mjs)', 'node', buildBoundaryArgs());

  // 1/7 Workspace TypeScript typecheck
  runStreaming('1/7 Workspace TypeScript Typecheck (npm run typecheck)', 'npm', ['run', 'typecheck']);

  // 2/7 Workspace Unit Tests + Boundary Test Suite
  const sanitizedTestEnv = buildSanitizedTestEnv();
  runStreaming('2/7a Workspace Unit Tests (npm test)', 'npm', ['test'], ROOT_DIR, {
    env: sanitizedTestEnv,
  });
  runStreaming(
    '2/7b Boundary Check Test Suite (scripts/boundary-check.test.mjs)',
    'node',
    ['scripts/boundary-check.test.mjs']
  );

  // 3/7 Workspace Production Build (must run before Rust workspace clippy/test for tauri::generate_context!)
  runStreaming('3/7 Workspace Production Build (npm run build)', 'npm', ['run', 'build']);

  // 4/7 MCP Server stdio JSON-RPC + Lock Guard validation
  if (fs.existsSync(path.join(ROOT_DIR, 'mcp-server', 'test-mcp.js'))) {
    runStreaming('4/7 MCP Server Validation (test-mcp.js)', 'node', ['mcp-server/test-mcp.js']);
  }

  // 5/7 Rust Workspace Clippy strict mode
  runStreaming(
    '5/7 Rust Workspace Clippy (--workspace --all-targets -- -D warnings)',
    'cargo',
    ['clippy', '--workspace', '--all-targets', '--', '-D', 'warnings'],
    ROOT_DIR
  );

  // Opcjonalnie cargo fmt --all -- --check
  if (CHECK_FMT) {
    runStreaming('5b Rustfmt (--all --check)', 'cargo', ['fmt', '--all', '--', '--check'], ROOT_DIR);
  }

  // 6/7 Rust Workspace library tests
  runStreaming(
    '6/7 Rust Workspace Unit & Integration Tests (cargo test --workspace --lib)',
    'cargo',
    ['test', '--workspace', '--lib'],
    ROOT_DIR,
    { env: sanitizedTestEnv }
  );

  console.log('\n✅ Wszystkie checki jakości kodu monorepo, granice agentów i testy zakończyły się sukcesem!');

  if (SHOULD_PUSH && !HOOK_MODE) {
    const upstreamRes = runCapture('git', ['rev-parse', '--abbrev-ref', `${branch}@{upstream}`]);
    const pushArgs =
      upstreamRes.status === 0
        ? ['push', 'origin', branch]
        : ['push', '-u', 'origin', branch];

    console.log(`\n🚀 Auto-push zweryfikowanych commitów na origin/${branch}...`);
    const pushRes = runSpawn('git', pushArgs, {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      env: { ...process.env, NOVEN_SKIP_VERIFY: '1' },
    });
    if (pushRes.status !== 0) {
      console.error('✖ git push nie powiódł się.');
      process.exit(pushRes.status ?? 1);
    }
    console.log(`\n🎉 Wypchnięto pomyślnie na origin/${branch}!`);
  }
}

main();
