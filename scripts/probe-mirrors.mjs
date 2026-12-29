#!/usr/bin/env node
// 探测内置镜像的当前可用性，输出紧凑表格；定义来自 src/lib/mirror.ts。
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flags = new Set(args.filter((arg) => arg.startsWith('-')));
const values = [];
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--samples') values.push(['samples', Number(args[++index])]);
  else if (arg === '--timeout') values.push(['timeout', Number(args[++index])]);
  else if (arg.startsWith('--samples=')) values.push(['samples', Number(arg.split('=')[1])]);
  else if (arg.startsWith('--timeout=')) values.push(['timeout', Number(arg.split('=')[1])]);
  else if (arg === '--help' || arg === '-h') values.push(['help', true]);
  else if (!arg.startsWith('-')) values.push(['unknown', arg]);
}
const options = Object.fromEntries(values);
if (options.help) {
  console.log(`用法: pnpm mirrors:probe [--samples=3] [--timeout=5000] [--json]`);
  process.exit(0);
}
if (options.unknown) {
  console.error(`[mirrors] 未知参数: ${options.unknown}`);
  process.exit(2);
}
const samples = options.samples ?? 3;
const timeoutMs = options.timeout ?? 5000;
if (!Number.isInteger(samples) || samples < 1 || samples > 10) {
  console.error('[mirrors] --samples 必须是 1-10 的整数');
  process.exit(2);
}
if (!Number.isFinite(timeoutMs) || timeoutMs < 1000 || timeoutMs > 30000) {
  console.error('[mirrors] --timeout 必须是 1000-30000 毫秒');
  process.exit(2);
}

const source = readFileSync(path.join(root, 'src/lib/mirror.ts'), 'utf8');
const probeMatch = /export const MIRROR_PROBE_URL = '([^']+)'/.exec(source);
if (!probeMatch) {
  console.error('[mirrors] 无法在 src/lib/mirror.ts 中找到 MIRROR_PROBE_URL');
  process.exit(1);
}
const probeUrl = probeMatch[1];
const blockMatch = /export const DEFAULT_MIRRORS: Mirror\[\] = \[([\s\S]*?)\n\];/.exec(source);
if (!blockMatch) {
  console.error('[mirrors] 无法在 src/lib/mirror.ts 中找到 DEFAULT_MIRRORS');
  process.exit(1);
}
const mirrors = [];
const entryPattern = /\{\s*\n\s*id:\s*'([^']+)',\n\s*name:\s*'([^']+)',[\s\S]*?\n\s*prefix:\s*'([^']*)',/g;
for (const match of blockMatch[1].matchAll(entryPattern)) {
  mirrors.push({ id: match[1], name: match[2], prefix: match[3] });
}
if (!mirrors.length) {
  console.error('[mirrors] DEFAULT_MIRRORS 解析结果为空');
  process.exit(1);
}

async function probeOnce(url) {
  const startedAt = performance.now();
  try {
    const response = await fetch(url, {
      headers: { Range: 'bytes=0-1023', 'User-Agent': 'ghrd-mirror-probe' },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await response.arrayBuffer();
    const ok = (response.status === 200 || response.status === 206) && body.byteLength > 0;
    return {
      ok,
      status: response.status,
      ms: Math.round(performance.now() - startedAt),
      error: ok ? null : `HTTP ${response.status}`,
    };
  } catch (error) {
    const reason = error?.name === 'TimeoutError'
      ? 'timeout'
      : error?.cause?.code || error?.message || 'request failed';
    return { ok: false, status: 0, ms: Math.round(performance.now() - startedAt), error: String(reason) };
  }
}

async function probeMirror(mirror) {
  const url = mirror.prefix ? `${mirror.prefix}${probeUrl}` : probeUrl;
  const results = [];
  for (let index = 0; index < samples; index += 1) results.push(await probeOnce(url));
  const okTimes = results.filter((result) => result.ok).map((result) => result.ms).sort((a, b) => a - b);
  const medianMs = okTimes.length ? okTimes[Math.floor(okTimes.length / 2)] : null;
  const failure = results.find((result) => !result.ok);
  return {
    id: mirror.id,
    name: mirror.name,
    prefix: mirror.prefix || 'direct',
    ok: results.filter((result) => result.ok).length,
    samples,
    medianMs,
    error: failure?.error || null,
  };
}

const results = new Array(mirrors.length);
let cursor = 0;
const workers = Array.from({ length: Math.min(4, mirrors.length) }, async () => {
  for (;;) {
    const index = cursor;
    cursor += 1;
    if (index >= mirrors.length) return;
    results[index] = await probeMirror(mirrors[index]);
  }
});
await Promise.all(workers);

if (flags.has('--json')) {
  console.log(JSON.stringify(results));
} else {
  for (const result of results) {
    const status = result.ok === result.samples ? 'OK  ' : result.ok > 0 ? 'PART' : 'FAIL';
    const median = result.medianMs === null ? '-' : `${result.medianMs}ms`;
    console.log(`${status} ${result.id.padEnd(20)} ${result.ok}/${result.samples} ${median.padStart(6)} ${result.error || ''}`.trimEnd());
  }
  const reachable = results.filter((result) => result.ok > 0).length;
  console.log(`mirrors: ${reachable}/${results.length} 至少一次成功（探测地址: ${probeUrl}）`);
}
