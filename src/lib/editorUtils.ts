/**
 * Editor utilities for handling indentation, Tab/Shift-Tab, keyboard shortcuts,
 * heading extraction, and bounded undo/redo history in NovumText editors.
 */

export interface EditorKeyOptions {
  onSave?: () => void;
  onRun?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onFind?: () => void;
  onReplace?: () => void;
}

export interface HeadingOutlineItem {
  level: number;
  text: string;
  slug: string;
  lineIndex: number;
}

export interface UndoHistoryEntry {
  content: string;
  selectionStart: number;
  selectionEnd: number;
  timestamp: number;
  coalesceable: boolean;
}

/**
 * Bounded undo/redo history stack with rapid-typing coalescing (~400ms window).
 */
export class UndoHistoryStack {
  private entries: UndoHistoryEntry[] = [];
  private pointer = -1;
  private readonly maxEntries: number;
  private readonly coalesceMs: number;

  constructor(maxEntries = 100, coalesceMs = 400) {
    this.maxEntries = maxEntries;
    this.coalesceMs = coalesceMs;
  }

  reset(initialContent: string, selectionStart = 0, selectionEnd = 0): void {
    this.entries = [
      {
        content: initialContent,
        selectionStart,
        selectionEnd,
        timestamp: 0,
        coalesceable: false,
      },
    ];
    this.pointer = 0;
  }

  push(content: string, selectionStart: number, selectionEnd: number, coalesce = false): void {
    if (this.pointer === -1) {
      this.reset(content, selectionStart, selectionEnd);
      return;
    }

    const current = this.entries[this.pointer];
    if (current && current.content === content) {
      return;
    }

    // Discard redo branch if new edit diverges
    if (this.pointer < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.pointer + 1);
    }

    const now = Date.now();
    if (
      coalesce &&
      this.pointer > 0 &&
      current &&
      current.coalesceable &&
      now - current.timestamp <= this.coalesceMs
    ) {
      this.entries[this.pointer] = {
        content,
        selectionStart,
        selectionEnd,
        timestamp: now,
        coalesceable: true,
      };
      return;
    }

    this.entries.push({
      content,
      selectionStart,
      selectionEnd,
      timestamp: now,
      coalesceable: coalesce,
    });

    if (this.entries.length > this.maxEntries) {
      const overflow = this.entries.length - this.maxEntries;
      this.entries.splice(0, overflow);
    }
    this.pointer = this.entries.length - 1;
  }

  canUndo(): boolean {
    return this.pointer > 0;
  }

  canRedo(): boolean {
    return this.pointer >= 0 && this.pointer < this.entries.length - 1;
  }

  undo(): UndoHistoryEntry | null {
    if (!this.canUndo()) return null;
    this.pointer -= 1;
    return this.entries[this.pointer] ?? null;
  }

  redo(): UndoHistoryEntry | null {
    if (!this.canRedo()) return null;
    this.pointer += 1;
    return this.entries[this.pointer] ?? null;
  }
}

