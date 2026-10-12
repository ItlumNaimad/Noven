---
name: novumtext-parser-spec
description: >-
  Detailed syntax specification, lexing rules, AST structure, live binding resolution, and error recovery guidelines for the NovumText (.nvt) parser in Noven. Use this skill when developing or testing the NVT tokenizer, parser, HTML renderer, or live database binding modules.
---

# NovumText (.nvt) Parser Specification & Guidelines

NovumText is an **active document format** combining readable markup with live bindings to the Noven project database.

---

## 1. Syntax Specification

### Basic Typography & Sizing
- **Base font**: `font_base{16}` (default 14px)
- **Relative sizing**:
  - Larger: `+{base + 4px}`, `++{base + 8px}`, `+++{base + 14px}`
  - Smaller: `-{base - 2px}`, `--{base - 4px}`, `---{base - 8px}`
- **Inline styles**:
  - Bold: `*{text}`
  - Italic: `_{text}`
  - Strikethrough: `~{text}`
  - Underline: `__{text}`
  - Inline code: `` `code` ``
  - Combined: `*+{bold and larger}`, `~*{strikethrough and bold}`

### Headings and Anchors
- `# Heading 1`, `## Heading 2`, `### Heading 3`, `#### Heading 4`
- Custom ID: `# My Title @id{custom-id}`
- Automatic slug generation: `# Architecture Setup` → `architecture-setup`
- Every heading serves as an **atom node** in the knowledge graph.

### Code Blocks & Raw Blocks
```
code{s, rust}
fn main() { println!("Hello Noven"); }
code{e}

raw{s}
Everything inside is literal text, e.g. +{not large} and # not a heading.
raw{e}
```

### Table Syntax with Spans
```
table{border=1, stripe=true}
[!Header 1!   | !Header 2!     | !Header 3!]
[Math         | 08:00          | Room 101  ]
[Physics v    | 10:00 |>       |>          ]
[|^           | Lab            | Room 102  ]
```
- `!Header!` denotes header cell.
- `|>` denotes **colspan** (merged with left cell).
- `v` at the end of cell content denotes start of **rowspan** (extends downwards).
- `|^` denotes **rowspan continuation** from the cell directly above.

### Callout Boxes
- Built-ins: `note{ ... }`, `warn{ ... }`, `error{ ... }`, `tip{ ... }`
- Custom: `box{label="Warning", border=#f59e0b, bg=#fff3e0, icon="⚠️"} ... box{}`
- Marker: `callout{marker="TODO", border=#f59e0b} ... callout{}`

### Checkboxes & Task Bindings
- Plain: `+[]`, `+[x]`, `+[/]` (cancelled), `+[~]` (in progress)
- Live Task Binding:
  ```
  +[] Implement lexer @task{id=uuid-123, column="To Do", group="backend", priority=3}
  ```
  When checked in NVT preview → updates task in SQLite to completed (`completed_at = now`).
  When task is moved to `Done` column in Kanban → checkbox text in `.nvt` file updates to `+[x]`.

### Live Data Bindings & Widgets
- `bar_graph{source=daily_completed, days=14, color=#6366f1}`
- `circle_graph{source=column_distribution}`
- `progress_bar{group=backend}`
- `burndown{sprint=current}`
- `velocity{sprints=5}`
- `kanban{group=backend, compact=true}`
- `task_list{filter=incomplete, limit=10}`
- `p{slug-heading}` or `p{other-note::heading-slug}` (graph link edge)
- `embed{path/to/note.nvt}`

---

## 2. Architecture: Lexer → AST → HTML Renderer

```
Source .nvt Text
       │
       ▼
   Lexer (lexer.rs) ────────► Token Stream
       │
       ▼
   Parser (parser.rs) ──────► AST Tree (ast.rs)
       │
       ├─────────────────────► Data Binder (data_binder.rs) [Queries SQLite for live widgets]
       ▼
   Renderer (renderer.rs) ───► Interactive HTML
```

---

## 3. Principle of Graceful Degradation

- **Never Panic**: The lexer and parser must never panic or fail catastrophically on malformed user input.
- If an unclosed block or invalid parameter syntax occurs:
  1. Record an error in the parser diagnostics.
  2. Fall back to treating the text as plain text / paragraph or render a graceful warning block:
     ```html
     <div class="nvt-error-block">⚠ Invalid syntax in table block</div>
     ```
  3. Continue parsing the remainder of the document.

---

## 4. Test Cases to Always Cover

1. Empty inputs and whitespace-only files.
2. Unescaped special characters (`\+`, `\#`, `\p{}`).
3. Deeply nested formatting (e.g. bold inside italic inside list).
4. Table edge cases: mismatched column counts, empty cells `[ | | ]`, escaped pipes `[data \| more | col2]`.
5. Checkbox without `@task{}` and with partial `@task{}` attributes.
