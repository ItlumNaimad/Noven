#!/usr/bin/env node

/**
 * Noven MCP (Model Context Protocol) Server v2.2
 * Pełna integracja środowiska Noven (App, IDE, Photo) z agentami AI: Antigravity, Claude Desktop, Cursor, Freebuff, Kimi.
 * Umożliwia pełne sterowanie projektami, zadaniami (Kanban & planowanie), sprintami,
 * wydarzeniami kalendarza (przedziały godzinowe, wydarzenia wielodniowe, harmonogram tygodnia, Kokpit),
 * dokumentami .nvt (@event{}, calendar{}, @task{}), grafem wiedzy, analityką Pryzmat, blokadami oraz Git/Vault.
 */

import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TOOLS, RESOURCES } from './schema.js';

function getNovenDataDir() {
  if (process.env.NOVEN_HOME) {
    return process.env.NOVEN_HOME;
  }
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'noven');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'noven');
  }
  return path.join(os.homedir(), '.local', 'share', 'noven');
}

function getLocksDirs() {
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

  pushUnique(path.join(getNovenDataDir(), 'locks'));
  pushUnique(path.join(os.homedir(), '.noven', 'locks'));
  return dirs;
}

function normalizeLockResource(input) {
  let norm = String(input || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
  if (process.platform === 'win32' && /^[A-Za-z]:\//.test(norm)) {
    norm = norm[0].toLowerCase() + norm.slice(1);
  }
  return norm;
}

function lockPathMatches(lockPath, targetPath) {
  const locked = normalizeLockResource(lockPath);
  const target = normalizeLockResource(targetPath);
  if (!locked || !target) return false;
  if (locked === target) return true;
  if (locked === '.' || target === '.') {
    return locked === target;
  }
  return target.startsWith(`${locked}/`) || locked.startsWith(`${target}/`);
}

export function assertResourceUnlocked(resources, actor = 'mcp') {
  const targets = (Array.isArray(resources) ? resources : [resources])
    .map((r) => String(r || '').trim())
    .filter(Boolean);

  if (targets.length === 0) {
    return null;
  }

  const nowMs = Date.now();
  const lockDirs = getLocksDirs();

  for (const dir of lockDirs) {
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

      const lockResource = String(raw.resource ?? raw.path ?? '').trim();
      const until = String(raw.until ?? raw.expires_at ?? '').trim();
      const lockedBy = String(raw.locked_by ?? '').trim();
      const files = Array.isArray(raw.files)
        ? raw.files.map((f) => String(f).trim()).filter(Boolean)
        : [];

      const untilMs = Date.parse(until);
      if (!until || Number.isNaN(untilMs) || untilMs <= nowMs) {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // Ignore cleanup errors
        }
        continue;
      }

      const sameActor = Boolean(actor && lockedBy && actor === lockedBy);
      if (sameActor) {
        continue;
      }

      for (const target of targets) {
        const matchedByResource = lockResource && lockPathMatches(lockResource, target);
        const matchedByFiles = files.some((f) => lockPathMatches(f, target));
        if (matchedByResource || matchedByFiles) {
          return {
            error: true,
            code: 'RESOURCE_LOCKED',
            resource: lockResource || files[0] || target,
            locked_by: lockedBy || 'unknown',
            until,
            message: `Zasób '${target}' jest obecnie zablokowany przez '${lockedBy || 'unknown'}' do ${until}.`,
          };
        }
      }
    }
  }

  return null;
}

function getServiceApiConfig(envPortKey, envTokenKey, portFile, tokenFile) {
  const dataDir = getNovenDataDir();
  let port = process.env[envPortKey]?.trim() || '';
  let token = process.env[envTokenKey]?.trim() || '';

  if (!port && portFile) {
    const portPath = path.join(dataDir, portFile);
    if (fs.existsSync(portPath)) {
      try {
        port = fs.readFileSync(portPath, 'utf8').trim();
      } catch {
        port = '';
      }
    }
  }

  if (!token && tokenFile) {
    const tokenPath = path.join(dataDir, tokenFile);
    if (fs.existsSync(tokenPath)) {
      try {
        token = fs.readFileSync(tokenPath, 'utf8').trim();
      } catch {
        token = '';
      }
    }
  }

  const portNum = Number(port);
  const validPort = port && Number.isInteger(portNum) && portNum > 0 && portNum <= 65535 ? String(portNum) : null;

  return {
    port: validPort,
    token,
    configured: Boolean(validPort),
  };
}

function getIdeApiConfig() {
  return getServiceApiConfig(
    'NOVEN_IDE_API_PORT',
    'NOVEN_IDE_API_TOKEN',
    '.ide_api_port',
    '.ide_api_token'
  );
}

function getPhotoApiConfig() {
  return getServiceApiConfig(
    'NOVEN_PHOTO_API_PORT',
    'NOVEN_PHOTO_API_TOKEN',
    '.photo_api_port',
    '.photo_api_token'
  );
}

