import { StreamLanguage, type StringStream } from '@codemirror/language';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import type { Extension } from '@codemirror/state';

export type LiteFormat = 'nvt' | 'md' | 'txt' | 'json';

export type EditorLanguage =
  | LiteFormat
  | 'csharp'
  | 'cpp'
  | 'go'
  | 'gdscript'
  | 'typescript'
  | 'javascript'
  | 'yaml'
  | 'toml'
  | 'sql'
  | 'dockerfile'
  | 'rust'
  | 'plaintext';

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

export function detectEditorLanguage(pathOrExt?: string, rawContent?: string): EditorLanguage {
  const raw = (pathOrExt || '').trim();
  const normalized = raw.replace(/\\/g, '/');
  const baseName = normalized.split('/').pop()?.toLowerCase() ?? '';

  if (baseName === 'dockerfile' || baseName.endsWith('.dockerfile')) {
    return 'dockerfile';
  }

  let ext = '';
  if (baseName.includes('.')) {
    ext = baseName.split('.').pop() ?? '';
  } else if (baseName) {
    ext = baseName;
  }

  switch (ext) {
    case 'nvt':
      return 'nvt';
    case 'md':
    case 'markdown':
      return 'md';
    case 'json':
    case 'nvtheme':
    case 'jsonc':
      return 'json';
    case 'txt':
      return 'txt';
    case 'cs':
    case 'csx':
      return 'csharp';
    case 'c':
    case 'h':
    case 'cpp':
    case 'cc':
    case 'cxx':
    case 'hpp':
    case 'hh':
    case 'hxx':
      return 'cpp';
    case 'go':
      return 'go';
    case 'gd':
      return 'gdscript';
    case 'ts':
    case 'tsx':
    case 'mts':
    case 'cts':
      return 'typescript';
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return 'javascript';
    case 'yaml':
    case 'yml':
      return 'yaml';
    case 'toml':
      return 'toml';
    case 'sql':
      return 'sql';
    case 'rs':
      return 'rust';
    default:
      break;
  }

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

  if (
    !ext &&
    trimmed &&
    (/^(?:#{1,6}\s+|\+\[[ xX/-]?\]|@task\{|kanban\{|box\{)/m.test(trimmed))
  ) {
    return 'nvt';
  }

  return 'plaintext';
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

interface CLikeState {
  inBlockComment: boolean;
}

interface CLikeConfig {
  name: string;
  keywords: Set<string>;
  types?: Set<string>;
  atoms?: Set<string>;
  hashComments?: boolean;
  doubleSlashComments?: boolean;
  blockComments?: boolean;
  backtickStrings?: boolean;
  preprocessor?: boolean;
  annotations?: boolean;
}

function defineCLikeLanguage(config: CLikeConfig): StreamLanguage<CLikeState> {
  const types = config.types ?? new Set<string>();
  const atoms = config.atoms ?? new Set(['true', 'false', 'null', 'nil', 'undefined', 'None', 'True', 'False']);

  return StreamLanguage.define<CLikeState>({
    name: config.name,
    startState: (): CLikeState => ({ inBlockComment: false }),
    token(stream: StringStream, state: CLikeState): string | null {
      if (state.inBlockComment) {
        if (stream.match(/^[\s\S]*?\*\//)) {
          state.inBlockComment = false;
        } else {
          stream.skipToEnd();
        }
        return 'comment';
      }

      if (stream.eatSpace()) return null;

      if (config.doubleSlashComments !== false && stream.match(/^\/\/.*$/)) {
        return 'comment';
      }

      if (config.hashComments && stream.match(/^#.*$/)) {
        return 'comment';
      }

      if (config.blockComments !== false && stream.match(/^\/\*/)) {
        if (!stream.match(/^[\s\S]*?\*\//)) {
          state.inBlockComment = true;
          stream.skipToEnd();
        }
        return 'comment';
      }

      if (config.preprocessor && stream.sol() && stream.match(/^\s*#\s*[a-zA-Z_]+/)) {
        return 'meta';
      }

      if (config.annotations && stream.match(/^@[a-zA-Z_][a-zA-Z0-9_]*/)) {
        return 'meta';
      }

      const ch = stream.peek();
      if (ch === '"' || ch === "'" || (config.backtickStrings && ch === '`')) {
        const quote = stream.next();
        while (!stream.eol()) {
          const next = stream.next();
          if (next === '\\') {
            stream.next();
          } else if (next === quote) {
            break;
          }
        }
        return 'string';
      }

      if (stream.match(/^0[xXbBoO][0-9a-fA-F_]+/) || stream.match(/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?[fFdDuUlL]?/)) {
        return 'number';
      }

      const ident = stream.match(/^[A-Za-z_][A-Za-z0-9_]*/);
      if (ident && Array.isArray(ident)) {
        const word = ident[0];
        if (config.keywords.has(word)) return 'keyword';
        if (types.has(word)) return 'typeName';
        if (atoms.has(word)) return 'atom';
        return 'variableName';
      }

      if (stream.match(/^[+\-*/%=!<>&|^~?:]+/)) {
        return 'operator';
      }

      if (stream.match(/^[{}()[\].,;]/)) {
        return 'bracket';
      }

      stream.next();
      return null;
    },
  });
}

export const csharpLanguage = defineCLikeLanguage({
  name: 'csharp',
  keywords: new Set([
    'abstract', 'as', 'async', 'await', 'base', 'break', 'case', 'catch', 'class', 'const',
    'continue', 'default', 'delegate', 'do', 'else', 'enum', 'event', 'explicit', 'extern',
    'finally', 'for', 'foreach', 'get', 'if', 'implicit', 'in', 'interface', 'internal', 'is',
    'lock', 'namespace', 'new', 'operator', 'out', 'override', 'params', 'partial', 'private',
    'protected', 'public', 'readonly', 'record', 'ref', 'return', 'sealed', 'set', 'static',
    'struct', 'switch', 'this', 'throw', 'try', 'typeof', 'using', 'var', 'virtual', 'void',
    'while', 'yield',
  ]),
  types: new Set([
    'bool', 'byte', 'char', 'decimal', 'double', 'dynamic', 'float', 'int', 'long', 'object',
    'sbyte', 'short', 'string', 'uint', 'ulong', 'ushort', 'Task', 'List', 'Dictionary',
    'Node', 'Node2D', 'Node3D', 'Vector2', 'Vector3', 'GD',
  ]),
  preprocessor: true,
});

export const cppLanguage = defineCLikeLanguage({
  name: 'cpp',
  keywords: new Set([
    'alignas', 'alignof', 'asm', 'auto', 'break', 'case', 'catch', 'class', 'concept', 'const',
    'consteval', 'constexpr', 'constinit', 'continue', 'co_await', 'co_return', 'co_yield',
    'decltype', 'default', 'delete', 'do', 'else', 'enum', 'explicit', 'export', 'extern',
    'for', 'friend', 'goto', 'if', 'inline', 'mutable', 'namespace', 'new', 'noexcept',
    'operator', 'private', 'protected', 'public', 'register', 'requires', 'return', 'sizeof',
    'static', 'static_assert', 'struct', 'switch', 'template', 'this', 'throw', 'try',
    'typedef', 'typename', 'union', 'using', 'virtual', 'volatile', 'while',
  ]),
  types: new Set([
    'bool', 'char', 'char8_t', 'char16_t', 'char32_t', 'double', 'float', 'int', 'long',
    'short', 'signed', 'size_t', 'uint8_t', 'uint16_t', 'uint32_t', 'uint64_t', 'int32_t',
    'int64_t', 'unsigned', 'void', 'std', 'string', 'vector', 'unique_ptr', 'shared_ptr',
  ]),
  atoms: new Set(['true', 'false', 'nullptr', 'NULL']),
  preprocessor: true,
});

export const goLanguage = defineCLikeLanguage({
  name: 'go',
  keywords: new Set([
    'break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else', 'fallthrough',
    'for', 'func', 'go', 'goto', 'if', 'import', 'interface', 'map', 'package', 'range',
    'return', 'select', 'struct', 'switch', 'type', 'var',
  ]),
  types: new Set([
    'any', 'bool', 'byte', 'comparable', 'complex64', 'complex128', 'error', 'float32',
    'float64', 'int', 'int8', 'int16', 'int32', 'int64', 'rune', 'string', 'uint', 'uint8',
    'uint16', 'uint32', 'uint64', 'uintptr',
  ]),
  atoms: new Set(['true', 'false', 'nil', 'iota']),
  backtickStrings: true,
});

export const gdscriptLanguage = defineCLikeLanguage({
  name: 'gdscript',
  keywords: new Set([
    'and', 'as', 'assert', 'await', 'break', 'breakpoint', 'class', 'class_name', 'const',
    'continue', 'elif', 'else', 'enum', 'extends', 'for', 'func', 'if', 'in', 'is', 'match',
    'not', 'or', 'pass', 'return', 'self', 'signal', 'static', 'super', 'var', 'while',
  ]),
  types: new Set([
    'bool', 'int', 'float', 'String', 'StringName', 'Vector2', 'Vector3', 'Vector4',
    'Transform3D', 'Color', 'Array', 'Dictionary', 'Node', 'Node2D', 'Node3D', 'Resource',
    'PackedScene', 'void',
  ]),
  atoms: new Set(['true', 'false', 'null', 'PI', 'TAU', 'INF', 'NAN']),
  hashComments: true,
  doubleSlashComments: false,
  blockComments: false,
  annotations: true,
});

export const typescriptLanguage = defineCLikeLanguage({
  name: 'typescript',
  keywords: new Set([
    'abstract', 'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const',
    'continue', 'debugger', 'declare', 'default', 'delete', 'do', 'else', 'enum', 'export',
    'extends', 'finally', 'for', 'from', 'function', 'get', 'if', 'implements', 'import',
    'in', 'infer', 'instanceof', 'interface', 'is', 'keyof', 'let', 'module', 'namespace',
    'new', 'of', 'private', 'protected', 'public', 'readonly', 'return', 'satisfies', 'set',
    'static', 'super', 'switch', 'this', 'throw', 'try', 'type', 'typeof', 'var', 'void',
    'while', 'with', 'yield',
  ]),
  types: new Set([
    'any', 'bigint', 'boolean', 'never', 'number', 'object', 'string', 'symbol', 'unknown',
    'Array', 'Promise', 'Record', 'Partial', 'Component', 'JSX',
  ]),
  backtickStrings: true,
  annotations: true,
});

export const javascriptLanguage = defineCLikeLanguage({
  name: 'javascript',
  keywords: new Set([
    'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
    'default', 'delete', 'do', 'else', 'export', 'extends', 'finally', 'for', 'from',
    'function', 'get', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'of', 'return',
    'set', 'static', 'super', 'switch', 'this', 'throw', 'try', 'typeof', 'var', 'void',
    'while', 'with', 'yield',
  ]),
  backtickStrings: true,
});

export const rustLanguage = defineCLikeLanguage({
  name: 'rust',
  keywords: new Set([
    'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else', 'enum',
    'extern', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match', 'mod', 'move', 'mut',
    'pub', 'ref', 'return', 'self', 'Self', 'static', 'struct', 'super', 'trait', 'type',
    'unsafe', 'use', 'where', 'while',
  ]),
  types: new Set([
    'bool', 'char', 'f32', 'f64', 'i8', 'i16', 'i32', 'i64', 'isize', 'str', 'String',
    'u8', 'u16', 'u32', 'u64', 'usize', 'Vec', 'Option', 'Result', 'Box', 'HashMap',
  ]),
  atoms: new Set(['true', 'false', 'Some', 'None', 'Ok', 'Err']),
});

export const yamlLanguage = StreamLanguage.define({
  name: 'yaml',
  startState: () => ({}),
  token(stream: StringStream): string | null {
    if (stream.eatSpace()) return null;
    if (stream.match(/^#.*$/)) return 'comment';
    if (stream.sol() && stream.match(/^(?:---|\.\.\.)\s*$/)) return 'meta';
    if (stream.sol() && stream.match(/^\s*-\s+/)) return 'list';
    if (stream.match(/^[A-Za-z0-9_.-]+(?=\s*:)/)) return 'attributeName';
    if (stream.eat(':')) return 'operator';
    if (stream.match(/^"(?:[^"\\]|\\.)*"/) || stream.match(/^'(?:[^'\\]|\\.)*'/)) return 'string';
    if (stream.match(/^(?:true|false|yes|no|null|~)\b/i)) return 'atom';
    if (stream.match(/^-?\d+(?:\.\d+)?\b/)) return 'number';
    if (stream.match(/^[&*][A-Za-z0-9_-]+/)) return 'meta';
    stream.match(/^[^\s#:]+/) || stream.next();
    return null;
  },
});

export const tomlLanguage = StreamLanguage.define({
  name: 'toml',
  startState: () => ({}),
  token(stream: StringStream): string | null {
    if (stream.eatSpace()) return null;
    if (stream.match(/^#.*$/)) return 'comment';
    if (stream.sol() && stream.match(/^\[\[?[^\]]+\]\]?/)) return 'heading';
    if (stream.match(/^[A-Za-z0-9_.-]+(?=\s*=)/)) return 'attributeName';
    if (stream.eat('=')) return 'operator';
    if (stream.match(/^"(?:[^"\\]|\\.)*"/) || stream.match(/^'[^']*'/)) return 'string';
    if (stream.match(/^(?:true|false)\b/)) return 'atom';
    if (stream.match(/^-?\d+(?:[._-]\d+)*(?:T\d{2}:\d{2}:\d{2}Z?)?/)) return 'number';
    if (stream.match(/^[[\]{}.,]/)) return 'bracket';
    stream.match(/^[^\s=#[\]{}.,]+/) || stream.next();
    return null;
  },
});

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'CREATE',
  'ALTER', 'DROP', 'TABLE', 'INDEX', 'VIEW', 'TRIGGER', 'PRAGMA', 'JOIN', 'LEFT', 'RIGHT',
  'INNER', 'OUTER', 'ON', 'AS', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'PRIMARY', 'KEY',
  'FOREIGN', 'REFERENCES', 'UNIQUE', 'DEFAULT', 'CHECK', 'GROUP', 'BY', 'ORDER', 'ASC',
  'DESC', 'LIMIT', 'OFFSET', 'HAVING', 'UNION', 'ALL', 'DISTINCT', 'EXISTS', 'CASE', 'WHEN',
  'THEN', 'ELSE', 'END', 'BEGIN', 'COMMIT', 'ROLLBACK', 'TRANSACTION', 'COALESCE', 'COUNT',
]);

export const sqlLanguage = StreamLanguage.define<CLikeState>({
  name: 'sql',
  startState: () => ({ inBlockComment: false }),
  token(stream: StringStream, state: CLikeState): string | null {
    if (state.inBlockComment) {
      if (stream.match(/^[\s\S]*?\*\//)) {
        state.inBlockComment = false;
      } else {
        stream.skipToEnd();
      }
      return 'comment';
    }
    if (stream.eatSpace()) return null;
    if (stream.match(/^--.*$/)) return 'comment';
    if (stream.match(/^\/\*/)) {
      if (!stream.match(/^[\s\S]*?\*\//)) {
        state.inBlockComment = true;
        stream.skipToEnd();
      }
      return 'comment';
    }
    if (stream.match(/^'(?:''|[^'])*'/) || stream.match(/^"(?:[^"\\]|\\.)*"/)) {
      return 'string';
    }
    if (stream.match(/^\d+(?:\.\d+)?/)) return 'number';
    const ident = stream.match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if (ident && Array.isArray(ident)) {
      if (SQL_KEYWORDS.has(ident[0].toUpperCase())) return 'keyword';
      return 'variableName';
    }
    if (stream.match(/^[=<>!+-/*]+/)) return 'operator';
    if (stream.match(/^[(),.;]/)) return 'bracket';
    stream.next();
    return null;
  },
});

const DOCKER_INSTRUCTIONS = new Set([
  'FROM', 'RUN', 'CMD', 'LABEL', 'MAINTAINER', 'EXPOSE', 'ENV', 'ADD', 'COPY', 'ENTRYPOINT',
  'VOLUME', 'USER', 'WORKDIR', 'ARG', 'ONBUILD', 'STOPSIGNAL', 'HEALTHCHECK', 'SHELL',
]);

export const dockerfileLanguage = StreamLanguage.define({
  name: 'dockerfile',
  startState: () => ({}),
  token(stream: StringStream): string | null {
    if (stream.eatSpace()) return null;
    if (stream.match(/^#.*$/)) return 'comment';
    if (stream.sol()) {
      const m = stream.match(/^[A-Za-z]+/);
      if (m && Array.isArray(m) && DOCKER_INSTRUCTIONS.has(m[0].toUpperCase())) {
        return 'keyword';
      }
    }
    if (stream.match(/^"(?:[^"\\]|\\.)*"/) || stream.match(/^'[^']*'/)) return 'string';
    if (stream.match(/^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/)) return 'atom';
    if (stream.match(/^--[A-Za-z0-9_-]+/)) return 'attributeName';
    if (stream.match(/^\bAS\b/i)) return 'keyword';
    stream.match(/^[^\s"'$]+/) || stream.next();
    return null;
  },
});

export function getLanguageExtension(format: EditorLanguage | LiteFormat): Extension {
  switch (format) {
    case 'nvt':
      return nvtLanguage;
    case 'md':
      return markdown();
    case 'json':
      return json();
    case 'csharp':
      return csharpLanguage;
    case 'cpp':
      return cppLanguage;
    case 'go':
      return goLanguage;
    case 'gdscript':
      return gdscriptLanguage;
    case 'typescript':
      return typescriptLanguage;
    case 'javascript':
      return javascriptLanguage;
    case 'yaml':
      return yamlLanguage;
    case 'toml':
      return tomlLanguage;
    case 'sql':
      return sqlLanguage;
    case 'dockerfile':
      return dockerfileLanguage;
    case 'rust':
      return rustLanguage;
    case 'txt':
    case 'plaintext':
    default:
      return [];
  }
}
