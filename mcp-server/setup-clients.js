#!/usr/bin/env node

/**
 * Automatyczny instalator i konfigurator Noven MCP Server dla klientów AI:
 * - Antigravity IDE (Gemini)
 * - Claude Desktop
 * - Cursor
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverScriptPath = path.resolve(__dirname, 'index.js');

console.log('=== Noven MCP Setup ===');
console.log(`Lokalizacja serwera MCP: ${serverScriptPath}\n`);

const novenMcpConfig = {
  command: 'node',
  args: [serverScriptPath],
  env: {},
};

// 1. Claude Desktop
try {
  let claudeConfigDir = '';
  if (process.platform === 'win32') {
    claudeConfigDir = path.join(process.env.APPDATA || '', 'Claude');
  } else if (process.platform === 'darwin') {
    claudeConfigDir = path.join(os.homedir(), 'Library', 'Application Support', 'Claude');
  } else {
    claudeConfigDir = path.join(os.homedir(), '.config', 'Claude');
  }

  const claudeConfigFile = path.join(claudeConfigDir, 'claude_desktop_config.json');
  if (fs.existsSync(claudeConfigDir)) {
    let config = { mcpServers: {} };
    if (fs.existsSync(claudeConfigFile)) {
      try {
        config = JSON.parse(fs.readFileSync(claudeConfigFile, 'utf8'));
      } catch {}
    }
    if (!config.mcpServers) config.mcpServers = {};
    config.mcpServers['noven'] = novenMcpConfig;
    fs.writeFileSync(claudeConfigFile, JSON.stringify(config, null, 2), 'utf8');
    console.log(`[OK] Skonfigurowano Claude Desktop: ${claudeConfigFile}`);
  } else {
    console.log(`[INFO] Claude Desktop nie jest zainstalowany w ${claudeConfigDir}`);
  }
} catch (e) {
  console.log(`[!] Błąd konfiguracji Claude Desktop: ${e.message}`);
}

// 2. Cursor
try {
  const cursorConfigDir = path.join(os.homedir(), '.cursor');
  const cursorConfigFile = path.join(cursorConfigDir, 'mcp.json');
  if (!fs.existsSync(cursorConfigDir)) {
    fs.mkdirSync(cursorConfigDir, { recursive: true });
  }
  let config = { mcpServers: {} };
  if (fs.existsSync(cursorConfigFile)) {
    try {
      config = JSON.parse(fs.readFileSync(cursorConfigFile, 'utf8'));
    } catch {}
  }
  if (!config.mcpServers) config.mcpServers = {};
  config.mcpServers['noven'] = novenMcpConfig;
  fs.writeFileSync(cursorConfigFile, JSON.stringify(config, null, 2), 'utf8');
  console.log(`[OK] Skonfigurowano Cursor: ${cursorConfigFile}`);
} catch (e) {
  console.log(`[!] Błąd konfiguracji Cursor: ${e.message}`);
}

console.log('\nDla Antigravity IDE / Claude Code CLI / Codex / innych klientów MCP wklej do konfiguracji MCP:');
console.log(
  JSON.stringify(
    {
      mcpServers: {
        noven: {
          command: 'node',
          args: [serverScriptPath],
        },
      },
    },
    null,
    2
  )
);

console.log('\nDla pełnej znajomości składni .nvt wskaż agentowi również skill: .agents/skills/noven-text/SKILL.md');
console.log('\nKonfiguracja serwera Noven MCP gotowa!');
console.log('Możesz teraz sterować aplikacją Noven z poziomu dowolnego agenta AI.');
