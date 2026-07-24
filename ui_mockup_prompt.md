# Prompt dla narzędzia do makiet UI (np. Google Stitch)

Design a comprehensive set of UI mockups for a modern desktop project management application named "Noven". The application combines Kanban boards, an Obsidian-like note-taking system with a proprietary active format (.nvt), interactive charts, and a knowledge graph. The UI should be highly professional, sleek, and developer-focused (similar to Linear, Obsidian, or VS Code).

---
### GLOBAL DESIGN SYSTEM & AESTHETICS
- **Theme**: Premium Dark Mode.
- **Backgrounds**: 
  - Main App Background: Very dark gray/black (`#0f0f12`).
  - Sidebar: Deepest black (`#0a0a10`).
  - Cards/Panels: Dark gray (`#252532`).
- **Accent Color**: Vibrant Indigo (`#6366f1`) for active states, primary buttons, and highlights.
- **Typography**: 
  - UI Text: 'Inter' (clean, sans-serif, modern).
  - Editor/Code: 'JetBrains Mono' (monospace).
- **Styling**: Sharp but slightly rounded corners (4px to 8px radius). Subtle borders (`#2a2a3a`) instead of heavy drop shadows. Minimalist, high-density information display.

---
### GLOBAL APP LAYOUT (Shell)
Every screen (except Home) shares this outer shell:
1. **Left Sidebar (64px wide)**: 
   - Top: "Nv" logo icon.
   - Middle: List of circular project icons (Discord-style server list). Active project has a subtle indigo pill indicator on the left.
   - Bottom: "+" (Add Project) icon and "⚙" (Settings) gear icon.
2. **Top Tab Bar**: 
   - Located at the top of the main area.
   - Tabs: [Kanban] [Notes] [Charts] [Graph] [Sprint].
   - The active tab has an indigo underline.
3. **Bottom Status Bar**: 
   - Left side: "Sprint 3 — 5 days remaining".
   - Middle: Active Task indicator: "▸ Active: NVT Parser implementation [0:45:12]".
   - Right side: Quick settings/sync icons.

Please generate the following 4 distinct screen views:

---
### SCREEN 1: Kanban Board View (Active Tab: [Kanban])
- **Content Area**: A horizontally scrollable Kanban board.
- **Columns**: 4 visible columns: "Backlog", "To Do", "In Progress", "Done".
- **Column Headers**: Clean headers with a subtle color dot, column name, and a task count/WIP limit (e.g., "In Progress 2/5").
- **Task Cards**: 
  - Background: `#252532`. 
  - Elements inside card: Task Title (e.g., "Implement NVT Lexer"), Priority badge (red for high, green for low), small colored tags (e.g., `[backend]`, `[rust]`), and assignee avatar or ID.
- **Interactions**: Show one task being slightly lifted with a drop shadow, indicating a drag-and-drop action.

---
### SCREEN 2: Note Editor Split-View (Active Tab: [Notes])
- **Content Area**: Split into three panes.
- **Pane 1 (Left - 250px)**: File tree navigation showing folders and `.nvt` files (e.g., `architecture/`, `backend.nvt`, `sprint-planning.nvt`).
- **Pane 2 (Middle - Editor)**: A code-like text editor with line numbers. Show raw custom markdown-like syntax:
  ```
  # Backend Architecture @id{backend}
  
  +[] Implement SQLite pool @task{group="db", priority=2}
  +[] Setup Tauri IPC @task{group="api"}
  
  bar_graph{group=db, days=14}
  ```
- **Pane 3 (Right - Live Preview)**: The rendered visual output of the editor.
  - Large styled header: "Backend Architecture".
  - Two interactive checkboxes with task titles.
  - A beautifully rendered interactive Bar Chart embedded directly inside the document (result of the `bar_graph` command).

---
### SCREEN 3: Analytics Dashboard (Active Tab: [Charts])
- **Content Area**: A 2x2 grid layout of analytics widgets.
- **Top Bar**: Dropdowns for "Group: All" and "Date Range: Last 14 days".
- **Top-Left Widget**: Bar chart showing "Tasks Completed per Day" over a 14-day timeline. Purple/Indigo bars.
- **Top-Right Widget**: Donut/Circle chart showing "Task Distribution by Column" (To Do, In Progress, Review, Done).
- **Bottom-Left Widget**: A Sprint Burndown line chart. Shows an "Ideal" dashed trendline and an "Actual" solid line dropping downwards.
- **Bottom-Right Widget**: Velocity bar chart comparing points/tasks completed across the last 5 sprints.

---
### SCREEN 4: Knowledge Graph (Active Tab: [Graph])
- **Content Area**: A full-screen node-based network graph (similar to Obsidian's graph view).
- **Visuals**: 
  - Dark background.
  - Nodes of varying sizes (representing notes and headers).
  - Nodes are connected by thin, subtle lines.
  - Nodes belong to different projects, colored accordingly (e.g., indigo cluster for Project A, green cluster for Project B).
  - One node is currently hovered: it glows slightly, and a clean tooltip appears showing: "Note: Architecture | Project: Noven | Connections: 12".
- **Controls**: A floating glassmorphism panel in the bottom right corner with zoom controls (+/-) and physics simulation toggles.
