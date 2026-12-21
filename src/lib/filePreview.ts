export type FilePreviewKind =
  | 'markdown'
  | 'image'
  | 'pdf'
  | 'audio'
  | 'video'
  | 'csv'
  | 'json'
  | 'html'
  | 'xml'
  | 'code'
  | 'text'
  | 'binary';

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif', 'svg']);
const AUDIO_EXT = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus']);
const VIDEO_EXT = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv']);
const MARKDOWN_EXT = new Set(['md', 'markdown', 'mdown', 'mkd']);
const CSV_EXT = new Set(['csv', 'tsv']);
const JSON_EXT = new Set(['json', 'jsonc', 'json5', 'geojson', 'map', 'webmanifest']);
const HTML_EXT = new Set(['html', 'htm']);
const XML_EXT = new Set(['xml', 'xsl', 'xslt', 'xsd', 'plist', 'rss', 'atom']);
const CODE_EXT = new Set([
  'js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'vue', 'svelte', 'astro',
  'py', 'pyi', 'ruby', 'rb', 'java', 'kt', 'kts', 'scala', 'groovy', 'gradle',
  'go', 'rs', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'cs', 'fs', 'vb',
  'php', 'swift', 'm', 'mm', 'dart', 'lua', 'r', 'pl', 'ex', 'exs', 'erl', 'hs',
  'sh', 'bash', 'zsh', 'fish', 'ps1', 'psm1', 'bat', 'cmd',
  'sql', 'graphql', 'gql', 'proto', 'thrift',
  'css', 'scss', 'sass', 'less', 'styl', 'stylus',
  'yml', 'yaml', 'toml', 'ini', 'cfg', 'conf', 'properties', 'env', 'editorconfig',
  'gitignore', 'gitattributes', 'gitmodules', 'dockerignore', 'npmrc', 'nvmrc', 'babelrc', 'eslintrc',
  'dockerfile', 'makefile', 'cmake', 'mk', 'txt', 'log', 'diff', 'patch',
]);
const BINARY_EXT = new Set([
  'zip', 'gz', 'tgz', 'tar', 'bz2', 'xz', '7z', 'rar', 'zst',
  'exe', 'dll', 'so', 'dylib', 'msi', 'apk', 'aab', 'jar', 'war', 'class', 'o', 'a', 'lib',
  'bin', 'dat', 'iso', 'img', 'dmg', 'deb', 'rpm', 'pkg', 'wasm',
  'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf',
  'ttf', 'otf', 'woff', 'woff2', 'eot',
  'psd', 'ai', 'sketch', 'fig', 'blend', 'obj', 'fbx', 'glb', 'gltf',
  'mp4', 'webm', 'mov', 'm4v', 'ogv', 'mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus',
  'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif', 'svg',
]);

const SPECIAL_NAMES: Record<string, string> = {
  dockerfile: 'code',
  makefile: 'code',
  'cmakelists.txt': 'code',
  license: 'text',
  copying: 'text',
  notice: 'text',
  authors: 'text',
  changelog: 'markdown',
  readme: 'markdown',
};

export function fileExtension(path: string): string {
  const name = path.split('/').pop() ?? path;
  const lower = name.toLowerCase();
  if (lower.startsWith('.')) {
    // dotfiles such as .gitignore, .env, .eslintrc
    return lower.slice(1);
  }
  const idx = lower.lastIndexOf('.');
  return idx >= 0 ? lower.slice(idx + 1) : '';
}

function baseName(path: string): string {
  return (path.split('/').pop() ?? path).toLowerCase();
}

export function previewKind(path: string, mime?: string): FilePreviewKind {
  const name = baseName(path);
  const ext = fileExtension(path);
  const type = (mime ?? '').toLowerCase();
  if (SPECIAL_NAMES[name]) return SPECIAL_NAMES[name] as FilePreviewKind;
  if (IMAGE_EXT.has(ext) || type.startsWith('image/')) return 'image';
  if (ext === 'pdf' || type === 'application/pdf') return 'pdf';
  if (AUDIO_EXT.has(ext) || type.startsWith('audio/')) return 'audio';
  if (VIDEO_EXT.has(ext) || type.startsWith('video/')) return 'video';
  if (MARKDOWN_EXT.has(ext)) return 'markdown';
  if (CSV_EXT.has(ext)) return 'csv';
  if (JSON_EXT.has(ext) || type.includes('json')) return 'json';
  if (HTML_EXT.has(ext)) return 'html';
  if (XML_EXT.has(ext) || type.includes('xml')) return 'xml';
  if (CODE_EXT.has(ext)) return 'code';
  if (BINARY_EXT.has(ext)) return 'binary';
  if (type.startsWith('text/') || type.includes('javascript') || type.includes('xml')) return 'text';
  return 'binary';
}

