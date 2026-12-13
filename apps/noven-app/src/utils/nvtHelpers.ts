/**
 * Helpery dla renderowania i czyszczenia składni NovumText (.nvt) + Markdown z lokalnych modeli LLM.
 */

export function normalizeMarkdownForNvt(raw: string): string {
  if (!raw) return '';
  // Nie modyfikuj zawartości ogrodzonych bloków kodu (``` ... ```)
  const segments = raw.split(/(```[\s\S]*?```)/g);
  return segments
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment;
      // Również zachowaj fragmenty inline code (`...`) bez zmian
      const inlineParts = segment.split(/(`[^`\n]+`)/g);
      return inlineParts
        .map((part, pIdx) => {
          if (pIdx % 2 === 1) return part;
          return part.replace(/\*\*([^*\n]+?)\*\*/g, '*{$1}');
        })
        .join('');
    })
    .join('');
}

export function shouldParseAsNvt(raw: string): boolean {
  if (!raw) return false;
  if (
    raw.includes('@') ||
    raw.includes(':::') ||
    raw.includes('c{') ||
    raw.includes('color{') ||
    raw.includes('*{') ||
    raw.includes('_{') ||
    raw.includes('|||') ||
    raw.includes('table{') ||
    raw.includes('note{') ||
    raw.includes('warn{') ||
    raw.includes('error{') ||
    raw.includes('tip{') ||
    raw.includes('trace{') ||
    raw.includes('kanban{') ||
    raw.includes('calendar{') ||
    raw.includes('burndown{') ||
    raw.includes('progress_bar{') ||
    raw.includes('**') ||
    raw.includes('#') ||
    raw.includes('```') ||
    raw.includes('`')
  ) {
    return true;
  }
  return /^(?:\s*[-*•>]\s+|\s*\+\[|\s*\d+\.\s+)/m.test(raw);
}

export function sanitizeExtractedTaskTitle(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:\+\[[ xX]?\]|- \[[ xX]?\]|\*\s+|-\s+|•\s+|\d+[.)]\s+)/, '')
    .replace(/@task\{[^}]*\}/g, '')
    .trim();
}
