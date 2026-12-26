export interface LanguageAdvisory {
  id: string;
  displayName: string;
  linter: string;
  compilerOrLsp: string;
  recommendedPackId?: string;
  marketplaceQuery: string;
  installHint: string;
  supportedByEditor: boolean;
}

const SUPPORTED_BY_EDITOR = new Set<string>([
  'nvt',
  'md',
  'txt',
  'json',
  'csharp',
  'cpp',
  'go',
  'gdscript',
  'typescript',
  'javascript',
  'yaml',
  'toml',
  'sql',
  'dockerfile',
  'rust',
]);

function makeAdvisory(
  spec: Omit<LanguageAdvisory, 'supportedByEditor'>
): LanguageAdvisory {
  return {
    ...spec,
    supportedByEditor: SUPPORTED_BY_EDITOR.has(spec.id),
  };
}

const ADVISORIES: Record<string, LanguageAdvisory> = {
  python: makeAdvisory({
    id: 'python',
    displayName: 'Python',
    linter: 'ruff',
    compilerOrLsp: 'pyright / ruff-lsp',
    marketplaceQuery: 'python lsp ruff',
    installHint: 'pip install ruff pyright',
  }),
  rust: makeAdvisory({
    id: 'rust',
    displayName: 'Rust',
    linter: 'clippy',
    compilerOrLsp: 'rust-analyzer',
    marketplaceQuery: 'rust analyzer clippy',
    installHint: 'rustup component add rust-analyzer clippy',
  }),
  typescript: makeAdvisory({
    id: 'typescript',
    displayName: 'TypeScript',
    linter: 'eslint',
    compilerOrLsp: 'typescript-language-server',
    marketplaceQuery: 'typescript eslint lsp',
    installHint: 'npm install -g typescript typescript-language-server eslint',
  }),
  javascript: makeAdvisory({
    id: 'javascript',
    displayName: 'JavaScript',
    linter: 'eslint',
    compilerOrLsp: 'typescript-language-server',
    marketplaceQuery: 'javascript eslint lsp',
    installHint: 'npm install -g typescript-language-server eslint',
  }),
  csharp: makeAdvisory({
    id: 'csharp',
    displayName: 'C#',
    linter: 'dotnet format / Roslyn analyzers',
    compilerOrLsp: 'csharp-ls / OmniSharp',
    recommendedPackId: 'godot-csharp',
    marketplaceQuery: 'csharp godot dotnet',
    installHint: 'dotnet tool install --global csharp-ls',
  }),
  gdscript: makeAdvisory({
    id: 'gdscript',
    displayName: 'GDScript',
    linter: 'gdlint',
    compilerOrLsp: 'Godot LSP (:6005)',
    recommendedPackId: 'godot-csharp',
    marketplaceQuery: 'godot gdscript',
    installHint: 'pip install gdtoolkit',
  }),
  cpp: makeAdvisory({
    id: 'cpp',
    displayName: 'C / C++',
    linter: 'clang-tidy',
    compilerOrLsp: 'clangd',
    recommendedPackId: 'cpp-cmake',
    marketplaceQuery: 'cpp clangd cmake',
    installHint: 'Install LLVM/clangd and generate compile_commands.json',
  }),
  go: makeAdvisory({
    id: 'go',
    displayName: 'Go',
    linter: 'golangci-lint',
    compilerOrLsp: 'gopls',
    recommendedPackId: 'go-devops',
    marketplaceQuery: 'go gopls devops',
    installHint: 'go install golang.org/x/tools/gopls@latest',
  }),
  java: makeAdvisory({
    id: 'java',
    displayName: 'Java',
    linter: 'checkstyle',
    compilerOrLsp: 'jdtls',
    marketplaceQuery: 'java jdtls',
    installHint: 'Install JDK 17+ and Eclipse JDT Language Server (jdtls)',
  }),
  kotlin: makeAdvisory({
    id: 'kotlin',
    displayName: 'Kotlin',
    linter: 'ktlint',
    compilerOrLsp: 'kotlin-language-server',
    marketplaceQuery: 'kotlin ktlint lsp',
    installHint: 'Install ktlint and kotlin-language-server (e.g. via SDKMAN or Homebrew)',
  }),
  php: makeAdvisory({
    id: 'php',
    displayName: 'PHP',
    linter: 'phpstan',
    compilerOrLsp: 'intelephense',
    marketplaceQuery: 'php intelephense lsp',
    installHint: 'npm install -g intelephense',
  }),
  ruby: makeAdvisory({
    id: 'ruby',
    displayName: 'Ruby',
    linter: 'rubocop',
    compilerOrLsp: 'ruby-lsp',
    marketplaceQuery: 'ruby rubocop lsp',
    installHint: 'gem install ruby-lsp rubocop',
  }),
  swift: makeAdvisory({
    id: 'swift',
    displayName: 'Swift',
    linter: 'swiftlint',
    compilerOrLsp: 'sourcekit-lsp',
    marketplaceQuery: 'swift sourcekit lsp',
    installHint: 'Install Swift toolchain (includes sourcekit-lsp) and swiftlint',
  }),
  dart: makeAdvisory({
    id: 'dart',
    displayName: 'Dart',
    linter: 'dart analyze',
    compilerOrLsp: 'dart language-server',
    marketplaceQuery: 'dart flutter lsp',
    installHint: 'Install Dart or Flutter SDK (includes dart language-server)',
  }),
  lua: makeAdvisory({
    id: 'lua',
    displayName: 'Lua',
    linter: 'luacheck',
    compilerOrLsp: 'lua-language-server',
    marketplaceQuery: 'lua lsp',
    installHint: 'Install lua-language-server and luacheck',
  }),
  shell: makeAdvisory({
    id: 'shell',
    displayName: 'Shell Script',
    linter: 'shellcheck',
    compilerOrLsp: 'bash-language-server',
    marketplaceQuery: 'shell bash shellcheck',
    installHint: 'npm install -g bash-language-server (plus shellcheck)',
  }),
  powershell: makeAdvisory({
    id: 'powershell',
    displayName: 'PowerShell',
    linter: 'PSScriptAnalyzer',
    compilerOrLsp: 'PowerShellEditorServices',
    marketplaceQuery: 'powershell lsp',
    installHint: 'Install-Module PSScriptAnalyzer -Scope CurrentUser',
  }),
  html: makeAdvisory({
    id: 'html',
    displayName: 'HTML',
    linter: 'htmlhint',
    compilerOrLsp: 'vscode-html-language-server',
    marketplaceQuery: 'html css lsp',
    installHint: 'npm install -g vscode-langservers-extracted',
  }),
  css: makeAdvisory({
    id: 'css',
    displayName: 'CSS / SCSS',
    linter: 'stylelint',
    compilerOrLsp: 'vscode-css-language-server',
    marketplaceQuery: 'css stylelint lsp',
    installHint: 'npm install -g vscode-langservers-extracted stylelint',
  }),
  sql: makeAdvisory({
    id: 'sql',
    displayName: 'SQL',
    linter: 'sqlfluff',
    compilerOrLsp: 'sqls',
    recommendedPackId: 'go-devops',
    marketplaceQuery: 'sql sqlite sqlfluff',
    installHint: 'pip install sqlfluff',
  }),
  yaml: makeAdvisory({
    id: 'yaml',
    displayName: 'YAML',
    linter: 'yamllint',
    compilerOrLsp: 'yaml-language-server',
    recommendedPackId: 'go-devops',
    marketplaceQuery: 'yaml devops lsp',
    installHint: 'npm install -g yaml-language-server',
  }),
  toml: makeAdvisory({
    id: 'toml',
    displayName: 'TOML',
    linter: 'taplo lint',
    compilerOrLsp: 'taplo lsp',
    marketplaceQuery: 'toml taplo lsp',
    installHint: 'cargo install taplo-cli --locked',
  }),
  dockerfile: makeAdvisory({
    id: 'dockerfile',
    displayName: 'Dockerfile',
    linter: 'hadolint',
    compilerOrLsp: 'dockerfile-language-server-nodejs',
    recommendedPackId: 'go-devops',
    marketplaceQuery: 'docker dockerfile hadolint',
    installHint: 'npm install -g dockerfile-language-server-nodejs',
  }),
  cmake: makeAdvisory({
    id: 'cmake',
    displayName: 'CMake',
    linter: 'cmake-lint',
    compilerOrLsp: 'cmake-language-server',
    recommendedPackId: 'cpp-cmake',
    marketplaceQuery: 'cmake cpp',
    installHint: 'pip install cmake-language-server cmakelang',
  }),
  latex: makeAdvisory({
    id: 'latex',
    displayName: 'LaTeX',
    linter: 'chktex',
    compilerOrLsp: 'texlab',
    marketplaceQuery: 'latex texlab',
    installHint: 'cargo install --locked texlab (plus TeX Live / chktex)',
  }),
  xml: makeAdvisory({
    id: 'xml',
    displayName: 'XML',
    linter: 'xmllint',
    compilerOrLsp: 'lemminx',
    marketplaceQuery: 'xml lemminx lsp',
    installHint: 'Install lemminx XML language server',
  }),
  zig: makeAdvisory({
    id: 'zig',
    displayName: 'Zig',
    linter: 'zig fmt --check',
    compilerOrLsp: 'zls',
    marketplaceQuery: 'zig zls lsp',
    installHint: 'Install zig and zls (Zig Language Server)',
  }),
  makefile: makeAdvisory({
    id: 'makefile',
    displayName: 'Makefile',
    linter: 'checkmake',
    compilerOrLsp: 'autotools-language-server',
    marketplaceQuery: 'makefile build',
    installHint: 'pip install autotools-language-server',
  }),
  svelte: makeAdvisory({
    id: 'svelte',
    displayName: 'Svelte',
    linter: 'svelte-check',
    compilerOrLsp: 'svelteserver',
    marketplaceQuery: 'svelte lsp',
    installHint: 'npm install -g svelte-language-server svelte-check',
  }),
  vue: makeAdvisory({
    id: 'vue',
    displayName: 'Vue',
    linter: 'eslint-plugin-vue',
    compilerOrLsp: '@vue/language-server',
    marketplaceQuery: 'vue volar lsp',
    installHint: 'npm install -g @vue/language-server',
  }),
  graphql: makeAdvisory({
    id: 'graphql',
    displayName: 'GraphQL',
    linter: 'graphql-eslint',
    compilerOrLsp: 'graphql-lsp',
    marketplaceQuery: 'graphql lsp',
    installHint: 'npm install -g graphql-language-service-cli',
  }),
  proto: makeAdvisory({
    id: 'proto',
    displayName: 'Protocol Buffers',
    linter: 'buf lint',
    compilerOrLsp: 'protols / buf',
    marketplaceQuery: 'protobuf grpc buf',
    installHint: 'Install buf CLI or cargo install protols',
  }),
};

