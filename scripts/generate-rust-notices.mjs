#!/usr/bin/env node
// Generate the complete Rust dependency license inventory for desktop builds.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'RUST_THIRD_PARTY_NOTICES.md');
const checkOnly = process.argv.includes('--check');
const cargoHome = process.env.CARGO_HOME || path.join(os.homedir(), '.cargo');
const cargo = existsSync(path.join(cargoHome, 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo'))
  ? path.join(cargoHome, 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo')
  : 'cargo';

const metadataResult = spawnSync(cargo, [
  'metadata',
  '--manifest-path',
  path.join(root, 'src-tauri', 'Cargo.toml'),
  '--format-version',
  '1',
  '--locked',
], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
  env: { ...process.env, CARGO_HOME: cargoHome },
});
if (metadataResult.status !== 0) {
  console.error('[rust-notices] cargo metadata 失败:', (metadataResult.stderr || '').trim());
  process.exit(1);
}
const metadata = JSON.parse(metadataResult.stdout);
const packages = metadata.packages
  .filter((pkg) => pkg.name !== 'ghrd')
  .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));

const texts = new Map();
const packagesByText = new Map();

function normalize(text) {
  return text.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();
}

for (const pkg of packages) {
  const dir = path.dirname(pkg.manifest_path);
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    // ignore packages without a readable source directory
  }
  const licenseFiles = entries
    .filter((entry) => entry.isFile() && /^(licen[cs]e|copying|notice)/i.test(entry.name))
    .map((entry) => path.join(dir, entry.name))
    .filter((file) => {
      try { return statSync(file).size <= 2 * 1024 * 1024; } catch { return false; }
    })
    .sort();
  const ids = [];
  for (const file of licenseFiles) {
    let content;
    try { content = normalize(readFileSync(file, 'utf8')); } catch { continue; }
    if (!content) continue;
    content = content
      .split('\n')
      .map((line) => (line.startsWith('#') ? `####${line}` : line))
      .join('\n');
    const hash = createHash('sha256').update(content).digest('hex');
    let text = texts.get(hash);
    if (!text) {
      text = { id: '', content, files: new Set(), packages: [] };
      texts.set(hash, text);
    }
    text.files.add(path.basename(file));
    text.packages.push(`${pkg.name}@${pkg.version}`);
    ids.push(hash);
  }
  packagesByText.set(`${pkg.name}@${pkg.version}`, ids);
}

const orderedTexts = [...texts.entries()]
  .sort((a, b) => {
    const firstNameA = a[1].packages[0] || '';
    const firstNameB = b[1].packages[0] || '';
    return firstNameA.localeCompare(firstNameB) || a[1].content.localeCompare(b[1].content);
  });
orderedTexts.forEach(([hash, text], index) => {
  text.id = `L${String(index + 1).padStart(4, '0')}`;
});
const idByHash = new Map(orderedTexts.map(([hash, text]) => [hash, text.id]));

const lines = [
  '# Rust third-party notices',
  '',
  'This file covers the Rust dependency graph used by the Tauri desktop application.',
  'It is generated from `src-tauri/Cargo.lock` / `cargo metadata` by:',
  '',
  '```bash',
  'pnpm notices:rust',
  '```',
  '',
  'The inventory includes resolved build, platform-specific, and transitive crates;',
  'not every crate is linked into every platform build. License texts are deduplicated',
  'by content, so the package table points to the text IDs below. Crates without a',
  'standalone license file in their package source are marked with their declared',
  'license and should be checked against the crate metadata.',
  '',
  `Packages: ${packages.length} · unique license texts: ${orderedTexts.length}`,
  '',
  '## Package inventory',
  '',
  '| Package | Version | Declared license | License texts |',
  '| --- | --- | --- | --- |',
];

for (const pkg of packages) {
  const ids = [...new Set((packagesByText.get(`${pkg.name}@${pkg.version}`) || []).map((hash) => idByHash.get(hash)))];
  const refs = ids.length ? ids.map((id) => `[${id}](#${id.toLowerCase()})`).join(', ') : '—';
  const license = String(pkg.license || '见 crate 元数据').replaceAll('|', '\\|');
  lines.push(`| \`${pkg.name}\` | ${pkg.version} | ${license} | ${refs} |`);
}

lines.push('', '## License texts', '');
for (const [, text] of orderedTexts) {
  lines.push(`### ${text.id}`, '');
  lines.push(`Files: ${[...text.files].sort().join(', ')}`, '');
  lines.push(text.content, '');
}

const generated = `${lines.join('\n').trim()}\n`;
const existing = existsSync(output) ? readFileSync(output, 'utf8').replace(/\r\n/g, '\n') : '';
if (checkOnly) {
  if (generated !== existing) {
    console.error('[rust-notices] RUST_THIRD_PARTY_NOTICES.md 已过期，请运行 pnpm notices:rust');
    process.exit(1);
  }
  console.log(`[rust-notices] 已是最新: ${packages.length} packages, ${orderedTexts.length} license texts`);
} else if (generated !== existing) {
  writeFileSync(output, generated, 'utf8');
  console.log(`[rust-notices] 已生成 ${path.relative(root, output)}: ${packages.length} packages, ${orderedTexts.length} license texts`);
} else {
  console.log('[rust-notices] RUST_THIRD_PARTY_NOTICES.md 已是最新');
}