async function callServiceApi(config, endpoint, options = {}, timeoutMs = 8000) {
  if (!config || !config.configured || !config.port) {
    return {
      offline: true,
      reason: 'not_configured',
      message: 'Brak aktywnego pliku portu lub zmiennej środowiskowej dla usługi.',
    };
  }

  const url = `http://127.0.0.1:${config.port}${endpoint}`;
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  if (config.token) {
    headers['Authorization'] = `Bearer ${config.token}`;
  }

  try {
    const fetchOpts = {
      ...options,
      headers,
      signal: options.signal || AbortSignal.timeout(timeoutMs),
    };
    const response = await fetch(url, fetchOpts);

    if (!response.ok) {
      const errText = await response.text();
      return {
        error: true,
        status: response.status,
        message: `Błąd usługi HTTP (${response.status}): ${errText}`,
      };
    }

    const rawText = await response.text();
    if (!rawText) return {};
    try {
      return JSON.parse(rawText);
    } catch {
      return { raw: rawText };
    }
  } catch (err) {
    return {
      offline: true,
      reason: err?.name || 'unreachable',
      message: `Nie można połączyć się z usługą na porcie ${config.port}: ${err.message}`,
    };
  }
}

const SKIP_SCAN_DIRS = new Set(['.git', 'node_modules', 'target', 'dist']);
const PROJECT_MARKERS = ['.git', 'Cargo.toml', 'package.json', 'project.godot'];
const MAX_SEARCH_FILE_BYTES = 1024 * 1024;
const SANITIZED_GIT_ENV_KEYS = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_COMMON_DIR',
  'GIT_PREFIX',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
];

function getSanitizedGitEnv() {
  const env = { ...process.env };
  for (const key of SANITIZED_GIT_ENV_KEYS) {
    delete env[key];
  }
  return env;
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseGitPorcelainStatus(output) {
  const lines = String(output || '').split(/\r?\n/).filter(Boolean);
  let branch = null;
  let ahead = 0;
  let behind = 0;
  const files = [];

  for (const line of lines) {
    if (line.startsWith('## ')) {
      const header = line.slice(3).trim();
      const [branchPart, rest] = header.split(' ', 2);
      const [localBranch] = branchPart.split('...');
      branch = localBranch || null;
      if (rest) {
        const aheadMatch = rest.match(/ahead (\d+)/);
        const behindMatch = rest.match(/behind (\d+)/);
        if (aheadMatch) ahead = Number(aheadMatch[1]);
        if (behindMatch) behind = Number(behindMatch[1]);
      }
      continue;
    }
    if (line.length >= 3) {
      files.push({
        status: line.slice(0, 2).trim() || line.slice(0, 2),
        path: line.slice(3),
      });
    }
  }

  return {
    branch,
    ahead,
    behind,
    clean: files.length === 0,
    files,
  };
}

function scanProjectsHeadless(customRoots, maxDepthInput) {
  const maxDepth = Math.max(0, Math.min(4, Number.isFinite(Number(maxDepthInput)) ? Number(maxDepthInput) : 2));
  const home = os.homedir();
  const roots = Array.isArray(customRoots) && customRoots.length > 0
    ? customRoots
    : [
        path.join(home, 'Documents'),
        path.join(home, 'Projects'),
        path.join(home, 'dev'),
        path.join(home, 'code'),
      ];

  const found = new Map();

  function walk(dir, depth) {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    const entryNames = new Set(entries.map((e) => e.name));
    const matchedMarkers = PROJECT_MARKERS.filter((m) => entryNames.has(m));
    if (matchedMarkers.length > 0) {
      const resolved = path.resolve(dir);
      if (!found.has(resolved)) {
        found.set(resolved, {
          name: path.basename(resolved),
          path: resolved,
          markers: matchedMarkers,
        });
      }
    }

    if (depth === maxDepth) return;

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SKIP_SCAN_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      walk(path.join(dir, entry.name), depth + 1);
    }
  }

  for (const root of roots) {
    if (typeof root === 'string' && root.trim() && fs.existsSync(root)) {
      walk(path.resolve(root), 0);
    }
  }

  return {
    online: false,
    app: 'noven-ide',
    source: 'headless_scan',
    projects: Array.from(found.values()),
  };
}

function searchWorkspaceHeadless(args) {
  const root = String(args.root || '').trim();
  const query = String(args.query || '');
  if (!root || !query) {
    return { error: true, message: 'Parametry root oraz query są wymagane.' };
  }
  const resolvedRoot = path.resolve(root);
  if (!fs.existsSync(resolvedRoot)) {
    return { error: true, message: `Katalog nie istnieje: ${resolvedRoot}` };
  }

  const caseSensitive = args.case_sensitive === true;
  const wholeWord = args.whole_word === true;
  const maxResults = Math.max(1, Math.min(500, Number(args.max_results) || 100));
  const extFilterRaw = String(args.extension_filter || '').trim();
  const allowedExts = extFilterRaw
    ? new Set(
        extFilterRaw
          .split(',')
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean)
          .map((e) => (e.startsWith('.') ? e : `.${e}`))
      )
    : null;

  const pattern = wholeWord ? `\\b${escapeRegExp(query)}\\b` : escapeRegExp(query);
  const matcher = new RegExp(pattern, caseSensitive ? '' : 'i');

  const matches = [];
  let truncated = false;

  function walk(dir) {
    if (truncated) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (truncated) return;
      if (entry.isDirectory()) {
        if (SKIP_SCAN_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;

      const filePath = path.join(dir, entry.name);
      if (allowedExts && !allowedExts.has(path.extname(entry.name).toLowerCase())) {
        continue;
      }

      let stat;
      try {
        stat = fs.statSync(filePath);
      } catch {
        continue;
      }
      if (!stat.isFile() || stat.size > MAX_SEARCH_FILE_BYTES) continue;

      let buf;
      try {
        buf = fs.readFileSync(filePath);
      } catch {
        continue;
      }
      if (buf.includes(0)) continue;

      const lines = buf.toString('utf8').split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const lineText = lines[i];
        const m = matcher.exec(lineText);
        if (m) {
          matches.push({
            path: filePath,
            line: i + 1,
            column: m.index + 1,
            text: lineText.slice(0, 300),
          });
          if (matches.length >= maxResults) {
            truncated = true;
            return;
          }
        }
      }
    }
  }

  walk(resolvedRoot);

  return {
    online: false,
    app: 'noven-ide',
    source: 'headless_fs',
    root: resolvedRoot,
    query,
    total_matches: matches.length,
    truncated,
    matches,
  };
}