const EXTENSION_TO_ID: Record<string, string> = {
  py: 'python',
  pyi: 'python',
  pyw: 'python',
  rs: 'rust',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  cs: 'csharp',
  csx: 'csharp',
  gd: 'gdscript',
  c: 'cpp',
  h: 'cpp',
  cc: 'cpp',
  hh: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  inl: 'cpp',
  go: 'go',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  php: 'php',
  phtml: 'php',
  rb: 'ruby',
  rake: 'ruby',
  gemspec: 'ruby',
  swift: 'swift',
  dart: 'dart',
  lua: 'lua',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  fish: 'shell',
  ksh: 'shell',
  ps1: 'powershell',
  psm1: 'powershell',
  psd1: 'powershell',
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  css: 'css',
  scss: 'css',
  sass: 'css',
  less: 'css',
  sql: 'sql',
  sqlite: 'sql',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  dockerfile: 'dockerfile',
  cmake: 'cmake',
  tex: 'latex',
  latex: 'latex',
  sty: 'latex',
  cls: 'latex',
  bib: 'latex',
  xml: 'xml',
  xsd: 'xml',
  xsl: 'xml',
  xslt: 'xml',
  svg: 'xml',
  csproj: 'xml',
  props: 'xml',
  targets: 'xml',
  zig: 'zig',
  zon: 'zig',
  mk: 'makefile',
  mak: 'makefile',
  svelte: 'svelte',
  vue: 'vue',
  graphql: 'graphql',
  gql: 'graphql',
  proto: 'proto',
};

