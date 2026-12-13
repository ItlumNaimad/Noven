---
name: solidjs-reactivity
description: >-
  Provides fine-grained reactivity patterns, rules, and best practices for SolidJS development in Noven, including prop handling, store management, and lifecycle guidelines. Use this skill whenever creating or editing SolidJS components or stores.
---

# SolidJS Reactivity & Component Patterns in Noven

This skill defines the development guidelines and patterns for writing SolidJS (`v1.8+`) components and stores in the Noven frontend.

---

## 1. Core Philosophy: Fine-Grained Reactivity

1. **Components Run Once**:
   - Unlike React, a SolidJS component function executes **only once** during setup.
   - Logic placed in the component body runs at initialization time, NOT on every data change.
   - Never put derived state logic directly in the component body without wrapping it in a reactive primitive (`createMemo`, JSX binding, or `createEffect`).

2. **The Golden Rule: NEVER Destructure Props**:
   - In SolidJS, `props` is a reactive Proxy object with getters.
   - Destructuring (e.g. `const { title, color } = props;`) immediately evaluates and breaks reactivity.
   - **Correct usage**:
     ```tsx
     // Direct access
     return <div style={{ color: props.color }}>{props.title}</div>;
     ```
   - **With default values (`mergeProps`)**:
     ```tsx
     import { mergeProps } from "solid-js";
     
     const merged = mergeProps({ color: "var(--accent)", compact: false }, props);
     return <div classList={{ compact: merged.compact }}>{merged.color}</div>;
     ```
   - **Splitting props (`splitProps`)**:
     ```tsx
     import { splitProps } from "solid-js";
     
     const [local, others] = splitProps(props, ["title", "color"]);
     return <button class="btn" style={{ color: local.color }} {...others}>{local.title}</button>;
     ```

---

## 2. State Management: Signals vs Stores

### Signals (`createSignal`)
- Use for **primitives** (strings, booleans, numbers) or single reference values.
- Reads require calling the getter function: `activeTab()` / `setActiveTab("kanban")`.
- Updates replace the entire value.

### Stores (`createStore`)
- Use for **complex nested state**, lists, dictionaries, or application-wide domains (`taskStore`, `projectStore`, `columnStore`).
- Stores provide fine-grained nested reactivity: changing a property on a single task item only updates DOM nodes that read that specific property.
- Use `produce` (from `solid-js/store`) for mutation-style updates:
  ```ts
  import { createStore, produce } from "solid-js/store";

  const [state, setState] = createStore({
    tasks: [] as Task[],
    activeTaskId: null as string | null
  });

  // Updating a nested property cleanly
  setState(
    produce((s) => {
      const task = s.tasks.find(t => t.id === targetId);
      if (task) {
        task.column_id = newColumnId;
        task.updated_at = new Date().toISOString();
      }
    })
  );
  ```

---

## 3. Control Flow Components

Never use native `.map()` in JSX. Always use Solid's built-in flow components:

1. **`<For each={items()}>`**:
   - Best for arrays where items are keyed by **reference** (e.g., list of tasks, list of columns).
   - If array order changes or items are added/removed, DOM nodes are moved rather than re-created.
   ```tsx
   <For each={tasks()}>
     {(task) => <TaskCard task={task} />}
   </For>
   ```

2. **`<Index each={items()}>`**:
   - Best for arrays of primitives or where items are keyed by **index**.

3. **`<Show when={...} fallback={...}>`**:
   - Conditional rendering. Re-evaluates when condition changes.
   ```tsx
   <Show when={activeTask()} fallback={<p class="text-muted">Brak aktywnego zadania</p>}>
     {(task) => <ActiveTaskBanner task={task()} />}
   </Show>
   ```

---

## 4. Derived State and Side Effects

1. **`createMemo`**:
   - For expensive computations or derived signals that multiple components read.
   - Cached automatically; only recalculates when dependencies change.
   ```ts
   const completedTasksCount = createMemo(() => {
     return tasks().filter(t => t.completed_at !== null).length;
   });
   ```

2. **`createEffect`**:
   - For **side effects only** (DOM manipulation, local storage, logging, analytics).
   - **Do NOT** use `createEffect` to sync state between signals (causes duplicate calculations and potential loops). Use `createMemo` instead.

3. **`onCleanup`**:
   - Always clean up subscriptions, event listeners, timers, and animation frames:
   ```ts
   createEffect(() => {
     const handleKeyDown = (e: KeyboardEvent) => { /* ... */ };
     window.addEventListener("keydown", handleKeyDown);
     onCleanup(() => window.removeEventListener("keydown", handleKeyDown));
   });
   ```

---

## 5. Styling Guidelines in Noven

- **Strict Vanilla CSS**: Never inject ad-hoc utility frameworks (no Tailwind unless explicitly requested).
- Use modular CSS files in `apps/noven-app/src/styles/` (`global.css`, `layout.css`, `kanban.css`, `sidebar.css`, etc.) and shared tokens from `packages/noven-ui-tokens/`.
- Always use CSS theme variables (`var(--bg-primary)`, `var(--accent)`, `var(--text-muted)`, `var(--radius-md)`) defined in the Noven theme system.
- Use `classList` attribute for conditional classes:
  ```tsx
  <div classList={{ "task-card": true, "is-active": props.task.is_active, "is-dragging": isDragging() }}>
  ```