function findAppBinary(envKey, baseNames) {
  const envBin = process.env[envKey]?.trim();
  if (envBin && fs.existsSync(envBin)) {
    return envBin;
  }

  const exeNames = process.platform === 'win32'
    ? baseNames.flatMap((n) => (n.endsWith('.exe') ? [n] : [`${n}.exe`, n]))
    : baseNames;

  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(moduleDir, '..');
  const searchDirs = [
    path.join(repoRoot, 'target', 'release'),
    path.join(repoRoot, 'target', 'debug'),
    path.dirname(process.execPath),
    path.join(getNovenDataDir(), 'bin'),
  ];

  for (const dir of searchDirs) {
    for (const exe of exeNames) {
      const candidate = path.join(dir, exe);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // Ignore stat errors
      }
    }
  }

  return null;
}

function trySpawnDetached(binaryPath, cliArgs) {
  try {
    const child = spawn(binaryPath, cliArgs, {
      detached: true,
      stdio: 'ignore',
    });
    child.on('error', () => {
      // Prevent unhandled async spawn error events from crashing the MCP server
    });
    child.unref();
    return { spawned: true, binary: binaryPath, pid: child.pid ?? null };
  } catch (err) {
    return { spawned: false, binary: binaryPath, error: err.message };
  }
}

function getRmbgFallbackStatus() {
  const rmbgPath = path.join(getNovenDataDir(), 'models', 'rmbg-1.4.onnx');
  let rmbgInstalled = false;
  try {
    const stat = fs.statSync(rmbgPath);
    rmbgInstalled = stat.isFile() && stat.size > 0;
  } catch {
    rmbgInstalled = false;
  }
  return { rmbg_installed: rmbgInstalled, rmbg_path: rmbgPath };
}

async function probePhotoAiProvidersHeadless() {
  const targets = [
    { provider: 'comfyui', url: 'http://127.0.0.1:8188/system_stats' },
    { provider: 'a1111', url: 'http://127.0.0.1:7860/sdapi/v1/sd-models' },
    { provider: 'local_sd', url: 'http://127.0.0.1:8080/health' },
  ];

  const providers = await Promise.all(
    targets.map(async (target) => {
      try {
        const res = await fetch(target.url, { signal: AbortSignal.timeout(1500) });
        return {
          provider: target.provider,
          endpoint_url: target.url,
          available: res.ok,
          status: res.status,
        };
      } catch (err) {
        return {
          provider: target.provider,
          endpoint_url: target.url,
          available: false,
          error: err.message,
        };
      }
    })
  );

  return {
    online: false,
    app: 'noven-photo',
    source: 'headless_probe',
    providers,
  };
}

function getNovenApiConfig() {
  const dataDir = getNovenDataDir();
  let port = process.env.NOVEN_API_PORT;
  let token = process.env.NOVEN_API_TOKEN;

  if (!port) {
    const portFile = path.join(dataDir, '.api_port');
    if (fs.existsSync(portFile)) {
      try {
        port = fs.readFileSync(portFile, 'utf8').trim();
      } catch {}
    }
  }

  if (!token) {
    const tokenFile = path.join(dataDir, '.api_token');
    if (fs.existsSync(tokenFile)) {
      try {
        token = fs.readFileSync(tokenFile, 'utf8').trim();
      } catch {}
    }
  }

  return { port: port || '48901', token: token || '' };
}

function buildQuery(params) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

async function callNovenApi(endpoint, options = {}) {
  const { port, token } = getNovenApiConfig();
  const url = `http://127.0.0.1:${port}${endpoint}`;

  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const fetchOpts = {
      ...options,
      headers,
    };
    if (!fetchOpts.signal && typeof options.timeoutMs === 'number') {
      fetchOpts.signal = AbortSignal.timeout(options.timeoutMs);
    }
    const response = await fetch(url, fetchOpts);

    if (!response.ok) {
      const errText = await response.text();
      return {
        error: true,
        status: response.status,
        message: `Błąd Noven API (${response.status}): ${errText}`,
      };
    }

    return await response.json();
  } catch (err) {
    return {
      error: true,
      message: `Nie można połączyć się z aplikacją Noven na porcie ${port}. Upewnij się, że Noven jest uruchomiony. (${err.message})`,
    };
  }
}

