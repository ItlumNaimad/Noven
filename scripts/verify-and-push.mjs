#!/usr/bin/env node

/**
 * Noven Quality Gate & Auto-Push Runner
 *
 * Uruchamia pełen pakiet weryfikacji (TypeScript, Vitest, Vite, MCP, Rust Clippy, Cargo tests),
 * sprawdza higienę gałęzi/commitów i — przy --push oraz 100% sukcesie — automatycznie pushuje
 * zweryfikowane commity na zdalny branch origin.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const args = new Set(process.argv.slice(2));
const SHOULD_PUSH = args.has('--push');
const HOOK_MODE = args.has('--hook');
const ALLOW_MAIN = args.has('--allow-main');
const REQUIRE_CLEAN = args.has('--require-clean');
const CHECK_FMT = args.has('--fmt');

const ROOT_DIR = process.cwd();
const RUST_DIR = path.join(ROOT_DIR, 'src-tauri');

const ALLOWED_BRANCH_REGEX =
  /^(main|(ui|backend|nvt|sync|mcp|ci|docs|feat|fix|refactor|test|release)\/[a-z0-9._-]+)$/;
const CONVENTIONAL_COMMIT_REGEX =
  /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9_,-]+\))?!?: .+/;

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

function runStreaming(label, cmd, cmdArgs, cwd = ROOT_DIR) {
  const started = Date.now();
  console.log(`\n▶ ${label}...`);
  const res = runSpawn(cmd, cmdArgs, {
    cwd,
    stdio: 'inherit',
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
      `⚠ Nazwa gałęzi '${branch}' nie pasuje do konwencji kategorii (np. ui/<opis>, backend/<opis>, nvt/<opis>, sync/<opis>, mcp/<opis>, ci/<opis>, docs/<opis>).`
    );
  }

  const pushesMain = hookRefs.includes('refs/heads/main') || (!HOOK_MODE && branch === 'main');
  const blockedOnMainHook = HOOK_MODE && !isTagOnlyHookPush && (hookRefs.length === 0 ? branch === 'main' : hookRefs.includes('refs/heads/main'));
  if ((SHOULD_PUSH || HOOK_MODE) && (pushesMain || blockedOnMainHook) && !ALLOW_MAIN) {
    console.error(
      '✖ Bezpośredni push na gałąź `main` jest zablokowany przez workflow. Użyj gałęzi kategorii (np. ui/..., backend/..., nvt/...) lub flagi --allow-main wyłącznie świadomie.'
    );
    process.exit(1);
  }

  const dirty = runCapture('git', ['status', '--porcelain']);
  if (dirty.stdout.length > 0) {
    if (REQUIRE_CLEAN) {
      console.error('✖ Drzewo robocze zawiera niezacommitowane zmiany (--require-clean). Zrób atomowe commity przed pushem.');
      process.exit(1);
    }
    console.warn(
      '⚠ Wykryto niezacommitowane pliki w katalogu roboczym — upewnij się, że nie zostały pominięte przed pushem.'
    );
  }

  // Inspekcja unikalnych commitów względem origin/main (lub origin/<branch>)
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
          `⚠ Commit ${shortHash} nie używa Conventional Commits: "${subject}" (zalecane np. feat(ui): ... / fix(nvt): ...)`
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

function main() {
  if (HOOK_MODE && process.env.NOVEN_SKIP_VERIFY === '1') {
    console.log('↷ NOVEN_SKIP_VERIFY=1 — pomijam powtórną weryfikację w hooku pre-push.');
    process.exit(0);
  }

  console.log('====================================================');
  console.log(' 🛡️  Noven CI/CD Local Verification Gate');
  console.log('====================================================');

  const branch = checkGitBranchAndCommits();

  // 1. Frontend TypeScript typecheck
  runStreaming('1/6 Frontend TypeScript (tsc -p tsconfig.app.json --noEmit)', 'npx', [
    'tsc',
    '-p',
    'tsconfig.app.json',
    '--noEmit',
  ]);

  // 2. Frontend Unit Tests
  runStreaming('2/6 Frontend Tests (Vitest)', 'npm', ['test']);

  // 3. Frontend Production Bundle
  runStreaming('3/6 Frontend Production Build (Vite)', 'npm', ['run', 'build']);

  // 4. MCP Server stdio JSON-RPC validation
  if (fs.existsSync(path.join(ROOT_DIR, 'mcp-server', 'test-mcp.js'))) {
    runStreaming('4/6 MCP Server Validation (test-mcp.js)', 'node', ['mcp-server/test-mcp.js']);
  }

  // 5. Rust Clippy strict mode
  runStreaming(
    '5/6 Rust Clippy (--all-targets -- -D warnings)',
    'cargo',
    ['clippy', '--all-targets', '--', '-D', 'warnings'],
    RUST_DIR
  );

  // Opcjonalnie cargo fmt --check
  if (CHECK_FMT) {
    runStreaming('5b Rustfmt (--check)', 'cargo', ['fmt', '--', '--check'], RUST_DIR);
  }

  // 6. Rust Cargo library tests
  runStreaming('6/6 Rust Unit & DB Tests (cargo test --lib)', 'cargo', ['test', '--lib'], RUST_DIR);

  console.log('\n✅ Wszystkie checki jakości kodu i testy zakończyły się sukcesem!');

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
