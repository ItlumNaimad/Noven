#!/usr/bin/env node

/**
 * Noven MCP (Model Context Protocol) Server v2.1
 * Pełna integracja środowiska Noven z agentami AI: Antigravity, Claude Desktop, Cursor, Freebuff, Kimi.
 * Umożliwia pełne sterowanie projektami, zadaniami (Kanban & planowanie), sprintami,
 * wydarzeniami kalendarza (przedziały godzinowe, wydarzenia wielodniowe, harmonogram tygodnia, Kokpit),
 * dokumentami .nvt (@event{}, calendar{}, @task{}), grafem wiedzy, analityką Pryzmat, blokadami oraz Git/Vault.
 */

import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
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
          version: '2.1.0',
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
