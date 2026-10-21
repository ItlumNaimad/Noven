#!/usr/bin/env node

/**
 * Noven MCP (Model Context Protocol) Server v2.0
 * Pełna integracja środowiska Noven z agentami AI: Antigravity, Claude Desktop, Cursor, Freebuff, Kimi.
 * Umożliwia pełne sterowanie projektami, zadaniami, sprintami, dokumentami .nvt, grafem wiedzy,
 * analityką Pryzmat oraz synchronizacją Vault i Git.
 */

import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function getNovenDataDir() {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'noven');
  }
  return path.join(os.homedir(), '.local', 'share', 'noven');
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
    const response = await fetch(url, {
      ...options,
      headers,
    });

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

const TOOLS = [
  // --- SYSTEM & PROJECTS ---
  {
    name: 'noven_get_status',
    description: 'Pobiera stan działania aplikacji Noven, wersję i listę otwartych projektów.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'noven_list_projects',
    description: 'Zwraca listę wszystkich projektów w Noven wraz z ich identyfikatorami, katalogami Vault i opisami.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'noven_get_project',
    description: 'Pobiera szczegółowe metadane wybranego projektu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_create_project',
    description: 'Tworzy nowy projekt w aplikacji Noven z opcjonalnym powiązaniem z lokalnym katalogiem Vault.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Nazwa projektu' },
        short_desc: { type: 'string', description: 'Krótki opis projektu' },
        color: { type: 'string', description: 'Kolor akcentu projektu (kod HEX, np. #6366f1)' },
        has_sprints: { type: 'boolean', description: 'Czy projekt używa sprintów Scrum' },
        project_dir: { type: 'string', description: 'Ścieżka do fizycznego katalogu Vault (np. C:/Dropbox/MojProjekt)' },
      },
      required: ['name'],
    },
  },

  // --- KANBAN & TASKS ---
  {
    name: 'noven_list_columns',
    description: 'Pobiera listę kolumn tablicy Kanban (np. Backlog, To Do, In Progress, Review, Done).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_list_tasks',
    description: 'Zwraca listę zadań na tablicy Kanban dla wskazanego projektu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_get_kanban_board',
    description: 'Pobiera kompletną tablicę Kanban (kolumny z pogrupowanymi i posortowanymi zadaniami) w jednym zapytaniu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_create_task',
    description: 'Tworzy nowe zadanie w wybranej kolumnie projektu Noven (obsługuje column_id lub bezpośrednią nazwę column_name, np. "To Do", "Backlog").',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        column_id: { type: 'string', description: 'ID kolumny Kanbanu (opcjonalne jeśli podano column_name)' },
        column_name: { type: 'string', description: 'Nazwa kolumny Kanbanu (np. "To Do", "Backlog", "In Progress", "Done")' },
        title: { type: 'string', description: 'Tytuł zadania' },
        description: { type: 'string', description: 'Opis zadania (obsługuje Markdown/NVT)' },
        priority: {
          type: 'string',
          enum: ['none', 'low', 'medium', 'high', 'critical'],
          description: 'Priorytet zadania',
        },
        estimated_hours: { type: 'number', description: 'Szacowany czas wykonania w godzinach' },
        due_date: { type: 'string', description: 'Termin wykonania (RRRR-MM-DD)' },
      },
      required: ['project_id', 'title'],
    },
  },
  {
    name: 'noven_update_task',
    description: 'Aktualizuje tytuł, opis, priorytet, estymację lub kolumnę istniejącego zadania.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        task_id: { type: 'string', description: 'ID zadania' },
        title: { type: 'string', description: 'Nowy tytuł zadania' },
        description: { type: 'string', description: 'Nowy opis' },
        priority: { type: 'string', enum: ['none', 'low', 'medium', 'high', 'critical'] },
        estimated_hours: { type: 'number' },
        due_date: { type: 'string' },
        column_id: { type: 'string', description: 'Nowe ID kolumny' },
      },
      required: ['project_id', 'task_id'],
    },
  },
  {
    name: 'noven_move_task',
    description: 'Przenosi zadanie do innej kolumny Kanbanu (obsługuje new_column_id lub bezpośrednią nazwę target_column_name, np. "Done", "Review").',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        task_id: { type: 'string', description: 'ID zadania' },
        new_column_id: { type: 'string', description: 'ID docelowej kolumny Kanban (opcjonalne jeśli podano target_column_name)' },
        target_column_name: { type: 'string', description: 'Nazwa docelowej kolumny Kanban (np. "Done", "Review", "In Progress")' },
      },
      required: ['project_id', 'task_id'],
    },
  },
  {
    name: 'noven_delete_task',
    description: 'Usuwa zadanie z tablicy projektu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        task_id: { type: 'string', description: 'ID zadania do usunięcia' },
      },
      required: ['project_id', 'task_id'],
    },
  },

  // --- SPRINTS (SCRUM) ---
  {
    name: 'noven_list_sprints',
    description: 'Pobiera listę wszystkich sprintów projektu (zarówno aktywnych, jak i archiwalnych).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_get_active_sprint',
    description: 'Pobiera obecnie trwający (aktywny) sprint dla projektu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_create_sprint',
    description: 'Tworzy nowy sprint z określonym celem i ramami czasowymi.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        name: { type: 'string', description: 'Nazwa sprintu (np. Sprint 1 - Start)' },
        goal: { type: 'string', description: 'Główny cel sprintu' },
        start_date: { type: 'string', description: 'Data startu (RRRR-MM-DD)' },
        end_date: { type: 'string', description: 'Data zakończenia (RRRR-MM-DD)' },
      },
      required: ['project_id', 'name', 'start_date', 'end_date'],
    },
  },
  {
    name: 'noven_start_sprint',
    description: 'Uruchamia zaplanowany sprint.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        sprint_id: { type: 'string', description: 'ID sprintu' },
      },
      required: ['project_id', 'sprint_id'],
    },
  },
  {
    name: 'noven_end_sprint',
    description: 'Zamyka aktywny sprint i oblicza prędkość (velocity).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        sprint_id: { type: 'string', description: 'ID sprintu' },
      },
      required: ['project_id', 'sprint_id'],
    },
  },
  {
    name: 'noven_assign_task_to_sprint',
    description: 'Przypisuje zadanie do sprintu (lub odłącza poprzez podanie "none").',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        sprint_id: { type: 'string', description: 'ID sprintu lub "none"' },
        task_id: { type: 'string', description: 'ID zadania' },
      },
      required: ['project_id', 'sprint_id', 'task_id'],
    },
  },

  // --- ANALYTICS (PRYZMAT) ---
  {
    name: 'noven_get_kpi_summary',
    description: 'Pobiera kluczowe wskaźniki wydajności projektu: wskaźnik ukończenia, zadania opóźnione, rozkład pracy.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_get_burndown',
    description: 'Pobiera dane wykresu spalania (Burndown Chart) dla aktywnego sprintu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_get_velocity',
    description: 'Pobiera historię velocity zespołu z ostatnich sprintów.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },

  // --- NOTES & KNOWLEDGE BASE (.NVT) ---
  {
    name: 'noven_list_notes',
    description: 'Zwraca listę dokumentów i notatek w formacie NovumText (.nvt) w projekcie.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_get_note',
    description: 'Pobiera pełną treść i metadane wskazanej notatki NovumText.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        note_id: { type: 'string', description: 'ID notatki' },
      },
      required: ['project_id', 'note_id'],
    },
  },
  {
    name: 'noven_create_note',
    description: 'Tworzy nowy dokument NovumText (.nvt) z obsługą calloutów, zadań @task{} i linków wiedzy.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        title: { type: 'string', description: 'Tytuł notatki' },
        content: { type: 'string', description: 'Treść w formacie NovumText (.nvt)' },
      },
      required: ['project_id', 'title'],
    },
  },
  {
    name: 'noven_update_note',
    description: 'Aktualizuje tytuł lub treść istniejącego dokumentu NovumText.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        note_id: { type: 'string', description: 'ID notatki' },
        title: { type: 'string', description: 'Nowy tytuł' },
        content: { type: 'string', description: 'Nowa treść .nvt' },
      },
      required: ['project_id', 'note_id'],
    },
  },
  {
    name: 'noven_delete_note',
    description: 'Usuwa dokument z bazy wiedzy projektu.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
        note_id: { type: 'string', description: 'ID notatki' },
      },
      required: ['project_id', 'note_id'],
    },
  },
  {
    name: 'noven_get_graph',
    description: 'Pobiera węzły i krawędzie interaktywnego Grafu Powiązań Wiedzy Obsidian-style.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_parse_nvt',
    description: 'Parsuje składnię NovumText do wynikowego HTML i drzewa AST.',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Tekst w formacie NovumText (.nvt)' },
      },
      required: ['content'],
    },
  },

  // --- VAULT DIRECTORY & GIT CONTROL ---
  {
    name: 'noven_vault_sync',
    description: 'Wykonuje pełną dwukierunkową synchronizację projektu z jego fizycznym folderem Vault (zapis/odczyt plików .nvt i .json do Dropboxa, Google Drive lub Git).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_git_status',
    description: 'Sprawdza stan repozytorium Git w katalogu Vault projektu (zmodyfikowane pliki, branch, clean status).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Ścieżka do katalogu projektu' },
      },
      required: ['path'],
    },
  },
  {
    name: 'noven_git_commit',
    description: 'Tworzy commit w repozytorium Git projektu (wykonuje git add . oraz git commit z podanym komunikatem).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Ścieżka do katalogu projektu' },
        message: { type: 'string', description: 'Wiadomość commita' },
      },
      required: ['path', 'message'],
    },
  },
  {
    name: 'noven_sync_project_files',
    description: 'Synchronizuje stan między bazą SQLite (data.db) a plikami dyskowymi .noven/*.json oraz .nvt projektu, emitując event odświeżenia UI.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string', description: 'ID projektu' },
      },
      required: ['project_id'],
    },
  },
  {
    name: 'noven_inspect_schema',
    description: 'Pobiera bezpiecznie strukturę schematu tabel i kolumn bazy SQLite projektu (zastępuje blokowane zapytania PRAGMA).',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
];