const NVT_SYNTAX_GUIDE = `# NovumText (.nvt) — Szybka ściągawka dla agenta AI
- Nagłówki: # H1, ## H2, ### H3, #### H4 z opcjonalną kotwicą @id{moj-slug}
- Formatowanie inline: *{bold}, _{italic}, __{underline}, ~{strike}, c{cyan}[tekst], \`code\`
- Nowa linia wymuszona: \\n (sekwencja ukośnik + n generuje <br />)
- Checkboxy lokalne: +[] otwarte, +[x] ukończone, +[/] w toku, +[~] anulowane
- Zadania Kanban Live: +[] Tytuł @task{column="To Do", priority=high, est="2h"}
- Wydarzenia Kalendarza Live:
  - Odnośnik inline do wydarzenia: @event{short_id} lub @event{Tytuł} lub @event{short_id|Własna etykieta}
  - Osadzony blok harmonogramu: calendar{days=14, project="current", limit=8, title="Nadchodzące wydarzenia"}
- Wykresy live z SQLite: burndown{sprint="active"}, progress_bar{sprint="active"}, bar_graph{days=7}, circle_graph{title="Status"}
- Callouty: note{...}, tip{...}, warn{...}, error{...}, box{label="...", border=#6366f1}
- Powiązania grafu: [[Tytuł Notatki]], p{notatka#sekcja | alias}
- Tabele zaawansowane: table{border=1} [!Nagłówek! | Kolumna] [dane |> | v] [|^ | dane]
`;

export { TOOLS, RESOURCES };

