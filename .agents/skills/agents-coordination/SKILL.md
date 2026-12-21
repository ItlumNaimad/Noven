---
name: agents-coordination
description: >-
  Enforces multi-agent LeSS coordination protocols, Git Worktree isolation, Gemini Helium/Neon model budgeting, lean MCP file locking for shared paths, Git commit/branch conventions, and `ai-feedback` Issue triage based on AGENTS.md and agents-coordinator-noven. Use this skill when delegating work to subagents or a swarm, preparing git commits, coordinating multi-agent workflows, or managing shared-path locks.
---

# Multi-Agent Coordination Protocol in Noven

This skill defines the rules of engagement for AI teams and tools (Freebuff, Kimi, Antigravity, Qodex) collaborating on the Noven monorepo, aligned with `AGENTS.md` and `agents-coordinator-noven`.

---

## 1. LeSS Multi-Team Topology & GitHub Projects (#7 `Noven Kanban`)

All sprint planning and tracking runs through **GitHub Project #7 (`Noven Kanban`, owner: `ItlumNaimad`)**. Every piece of work maps to an atomic GitHub Issue with Acceptance Criteria (`Backlog` → `Todo` → `In Progress` → `Done`).

| Role / Team | Owned Monorepo Domains | Responsibilities |
| :--- | :--- | :--- |
| **Orchestrator / PO** | Governance (`#7 Noven Kanban`, sprint specs) | Sets Sprint Goals, DoD, and priorities; decomposes work into atomic Issues; delegates instead of coding directly. |
| **Team 1 — Noven IDE & Integration** | `apps/noven-ide/**`, `packages/noven-editor/**`, `packages/noven-ui-tokens/**` *(shared: `crates/noven-core/**`)* | Builds Noven IDE features and App ↔ IDE integration contracts (offline RO SQLite, Outbox, Context HUD, live sync). |
| **Team 2 — Noven App & AI Feedback Triage** | `apps/noven-app/**`, `crates/noven-nvt-core/**`, `mcp-server/**`, `services/marketplace-api/**` | Maintains Noven App, NVT parser, MCP server, and Marketplace API; triages `ai-feedback` Issues each sprint. |
| **Team 3 — Repo, Integration & Release** | `.github/**`, `scripts/**`, `.githooks/**`, root manifests & lockfiles | Guards domain isolation, merges verified branches to `main`, maintains worktrees, and publishes GitHub **Pre-Releases** (`v*`). |

### AI Feedback Loop (`ai-feedback` Label)
- Check for duplicates first: `gh issue list --label ai-feedback --search "<keyword>"`.
- Limit to **1–2 high-signal issues** per agent per sprint (reproducible UX/API/DX friction or clear feature gap).
- Team 2 triages `ai-feedback` issues on Project #7 during sprint refinement.

---

## 2. Git Worktrees & Lean Locking (Shared Paths Only)

### Mandatory Isolation: Git Worktrees
Never run multiple writing teams inside the same working directory:
- **Team 1 (IDE):** dedicated worktree (e.g., `../Noven-wt-ide`)
- **Team 2 (App):** dedicated worktree (e.g., `../Noven-wt-app`)
- **Team 3 (Repo/Release):** primary repository checkout
- Inside a swarm with concurrent writers, use `workspace: "share"` (or `"branch"`). Readers/verifiers stay on `"inherit"`.

### Lean Locking (Shared Cross-Team Paths Only)
- Acquire locks **only** when touching shared paths: `crates/noven-core/`, `packages/noven-editor/`, `packages/noven-ui-tokens/`, `Cargo.toml`/`Cargo.lock`, `package.json`/`package-lock.json`.
- Use MCP tools: `noven_acquire_lock`, `noven_release_lock`, `noven_list_locks` (backed by `%APPDATA%/noven/locks/` on Windows / `~/.noven/locks/` on Unix; 2h TTL auto-pruned by `scripts/boundary-check.mjs`).
- Do **not** run 30-second heartbeat loops, manual pre-write file hashing, or manual `~/.noven/logs/*.json` reports — Git commits, compact handoffs, and GitHub Issues are the source of truth.

---

## 3. Git Conventions & Quality Gates

### Branching Convention
```
{category}/{kebab-desc}  or  {tool}/{category}/{kebab-desc}
```
Categories: `ui`, `backend`, `nvt`, `sync`, `mcp`, `ci`, `docs`, `feat`, `fix`, `refactor`, `test`, `release`.
Optional tool prefix: `antigravity`, `freebuff`, `kimi`, `qodex`.

### Commit Message Convention
- Atomic (`1` logical change per commit), selective staging (`git add <files>`, never blind `git add -A`), linked with `Refs #<id>` or `Closes #<id>`:
  - `<type>(<scope>): <imperative summary>` (e.g., `feat(ide): add offline RO context fallback`)
  - or `[{tool}] <type>: <summary>` (e.g., `[kimi] fix: handle rowspan continuation in lexer`)

### Actual Monorepo Commands
- Install Git hooks: `npm run hooks:install`
- Boundary check: `npm run check:boundaries`
- Fast delta loop: `npm --workspace=@noven/<app|ide|editor|ui-tokens> run typecheck` / `test`, `cargo test -p <crate> --lib`
- Full 7/7 gate: `npm run verify` (push feature branch: `npm run push`; Team 3 on merged `main`: `node scripts/verify-and-push.mjs --push --allow-main`)

---

## 4. Subagent & Swarm Model Allocation Policy

Always set `model` explicitly when spawning subagents or swarm workers — never let cheap tasks inherit a heavy orchestrator model.

| Role / Task Class | Required Model | When to Use |
| :--- | :--- | :--- |
| **Orchestrators / SCRUM Masters / PO** | **`Gemini Neon (Medium)`** / **`Gemini Neon (High)`** | Sprint planning, cross-team prioritization, final architectural judgment. |
| **Research / Docs / Git / Verifiers / Triage** | **`Gemini Helium (Low)`** *(or `flash_lite` / `flash`)* | Read-only lookups, issue checks, diff summaries, doc updates, stall monitor, test runs. |
| **Standard Coding (IDE / App / Shared Crates & Packages)** | **`Gemini Helium (High)`** | Feature implementation, component edits, unit tests, standard refactors. |
| **Errors / Merge Conflicts / Hard Debugging** | **`Gemini Neon (Low)`** / **`Gemini Neon (Medium)`** | Escalation for tricky concurrency/sync bugs, parser edge cases, or non-trivial merge conflicts. |

**Token hygiene:**
- Spawn fresh Helium-based sessions per sprint/milestone rather than waking large legacy transcripts.
- Use targeted reads (`StartLine`/`EndLine`, search, `git diff --stat`) and batch independent tool calls.
- Keep inter-team handoffs under **250 words** (`Team`, `Issue`, `Branch/Commit`, `Scope/Files`, `Checks`, `AI Feedback Issues`, `Blockers/Next`).