const MIME_MAP: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif', svg: 'image/svg+xml',
  pdf: 'application/pdf',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', aac: 'audio/aac', opus: 'audio/ogg',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4', ogv: 'video/ogg',
  json: 'application/json', jsonc: 'application/json', geojson: 'application/geo+json', map: 'application/json',
  html: 'text/html', htm: 'text/html',
  css: 'text/css', csv: 'text/csv', tsv: 'text/tab-separated-values', md: 'text/markdown', txt: 'text/plain',
  xml: 'application/xml', zip: 'application/zip', gz: 'application/gzip', tar: 'application/x-tar',
  '7z': 'application/x-7z-compressed', rar: 'application/vnd.rar',
  apk: 'application/vnd.android.package-archive', exe: 'application/vnd.microsoft.portable-executable',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
};

export function mimeForPath(path: string): string {
  const ext = fileExtension(path);
  if (MIME_MAP[ext]) return MIME_MAP[ext];
  if (CODE_EXT.has(ext)) return 'text/plain';
  if (MD_NAMES.has(baseName(path))) return 'text/markdown';
  return 'application/octet-stream';
}

const MD_NAMES = new Set(['readme', 'changelog']);

export function resolveMime(path: string, contentType?: string): string {
  const ext = fileExtension(path);
  if (ext && (IMAGE_EXT.has(ext) || AUDIO_EXT.has(ext) || VIDEO_EXT.has(ext) || XML_EXT.has(ext) || JSON_EXT.has(ext) || CSV_EXT.has(ext) || MARKDOWN_EXT.has(ext) || HTML_EXT.has(ext) || ext === 'pdf')) {
    return mimeForPath(path);
  }
  const ct = (contentType ?? '').split(';')[0].trim().toLowerCase();
  if (ct && !ct.includes('github') && ct !== 'application/octet-stream' && ct !== 'application/json') return ct;
  return mimeForPath(path);
}

export function languageLabel(path: string): string {
  const ext = fileExtension(path);
  const labels: Record<string, string> = {
    ts: 'TypeScript', tsx: 'TSX', js: 'JavaScript', jsx: 'JSX', mjs: 'JavaScript', cjs: 'JavaScript',
    json: 'JSON', jsonc: 'JSONC', md: 'Markdown', markdown: 'Markdown', css: 'CSS', scss: 'SCSS', less: 'Less',
    html: 'HTML', htm: 'HTML', xml: 'XML', svg: 'SVG', yml: 'YAML', yaml: 'YAML', toml: 'TOML', ini: 'INI',
    py: 'Python', java: 'Java', kt: 'Kotlin', kts: 'Kotlin', go: 'Go', rs: 'Rust', c: 'C', h: 'C Header',
    cpp: 'C++', cc: 'C++', cxx: 'C++', hpp: 'C++ Header', cs: 'C#', rb: 'Ruby', php: 'PHP', swift: 'Swift',
    sh: 'Shell', bash: 'Bash', zsh: 'Zsh', ps1: 'PowerShell', bat: 'Batch', cmd: 'Batch',
    sql: 'SQL', graphql: 'GraphQL', gql: 'GraphQL', proto: 'Protobuf', dockerfile: 'Dockerfile',
    makefile: 'Makefile', vue: 'Vue', svelte: 'Svelte', dart: 'Dart', lua: 'Lua', txt: 'Text', csv: 'CSV', tsv: 'TSV',
  };
  return labels[ext] ?? (ext ? ext.toUpperCase() : 'Text');
}

export function isBinaryContent(path: string, bytes: Uint8Array): boolean {
  const ext = fileExtension(path);
  if (IMAGE_EXT.has(ext) || AUDIO_EXT.has(ext) || VIDEO_EXT.has(ext) || BINARY_EXT.has(ext)) return true;
  const len = Math.min(bytes.length, 8000);
  for (let i = 0; i < len; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(input: string): Uint8Array {
  const clean = input.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function resolveRelativeUrl(base: string, value: string): string {
  if (!value) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('#') || value.startsWith('//')) return value;
  try {
    return new URL(value, base).toString();
  } catch {
    return value;
  }
}

export interface ParsedTable {
  rows: string[][];
  delimiter: string;
  totalRows: number;
  truncated: boolean;
}

export function parseDelimited(text: string, preferred?: string, maxRows = 400, maxCols = 80): ParsedTable {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  let delimiter = preferred ?? ',';
  if (!preferred) {
    const candidates = [',', '\t', ';', '|'];
    delimiter = candidates.reduce((best, c) => (firstLine.split(c).length > firstLine.split(best).length ? c : best), ',');
  }
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let totalRows = 0;
  let truncated = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else inQuotes = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell === '') { inQuotes = true; continue; }
    if (ch === delimiter) {
      row.push(cell);
      cell = '';
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((c) => c !== '')) {
        totalRows++;
        if (rows.length < maxRows) {
          rows.push(row.slice(0, maxCols));
          if (row.length > maxCols) truncated = true;
        } else truncated = true;
      }
      row = [];
      continue;
    }
    cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    if (row.some((c) => c !== '')) {
      totalRows++;
      if (rows.length < maxRows) {
        rows.push(row.slice(0, maxCols));
        if (row.length > maxCols) truncated = true;
      } else truncated = true;
    }
  }
  return { rows, delimiter, totalRows, truncated };
}
