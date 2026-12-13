export type NvThemeVariant = 'dark' | 'light' | 'midnight';

export interface NvThemeV1 {
  schema_version: 1;
  id: string;
  name: string;
  variant: NvThemeVariant;
  author?: string;
  ui_tokens: Record<string, string>;
  syntax_tokens: Record<string, string>;
  terminal_ansi?: Record<string, string>;
  icon_overrides?: Record<string, string>;
}

export interface NvThemeValidationResult {
  valid: boolean;
  errors: string[];
  theme?: NvThemeV1;
}

const VALID_VARIANTS = new Set<string>(['dark', 'light', 'midnight']);
const UNSAFE_CSS_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /url\s*\(/i, label: 'url(' },
  { pattern: /<\s*script/i, label: '<script' },
  { pattern: /expression\s*\(/i, label: 'expression(' },
  { pattern: /@import/i, label: '@import' },
  { pattern: /javascript\s*:/i, label: 'javascript:' },
];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateTokenMap(
  mapName: string,
  value: unknown,
  required: boolean,
  errors: string[]
): Record<string, string> {
  if (value === undefined) {
    if (required) {
      errors.push(`${mapName} must be an object`);
    }
    return {};
  }
  if (!isPlainRecord(value)) {
    errors.push(`${mapName} must be a plain key-value map`);
    return {};
  }

  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v !== 'string') {
      errors.push(`${mapName}.${k} must be a string`);
      continue;
    }
    for (const { pattern, label } of UNSAFE_CSS_PATTERNS) {
      if (pattern.test(k) || pattern.test(v)) {
        errors.push(`${mapName}.${k} contains disallowed unsafe token (${label})`);
      }
    }
    out[k] = v;
  }
  return out;
}

export function validateNvThemeV1(input: unknown): NvThemeValidationResult {
  const errors: string[] = [];
  if (!isPlainRecord(input)) {
    return { valid: false, errors: ['Theme payload must be a JSON object'] };
  }

  if (input.schema_version !== 1) {
    errors.push(`Unsupported schema_version: ${String(input.schema_version)} (expected 1)`);
  }

  if (typeof input.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(input.id.trim())) {
    errors.push('id must be a non-empty alphanumeric/slug identifier');
  }

  if (typeof input.name !== 'string' || input.name.trim().length === 0) {
    errors.push('name must be a non-empty string');
  }

  if (typeof input.variant !== 'string' || !VALID_VARIANTS.has(input.variant)) {
    errors.push(`variant must be one of: dark, light, midnight`);
  }

  if (input.author !== undefined && typeof input.author !== 'string') {
    errors.push('author must be a string when provided');
  }

  const ui_tokens = validateTokenMap('ui_tokens', input.ui_tokens, true, errors);
  const syntax_tokens = validateTokenMap('syntax_tokens', input.syntax_tokens, true, errors);
  const terminal_ansi = validateTokenMap('terminal_ansi', input.terminal_ansi, false, errors);
  const icon_overrides = validateTokenMap('icon_overrides', input.icon_overrides, false, errors);

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const theme: NvThemeV1 = {
    schema_version: 1,
    id: (input.id as string).trim(),
    name: (input.name as string).trim(),
    variant: input.variant as NvThemeVariant,
    ...(typeof input.author === 'string' ? { author: input.author.trim() } : {}),
    ui_tokens,
    syntax_tokens,
    ...(input.terminal_ansi !== undefined ? { terminal_ansi } : {}),
    ...(input.icon_overrides !== undefined ? { icon_overrides } : {}),
  };

  return { valid: true, errors: [], theme };
}
