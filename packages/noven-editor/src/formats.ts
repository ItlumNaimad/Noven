import { StreamLanguage, type StringStream } from '@codemirror/language';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import type { Extension } from '@codemirror/state';

export type LiteFormat = 'nvt' | 'md' | 'txt' | 'json';

export function detectLiteFormat(ext?: string, rawContent?: string): LiteFormat {
  const cleanExt = (ext || '').toLowerCase().replace(/^\./, '');
  if (cleanExt === 'json') return 'json';
  if (cleanExt === 'txt') return 'txt';
  if (cleanExt === 'md' || cleanExt === 'markdown') return 'md';
  if (cleanExt === 'nvt') return 'nvt';

  const trimmed = (rawContent || '').trim();
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      JSON.parse(trimmed);
      return 'json';
    } catch {
      // not valid JSON
    }
  }
  return 'nvt';
}

interface NvtStreamState {
  inCodeFence: boolean;
  braceDepth: number;
}

const NVT_DIRECTIVES = new Set([
  'kanban',
  'task_list',
  'calendar',
  'burndown',
  'progress_bar',
  'bar_graph',
  'circle_graph',
  'velocity',
  'box',
  'note',
  'tip',
  'warn',
  'error',
  'info',
  'table',
  'p',
]);

function tokenInsideBraces(stream: StringStream, state: NvtStreamState): string | null {
  if (stream.eatSpace()) return null;

  if (stream.peek() === '}') {
    stream.next();
    state.braceDepth = Math.max(0, state.braceDepth - 1);
    return 'bracket';
  }

  if (stream.peek() === '"' || stream.peek() === "'") {
    const quote = stream.next();
    while (!stream.eol()) {
      const ch = stream.next();
      if (ch === '\\') {
        stream.next();
      } else if (ch === quote) {
        break;
      }
    }
    return 'string';
  }

  if (stream.match(/^#[0-9a-fA-F]{3,8}\b/)) {
    return 'atom';
  }

  if (stream.match(/^-?\d+(?:\.\d+)?/)) {
    return 'number';
  }

  if (stream.match(/^[a-zA-Z_][a-zA-Z0-9_-]*(?=\s*=)/)) {
    return 'attributeName';
  }

  if (stream.eat('=')) {
    return 'operator';
  }

  if (stream.eat(',')) {
    return 'punctuation';
  }

  if (stream.match(/^[^\s},="']+/)) {
    return 'variableName';
  }

  stream.next();
  return null;
}

export const nvtLanguage = StreamLanguage.define<NvtStreamState>({
  name: 'novumtext',
  startState: (): NvtStreamState => ({
    inCodeFence: false,
    braceDepth: 0,
  }),
  token(stream: StringStream, state: NvtStreamState): string | null {
    if (stream.sol()) {
      if (stream.match(/^```.*$/)) {
        state.inCodeFence = !state.inCodeFence;
        return 'meta';
      }
      if (state.inCodeFence) {
        stream.skipToEnd();
        return 'monospace';
      }

      if (stream.match(/^#{1,6}\s+.*$/)) {
        return 'heading';
      }

      if (stream.match(/^\s*---+\s*$/)) {
        return 'meta';
      }

      if (stream.match(/^\s*\+\[[ xX/-]?\]/)) {
        return 'atom';
      }

      if (stream.match(/^\s*(?:[-*]|\d+\.)\s+/)) {
        return 'list';
      }
    }

    if (state.inCodeFence) {
      stream.skipToEnd();
      return 'monospace';
    }

    if (state.braceDepth > 0) {
      return tokenInsideBraces(stream, state);
    }

    if (stream.match(/^<!--[\s\S]*?-->/) || stream.match(/^\/\/.*$/)) {
      return 'comment';
    }

    // Inline code
    if (stream.match(/^`[^`]+`/)) {
      return 'monospace';
    }

    // @task{...} and @event{...} live bindings
    if (stream.match(/^@(?:task|event)(?=\{)/)) {
      return 'keyword';
    }

    // Block / inline directives: kanban{}, box{}, p{}, etc.
    const directiveMatch = stream.match(/^([a-z_][a-z0-9_]*)(?=\{)/);
    if (directiveMatch && Array.isArray(directiveMatch) && NVT_DIRECTIVES.has(directiveMatch[1])) {
      return 'tagName';
    }

    // Inline formatting prefixes: *{...}, _{...}, ~{...}
    if (stream.match(/^[*_~](?=\{)/)) {
      return 'keyword';
    }

    // Point / wiki links ![[...]] or [[...]]
    if (stream.match(/^!?\[\[[^\]]+\]\]/)) {
      return 'link';
    }

    // Markdown **bold**, ~~strike~~
    if (stream.match(/^\*\*[^*]+\*\*/)) {
      return 'strong';
    }
    if (stream.match(/^~~[^~]+~~/)) {
      return 'strikethrough';
    }

    if (stream.eat('{')) {
      state.braceDepth += 1;
      return 'bracket';
    }

    if (stream.eat('}')) {
      return 'bracket';
    }

    if (stream.eatSpace()) {
      return null;
    }

    stream.match(/^[^\s`*_{}~[\]!/]+/) || stream.next();
    return null;
  },
});

export function getLanguageExtension(format: LiteFormat): Extension {
  switch (format) {
    case 'nvt':
      return nvtLanguage;
    case 'md':
      return markdown();
    case 'json':
      return json();
    case 'txt':
    default:
      return [];
  }
}