const RESOURCES = [
  {
    uri: 'noven://projects',
    name: 'Lista projektów Noven',
    description: 'Bieżący katalog wszystkich otwartych projektów w Noven',
    mimeType: 'application/json',
  },
];

async function handleToolCall(name, args) {
  switch (name) {
    case 'noven_get_status':
      return await callNovenApi('/api/status');

    case 'noven_list_projects':
      return await callNovenApi('/api/projects');

    case 'noven_get_project':
      return await callNovenApi(`/api/projects/${args.project_id}`);

    case 'noven_create_project':
      return await callNovenApi('/api/projects', {
        method: 'POST',
        body: JSON.stringify(args),
      });

    case 'noven_list_columns':
      return await callNovenApi(`/api/projects/${args.project_id}/columns`);

    case 'noven_list_tasks':
      return await callNovenApi(`/api/projects/${args.project_id}/tasks`);

    case 'noven_get_kanban_board':
      return await callNovenApi(`/api/projects/${args.project_id}/board`);

    case 'noven_create_task':
      return await callNovenApi(`/api/projects/${args.project_id}/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          column_id: args.column_id,
          column_name: args.column_name,
          title: args.title,
          description: args.description || '',
          priority: args.priority || 'none',
          estimated_hours: args.estimated_hours,
          due_date: args.due_date,
          source: 'mcp',
        }),
      });

    case 'noven_update_task':
      return await callNovenApi(`/api/projects/${args.project_id}/tasks/${args.task_id}`, {
        method: 'PUT',
        body: JSON.stringify(args),
      });

    case 'noven_move_task':
      return await callNovenApi(`/api/projects/${args.project_id}/tasks/${args.task_id}/move`, {
        method: 'POST',
        body: JSON.stringify({
          new_column_id: args.new_column_id,
          target_column_name: args.target_column_name || args.new_column_name,
          source: 'mcp',
        }),
      });

    case 'noven_delete_task':
      return await callNovenApi(`/api/projects/${args.project_id}/tasks/${args.task_id}`, {
        method: 'DELETE',
      });

    case 'noven_list_sprints':
      return await callNovenApi(`/api/projects/${args.project_id}/sprints`);

    case 'noven_get_active_sprint':
      return await callNovenApi(`/api/projects/${args.project_id}/sprints/active`);

    case 'noven_create_sprint':
      return await callNovenApi(`/api/projects/${args.project_id}/sprints`, {
        method: 'POST',
        body: JSON.stringify(args),
      });

    case 'noven_start_sprint':
      return await callNovenApi(`/api/projects/${args.project_id}/sprints/${args.sprint_id}/start`, {
        method: 'POST',
      });

    case 'noven_end_sprint':
      return await callNovenApi(`/api/projects/${args.project_id}/sprints/${args.sprint_id}/end`, {
        method: 'POST',
      });

    case 'noven_assign_task_to_sprint':
      return await callNovenApi(
        `/api/projects/${args.project_id}/sprints/${args.sprint_id}/tasks/${args.task_id}`,
        { method: 'POST' }
      );

    case 'noven_get_kpi_summary':
      return await callNovenApi(`/api/projects/${args.project_id}/charts/kpi`);

    case 'noven_get_burndown':
      return await callNovenApi(`/api/projects/${args.project_id}/charts/burndown`);

    case 'noven_get_velocity':
      return await callNovenApi(`/api/projects/${args.project_id}/charts/velocity`);

    case 'noven_list_notes':
      return await callNovenApi(`/api/projects/${args.project_id}/notes`);

    case 'noven_get_note':
      return await callNovenApi(`/api/projects/${args.project_id}/notes/${args.note_id}`);

    case 'noven_create_note':
      return await callNovenApi(`/api/projects/${args.project_id}/notes`, {
        method: 'POST',
        body: JSON.stringify({
          title: args.title,
          content: args.content || '',
        }),
      });

    case 'noven_update_note':
      return await callNovenApi(`/api/projects/${args.project_id}/notes/${args.note_id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: args.title,
          content: args.content,
        }),
      });

    case 'noven_delete_note':
      return await callNovenApi(`/api/projects/${args.project_id}/notes/${args.note_id}`, {
        method: 'DELETE',
      });

    case 'noven_get_graph':
      return await callNovenApi(`/api/projects/${args.project_id}/graph`);

    case 'noven_parse_nvt':
      return await callNovenApi('/api/nvt/parse', {
        method: 'POST',
        body: JSON.stringify({ content: args.content }),
      });

    case 'noven_vault_sync':
    case 'noven_sync_project_files':
      return await callNovenApi(`/api/projects/${args.project_id}/vault/sync`, {
        method: 'POST',
      });

    case 'noven_inspect_schema':
      return await callNovenApi('/api/system/schema');

    case 'noven_git_status':
      return await callNovenApi(`/api/git/status?path=${encodeURIComponent(args.path)}`);

    case 'noven_git_commit':
      return await callNovenApi('/api/git/commit', {
        method: 'POST',
        body: JSON.stringify(args),
      });

    default:
      return { error: true, message: `Nieznane narzędzie: ${name}` };
  }
}