export async function handleToolCall(name, args = {}) {
  switch (name) {
    // --- SYSTEM & LOCKS ---
    case 'noven_get_status':
      return await callNovenApi('/api/status');

    case 'noven_get_active_context':
      return await callNovenApi('/api/context/active');

    case 'noven_inspect_schema':
      return await callNovenApi('/api/system/schema');

    case 'noven_list_locks':
      return await callNovenApi('/api/locks');

    case 'noven_acquire_lock':
      return await callNovenApi('/api/locks', {
        method: 'POST',
        body: JSON.stringify(args),
      });

    case 'noven_release_lock':
      return await callNovenApi('/api/locks/release', {
        method: 'POST',
        body: JSON.stringify(args),
      });

    // --- PROJECTS ---
    case 'noven_list_projects':
      return await callNovenApi('/api/projects');

    case 'noven_get_project':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}`);

    case 'noven_get_project_context': {
      const ctx = await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/context`
      );
      if (!ctx || ctx.error) return ctx;

      const urgentLimit = Math.max(1, Math.min(10, Number(args.urgent_limit ?? 5) || 5));
      const notesLimit = Math.max(1, Math.min(10, Number(args.notes_limit ?? 5) || 5));

      const topUrgent = Array.isArray(ctx.top_urgent_tasks)
        ? ctx.top_urgent_tasks.slice(0, urgentLimit)
        : [];

      const recentNotes = Array.isArray(ctx.recent_notes)
        ? ctx.recent_notes.slice(0, notesLimit)
        : Array.isArray(ctx.notes_index)
          ? [...ctx.notes_index]
              .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))
              .slice(0, notesLimit)
              .map((n) => ({
                id: n.id,
                title: n.title,
                folder: n.folder ?? null,
                updated_at: n.updated_at ?? null,
              }))
          : [];

      return {
        project: ctx.project
          ? {
              id: ctx.project.id,
              name: ctx.project.name,
              has_sprints: Boolean(ctx.project.has_sprints),
              target_date: ctx.project.target_date ?? null,
              project_dir: ctx.project.project_dir ?? null,
            }
          : null,
        active_sprint: ctx.active_sprint
          ? {
              id: ctx.active_sprint.id,
              name: ctx.active_sprint.name,
              goal: ctx.active_sprint.goal ?? '',
              start_date: ctx.active_sprint.start_date,
              end_date: ctx.active_sprint.end_date,
            }
          : null,
        columns: Array.isArray(ctx.columns)
          ? ctx.columns.map((c) => ({
              id: c.id,
              name: c.name,
              is_done: Boolean(c.is_done),
              tasks_count: c.tasks_count ?? 0,
            }))
          : [],
        tasks_summary: {
          total: ctx.tasks_summary?.total ?? 0,
          open: ctx.tasks_summary?.open ?? 0,
          done: ctx.tasks_summary?.done ?? 0,
          overdue: ctx.tasks_summary?.overdue ?? 0,
        },
        top_urgent_tasks: topUrgent,
        recent_notes: recentNotes,
        active_locks_count: Array.isArray(ctx.active_locks) ? ctx.active_locks.length : 0,
      };
    }

    case 'noven_create_project':
      return await callNovenApi('/api/projects', {
        method: 'POST',
        body: JSON.stringify(args),
      });

    case 'noven_update_project': {
      const { project_id, ...body } = args;
      return await callNovenApi(`/api/projects/${encodeURIComponent(project_id)}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
    }

    case 'noven_set_project_target_date':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/target-date`, {
        method: 'PUT',
        body: JSON.stringify({ target_date: args.target_date ?? null }),
      });

    // --- KANBAN & TASKS ---
    case 'noven_list_columns':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/columns`);

    case 'noven_list_tasks':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks${buildQuery({
          column_id: args.column_id,
          sprint_id: args.sprint_id,
          priority: args.priority,
          status: args.status,
          overdue: args.overdue !== undefined ? String(args.overdue) : undefined,
          search: args.search,
          assignee_id: args.assignee_id,
        })}`
      );

    case 'noven_get_task':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}`
      );

    case 'noven_get_kanban_board':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/board`);

    case 'noven_create_task':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          column_id: args.column_id,
          column_name: args.column_name,
          title: args.title,
          description: args.description || '',
          priority: args.priority || 'none',
          estimated_hours: args.estimated_hours,
          due_date: args.due_date,
          scheduled_date: args.scheduled_date,
          sprint_id: args.sprint_id,
          source: 'mcp',
        }),
      });

    case 'noven_update_task':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ ...args, source: 'mcp' }),
        }
      );

    case 'noven_move_task':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}/move`,
        {
          method: 'POST',
          body: JSON.stringify({
            target_column_id: args.target_column_id || args.new_column_id,
            target_column_name: args.target_column_name,
            sort_order: args.sort_order,
            source: 'mcp',
          }),
        }
      );

    case 'noven_schedule_task':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}/schedule`,
        {
          method: 'POST',
          body: JSON.stringify({ scheduled_date: args.scheduled_date ?? null }),
        }
      );

    case 'noven_complete_task':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}/complete`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );

    case 'noven_delete_task':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}`,
        { method: 'DELETE' }
      );

    case 'noven_batch_tasks':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/tasks/batch`,
        {
          method: 'POST',
          body: JSON.stringify({
            operations: Array.isArray(args.operations) ? args.operations : [],
            source: 'mcp',
          }),
        }
      );

    case 'noven_manage_task_relations': {
      const action = String(args.action || 'list').trim().toLowerCase();
      const basePath = `/api/projects/${encodeURIComponent(args.project_id)}/tasks/${encodeURIComponent(args.task_id)}/relations`;
      if (action === 'list') {
        return await callNovenApi(basePath);
      }
      if (action === 'add') {
        return await callNovenApi(basePath, {
          method: 'POST',
          body: JSON.stringify({
            related_task_id: args.related_task_id,
            relation_type: args.relation_type,
            source: 'mcp',
          }),
        });
      }
      if (action === 'remove') {
        if (args.relation_id) {
          return await callNovenApi(
            `${basePath}/${encodeURIComponent(args.relation_id)}`,
            { method: 'DELETE' }
          );
        }
        return await callNovenApi(
          `${basePath}${buildQuery({
            related_task_id: args.related_task_id,
            relation_type: args.relation_type,
            source: 'mcp',
          })}`,
          { method: 'DELETE' }
        );
      }
      return {
        error: true,
        message: `Nieprawidłowa akcja '${action}' (dozwolone: list, add, remove)`,
      };
    }

    // --- CALENDAR EVENTS & COCKPIT ---
    case 'noven_get_cockpit':
      return await callNovenApi('/api/cockpit');

    case 'noven_get_week_schedule':
      return await callNovenApi(
        `/api/calendar/week${buildQuery({
          week_start: args.week_start,
          project_id: args.project_id,
        })}`
      );

    case 'noven_get_time_blocking':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/time-blocking${buildQuery({
          date: args.date,
          work_start: args.work_start,
          work_end: args.work_end,
        })}`
      );

    case 'noven_list_events':
      return await callNovenApi(
        `/api/calendar/events${buildQuery({
          start_date: args.start_date,
          end_date: args.end_date,
          project_id: args.project_id,
        })}`
      );

    case 'noven_get_event':
      return await callNovenApi(`/api/calendar/events/${encodeURIComponent(args.event_query)}`);

    case 'noven_create_event':
      return await callNovenApi('/api/calendar/events', {
        method: 'POST',
        body: JSON.stringify({ ...args, source: 'mcp' }),
      });

    case 'noven_update_event': {
      const { event_id, ...body } = args;
      return await callNovenApi(`/api/calendar/events/${encodeURIComponent(event_id)}`, {
        method: 'PUT',
        body: JSON.stringify({ ...body, source: 'mcp' }),
      });
    }

    case 'noven_delete_event':
      return await callNovenApi(`/api/calendar/events/${encodeURIComponent(args.event_id)}`, {
        method: 'DELETE',
      });

    case 'noven_import_ics':
      return await callNovenApi('/api/calendar/import-ics', {
        method: 'POST',
        body: JSON.stringify({
          ics_content: args.ics_content,
          project_id: args.project_id,
          source: 'mcp',
        }),
      });

    // --- SPRINTS ---
    case 'noven_list_sprints':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/sprints`);

    case 'noven_get_active_sprint':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/sprints/active`);

    case 'noven_create_sprint':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/sprints`, {
        method: 'POST',
        body: JSON.stringify(args),
      });

    case 'noven_start_sprint':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/sprints/${encodeURIComponent(args.sprint_id)}/start`,
        { method: 'POST', body: JSON.stringify({}) }
      );

    case 'noven_end_sprint':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/sprints/${encodeURIComponent(args.sprint_id)}/end`,
        {
          method: 'POST',
          body: JSON.stringify({ velocity: args.velocity }),
        }
      );

    case 'noven_assign_task_to_sprint':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/sprints/${encodeURIComponent(args.sprint_id)}/tasks/${encodeURIComponent(args.task_id)}`,
        { method: 'POST', body: JSON.stringify({}) }
      );

    // --- ANALYTICS ---
    case 'noven_get_kpi_summary':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/charts/kpi`);

    case 'noven_get_burndown':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/charts/burndown`);

    case 'noven_get_velocity':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/charts/velocity`);

    // --- SEARCH ---
    case 'noven_search':
      return await callNovenApi(
        `/api/search${buildQuery({
          q: args.q,
          project_id: args.project_id,
          types: args.types,
          limit: args.limit,
        })}`
      );

    // --- NOTES & GRAPH (.NVT) ---
    case 'noven_list_notes': {
      const includeContent = args.include_content === true;
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/notes${buildQuery({
          include_content: includeContent ? 'true' : 'false',
        })}`
      );
    }

    case 'noven_get_note':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/notes/${encodeURIComponent(args.note_id)}`
      );

    case 'noven_get_note_outline':
      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/notes/${encodeURIComponent(args.note_id)}/outline`
      );

    case 'noven_create_note': {
      const lockErr = assertResourceUnlocked(
        [`projects/${args.project_id}`, args.file_path].filter(Boolean),
        'mcp'
      );
      if (lockErr) return lockErr;

      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/notes`, {
        method: 'POST',
        body: JSON.stringify({
          title: args.title,
          content: args.content || '',
          folder: args.folder,
          source: 'mcp',
        }),
      });
    }

    case 'noven_update_note': {
      const initialLockErr = assertResourceUnlocked(
        [`projects/${args.project_id}`, `notes/${args.note_id}`, args.file_path].filter(Boolean),
        'mcp'
      );
      if (initialLockErr) return initialLockErr;

      const noteMeta = await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/notes/${encodeURIComponent(args.note_id)}`,
        { timeoutMs: 400 }
      );
      if (noteMeta && !noteMeta.error && noteMeta.file_path) {
        const fileLockErr = assertResourceUnlocked([noteMeta.file_path], 'mcp');
        if (fileLockErr) return fileLockErr;
      }

      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/notes/${encodeURIComponent(args.note_id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            title: args.title,
            content: args.content,
            folder: args.folder,
            source: 'mcp',
          }),
        }
      );
    }

    case 'noven_patch_note': {
      const initialLockErr = assertResourceUnlocked(
        [`projects/${args.project_id}`, `notes/${args.note_id}`, args.file_path].filter(Boolean),
        'mcp'
      );
      if (initialLockErr) return initialLockErr;

      const noteMeta = await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/notes/${encodeURIComponent(args.note_id)}`,
        { timeoutMs: 400 }
      );
      if (noteMeta && !noteMeta.error && noteMeta.file_path) {
        const fileLockErr = assertResourceUnlocked([noteMeta.file_path], 'mcp');
        if (fileLockErr) return fileLockErr;
      }

      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/notes/${encodeURIComponent(args.note_id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            mode: args.mode,
            content: args.content,
            heading: args.heading,
            position: args.position,
            target: args.target,
            replacement: args.replacement,
            replace_all: args.replace_all,
            expected_content_hash: args.expected_content_hash,
            source: 'mcp',
          }),
        }
      );
    }

    case 'noven_delete_note': {
      const initialLockErr = assertResourceUnlocked(
        [`projects/${args.project_id}`, `notes/${args.note_id}`, args.file_path].filter(Boolean),
        'mcp'
      );
      if (initialLockErr) return initialLockErr;

      const noteMeta = await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/notes/${encodeURIComponent(args.note_id)}`,
        { timeoutMs: 400 }
      );
      if (noteMeta && !noteMeta.error && noteMeta.file_path) {
        const fileLockErr = assertResourceUnlocked([noteMeta.file_path], 'mcp');
        if (fileLockErr) return fileLockErr;
      }

      return await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}/notes/${encodeURIComponent(args.note_id)}`,
        { method: 'DELETE' }
      );
    }

    case 'noven_get_graph':
      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/graph`);

    case 'noven_get_global_graph':
      return await callNovenApi('/api/graph');

    case 'noven_parse_nvt':
      return await callNovenApi('/api/nvt/parse', {
        method: 'POST',
        body: JSON.stringify({
          content: args.content,
          project_id: args.project_id || null,
        }),
      });

    // --- VAULT & GIT ---
    case 'noven_vault_sync':
    case 'noven_sync_project_files': {
      const initialLockErr = assertResourceUnlocked([`projects/${args.project_id}`], 'mcp');
      if (initialLockErr) return initialLockErr;

      const projectMeta = await callNovenApi(
        `/api/projects/${encodeURIComponent(args.project_id)}`,
        { timeoutMs: 400 }
      );
      if (projectMeta && !projectMeta.error && projectMeta.project_dir) {
        const dirLockErr = assertResourceUnlocked([projectMeta.project_dir], 'mcp');
        if (dirLockErr) return dirLockErr;
      }

      return await callNovenApi(`/api/projects/${encodeURIComponent(args.project_id)}/vault/sync`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
    }

    case 'noven_git_status':
      return await callNovenApi(`/api/git/status?path=${encodeURIComponent(args.path)}`);

    case 'noven_git_commit': {
      const lockErr = assertResourceUnlocked([args.path || '.'], 'mcp');
      if (lockErr) return lockErr;

      return await callNovenApi('/api/git/commit', {
        method: 'POST',
        body: JSON.stringify(args),
      });
    }

    // --- NOVEN IDE ---
    case 'noven_ide_status': {
      const res = await callServiceApi(getIdeApiConfig(), '/api/ide/status');
      if (res?.offline) {
        return {
          online: false,
          app: 'noven-ide',
          message: 'Noven IDE nie jest uruchomiony (brak aktywnego mostka HTTP).',
        };
      }
      return res;
    }

    case 'noven_ide_discover_projects': {
      const res = await callServiceApi(getIdeApiConfig(), '/api/ide/projects/discover');
      if (res?.offline) {
        return scanProjectsHeadless(args.roots, args.max_depth);
      }
      return res;
    }

    case 'noven_ide_workspace_search': {
      if (!args.root || !args.query) {
        return { error: true, message: 'Parametry root oraz query są wymagane.' };
      }
      const res = await callServiceApi(getIdeApiConfig(), '/api/ide/workspace/search', {
        method: 'POST',
        body: JSON.stringify({
          root: args.root,
          query: args.query,
          case_sensitive: args.case_sensitive,
          whole_word: args.whole_word,
          extension_filter: args.extension_filter,
          max_results: args.max_results,
        }),
      });
      if (res?.offline) {
        return searchWorkspaceHeadless(args);
      }
      return res;
    }

    case 'noven_ide_git_changes': {
      const root = String(args.root || '').trim();
      if (!root) {
        return { error: true, message: 'Parametr root jest wymagany.' };
      }
      const res = await callServiceApi(
        getIdeApiConfig(),
        `/api/ide/git/changes${buildQuery({ root })}`
      );
      if (res?.offline) {
        try {
          const out = execFileSync(
            'git',
            ['-C', root, 'status', '--porcelain=v1', '-b'],
            {
              env: getSanitizedGitEnv(),
              encoding: 'utf8',
              timeout: 8000,
              stdio: ['ignore', 'pipe', 'pipe'],
            }
          );
          return {
            online: false,
            app: 'noven-ide',
            source: 'headless_git',
            root,
            ...parseGitPorcelainStatus(out),
          };
        } catch (err) {
          return {
            error: true,
            online: false,
            app: 'noven-ide',
            message: `Nie udało się uruchomić git status dla '${root}': ${err.message}`,
          };
        }
      }
      return res;
    }

    case 'noven_ide_diagnostics': {
      const res = await callServiceApi(getIdeApiConfig(), '/api/ide/workspace/diagnostics');
      if (res?.offline) {
        return {
          online: false,
          app: 'noven-ide',
          diagnostics: [],
          message: 'Noven IDE nie jest uruchomiony; diagnostyka LSP jest niedostępna offline.',
        };
      }
      return res;
    }

    case 'noven_ide_open': {
      const targetPath = String(args.path || '').trim();
      if (!targetPath) {
        return { error: true, message: 'Parametr path jest wymagany.' };
      }
      const res = await callServiceApi(getIdeApiConfig(), '/api/ide/open', {
        method: 'POST',
        body: JSON.stringify({
          path: targetPath,
          line: args.line,
          project_id: args.project_id,
        }),
      });
      if (res?.offline) {
        const binPath = findAppBinary('NOVEN_IDE_BIN', ['noven-ide', 'Noven IDE']);
        if (!binPath) {
          return {
            error: true,
            online: false,
            app: 'noven-ide',
            message:
              'Noven IDE nie jest uruchomiony i nie znaleziono pliku wykonywalnego (ustaw NOVEN_IDE_BIN).',
          };
        }
        const spawnArgs = [targetPath];
        if (args.line !== undefined && args.line !== null) {
          spawnArgs.push('--line', String(args.line));
        }
        const launched = trySpawnDetached(binPath, spawnArgs);
        if (!launched.spawned) {
          return {
            error: true,
            online: false,
            app: 'noven-ide',
            message: `Nie udało się uruchomić Noven IDE (${binPath}): ${launched.error}`,
          };
        }
        return {
          online: false,
          app: 'noven-ide',
          launched: true,
          binary: launched.binary,
          pid: launched.pid,
          path: targetPath,
        };
      }
      return res;
    }

    // --- NOVEN PHOTO ---
    case 'noven_photo_status': {
      const res = await callServiceApi(getPhotoApiConfig(), '/api/photo/status');
      if (res?.offline) {
        return {
          online: false,
          app: 'noven-photo',
          ...getRmbgFallbackStatus(),
        };
      }
      return res;
    }

    case 'noven_photo_list_recent': {
      const res = await callServiceApi(getPhotoApiConfig(), '/api/photo/recent');
      if (res?.offline) {
        const recentPath = path.join(getNovenDataDir(), 'photo_recent.json');
        if (!fs.existsSync(recentPath)) {
          return [];
        }
        try {
          const parsed = JSON.parse(fs.readFileSync(recentPath, 'utf8'));
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      }
      return res;
    }

    case 'noven_photo_open': {
      const targetPath = String(args.path || '').trim();
      if (!targetPath) {
        return { error: true, message: 'Parametr path jest wymagany.' };
      }
      const res = await callServiceApi(getPhotoApiConfig(), '/api/photo/open', {
        method: 'POST',
        body: JSON.stringify({ path: targetPath }),
      });
      if (res?.offline) {
        const binPath = findAppBinary('NOVEN_PHOTO_BIN', ['noven-photo', 'Noven Photo']);
        if (!binPath) {
          return {
            error: true,
            online: false,
            app: 'noven-photo',
            message:
              'Noven Photo nie jest uruchomiony i nie znaleziono pliku wykonywalnego (ustaw NOVEN_PHOTO_BIN).',
          };
        }
        const launched = trySpawnDetached(binPath, ['--open', targetPath]);
        if (!launched.spawned) {
          return {
            error: true,
            online: false,
            app: 'noven-photo',
            message: `Nie udało się uruchomić Noven Photo (${binPath}): ${launched.error}`,
          };
        }
        return {
          online: false,
          app: 'noven-photo',
          launched: true,
          binary: launched.binary,
          pid: launched.pid,
          path: targetPath,
        };
      }
      return res;
    }

    case 'noven_photo_ai_providers': {
      const res = await callServiceApi(getPhotoApiConfig(), '/api/photo/ai/health', {
        method: 'POST',
        body: JSON.stringify({
          provider: args.provider,
          endpoint_url: args.endpoint_url,
          cli_binary_path: args.cli_binary_path,
        }),
      });
      if (res?.offline) {
        return await probePhotoAiProvidersHeadless();
      }
      return res;
    }

    case 'noven_photo_insert_layer': {
      const res = await callServiceApi(getPhotoApiConfig(), '/api/photo/insert-layer', {
        method: 'POST',
        body: JSON.stringify({
          name: args.name,
          path: args.path,
          png_base64: args.png_base64,
          data_url: args.data_url,
          x: args.x,
          y: args.y,
        }),
      });
      if (res?.offline) {
        return {
          error: true,
          offline: true,
          app: 'noven-photo',
          message: 'Noven Photo nie jest uruchomiony. Uruchom aplikację Noven Photo, aby wstawić warstwę.',
        };
      }
      return res;
    }

    case 'noven_photo_ai_generate': {
      if (args.output_path) {
        const lockErr = assertResourceUnlocked([args.output_path], 'mcp');
        if (lockErr) return lockErr;
      }
      if (!args.provider || !args.prompt) {
        return { error: true, message: 'Parametry provider oraz prompt są wymagane.' };
      }
      const res = await callServiceApi(
        getPhotoApiConfig(),
        '/api/photo/ai/generate',
        {
          method: 'POST',
          body: JSON.stringify({
            provider: args.provider,
            endpoint_url: args.endpoint_url,
            cli_binary_path: args.cli_binary_path,
            model_path: args.model_path,
            prompt: args.prompt,
            negative_prompt: args.negative_prompt,
            width: args.width,
            height: args.height,
            steps: args.steps,
            cfg_scale: args.cfg_scale,
            seed: args.seed,
            checkpoint: args.checkpoint,
            sampler: args.sampler,
            timeout_secs: args.timeout_secs,
            output_path: args.output_path,
            insert_as_layer: args.insert_as_layer,
            layer_name: args.layer_name,
          }),
        },
        180000
      );
      if (res?.offline) {
        return {
          error: true,
          offline: true,
          app: 'noven-photo',
          message: 'Noven Photo nie jest uruchomiony. Uruchom aplikację Noven Photo, aby wygenerować obraz AI.',
        };
      }
      return res;
    }

    default:
      return { error: true, message: `Nieznane narzędzie: ${name}` };
  }
}

