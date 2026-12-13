#!/usr/bin/env node

/**
 * Automatyczny test walidacyjny Noven MCP Server (JSON-RPC stdio protocol + Lock Guard)
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertResourceUnlocked } from './index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverPath = path.resolve(__dirname, 'index.js');

console.log('🧪 Uruchamianie testów walidacyjnych serwera Noven MCP...\n');

const tempLocksDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noven-mcp-locks-'));
const prevLocksDir = process.env.NOVEN_LOCKS_DIR;

function cleanupTempDir() {
  if (prevLocksDir === undefined) {
    delete process.env.NOVEN_LOCKS_DIR;
  } else {
    process.env.NOVEN_LOCKS_DIR = prevLocksDir;
  }
  fs.rmSync(tempLocksDir, { recursive: true, force: true });
}

// Bezpośrednia weryfikacja eksportowanego assertResourceUnlocked() przed testami stdio
try {
  process.env.NOVEN_LOCKS_DIR = tempLocksDir;
  const expiredFile = path.join(tempLocksDir, 'expired.lock.json');
  fs.writeFileSync(
    expiredFile,
    JSON.stringify({
      resource: 'projects/proj-expired',
      locked_by: 'kimi',
      until: '2020-01-01T00:00:00Z',
    })
  );
  assert.equal(assertResourceUnlocked(['projects/proj-expired'], 'mcp'), null);
  assert.equal(fs.existsSync(expiredFile), false);

  const activeFile = path.join(tempLocksDir, 'agent_lock.lock');
  fs.writeFileSync(
    activeFile,
    JSON.stringify({
      path: 'apps/noven-app/src/',
      locked_by: 'freebuff',
      expires_at: '2099-12-31T23:59:59Z',
      files: ['docs/locked-guide.nvt'],
    })
  );
  assert.equal(assertResourceUnlocked(['apps/noven-app/src/App.tsx'], 'freebuff'), null);
  const blockedPrefix = assertResourceUnlocked(['apps/noven-app/src/App.tsx'], 'mcp');
  assert.equal(blockedPrefix?.error, true);
  assert.equal(blockedPrefix?.code, 'RESOURCE_LOCKED');
  assert.equal(blockedPrefix?.locked_by, 'freebuff');

  const blockedFiles = assertResourceUnlocked(['docs/locked-guide.nvt'], 'mcp');
  assert.equal(blockedFiles?.error, true);
  assert.equal(blockedFiles?.code, 'RESOURCE_LOCKED');
  fs.unlinkSync(activeFile);
  console.log('  ✅ [PASS] Bezpośredni test assertResourceUnlocked() (pruning wygasłych + oba schematy + self-actor)');
} catch (err) {
  console.error('  ❌ [FAIL] Bezpośredni test assertResourceUnlocked():', err);
  cleanupTempDir();
  process.exit(1);
}

const proc = spawn('node', [serverPath], {
  stdio: ['pipe', 'pipe', 'inherit'],
  env: {
    ...process.env,
    NOVEN_LOCKS_DIR: tempLocksDir,
  },
});

let testPassed = true;
let buffer = '';

function send(req) {
  proc.stdin.write(JSON.stringify(req) + '\n');
}

const tests = [
  {
    name: '1. Inicjalizacja protokołu (initialize)',
    request: {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'mcp-test-runner', version: '1.0.0' },
      },
    },
    verify: (res) => {
      if (res.result?.serverInfo?.name === 'noven-mcp' && res.result?.protocolVersion === '2024-11-05') {
        console.log('  ✅ [PASS] Serwer pomyślnie zainicjalizowany (wersja: ' + res.result.serverInfo.version + ')');
        return true;
      }
      console.error('  ❌ [FAIL] Nieoczekiwana odpowiedź initialize:', res);
      return false;
    },
  },
  {
    name: '2. Lista narzędzi (tools/list)',
    request: {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    },
    verify: (res) => {
      const tools = res.result?.tools;
      if (Array.isArray(tools) && tools.length >= 40) {
        console.log(`  ✅ [PASS] Załadowano ${tools.length} narzędzi MCP (wymagane min. 40)`);
        const sampleTools = [
          'noven_get_status',
          'noven_create_task',
          'noven_list_tasks',
          'noven_schedule_task',
          'noven_complete_task',
          'noven_list_sprints',
          'noven_get_cockpit',
          'noven_get_week_schedule',
          'noven_create_event',
          'noven_get_event',
          'noven_update_event',
          'noven_delete_event',
          'noven_list_events',
          'noven_import_ics',
          'noven_list_notes',
          'noven_patch_note',
          'noven_search',
          'noven_vault_sync',
          'noven_git_status',
        ];
        const allPresent = sampleTools.every((t) => tools.some((tool) => tool.name === t));
        const listNotesSchema = tools.find((t) => t.name === 'noven_list_notes')?.inputSchema?.properties;
        const listTasksSchema = tools.find((t) => t.name === 'noven_list_tasks')?.inputSchema?.properties;
        const hasNewSchemas =
          Boolean(listNotesSchema?.include_content) &&
          Boolean(listTasksSchema?.priority) &&
          Boolean(listTasksSchema?.status) &&
          Boolean(listTasksSchema?.overdue) &&
          Boolean(listTasksSchema?.search) &&
          Boolean(listTasksSchema?.assignee_id);
        if (allPresent && hasNewSchemas) {
          console.log('  ✅ [PASS] Wszystkie kluczowe narzędzia (zadania, planowanie, sprinty, kalendarz, kokpit, notatki, wyszukiwanie, vault, git) są obecne w schemacie');
          return true;
        }
      }
      console.error('  ❌ [FAIL] Brak wymaganych narzędzi w tools/list:', res);
      return false;
    },
  },
  {
    name: '3. Zasoby MCP (resources/list)',
    request: {
      jsonrpc: '2.0',
      id: 3,
      method: 'resources/list',
      params: {},
    },
    verify: (res) => {
      const resources = res.result?.resources;
      if (
        Array.isArray(resources) &&
        resources.some((r) => r.uri === 'noven://projects') &&
        resources.some((r) => r.uri === 'noven://cockpit') &&
        resources.some((r) => r.uri === 'noven://nvt-syntax')
      ) {
        console.log('  ✅ [PASS] Zasoby MCP poprawnie zdefiniowane (noven://projects, noven://cockpit, noven://nvt-syntax)');
        return true;
      }
      console.error('  ❌ [FAIL] Błąd zasobów:', res);
      return false;
    },
  },
  {
    name: '4. Odczyt zasobu składni NVT (resources/read: noven://nvt-syntax)',
    request: {
      jsonrpc: '2.0',
      id: 4,
      method: 'resources/read',
      params: { uri: 'noven://nvt-syntax' },
    },
    verify: (res) => {
      const text = res.result?.contents?.[0]?.text || '';
      if (text.includes('_{italic}') && !text.includes('/{italic}')) {
        console.log('  ✅ [PASS] Zasób noven://nvt-syntax zawiera poprawną składnię _{italic}');
        return true;
      }
      console.error('  ❌ [FAIL] Błąd składni NVT w zasobie noven://nvt-syntax:', text);
      return false;
    },
  },
  {
    name: '5. Wywołanie narzędzia (tools/call: noven_get_status)',
    request: {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'noven_get_status',
        arguments: {},
      },
    },
    verify: (res) => {
      const content = res.result?.content;
      if (Array.isArray(content) && content.length > 0) {
        console.log('  ✅ [PASS] Narzędzie noven_get_status zwróciło poprawny blok treści JSON-RPC');
        return true;
      }
      console.error('  ❌ [FAIL] Błąd wywołania narzędzia:', res);
      return false;
    },
  },
  {
    name: '6. Lock guard na noven_create_note (RESOURCE_LOCKED dla { resource, until })',
    beforeSend: () => {
      fs.writeFileSync(
        path.join(tempLocksDir, 'proj_locked.lock.json'),
        JSON.stringify({
          resource: 'projects/proj-locked',
          locked_by: 'kimi',
          until: '2099-12-31T23:59:59Z',
        })
      );
    },
    request: {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'noven_create_note',
        arguments: {
          project_id: 'proj-locked',
          title: 'Zablokowana notatka',
        },
      },
    },
    verify: (res) => {
      try {
        const payload = JSON.parse(res.result?.content?.[0]?.text || '{}');
        if (
          res.result?.isError === true &&
          payload.error === true &&
          payload.code === 'RESOURCE_LOCKED' &&
          payload.locked_by === 'kimi'
        ) {
          console.log('  ✅ [PASS] noven_create_note zablokowane kodem RESOURCE_LOCKED (locked_by: kimi)');
          return true;
        }
      } catch {}
      console.error('  ❌ [FAIL] Oczekiwano RESOURCE_LOCKED dla noven_create_note:', res);
      return false;
    },
  },
  {
    name: '7. Lock guard na noven_patch_note (RESOURCE_LOCKED dla { path, expires_at, files })',
    beforeSend: () => {
      fs.writeFileSync(
        path.join(tempLocksDir, 'note_locked.lock'),
        JSON.stringify({
          path: 'notes/note-locked',
          locked_by: 'antigravity',
          expires_at: '2099-12-31T23:59:59Z',
          files: ['docs/architecture.nvt'],
        })
      );
    },
    request: {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'noven_patch_note',
        arguments: {
          project_id: 'proj-open',
          note_id: 'note-locked',
          mode: 'append',
          content: 'test',
        },
      },
    },
    verify: (res) => {
      try {
        const payload = JSON.parse(res.result?.content?.[0]?.text || '{}');
        if (
          res.result?.isError === true &&
          payload.error === true &&
          payload.code === 'RESOURCE_LOCKED' &&
          payload.locked_by === 'antigravity'
        ) {
          console.log('  ✅ [PASS] noven_patch_note zablokowane kodem RESOURCE_LOCKED (locked_by: antigravity)');
          return true;
        }
      } catch {}
      console.error('  ❌ [FAIL] Oczekiwano RESOURCE_LOCKED dla noven_patch_note:', res);
      return false;
    },
  },
  {
    name: '8. Lock guard na noven_git_commit (prefix match na apps/noven-app)',
    beforeSend: () => {
      fs.writeFileSync(
        path.join(tempLocksDir, 'git_locked.lock.json'),
        JSON.stringify({
          resource: 'apps/noven-app',
          locked_by: 'freebuff',
          until: '2099-12-31T23:59:59Z',
        })
      );
    },
    request: {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'noven_git_commit',
        arguments: {
          path: 'apps/noven-app/src',
          message: '[mcp] test: should be blocked',
        },
      },
    },
    verify: (res) => {
      try {
        const payload = JSON.parse(res.result?.content?.[0]?.text || '{}');
        if (
          res.result?.isError === true &&
          payload.error === true &&
          payload.code === 'RESOURCE_LOCKED' &&
          payload.locked_by === 'freebuff'
        ) {
          console.log('  ✅ [PASS] noven_git_commit zablokowane kodem RESOURCE_LOCKED (locked_by: freebuff)');
          return true;
        }
      } catch {}
      console.error('  ❌ [FAIL] Oczekiwano RESOURCE_LOCKED dla noven_git_commit:', res);
      return false;
    },
  },
];

let currentTestIdx = 0;

function dispatchCurrentTest() {
  const current = tests[currentTestIdx];
  if (typeof current.beforeSend === 'function') {
    current.beforeSend();
  }
  send(current.request);
}

proc.stdout.on('data', (chunk) => {
  buffer += chunk.toString();
  const lines = buffer.split('\n');
  buffer = lines.pop();

  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const res = JSON.parse(line.trim());
      const test = tests[currentTestIdx];
      if (test && res.id === test.request.id) {
        console.log(test.name);
        const ok = test.verify(res);
        if (!ok) testPassed = false;

        currentTestIdx++;
        if (currentTestIdx < tests.length) {
          dispatchCurrentTest();
        } else {
          proc.stdin.end();
          proc.kill();
          cleanupTempDir();
          console.log('\n========================================');
          if (testPassed) {
            console.log('🎉 Wszystkie testy serwera MCP zaliczone pomyślnie!');
            process.exit(0);
          } else {
            console.error('❌ Niektóre testy serwera MCP zakończyły się niepowodzeniem.');
            process.exit(1);
          }
        }
      }
    } catch (e) {
      console.error('Błąd parsowania JSON:', line, e);
    }
  }
});

dispatchCurrentTest();
