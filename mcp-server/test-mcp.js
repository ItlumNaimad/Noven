#!/usr/bin/env node

/**
 * Automatyczny test walidacyjny Noven MCP Server (JSON-RPC stdio protocol + Lock Guard)
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { assertResourceUnlocked, handleToolCall } from './index.js';
import { execFileSync } from 'node:child_process';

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

// Bezpośredni test noven_get_project_context i noven_batch_tasks na lokalnym mock serwerze HTTP
const mockRequests = [];
const mockServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    mockRequests.push({ method: req.method, url: req.url, body: body ? JSON.parse(body) : null });
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET' && req.url === '/api/projects/p-1/context') {
      res.end(JSON.stringify({
        project: { id: 'p-1', name: 'Noven Test', has_sprints: true, target_date: '2026-12-31', project_dir: '/tmp/p1', color: '#fff' },
        active_sprint: { id: 'sp-1', name: 'Sprint 1', goal: 'MVP', start_date: '2026-12-01', end_date: '2026-12-14' },
        columns: [{ id: 'c1', name: 'To Do', is_done: false, tasks_count: 3, color: '#6366f1' }],
        tasks_summary: { total: 3, open: 2, done: 1, overdue: 1, by_id: { huge: { title: 'should be trimmed' } } },
        top_urgent_tasks: [
          { id: 't1', short_id: 'a1', title: 'Urgent 1', priority: 'critical', is_overdue: true },
          { id: 't2', short_id: 'a2', title: 'Urgent 2', priority: 'high', is_overdue: false },
          { id: 't3', short_id: 'a3', title: 'Urgent 3', priority: 'low', is_overdue: false },
        ],
        recent_notes: [
          { id: 'n1', title: 'Note 1', folder: 'docs', updated_at: '2026-12-20T10:00:00Z' },
          { id: 'n2', title: 'Note 2', folder: null, updated_at: '2026-12-19T10:00:00Z' },
        ],
        notes_index: [{ id: 'n1', title: 'Note 1', content_hash: 'abc' }],
        active_locks: [{ resource: 'docs/' }],
      }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/projects/p-1/tasks/batch') {
      res.end(JSON.stringify({
        project_id: 'p-1',
        total: 2,
        succeeded: 2,
        failed: 0,
        results: [
          { index: 0, op: 'create', ok: true, task_id: 't-new' },
          { index: 1, op: 'complete', ok: true, task_id: 't-old' },
        ],
      }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/projects/p-1/tasks/t-1/relations') {
      res.end(JSON.stringify({
        task_id: 't-1',
        subtasks: [{ id: 'r-1', related_task_id: 't-2', relation_type: 'subtask' }],
        blockers: [],
        blocks: [],
        summary: { task_id: 't-1', subtasks_done: 0, subtasks_total: 1, open_blockers: 0, total_blockers: 0 },
      }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/projects/p-1/tasks/t-1/relations') {
      res.statusCode = 201;
      res.end(JSON.stringify({ id: 'r-2', task_id: 't-1', related_task_id: 't-3', relation_type: 'blocked_by' }));
      return;
    }
    if (req.method === 'DELETE' && req.url === '/api/projects/p-1/tasks/t-1/relations/r-2') {
      res.end(JSON.stringify({ deleted: 1 }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/projects/p-1/notes/n-1/outline') {
      res.end(JSON.stringify({
        note_id: 'n-1',
        project_id: 'p-1',
        title: 'Plan',
        content_hash: 'abc123',
        line_count: 10,
        headings: [{ level: 1, title: 'Wstęp', anchor: 'intro', line: 1 }],
        anchors: [{ id: 'intro', line: 1, heading: 'Wstęp' }],
        updated_at: '2026-12-25T15:00:00Z',
      }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/context/active') {
      res.end(JSON.stringify({
        project_id: 'p-1',
        active_view: 'notes',
        active_note_id: 'n-1',
        active_task_id: null,
        updated_at: '2026-12-23T19:00:00Z',
      }));
      return;
    }
    if (req.method === 'GET' && req.url.startsWith('/api/projects/p-1/time-blocking')) {
      res.end(JSON.stringify({
        project_id: 'p-1',
        date: '2026-12-26',
        work_start_min: 540,
        work_end_min: 1020,
        summary: {
          total_busy_hours: 1.5,
          total_free_hours: 6.5,
          estimated_task_hours: 2,
          overloaded: false,
          conflicts: [],
          free_windows: [],
        },
      }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'Not found' }));
  });
});

await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
const mockPort = mockServer.address().port;
const prevPort = process.env.NOVEN_API_PORT;
const prevToken = process.env.NOVEN_API_TOKEN;
try {
  process.env.NOVEN_API_PORT = String(mockPort);
  process.env.NOVEN_API_TOKEN = 'test-token';

  const ctx = await handleToolCall('noven_get_project_context', {
    project_id: 'p-1',
    urgent_limit: 2,
    notes_limit: 1,
  });
  assert.equal(ctx.project?.id, 'p-1');
  assert.equal(ctx.active_sprint?.name, 'Sprint 1');
  assert.equal(ctx.tasks_summary?.overdue, 1);
  assert.equal('by_id' in ctx.tasks_summary, false, 'compact snapshot must omit by_id');
  assert.equal('notes_index' in ctx, false, 'compact snapshot must omit notes_index');
  assert.equal(ctx.top_urgent_tasks.length, 2);
  assert.equal(ctx.recent_notes.length, 1);
  assert.equal(ctx.active_locks_count, 1);

  const batchRes = await handleToolCall('noven_batch_tasks', {
    project_id: 'p-1',
    operations: [
      { op: 'create', title: 'Nowe zadanie', priority: 'high' },
      { op: 'complete', task_id: 't-old' },
    ],
  });
  assert.equal(batchRes.succeeded, 2);
  assert.equal(batchRes.failed, 0);
  const batchReq = mockRequests.find((r) => r.url === '/api/projects/p-1/tasks/batch');
  assert.equal(batchReq?.body?.source, 'mcp');
  assert.equal(batchReq?.body?.operations?.length, 2);

  const relList = await handleToolCall('noven_manage_task_relations', {
    project_id: 'p-1',
    task_id: 't-1',
    action: 'list',
  });
  assert.equal(relList.summary?.subtasks_total, 1);
  const relAdd = await handleToolCall('noven_manage_task_relations', {
    project_id: 'p-1',
    task_id: 't-1',
    action: 'add',
    related_task_id: 't-3',
    relation_type: 'blocked_by',
  });
  assert.equal(relAdd.id, 'r-2');
  const relDel = await handleToolCall('noven_manage_task_relations', {
    project_id: 'p-1',
    task_id: 't-1',
    action: 'remove',
    relation_id: 'r-2',
  });
  assert.equal(relDel.deleted, 1);

  const outline = await handleToolCall('noven_get_note_outline', {
    project_id: 'p-1',
    note_id: 'n-1',
  });
  assert.equal(outline.note_id, 'n-1');
  assert.equal(outline.content_hash, 'abc123');
  assert.equal(outline.headings?.length, 1);

  const activeCtx = await handleToolCall('noven_get_active_context', {});
  assert.equal(activeCtx.project_id, 'p-1');
  assert.equal(activeCtx.active_view, 'notes');
  assert.equal(activeCtx.active_note_id, 'n-1');

  const tb = await handleToolCall('noven_get_time_blocking', {
    project_id: 'p-1',
    date: '2026-12-26',
    work_start: 540,
    work_end: 1020,
  });
  assert.equal(tb.project_id, 'p-1');
  assert.equal(tb.date, '2026-12-26');
  assert.equal(tb.summary?.total_busy_hours, 1.5);
  assert.equal(tb.summary?.overloaded, false);
  console.log('  ✅ [PASS] Bezpośredni test noven_get_project_context, noven_batch_tasks, noven_manage_task_relations, noven_get_note_outline, noven_get_active_context i noven_get_time_blocking');
} catch (err) {
  console.error('  ❌ [FAIL] Bezpośredni test noven_get_project_context / noven_batch_tasks:', err);
  mockServer.close();
  cleanupTempDir();
  process.exit(1);
} finally {
  if (prevPort === undefined) delete process.env.NOVEN_API_PORT;
  else process.env.NOVEN_API_PORT = prevPort;
  if (prevToken === undefined) delete process.env.NOVEN_API_TOKEN;
  else process.env.NOVEN_API_TOKEN = prevToken;
  mockServer.close();
}

// Bezpośrednie testy mostków HTTP IDE & Photo (weryfikacja nagłówka Bearer Authorization i wszystkich 12 narzędzi)
const ideRequests = [];
const ideServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    ideRequests.push({
      method: req.method,
      url: req.url,
      auth: req.headers.authorization || '',
      body: body ? JSON.parse(body) : null,
    });
    res.setHeader('Content-Type', 'application/json');
    if (req.headers.authorization !== 'Bearer ide-secret-token') {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/ide/status') {
      res.end(JSON.stringify({ online: true, app: 'noven-ide', version: '0.2.0' }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/ide/projects/discover') {
      res.end(JSON.stringify({ projects: [{ name: 'Noven', path: '/tmp/noven' }] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/ide/open') {
      res.end(JSON.stringify({ ok: true, opened: JSON.parse(body).path }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/ide/workspace/search') {
      res.end(JSON.stringify({ matches: [{ path: 'src/lib.rs', line: 10, text: 'fn main()' }] }));
      return;
    }
    if (req.method === 'GET' && req.url?.startsWith('/api/ide/git/changes')) {
      res.end(JSON.stringify({ branch: 'main', clean: false, files: [{ status: 'M', path: 'README.md' }] }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/ide/workspace/diagnostics') {
      res.end(JSON.stringify({ diagnostics: [{ severity: 'warning', message: 'unused var' }] }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'Not found' }));
  });
});

const photoRequests = [];
const photoServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    photoRequests.push({
      method: req.method,
      url: req.url,
      auth: req.headers.authorization || '',
      body: body ? JSON.parse(body) : null,
    });
    res.setHeader('Content-Type', 'application/json');
    if (req.headers.authorization !== 'Bearer photo-secret-token') {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/photo/status') {
      res.end(JSON.stringify({ online: true, app: 'noven-photo', rmbg_installed: true }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/photo/recent') {
      res.end(JSON.stringify([{ name: 'banner.png', path: '/tmp/banner.png' }]));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/photo/open') {
      res.end(JSON.stringify({ ok: true, opened: JSON.parse(body).path }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/photo/insert-layer') {
      res.end(JSON.stringify({ ok: true, layer_id: 'layer-1' }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/photo/ai/health') {
      res.end(JSON.stringify({ providers: [{ provider: 'comfyui', available: true }] }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/photo/ai/generate') {
      res.end(JSON.stringify({ ok: true, output_path: JSON.parse(body).output_path || '/tmp/gen.png' }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'Not found' }));
  });
});

await new Promise((resolve) => ideServer.listen(0, '127.0.0.1', resolve));
await new Promise((resolve) => photoServer.listen(0, '127.0.0.1', resolve));
const idePort = ideServer.address().port;
const photoPort = photoServer.address().port;

const savedBridgeEnv = {
  NOVEN_IDE_API_PORT: process.env.NOVEN_IDE_API_PORT,
  NOVEN_IDE_API_TOKEN: process.env.NOVEN_IDE_API_TOKEN,
  NOVEN_PHOTO_API_PORT: process.env.NOVEN_PHOTO_API_PORT,
  NOVEN_PHOTO_API_TOKEN: process.env.NOVEN_PHOTO_API_TOKEN,
  NOVEN_HOME: process.env.NOVEN_HOME,
};

function restoreEnvKey(key, val) {
  if (val === undefined) delete process.env[key];
  else process.env[key] = val;
}

const tempHomeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noven-mcp-home-'));
const tempWsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'noven-mcp-ws-'));

try {
  // 1) Live IDE HTTP bridge (6 tools)
  process.env.NOVEN_IDE_API_PORT = String(idePort);
  process.env.NOVEN_IDE_API_TOKEN = 'ide-secret-token';
  process.env.NOVEN_PHOTO_API_PORT = String(photoPort);
  process.env.NOVEN_PHOTO_API_TOKEN = 'photo-secret-token';

  assert.equal((await handleToolCall('noven_ide_status', {})).online, true);
  assert.equal((await handleToolCall('noven_ide_discover_projects', {})).projects?.[0]?.name, 'Noven');
  assert.equal((await handleToolCall('noven_ide_open', { path: 'src/main.rs', line: 42, project_id: 'p-1' })).ok, true);
  assert.equal((await handleToolCall('noven_ide_workspace_search', { root: '/tmp/noven', query: 'fn main', case_sensitive: true, max_results: 10 })).matches?.length, 1);
  assert.equal((await handleToolCall('noven_ide_git_changes', { root: '/tmp/noven' })).branch, 'main');
  assert.equal((await handleToolCall('noven_ide_diagnostics', {})).diagnostics?.length, 1);

  assert.equal(ideRequests.length, 6);
  assert.ok(ideRequests.every((r) => r.auth === 'Bearer ide-secret-token'));

  // 2) Live Photo HTTP bridge (6 tools)
  assert.equal((await handleToolCall('noven_photo_status', {})).online, true);
  assert.equal((await handleToolCall('noven_photo_list_recent', {}))[0]?.name, 'banner.png');
  assert.equal((await handleToolCall('noven_photo_open', { path: '/tmp/banner.png' })).ok, true);
  assert.equal((await handleToolCall('noven_photo_insert_layer', { name: 'Overlay', path: '/tmp/o.png', x: 10, y: 20 })).layer_id, 'layer-1');
  assert.equal((await handleToolCall('noven_photo_ai_providers', { provider: 'comfyui' })).providers?.[0]?.available, true);
  assert.equal((await handleToolCall('noven_photo_ai_generate', { provider: 'comfyui', prompt: 'cyberpunk owl', output_path: '/tmp/owl.png' })).ok, true);

  assert.equal(photoRequests.length, 6);
  assert.ok(photoRequests.every((r) => r.auth === 'Bearer photo-secret-token'));
  console.log('  ✅ [PASS] Mostki HTTP IDE & Photo (12 narzędzi + nagłówki Bearer Authorization)');

  // 3) Offline headless fallbacks (w tym weryfikacja braku fallbacku do .api_port/.api_token!)
  delete process.env.NOVEN_IDE_API_PORT;
  delete process.env.NOVEN_IDE_API_TOKEN;
  delete process.env.NOVEN_PHOTO_API_PORT;
  delete process.env.NOVEN_PHOTO_API_TOKEN;
  process.env.NOVEN_HOME = tempHomeDir;
  fs.writeFileSync(path.join(tempHomeDir, '.api_port'), String(idePort));
  fs.writeFileSync(path.join(tempHomeDir, '.api_token'), 'ide-secret-token');

  const offIdeStatus = await handleToolCall('noven_ide_status', {});
  assert.equal(offIdeStatus.online, false);
  assert.equal(offIdeStatus.app, 'noven-ide');

  // Headless workspace search: skips node_modules/.git/target/dist and files > 1 MiB
  fs.writeFileSync(path.join(tempWsDir, 'hello.txt'), 'needle_token here\nother line\n');
  fs.writeFileSync(path.join(tempWsDir, 'big.txt'), 'needle_token ' + 'x'.repeat(1024 * 1024 + 16));
  fs.mkdirSync(path.join(tempWsDir, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(tempWsDir, 'node_modules', 'skip.js'), 'needle_token skip');
  fs.mkdirSync(path.join(tempWsDir, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(tempWsDir, 'dist', 'skip.js'), 'needle_token skip');

  const offSearch = await handleToolCall('noven_ide_workspace_search', {
    root: tempWsDir,
    query: 'needle_token',
  });
  assert.equal(offSearch.online, false);
  assert.equal(offSearch.total_matches, 1);
  assert.ok(offSearch.matches[0].path.endsWith('hello.txt'));

  // Headless git changes
  const gitRepoDir = path.join(tempWsDir, 'repo');
  fs.mkdirSync(gitRepoDir, { recursive: true });
  const gitEnv = { ...process.env };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES']) {
    delete gitEnv[k];
  }
  execFileSync('git', ['init', '-b', 'main', gitRepoDir], { env: gitEnv, stdio: 'ignore' });
  fs.writeFileSync(path.join(gitRepoDir, 'dirty.txt'), 'untracked');
  const offGit = await handleToolCall('noven_ide_git_changes', { root: gitRepoDir });
  assert.equal(offGit.online, false);
  assert.equal(offGit.source, 'headless_git');
  assert.equal(offGit.clean, false);
  assert.ok(offGit.files.some((f) => f.path === 'dirty.txt'));

  // Headless photo status (missing & present RMBG model)
  const offPhotoStatusMissing = await handleToolCall('noven_photo_status', {});
  assert.equal(offPhotoStatusMissing.online, false);
  assert.equal(offPhotoStatusMissing.app, 'noven-photo');
  assert.equal(offPhotoStatusMissing.rmbg_installed, false);
  assert.ok(offPhotoStatusMissing.rmbg_path.endsWith(path.join('models', 'rmbg-1.4.onnx')));

  fs.mkdirSync(path.join(tempHomeDir, 'models'), { recursive: true });
  fs.writeFileSync(path.join(tempHomeDir, 'models', 'rmbg-1.4.onnx'), 'mock-onnx');
  const offPhotoStatusPresent = await handleToolCall('noven_photo_status', {});
  assert.equal(offPhotoStatusPresent.rmbg_installed, true);

  // Headless photo list recent (missing & present photo_recent.json)
  const recentMissing = await handleToolCall('noven_photo_list_recent', {});
  assert.deepEqual(recentMissing, []);
  fs.writeFileSync(
    path.join(tempHomeDir, 'photo_recent.json'),
    JSON.stringify([{ name: 'draft.png', path: 'C:/tmp/draft.png' }])
  );
  const recentPresent = await handleToolCall('noven_photo_list_recent', {});
  assert.equal(recentPresent.length, 1);
  assert.equal(recentPresent[0].name, 'draft.png');

  console.log('  ✅ [PASS] Offline fallbacky IDE & Photo (status, search, git_changes, rmbg, photo_recent.json, brak fallbacku do .api_port)');
} catch (err) {
  console.error('  ❌ [FAIL] Testy IDE & Photo bridge / offline fallbacks:', err);
  ideServer.close();
  photoServer.close();
  fs.rmSync(tempHomeDir, { recursive: true, force: true });
  fs.rmSync(tempWsDir, { recursive: true, force: true });
  cleanupTempDir();
  process.exit(1);
} finally {
  for (const [k, v] of Object.entries(savedBridgeEnv)) {
    restoreEnvKey(k, v);
  }
  ideServer.close();
  photoServer.close();
  fs.rmSync(tempHomeDir, { recursive: true, force: true });
  fs.rmSync(tempWsDir, { recursive: true, force: true });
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
      if (
        res.result?.serverInfo?.name === 'noven-mcp' &&
        res.result?.serverInfo?.version === '2.2.0' &&
        res.result?.protocolVersion === '2024-11-05'
      ) {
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
      if (Array.isArray(tools) && tools.length === 69) {
        console.log(`  ✅ [PASS] Załadowano ${tools.length} narzędzi MCP (oczekiwane 69)`);
        const sampleTools = [
          'noven_get_status',
          'noven_get_active_context',
          'noven_get_project_context',
          'noven_create_task',
          'noven_batch_tasks',
          'noven_manage_task_relations',
          'noven_list_tasks',
          'noven_schedule_task',
          'noven_complete_task',
          'noven_list_sprints',
          'noven_get_cockpit',
          'noven_get_week_schedule',
          'noven_get_time_blocking',
          'noven_create_event',
          'noven_get_event',
          'noven_update_event',
          'noven_delete_event',
          'noven_list_events',
          'noven_import_ics',
          'noven_list_notes',
          'noven_get_note_outline',
          'noven_patch_note',
          'noven_search',
          'noven_vault_sync',
          'noven_git_status',
          'noven_ide_status',
          'noven_ide_discover_projects',
          'noven_ide_open',
          'noven_ide_workspace_search',
          'noven_ide_git_changes',
          'noven_ide_diagnostics',
          'noven_photo_status',
          'noven_photo_list_recent',
          'noven_photo_open',
          'noven_photo_insert_layer',
          'noven_photo_ai_providers',
          'noven_photo_ai_generate',
        ];
        const allPresent = sampleTools.every((t) => tools.some((tool) => tool.name === t));
        const listNotesSchema = tools.find((t) => t.name === 'noven_list_notes')?.inputSchema?.properties;
        const listTasksSchema = tools.find((t) => t.name === 'noven_list_tasks')?.inputSchema?.properties;
        const contextSchema = tools.find((t) => t.name === 'noven_get_project_context')?.inputSchema?.properties;
        const batchSchema = tools.find((t) => t.name === 'noven_batch_tasks')?.inputSchema?.properties;
        const outlineSchema = tools.find((t) => t.name === 'noven_get_note_outline')?.inputSchema;
        const timeBlockingSchema = tools.find((t) => t.name === 'noven_get_time_blocking')?.inputSchema;
        const hasNewSchemas =
          Boolean(listNotesSchema?.include_content) &&
          Boolean(listTasksSchema?.priority) &&
          Boolean(listTasksSchema?.status) &&
          Boolean(listTasksSchema?.overdue) &&
          Boolean(listTasksSchema?.search) &&
          Boolean(listTasksSchema?.assignee_id) &&
          Boolean(contextSchema?.project_id) &&
          Boolean(batchSchema?.project_id) &&
          Boolean(batchSchema?.operations) &&
          Boolean(outlineSchema?.properties?.project_id) &&
          Boolean(outlineSchema?.properties?.note_id) &&
          outlineSchema?.required?.includes('project_id') &&
          outlineSchema?.required?.includes('note_id') &&
          Boolean(timeBlockingSchema?.properties?.project_id) &&
          Boolean(timeBlockingSchema?.properties?.date) &&
          Boolean(timeBlockingSchema?.properties?.work_start) &&
          Boolean(timeBlockingSchema?.properties?.work_end) &&
          timeBlockingSchema?.required?.includes('project_id');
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
  {
    name: '9. Lock guard na noven_photo_ai_generate (zablokowany output_path)',
    beforeSend: () => {
      fs.writeFileSync(
        path.join(tempLocksDir, 'photo_out_locked.lock.json'),
        JSON.stringify({
          resource: 'assets/generated/hero.png',
          locked_by: 'kimi',
          until: '2099-12-31T23:59:59Z',
        })
      );
    },
    request: {
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: {
        name: 'noven_photo_ai_generate',
        arguments: {
          provider: 'comfyui',
          prompt: 'minimalist icon',
          output_path: 'assets/generated/hero.png',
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
          console.log('  ✅ [PASS] noven_photo_ai_generate zablokowane kodem RESOURCE_LOCKED (locked_by: kimi)');
          return true;
        }
      } catch {}
      console.error('  ❌ [FAIL] Oczekiwano RESOURCE_LOCKED dla noven_photo_ai_generate:', res);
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