// Obsługa pętli JSON-RPC 2.0 przez stdio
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
    const { id, method, params } = request;

    if (method === 'initialize') {
      const response = {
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
            version: '2.0.0',
          },
        },
      };
      process.stdout.write(JSON.stringify(response) + '\n');
      return;
    }

    if (method === 'notifications/initialized') {
      return;
    }

    if (method === 'tools/list') {
      const response = {
        jsonrpc: '2.0',
        id,
        result: {
          tools: TOOLS,
        },
      };
      process.stdout.write(JSON.stringify(response) + '\n');
      return;
    }

    if (method === 'resources/list') {
      const response = {
        jsonrpc: '2.0',
        id,
        result: {
          resources: RESOURCES,
        },
      };
      process.stdout.write(JSON.stringify(response) + '\n');
      return;
    }

    if (method === 'resources/read') {
      const { uri } = params || {};
      let textContent = '';
      if (uri === 'noven://projects') {
        const projects = await callNovenApi('/api/projects');
        textContent = JSON.stringify(projects, null, 2);
      } else {
        textContent = JSON.stringify({ error: `Resource not found: ${uri}` });
      }

      const response = {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: textContent,
            },
          ],
        },
      };
      process.stdout.write(JSON.stringify(response) + '\n');
      return;
    }

    if (method === 'tools/call') {
      const { name, arguments: args } = params || {};
      const resultData = await handleToolCall(name, args || {});

      const response = {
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
      process.stdout.write(JSON.stringify(response) + '\n');
      return;
    }

    // Nieznana metoda
    if (id !== undefined) {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${method}` },
        }) + '\n'
      );
    }
  } catch (err) {
    process.stderr.write(`[Noven MCP Error]: ${err.message}\n`);
  }
});
