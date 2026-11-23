---
name: agents-coordination
description: >-
  Enforces multi-agent collaboration protocols, subagent/swarm model selection rules, file locking with TTL and heartbeats, Git commit/branch conventions, and execution reporting based on AGENTS.md. Use this skill when delegating work to subagents or a swarm, preparing git commits, coordinating multi-agent workflows, managing file locks, or logging automated tasks.
---

# Multi-Agent Coordination Protocol in Noven

This skill defines the rules of engagement for AI tools (Freebuff, Kimi, Antigravity, Qodex) collaborating on the Noven codebase, as specified in `AGENTS.md`.

---

## 1. File Locking & Concurrency Protection

To prevent concurrent overwrites and race conditions:
1. **Lock Directory**: `~/.noven/locks/` (or `%APPDATA%/noven/locks/` on Windows).
2. **Lock Format**:
   ```json
   {
     "path": "src-tauri/src/nvt_parser/",
     "locked_by": "antigravity",
     "locked_at": "2026-09-10T11:00:00Z",
     "expires_at": "2026-09-10T13:00:00Z",
     "purpose": "Implement table parsing with colspans and rowspans",
     "files": ["src-tauri/src/nvt_parser/table_parser.rs"]
   }
   ```
3. **Lock Rules**:
   - Default TTL is 2 hours.
   - Active agents refresh lock timestamp with a heartbeat every 30 seconds.
   - If a lock file is older than TTL, it is considered expired and can be overridden.
   - Always verify file content hash before writing to disk to detect external modifications.

---

## 2. Git Conventions for Agents

### Branching Convention
```
{tool}/{typ}/{krótki-opis}
```
Examples:
- `antigravity/feat/api-server-axum`
- `kimi/fix/parser-table-rowspan`
- `freebuff/feat/kanban-wip-limits`
- `qodex/test/endpoint-tasks`

### Commit Message Convention
```
[{tool}] {typ}: {krótki opis}
```
Examples:
- `[antigravity] feat: add REST API endpoints for tasks and notes`
- `[kimi] fix: correct table continuation parsing in lexer`
- `[freebuff] refactor: improve column drag and drop feedback`
- `[qodex] test: add integration tests for sprint burndown aggregation`

### Commit Rights & PR Policy
- Only commit working, validated code (run `cargo clippy` and `npm run check` or typechecks).
- **Rule**: Never push directly to `main` without developer approval. Work on feature branches.

---

## 3. Execution Reporting

After finishing a non-trivial task or refactoring phase, agents write a standardized execution report to:
`~/.noven/logs/{tool}-{timestamp}.json` (or `%APPDATA%/noven/logs/`):
```json
{
  "tool": "antigravity",
  "action": "implement_skills_and_guidelines",
  "files_changed": [
    ".agents/skills/solidjs-reactivity/SKILL.md",
    ".agents/skills/tauri-v2-patterns/SKILL.md",
    ".agents/skills/novumtext-parser-spec/SKILL.md",
    ".agents/skills/sqlite-rusqlite-patterns/SKILL.md",
    ".agents/skills/agents-coordination/SKILL.md",
    ".agents/skills/d3-graph-canvas/SKILL.md"
  ],
  "duration_ms": 1240,
  "success": true
}
```

---

## 4. Subagent & Swarm Model Allocation Policy

To protect user rate limits and balance speed vs. reasoning power during parallel execution (`/swarm` or `invoke_subagent`):

| Role | Allowed / Preferred Models | When to Use |
| :--- | :--- | :--- |
| **Orchestrator / Coordinator** | **`Gemini 4 Neon (Medium)`** (`gemini-4-neon-medium`) or **`Gemini 4 Hydrogen (XHigh)`** (`gemini-4-hydrogen-xhigh`) | Primary planning, task decomposition, cross-module judgment, landing diffs, and final quality decisions. |
| **Subagents / Swarm Workers (Standard)** | **`Gemini 4 Hydrogen (Low)`** (`gemini-4-hydrogen-low`) → **`Gemini 4 Hydrogen (Medium)`** (`gemini-4-hydrogen-medium`) → **`Gemini 4 Hydrogen (High)`** (`gemini-4-hydrogen-high`) | Research, isolated component edits, CSS/UI fixes, verifier checks, stall monitor (`Low`), and standard backend/frontend tasks. |
| **Subagents / Swarm Workers (Complex Work)** | **`Gemini 4 Neon (Low)`** (`gemini-4-neon-low`) | Tricky multi-file refactors, intricate lexer/parser state machines, concurrency/sync edge cases, or deep root-cause debugging. |

**Execution rules:**
- Avoid spawning multiple heavy **Argon** workers simultaneously; reserve quota cleanly by assigning `model` explicitly in `swarm{action:"add", ...}` (and `swarm{action:"model", name:"coordinator", model:...}` if switching orchestrator) according to the table above.
- For single `invoke_subagent` calls (where `Model` takes `inherit` / `pro` / `flash` / `flash_lite`), pick `flash` / `flash_lite` for read-only lookups and lighter tasks unless deep reasoning is needed.
- Always inspect live quotas via `swarm{action:"models", all:true}` before launching a large swarm.
