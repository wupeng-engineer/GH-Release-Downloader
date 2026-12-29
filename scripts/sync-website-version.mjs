import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const websiteDir = path.join(root, 'website');
const checkOnly = process.argv.includes('--check');

let pkg;
try {
  pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
} catch (error) {
  console.error(`[website] 无法读取 package.json: ${error.message}`);
  process.exit(1);
}

const version = String(pkg.version ?? '').trim();
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`[website] package.json version 必须是 MAJOR.MINOR.PATCH，当前为 "${version}"`);
  process.exit(1);
}

if (!existsSync(websiteDir)) {
  console.error('[website] 缺少 website 目录');
  process.exit(1);
}

const collectHtml = (dir) => {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectHtml(full));
    else if (entry.isFile() && entry.name.endsWith('.html')) files.push(full);
  }
  return files;
};

const files = collectHtml(websiteDir).sort();
const changed = [];
const semverPattern = /(?<![\d.])\d+\.\d+\.\d+(?![\d.])/g;

for (const file of files) {
  const before = readFileSync(file, 'utf8');
  const after = before.replace(semverPattern, version);
  if (after === before) continue;
  changed.push(path.relative(root, file).replaceAll('\\', '/'));
  if (!checkOnly) writeFileSync(file, after, 'utf8');
}

if (checkOnly) {
  if (changed.length) {
    console.error(`[website] 以下页面版本号不是 v${version}，请运行 pnpm website:sync：`);
    for (const file of changed) console.error(`  - ${file}`);
    process.exit(1);
  }
  console.log(`[website] 版本一致: v${version}`);
} else if (changed.length) {
  console.log(`[website] 已同步页面版本号到 v${version}：${changed.join(', ')}`);
} else {
  console.log(`[website] 页面版本号已是最新: v${version}`);
}

if (!checkOnly && changed.length) {
  const sitemapPath = path.join(websiteDir, 'sitemap.xml');
  if (existsSync(sitemapPath)) {
    const before = readFileSync(sitemapPath, 'utf8');
    const today = new Date().toISOString().slice(0, 10);
    const after = before.replace(
      /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g,
      `<lastmod>${today}</lastmod>`,
    );
    if (after !== before) {
      writeFileSync(sitemapPath, after, 'utf8');
      console.log(`[website] 已更新 sitemap lastmod 为 ${today}`);
    }
  }
}