export async function handleJsonRpcRequest(request) {
  const { id, method, params } = request;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: {
          tools: {},
          resources: {},
        },
        serverInfo: {
          name: 'noven-mcp',
          version: '2.2.0',
        },
      },
    };
  }

  if (method === 'notifications/initialized') {
    return null;
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: TOOLS,
      },
    };
  }

  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: RESOURCES,
      },
    };
  }

  if (method === 'resources/read') {
    const { uri } = params || {};
    let textContent = '';
    let mimeType = 'application/json';
    if (uri === 'noven://projects') {
      const projects = await callNovenApi('/api/projects');
      textContent = JSON.stringify(projects, null, 2);
    } else if (uri === 'noven://cockpit') {
      const cockpit = await callNovenApi('/api/cockpit');
      textContent = JSON.stringify(cockpit, null, 2);
    } else if (uri === 'noven://nvt-syntax') {
      mimeType = 'text/markdown';
      textContent = NVT_SYNTAX_GUIDE;
    } else {
      textContent = JSON.stringify({ error: `Resource not found: ${uri}` });
    }

    return {
      jsonrpc: '2.0',
      id,
      result: {
        contents: [
          {
            uri,
            mimeType,
            text: textContent,
          },
        ],
      },
    };
  }

  if (method === 'tools/call') {
    const { name, arguments: args } = params || {};
    const resultData = await handleToolCall(name, args || {});

    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [
          {
            type: 'text',
            text: typeof resultData === 'string' ? resultData : JSON.stringify(resultData, null, 2),
          },
        ],
        isError: resultData?.error === true,
      },
    };
  }

  if (id !== undefined) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  }
  return null;
}

// Uruchamiamy pętlę stdio tylko gdy plik odpalany jest bezpośrednio jako serwer MCP
const selfPath = path.resolve(fileURLToPath(import.meta.url));
const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isMain =
  entryPath !== '' &&
  (process.platform === 'win32'
    ? entryPath.toLowerCase() === selfPath.toLowerCase()
    : entryPath === selfPath);

if (isMain) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: false,
  });

  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    try {
      const request = JSON.parse(trimmed);
      const response = await handleJsonRpcRequest(request);
      if (response) {
        process.stdout.write(JSON.stringify(response) + '\n');
      }
    } catch (err) {
      process.stderr.write(`[Noven MCP Error]: ${err.message}\n`);
    }
  });
}