export function handleEditorKeyDown(
  e: KeyboardEvent,
  getText: () => string,
  setText: (val: string, selStart?: number, selEnd?: number) => void,
  options?: EditorKeyOptions
): void {
  const textarea = e.currentTarget as HTMLTextAreaElement;
  if (!textarea) return;

  const isMod = e.ctrlKey || e.metaKey;
  const lowerKey = e.key.toLowerCase();

  // Handle Ctrl+S / Cmd+S (Save)
  if (isMod && lowerKey === 's') {
    e.preventDefault();
    options?.onSave?.();
    return;
  }

  // Handle Ctrl+Enter / Cmd+Enter (Run / Parse)
  if (isMod && e.key === 'Enter') {
    e.preventDefault();
    options?.onRun?.();
    return;
  }

  // Handle Ctrl+Z / Cmd+Z (Undo) and Ctrl+Shift+Z / Ctrl+Y (Redo)
  if (isMod && lowerKey === 'z') {
    if (e.shiftKey && options?.onRedo) {
      e.preventDefault();
      options.onRedo();
      return;
    }
    if (!e.shiftKey && options?.onUndo) {
      e.preventDefault();
      options.onUndo();
      return;
    }
  }
  if (isMod && !e.shiftKey && lowerKey === 'y' && options?.onRedo) {
    e.preventDefault();
    options.onRedo();
    return;
  }

  // Handle Ctrl+F / Ctrl+H (Find & Replace)
  if (isMod && lowerKey === 'f' && options?.onFind) {
    e.preventDefault();
    options.onFind();
    return;
  }
  if (isMod && lowerKey === 'h' && options?.onReplace) {
    e.preventDefault();
    options.onReplace();
    return;
  }

  // Handle Tab / Shift+Tab (Indentation & subpoints)
  if (e.key === 'Tab') {
    e.preventDefault();
    const value = getText();
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;

    if (!e.shiftKey) {
      // TAB: Indent
      if (start === end) {
        const updated = value.substring(0, start) + '\t' + value.substring(end);
        const nextPos = start + 1;
        setText(updated, nextPos, nextPos);
        queueMicrotask(() => {
          textarea.selectionStart = textarea.selectionEnd = nextPos;
        });
      } else {
        const beforeSelection = value.substring(0, start);
        const lineStart = beforeSelection.lastIndexOf('\n') + 1;
        const afterSelection = value.substring(end);
        const lineEndOffset = afterSelection.indexOf('\n');
        const lineEnd = lineEndOffset === -1 ? value.length : end + lineEndOffset;

        const targetText = value.substring(lineStart, lineEnd);
        const lines = targetText.split('\n');
        const indentedLines = lines.map((line) => '\t' + line);
        const replacement = indentedLines.join('\n');

        const updated = value.substring(0, lineStart) + replacement + value.substring(lineEnd);
        const nextStart = start + 1;
        const nextEnd = end + lines.length;
        setText(updated, nextStart, nextEnd);

        queueMicrotask(() => {
          textarea.selectionStart = nextStart;
          textarea.selectionEnd = nextEnd;
        });
      }
    } else {
      // SHIFT + TAB: Unindent
      const beforeSelection = value.substring(0, start);
      const lineStart = beforeSelection.lastIndexOf('\n') + 1;
      const afterSelection = value.substring(end);
      const lineEndOffset = afterSelection.indexOf('\n');
      const lineEnd = lineEndOffset === -1 ? value.length : end + lineEndOffset;

      const targetText = value.substring(lineStart, lineEnd);
      const lines = targetText.split('\n');
      let removedCharsFirstLine = 0;
      let totalRemovedChars = 0;

      const unindentedLines = lines.map((line, idx) => {
        let removed = 0;
        let res = line;
        if (line.startsWith('\t')) {
          res = line.substring(1);
          removed = 1;
        } else if (line.startsWith('  ')) {
          res = line.substring(2);
          removed = 2;
        } else if (line.startsWith(' ')) {
          res = line.substring(1);
          removed = 1;
        }
        if (idx === 0) removedCharsFirstLine = removed;
        totalRemovedChars += removed;
        return res;
      });

      const replacement = unindentedLines.join('\n');
      const updated = value.substring(0, lineStart) + replacement + value.substring(lineEnd);
      const nextStart = Math.max(lineStart, start - removedCharsFirstLine);
      const nextEnd = Math.max(lineStart, end - totalRemovedChars);
      setText(updated, nextStart, nextEnd);

      queueMicrotask(() => {
        textarea.selectionStart = nextStart;
        textarea.selectionEnd = nextEnd;
      });
    }
  }
}

export function extractHeadingsFromText(text: string): HeadingOutlineItem[] {
  if (!text) return [];
  const lines = text.split('\n');
  const result: HeadingOutlineItem[] = [];
  lines.forEach((line, lineIndex) => {
    const match = line.match(/^(#{1,4})\s+(.+)$/);
    if (!match) return;

    const level = match[1].length;
    const rawHeading = match[2].trim();
    const idMatch = rawHeading.match(/@id\{([^}]+)\}/);
    const customId = idMatch ? idMatch[1].trim() : '';
    const cleanText = rawHeading.replace(/@id\{[^}]*\}/g, '').trim();
    if (!cleanText) return;

    const autoSlug =
      cleanText
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/(^-+|-+$)/g, '') || 'section';
    const slug = customId || autoSlug;
    result.push({ level, text: cleanText, slug, lineIndex });
  });
  return result;
}

export function getLineCharOffset(text: string, lineIndex: number): number {
  if (lineIndex <= 0 || !text) return 0;
  const lines = text.split('\n');
  let offset = 0;
  const limit = Math.min(lineIndex, lines.length);
  for (let i = 0; i < limit; i++) {
    offset += lines[i].length + 1;
  }
  return offset;
}
