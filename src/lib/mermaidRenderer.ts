import mermaid from 'mermaid';

let mermaidInitialized = false;

export function ensureMermaidInitialized(): void {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: 'dark',
    securityLevel: 'loose',
    fontFamily: 'Inter, system-ui, sans-serif',
    flowchart: {
      useMaxWidth: true,
      htmlLabels: true,
      curve: 'basis',
      nodeSpacing: 32,
      rankSpacing: 40,
    },
    sequence: { useMaxWidth: true },
    state: { useMaxWidth: true },
    er: { useMaxWidth: true },
  });
  mermaidInitialized = true;
}

/**
 * Normalizes rendered Mermaid SVG sizing so tall vertical flowcharts and narrow graphs
 * stay at readable 1:1 (or viewport-fitted) dimensions instead of stretching to 100% width.
 */
function normalizeMermaidSvgSizing(node: HTMLElement): void {
  const svg = node.querySelector('svg');
  if (!svg) return;

  const viewBox = svg.getAttribute('viewBox');
  let vbW = 0;
  let vbH = 0;
  if (viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
      vbW = parts[2];
      vbH = parts[3];
    }
  }

  if (vbW <= 0 || vbH <= 0) {
    const rect = svg.getBoundingClientRect();
    vbW = rect.width;
    vbH = rect.height;
  }

  if (vbW > 0 && vbH > 0) {
    const maxVerticalHeight = 560;
    const scale = vbH > maxVerticalHeight ? maxVerticalHeight / vbH : 1;
    const targetWidth = Math.max(120, Math.round(vbW * scale));
    svg.removeAttribute('height');
    svg.setAttribute('width', String(targetWidth));
    svg.style.width = `${targetWidth}px`;
    svg.style.maxWidth = '100%';
    svg.style.height = 'auto';
  }
}

export async function renderMermaidDiagrams(container: ParentNode | null | undefined): Promise<void> {
  if (!container) return;
  ensureMermaidInitialized();

  const nodes = Array.from(
    container.querySelectorAll('.mermaid:not([data-processed="true"])')
  ) as HTMLElement[];

  if (nodes.length === 0) return;

  // <pre> inherits preformatted whitespace which inflates Mermaid <foreignObject> node labels
  for (const node of nodes) {
    node.style.whiteSpace = 'normal';
  }

  await mermaid.run({ nodes });

  for (const node of nodes) {
    normalizeMermaidSvgSizing(node);
  }
}
