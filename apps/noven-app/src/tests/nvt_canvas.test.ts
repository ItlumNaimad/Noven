import { describe, it, expect } from 'vitest';
import {
  CANVAS_NODE_COLORS,
  CANVAS_TEMPLATES,
  buildBezierEdgePath,
  computeEdgeAnchor,
  createCanvasFromTemplate,
  createCanvasNode,
  createEmptyCanvas,
  exportCanvasToMarkdown,
  exportCanvasToSvg,
  parseCanvas,
  serializeCanvas,
  slugifyCanvasName,
  snapToGrid,
  type CanvasTemplateId,
  type NvtCanvasDocument,
  type NvtCanvasNodeKind,
} from '../utils/nvtCanvas';

describe('nvtCanvas helpers', () => {
  it('creates an empty v1 canvas with default viewport and name fallback', () => {
    const doc = createEmptyCanvas('  Roadmap Q1  ');
    expect(doc.version).toBe(1);
    expect(doc.name).toBe('Roadmap Q1');
    expect(doc.viewport).toEqual({ x: 0, y: 0, zoom: 1 });
    expect(doc.nodes).toEqual([]);
    expect(doc.edges).toEqual([]);
    expect(Number.isNaN(Date.parse(doc.updatedAt))).toBe(false);

    const fallback = createEmptyCanvas('   ');
    expect(fallback.name).toBe('Untitled Canvas');
  });

  it('creates canvas nodes for all kinds with defaults and partial overrides', () => {
    const kinds: NvtCanvasNodeKind[] = ['note', 'text', 'task', 'image', 'group'];
    const ids = new Set<string>();

    for (const kind of kinds) {
      const node = createCanvasNode(kind, 100, 200);
      expect(node.kind).toBe(kind);
      expect(node.x).toBe(100);
      expect(node.y).toBe(200);
      expect(node.width).toBeGreaterThan(0);
      expect(node.height).toBeGreaterThan(0);
      expect(node.id.length).toBeGreaterThan(0);
      expect(ids.has(node.id)).toBe(false);
      ids.add(node.id);
    }

    const customized = createCanvasNode('task', 10, 20, {
      id: 'task-node-1',
      width: 300,
      height: 150,
      taskId: 't-42',
      title: 'Ship Canvas',
      meta: { priority: 'high' },
    });
    expect(customized.id).toBe('task-node-1');
    expect(customized.width).toBe(300);
    expect(customized.height).toBe(150);
    expect(customized.taskId).toBe('t-42');
    expect(customized.meta).toEqual({ priority: 'high' });
  });

  it('snaps coordinates to grid cleanly including negative values and zero normalization', () => {
    expect(snapToGrid(0)).toBe(0);
    expect(snapToGrid(-1)).toBe(0);
    expect(Object.is(snapToGrid(-1), 0)).toBe(true);
    expect(snapToGrid(23)).toBe(16);
    expect(snapToGrid(24)).toBe(32);
    expect(snapToGrid(-23)).toBe(-16);
    expect(snapToGrid(-25)).toBe(-32);
    expect(snapToGrid(37, 25)).toBe(25);
    expect(snapToGrid(38, 25)).toBe(50);
    expect(snapToGrid(17, 0)).toBe(17);
    expect(snapToGrid(17, -10)).toBe(17);
  });

  it('computes edge anchors accurately for all four sides', () => {
    const node = createCanvasNode('text', 100, 50, { id: 'n1', width: 200, height: 100 });
    expect(computeEdgeAnchor(node, 'top')).toEqual({ x: 200, y: 50 });
    expect(computeEdgeAnchor(node, 'right')).toEqual({ x: 300, y: 100 });
    expect(computeEdgeAnchor(node, 'bottom')).toEqual({ x: 200, y: 150 });
    expect(computeEdgeAnchor(node, 'left')).toEqual({ x: 100, y: 100 });
  });

  it('generates valid SVG cubic Bezier edge paths pointing along outward side normals', () => {
    const path = buildBezierEdgePath({ x: 100, y: 100 }, 'right', { x: 300, y: 100 }, 'left');
    expect(path).toMatch(/^M 100 100 C [\d.-]+ [\d.-]+, [\d.-]+ [\d.-]+, 300 100$/);

    const match = path.match(/^M 100 100 C ([\d.-]+) ([\d.-]+), ([\d.-]+) ([\d.-]+), 300 100$/);
    expect(match).not.toBeNull();
    const [, cp1x, cp1y, cp2x, cp2y] = match!.map(Number);
    expect(cp1x).toBeGreaterThan(100);
    expect(cp1y).toBe(100);
    expect(cp2x).toBeLessThan(300);
    expect(cp2y).toBe(100);

    const vertical = buildBezierEdgePath({ x: 50, y: 0 }, 'bottom', { x: 50, y: 50 }, 'top');
    const vMatch = vertical.match(/^M 50 0 C ([\d.-]+) ([\d.-]+), ([\d.-]+) ([\d.-]+), 50 50$/);
    expect(vMatch).not.toBeNull();
    const [, vcp1x, vcp1y, vcp2x, vcp2y] = vMatch!.map(Number);
    expect(vcp1x).toBe(50);
    expect(vcp1y).toBeGreaterThanOrEqual(40);
    expect(vcp2x).toBe(50);
    expect(vcp2y).toBeLessThanOrEqual(10);
  });

  it('roundtrips serialization and parsing for a full canvas document', () => {
    const doc: NvtCanvasDocument = {
      ...createEmptyCanvas('System Design'),
      viewport: { x: -120, y: 45, zoom: 1.25 },
      nodes: [
        createCanvasNode('note', 0, 0, {
          id: 'n-note',
          title: 'Overview',
          noteId: 'note-1',
          color: '#7c5cff',
          zIndex: 1,
        }),
        createCanvasNode('image', 400, 120, {
          id: 'n-img',
          imagePath: 'assets/arch.png',
          meta: { caption: 'Diagram' },
        }),
      ],
      edges: [
        {
          id: 'e-1',
          fromNode: 'n-note',
          fromSide: 'right',
          toNode: 'n-img',
          toSide: 'left',
          label: 'references',
          color: '#22c55e',
        },
      ],
    };

    const json = serializeCanvas(doc);
    const parsed = parseCanvas(json);
    expect(parsed).toEqual(doc);
  });

  it('rejects malformed or invalid canvas JSON payloads', () => {
    expect(() => parseCanvas('')).toThrow();
    expect(() => parseCanvas('{bad json')).toThrow(/Invalid canvas JSON/);
    expect(() => parseCanvas('[]')).toThrow(/object/);
    expect(() => parseCanvas(JSON.stringify({ version: 2 }))).toThrow(/version/);
    expect(() =>
      parseCanvas(
        JSON.stringify({
          name: 'No Version',
          viewport: { x: 0, y: 0, zoom: 1 },
          nodes: [],
          edges: [],
          updatedAt: '2026-12-01T00:00:00Z',
        }),
      ),
    ).toThrow(/version/);

    const base = createEmptyCanvas('Valid');
    expect(() =>
      parseCanvas(JSON.stringify({ ...base, viewport: { x: 0, y: 0, zoom: 0 } })),
    ).toThrow(/viewport/);
    expect(() =>
      parseCanvas(
        JSON.stringify({
          ...base,
          nodes: [{ id: 'n1', kind: 'unknown', x: 0, y: 0, width: 10, height: 10 }],
        }),
      ),
    ).toThrow(/kind/);
    expect(() =>
      parseCanvas(
        JSON.stringify({
          ...base,
          nodes: [{ id: 'n1', kind: 'text', x: 0, y: 0, width: -5, height: 10 }],
        }),
      ),
    ).toThrow(/width/);
    expect(() =>
      parseCanvas(
        JSON.stringify({
          ...base,
          edges: [
            { id: 'e1', fromNode: 'a', fromSide: 'diag', toNode: 'b', toSide: 'left' },
          ],
        }),
      ),
    ).toThrow(/fromSide/);
  });

  it('slugifies canvas names safely including Polish diacritics and traversal attempts', () => {
    expect(slugifyCanvasName('Sprint Planning Q4!')).toBe('sprint-planning-q4');
    expect(slugifyCanvasName('Architektura Modułów — Łódź')).toBe('architektura-modulow-lodz');
    expect(slugifyCanvasName('../../etc/passwd')).toBe('etc-passwd');
    expect(slugifyCanvasName('   ---   ')).toBe('untitled-canvas');
    expect(slugifyCanvasName('')).toBe('untitled-canvas');
    const longSlug = slugifyCanvasName('a '.repeat(80));
    expect(longSlug.length).toBeLessThanOrEqual(64);
    expect(longSlug.endsWith('-')).toBe(false);
  });

  it('exposes the three Polish starter templates and builds valid non-overlapping documents', () => {
    const expected: Record<CanvasTemplateId, { nodes: number; edges: number }> = {
      architecture: { nodes: 5, edges: 4 },
      'sprint-board': { nodes: 6, edges: 5 },
      brainstorm: { nodes: 5, edges: 4 },
    };

    expect(CANVAS_TEMPLATES.map((t) => t.id)).toEqual([
      'architecture',
      'sprint-board',
      'brainstorm',
    ]);

    for (const template of CANVAS_TEMPLATES) {
      expect(template.label.trim().length).toBeGreaterThan(0);
      expect(template.description.trim().length).toBeGreaterThan(0);

      const doc = createCanvasFromTemplate(template.id);
      expect(doc.version).toBe(1);
      expect(doc.name).toBe(template.label);
      expect(doc.nodes.length).toBe(expected[template.id].nodes);
      expect(doc.edges.length).toBe(expected[template.id].edges);

      const nodeIds = new Set<string>();
      for (const node of doc.nodes) {
        expect(node.id.trim().length).toBeGreaterThan(0);
        expect(nodeIds.has(node.id)).toBe(false);
        nodeIds.add(node.id);
        expect(node.width).toBeGreaterThan(0);
        expect(node.height).toBeGreaterThan(0);
      }

      // Check pairwise non-overlapping node bounding boxes
      for (let i = 0; i < doc.nodes.length; i += 1) {
        const a = doc.nodes[i];
        for (let j = i + 1; j < doc.nodes.length; j += 1) {
          const b = doc.nodes[j];
          const overlaps =
            a.x < b.x + b.width &&
            a.x + a.width > b.x &&
            a.y < b.y + b.height &&
            a.y + a.height > b.y;
          expect(overlaps, `${template.id}: ${a.id} overlaps ${b.id}`).toBe(false);
        }
      }

      const edgeIds = new Set<string>();
      for (const edge of doc.edges) {
        expect(edge.id.trim().length).toBeGreaterThan(0);
        expect(edgeIds.has(edge.id)).toBe(false);
        edgeIds.add(edge.id);
        expect(nodeIds.has(edge.fromNode)).toBe(true);
        expect(nodeIds.has(edge.toNode)).toBe(true);
      }

      // Round-trip through serializer & validator
      const roundTripped = parseCanvas(serializeCanvas(doc));
      expect(roundTripped).toEqual(doc);

      const named = createCanvasFromTemplate(template.id, 'Moja Tablica');
      expect(named.name).toBe('Moja Tablica');
    }

    expect(() => createCanvasFromTemplate('nonexistent' as CanvasTemplateId)).toThrow(/Unknown/);
  });

  it('exposes a non-empty muted palette of valid hex node colors', () => {
    expect(CANVAS_NODE_COLORS.length).toBe(6);
    for (const color of CANVAS_NODE_COLORS) {
      expect(color).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('exports canvas documents to valid escaped SVG with arrowheads and empty fallback', () => {
    const emptySvg = exportCanvasToSvg(createEmptyCanvas('Pusta <Tablica> & "1"'));
    expect(emptySvg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(emptySvg).toContain('</svg>');
    expect(emptySvg).toContain('#0f1117');
    expect(emptySvg).toContain('Pusta &lt;Tablica&gt; &amp; &quot;1&quot;');
    expect(emptySvg).toContain('Pusta tablica');

    const doc: NvtCanvasDocument = {
      ...createEmptyCanvas('Arch <Core>'),
      nodes: [
        createCanvasNode('text', 20, 40, {
          id: 'n1',
          width: 220,
          height: 140,
          title: 'A < B & C',
          text: 'Check "quotes" & \'apostrophes\'\nSecond line',
          color: CANVAS_NODE_COLORS[0],
        }),
        createCanvasNode('note', 360, 80, {
          id: 'n2',
          width: 220,
          height: 140,
          title: 'Target > Node',
          text: 'Result',
        }),
      ],
      edges: [
        {
          id: 'e1',
          fromNode: 'n1',
          fromSide: 'right',
          toNode: 'n2',
          toSide: 'left',
          label: 'x < y & z',
        },
      ],
    };

    const svg = exportCanvasToSvg(doc);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(svg).toMatch(/<\/svg>$/);
    expect(svg).toContain('#0f1117');
    expect(svg).toContain('#181b23');
    expect(svg).toContain('#2e3444');
    expect(svg).toContain(CANVAS_NODE_COLORS[0]);
    expect(svg).toContain('<defs>');
    expect(svg).toContain('<marker id="nvt-export-arrow"');
    expect(svg).toContain('marker-end="url(#nvt-export-arrow)"');
    expect(svg).toContain('A &lt; B &amp; C');
    expect(svg).toContain('Check &quot;quotes&quot; &amp;');
    expect(svg).toContain('&apos;apostrophes&apos;');
    expect(svg).toContain('Second line');
    expect(svg).toContain('Target &gt; Node');
    expect(svg).toContain('x &lt; y &amp; z');
    expect(svg).not.toContain('A < B & C');
    expect(svg).not.toContain('Check "quotes" &');
    expect(svg).not.toContain("'apostrophes'");
  });

  it('exports canvas documents to structured Markdown with edges and empty fallback', () => {
    const emptyMd = exportCanvasToMarkdown(createEmptyCanvas('Nowa tablica'));
    expect(emptyMd).toContain('# Nowa tablica');
    expect(emptyMd).toContain('Pusta tablica');
    expect(emptyMd).not.toContain('## Powiązania');

    const doc: NvtCanvasDocument = {
      ...createEmptyCanvas('Plan sprintu'),
      nodes: [
        createCanvasNode('text', 0, 0, {
          id: 'n-api',
          title: 'API',
          text: 'Endpointy REST',
        }),
        createCanvasNode('task', 300, 0, {
          id: 'n-ui',
          title: 'Widok Canvas',
          text: 'Eksport SVG i Markdown',
        }),
        createCanvasNode('image', 600, 0, {
          id: 'n-img',
          title: 'Makieta',
          imagePath: 'assets/canvas.png',
        }),
      ],
      edges: [
        {
          id: 'e1',
          fromNode: 'n-api',
          fromSide: 'right',
          toNode: 'n-ui',
          toSide: 'left',
          label: 'JSON',
        },
        {
          id: 'e2',
          fromNode: 'n-ui',
          fromSide: 'right',
          toNode: 'n-img',
          toSide: 'left',
        },
      ],
    };

    const md = exportCanvasToMarkdown(doc);
    expect(md).toContain('# Plan sprintu');
    expect(md).toContain('## API (Tekst)');
    expect(md).toContain('Endpointy REST');
    expect(md).toContain('## Widok Canvas (Zadanie)');
    expect(md).toContain('Eksport SVG i Markdown');
    expect(md).toContain('## Makieta (Obraz)');
    expect(md).toContain('assets/canvas.png');
    expect(md).toContain('## Powiązania');
    expect(md).toContain('- API -> Widok Canvas (JSON)');
    expect(md).toContain('- Widok Canvas -> Makieta');
  });
});
