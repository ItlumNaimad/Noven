#!/usr/bin/env node

/**
 * Automatyczny test walidacyjny Noven MCP Server (JSON-RPC stdio protocol)
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverPath = path.resolve(__dirname, 'index.js');

console.log('🧪 Uruchamianie testów walidacyjnych serwera Noven MCP...\n');

const proc = spawn('node', [serverPath], {
  stdio: ['pipe', 'pipe', 'inherit'],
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
];

let currentTestIdx = 0;

proc.stdout.on('data', (chunk) => {
  buffer += chunk.toString();
  const lines = buffer.split('\n');
  buffer = lines.pop(); // reszta po ostatnim znaku nowej linii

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
          send(tests[currentTestIdx].request);
        } else {
          // Wszystkie testy zakończone
          proc.stdin.end();
          proc.kill();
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

// Rozpoczęcie pierwszego testu
send(tests[0].request);
