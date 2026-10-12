---
name: d3-graph-canvas
description: >-
  Provides 60fps HTML5 Canvas rendering patterns, d3-force simulation physics, zoom/pan transform matrices, and node/edge interaction techniques for the Noven knowledge graph view. Use this skill when implementing, optimizing, or styling the Obsidian-style graph view.
---

# D3-Force & High-Performance Canvas Graph in Noven

This skill defines the technical implementation guidelines for the knowledge graph view (Obsidian-style) in Noven.

---

## 1. Canvas 2D vs DOM/SVG

- **Rule**: Never render graph nodes and edges as individual DOM/SVG elements. With hundreds of notes and headings, SVG causes severe DOM thrashing and drops below 30 FPS.
- **Always use HTML5 `<canvas>`**:
  - A single `<canvas>` element handles all rendering.
  - High-DPI support: scale the canvas backing store by `window.devicePixelRatio`.
  - Draw loop powered by `requestAnimationFrame`.

```ts
function resizeCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.scale(dpr, dpr);
}
```

---

## 2. D3-Force Simulation Setup

Configure the force simulation with realistic physics tailored for note clusters:

```ts
import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCenter,
  forceCollide
} from "d3-force";

const simulation = forceSimulation<GraphNode>(nodes)
  .force("link", forceLink<GraphNode, GraphEdge>(edges).id(d => d.id).distance(80))
  .force("charge", forceManyBody().strength(-250))
  .force("center", forceCenter(width / 2, height / 2))
  .force("collide", forceCollide().radius(d => (d as GraphNode).radius + 12).iterations(2))
  .alphaDecay(0.025);
```

---

## 3. Node & Edge Visual Hierarchy

1. **Node Radius by Heading Level**:
   - Level 1 (`#`): Radius 10px (main cluster root)
   - Level 2 (`##`): Radius 7px
   - Level 3 (`###`): Radius 5px
   - Level 4 (`####`): Radius 3.5px
   - Fallback/Note root: Radius 12px

2. **Colors & Opacity**:
   - Node color: project color (e.g. `var(--accent)`, `#6366f1`).
   - Node fill opacity: proportional to recency of edits (recently edited notes are brighter).
   - Edges:
     - `point` (`p{}`): Thin subtle line (`var(--graph-edge)`, width 1px).
     - `embed` (`embed{}`): Thicker accent line (width 2px).
     - `reference` (`ref{}`): Dashed line (`ctx.setLineDash([4, 4])`).

---

## 4. Zoom, Pan & Hit-Testing

1. **Transform Matrix**:
   - Maintain camera state: `transform = { x: 0, y: 0, k: 1 }` (where `k` is zoom scale).
   - In render loop:
     ```ts
     ctx.save();
     ctx.clearRect(0, 0, width, height);
     ctx.translate(transform.x, transform.y);
     ctx.scale(transform.k, transform.k);
     
     // 1. Draw all edges
     // 2. Draw all nodes
     // 3. Draw labels for hovered or large nodes
     
     ctx.restore();
     ```

2. **Mouse Hit-Testing (Screen Coord → World Coord)**:
   - Convert screen position `(mouseX, mouseY)` to world space:
     ```ts
     const worldX = (mouseX - transform.x) / transform.k;
     const worldY = (mouseY - transform.y) / transform.k;
     ```
   - Find hovered node:
     ```ts
     const hovered = nodes.find(n => {
       const dx = n.x - worldX;
       const dy = n.y - worldY;
       return (dx * dx + dy * dy) <= (n.radius + 6) * (n.radius + 6);
     });
     ```
   - Show custom tooltip DOM component over the canvas when a node is hovered.
