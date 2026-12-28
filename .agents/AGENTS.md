# AGENTS.md — Noven Monorepo Operational Protocol

> **Scope:** Compact active contract for AI agents working in the **Noven** monorepo (`Tauri v2 + Rust + SolidJS + SQLite + NovumText .nvt`, `0.9.4-beta-0.5+`).
> **Detailed Reference (on-demand only):** Full v1.0 architecture problem registry, REST/WebSocket schemas, legacy CLI examples, and appendices live in [docs/architecture/agents-protocol-reference.md](../docs/architecture/agents-protocol-reference.md). Read that file only when working directly on the Axum API, WebSocket events, or external CLI integration.
> **Multi-Team LeSS Protocol:** Follow `agents-coordinator-noven` (or `.agents/skills/agents-coordination/SKILL.md`) for sprint orchestration on GitHub Project #7 (`Noven Kanban`), Gemini model budgeting, and Team 3 autonomous pre-releases.

---

## 1. Core Architectural Invariants
- **Single source of truth (SQLite):** Never mutate `.nvt` task bindings directly via ad-hoc text edits to change task state; use the Noven REST API or `noven` MCP tools so SQLite and `.nvt` stay synchronized.
- **SQLite concurrency model:** Single writer (`Mutex<Connection>`) + read-only readers (`noven-core::ro_db`, `PRAGMA query_only = true`). Never introduce connection pools for SQLite writes.
- **Cross-platform paths:** Always use `dirs::data_dir()` / Tauri path APIs (overrideable via `NOVEN_HOME` / `NOVEN_LOCKS_DIR`), never hardcode Unix `~/.noven/`.
- **Author tracking & enums:** Preserve `source` (`ui | antigravity | freebuff | kimi | qodex`) and textual `Priority` enum (`none | low | medium | high | critical`).
- **Frontend version check:** Before editing router code, check the installed `@solidjs/router` version in `package.json` (`0.14` vs `0.15+` API differences).
- **Code style:** Rust (`rustfmt` + `cargo clippy -- -D warnings`), TypeScript (`eslint` / `prettier` SolidJS TSX), SQL (`snake_case`, plural table names).

---

## 2. Monorepo Domain Ownership & Boundary Matrix

Enforced automatically by `scripts/boundary-check.mjs`, `.githooks/pre-commit`, `scripts/verify-and-push.mjs`, and CI:

| Domain ID | Owned Paths / Globs | Primary Team / Role | Lock Resource Prefix |
| :--- | :--- | :--- | :--- |
| `noven-app-frontend` | `apps/noven-app/src/**`, `index.html`, `public/**`, `vite/vitest/tsconfig/package.json` | Team 2 (App UI) | `apps/noven-app/src/` |
| `noven-app-backend` | `apps/noven-app/src-tauri/**` | Team 2 (App Rust/API) | `apps/noven-app/src-tauri/` |
| `noven-ide-frontend` | `apps/noven-ide/src/**`, `index.html`, `vite/vitest/tsconfig/package.json` | Team 1 (IDE UI) | `apps/noven-ide/src/` |
| `noven-ide-backend` | `apps/noven-ide/src-tauri/**` | Team 1 (IDE Rust) | `apps/noven-ide/src-tauri/` |
| `noven-photo-frontend` | `apps/noven-photo/src/**`, `public/**`, `index.html`, `vite/vitest/tsconfig/package.json` | Team 4 (Photo UI) | `apps/noven-photo/src/` |
| `noven-photo-backend` | `apps/noven-photo/src-tauri/**` | Team 4 (Photo Rust) | `apps/noven-photo/src-tauri/` |
| `shared-rust-nvt` | `crates/noven-nvt-core/**` | Team 2 (NVT parser) | `crates/noven-nvt-core/` |
| `shared-rust-core` | `crates/noven-core/**` | Shared (Core contracts) | `crates/noven-core/` |
| `shared-ui-tokens` | `packages/noven-ui-tokens/**` | Team 1 (Design tokens) | `packages/noven-ui-tokens/` |
| `shared-editor` | `packages/noven-editor/**` | Team 1 (CM6 editor) | `packages/noven-editor/` |
| `marketplace-api` | `services/marketplace-api/**` | Team 2 (Marketplace) | `services/marketplace-api/` |
| `mcp-server` | `mcp-server/**` | Team 2 (MCP server) | `mcp-server/` |
| `ci-infra` | `.github/**`, `scripts/**`, `.githooks/**`, root `Cargo.*`, `package*.json`, `tsconfig.base.json`, `.git*` | Team 3 (Repo/Release) | `scripts/` |
| `docs-agents` | `docs/**`, `.agents/**`, `README.md`, `CHANGELOG.md`, `LICENSE`, `*.md`, `*.nvt` | All teams | `docs/` |

**Isolation rules:**
- Single-domain branches (`ui/*`, `backend/*`, `nvt/*`, `mcp/*`, `docs/*` or `{tool}/<cat>/*`) may only touch their domain (+ `docs-agents`) unless `--allow-multi-domain` / `NOVEN_ALLOW_MULTI_DOMAIN=1` is set.
- Acquire MCP locks (`noven_acquire_lock` / `noven_release_lock`, 2h TTL) **only** for shared cross-team paths (`crates/noven-core/`, `packages/noven-editor/`, `packages/noven-ui-tokens/`, root manifests/lockfiles).

---

## 3. Git Worktrees, Branching & Quality Gates

- **Worktree isolation:** Never run concurrent writers in one checkout. Use dedicated worktrees (`../Noven-wt-ide`, `../Noven-wt-app`, `../Noven-wt-photo`) or swarm `workspace: "share"`.
- **Branches:** `{category}/{kebab-desc}` or `{tool}/{category}/{kebab-desc}` (`ui`, `backend`, `nvt`, `sync`, `mcp`, `ci`, `docs`, `feat`, `fix`, `refactor`, `test`, `release`).
- **Commits:** Atomic, selective `git add <files>` (never blind `git add -A`), Conventional Commits `<type>(<scope>): <summary>` or `[{tool}] <type>: <summary>`, referencing `Refs #<id>` / `Closes #<id>`.
- **Git hooks (once per clone):** `npm run hooks:install`
- **Fast delta checks while iterating:**
  - `npm run check:boundaries`
  - `npm --workspace=@noven/<app|ide|editor|ui-tokens> run typecheck`
  - `npm --workspace=@noven/<pkg> run test`
  - `cargo test -p <crate> --lib`
- **Full 7/7 gate before handoff / merge / push:**
  - `npm run verify` (boundaries, typecheck, tests, build, `node mcp-server/test-mcp.js`, `cargo clippy -- -D warnings`, `cargo test --workspace --lib`)
  - `npm run push` (verifies + pushes feature branch; never push directly to `main` outside Team 3 autonomous pre-release rules).