function extractFileName(filePath: string): string {
  const normalized = filePath.trim().replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return (idx >= 0 ? normalized.slice(idx + 1) : normalized).toLowerCase();
}

function detectFromFileName(lowerName: string): string | null {
  if (!lowerName) {
    return null;
  }
  if (
    lowerName === 'dockerfile' ||
    lowerName === 'containerfile' ||
    lowerName.startsWith('dockerfile.') ||
    lowerName.startsWith('containerfile.')
  ) {
    return 'dockerfile';
  }
  if (
    lowerName === 'makefile' ||
    lowerName === 'gnumakefile' ||
    lowerName.startsWith('makefile.')
  ) {
    return 'makefile';
  }
  if (lowerName === 'cmakelists.txt') {
    return 'cmake';
  }
  return null;
}

function detectFromShebang(content?: string): string | null {
  if (!content) {
    return null;
  }
  const trimmed = content.replace(/^\uFEFF/, '');
  if (!trimmed.startsWith('#!')) {
    return null;
  }
  const nl = trimmed.indexOf('\n');
  const firstLine = (nl >= 0 ? trimmed.slice(2, nl) : trimmed.slice(2)).trim().toLowerCase();
  if (!firstLine) {
    return null;
  }

  const tokens = firstLine.split(/\s+/).filter(Boolean);
  let target = tokens[0] ?? '';
  const binName = extractFileName(target);
  if (binName === 'env') {
    target = tokens.find((tok, idx) => idx > 0 && !tok.startsWith('-')) ?? '';
  }
  const interp = extractFileName(target);
  if (!interp) {
    return null;
  }
  if (interp.startsWith('python')) return 'python';
  if (interp === 'bash' || interp === 'sh' || interp === 'zsh' || interp === 'fish' || interp === 'dash' || interp === 'ksh') {
    return 'shell';
  }
  if (interp === 'pwsh' || interp === 'powershell') return 'powershell';
  if (interp === 'ts-node' || interp === 'tsx' || interp === 'deno') return 'typescript';
  if (interp === 'node' || interp === 'bun') return 'javascript';
  if (interp.startsWith('ruby')) return 'ruby';
  if (interp.startsWith('php')) return 'php';
  if (interp.startsWith('lua')) return 'lua';
  return null;
}

export function detectLanguageAdvisory(
  filePath: string,
  content?: string
): LanguageAdvisory | null {
  const lowerName = extractFileName(filePath);

  const byName = detectFromFileName(lowerName);
  if (byName) {
    return ADVISORIES[byName] ?? null;
  }

  const dotIdx = lowerName.lastIndexOf('.');
  if (dotIdx > 0 && dotIdx < lowerName.length - 1) {
    const ext = lowerName.slice(dotIdx + 1);
    const byExt = EXTENSION_TO_ID[ext];
    if (byExt) {
      return ADVISORIES[byExt] ?? null;
    }
  }

  const byShebang = detectFromShebang(content);
  if (byShebang) {
    return ADVISORIES[byShebang] ?? null;
  }

  return null;
}
