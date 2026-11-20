/**
 * Editor utilities for handling indentation, Tab/Shift-Tab, and keyboard shortcuts in NovumText editors.
 */

export interface EditorKeyOptions {
  onSave?: () => void;
  onRun?: () => void;
}

export function handleEditorKeyDown(
  e: KeyboardEvent,
  getText: () => string,
  setText: (val: string) => void,
  options?: EditorKeyOptions
): void {
  const textarea = e.currentTarget as HTMLTextAreaElement;
  if (!textarea) return;

  // Handle Ctrl+S / Cmd+S (Save)
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    options?.onSave?.();
    return;
  }

  // Handle Ctrl+Enter / Cmd+Enter (Run / Parse)
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    options?.onRun?.();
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
        // Single cursor without selection: insert \t
        const updated = value.substring(0, start) + '\t' + value.substring(end);
        setText(updated);
        queueMicrotask(() => {
          textarea.selectionStart = textarea.selectionEnd = start + 1;
        });
      } else {
        // Text selection: indent all selected lines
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
        setText(updated);

        const addedChars = lines.length;
        queueMicrotask(() => {
          textarea.selectionStart = start + 1;
          textarea.selectionEnd = end + addedChars;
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
      setText(updated);

      queueMicrotask(() => {
        textarea.selectionStart = Math.max(lineStart, start - removedCharsFirstLine);
        textarea.selectionEnd = Math.max(lineStart, end - totalRemovedChars);
      });
    }
  }
}

export function extractHeadingsFromText(text: string): { level: number; text: string; slug: string }[] {
  if (!text) return [];
  const lines = text.split('\n');
  const result: { level: number; text: string; slug: string }[] = [];
  lines.forEach((line) => {
    const match = line.match(/^(#{1,4})\s+(.+)$/);
    if (match) {
      const level = match[1].length;
      const hText = match[2].trim();
      const slug = hText.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      result.push({ level, text: hText, slug });
    }
  });
  return result;
}

