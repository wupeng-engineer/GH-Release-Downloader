import type { Mirror } from './types';
import {
  DEFAULT_MIRRORS,
  mirrorHostFromPrefix,
  normalizeMirrorPrefix,
  parseMirrorsImport,
} from './mirror';
import { verifyMirrorSourceSignature } from './mirrorSignature';

export const DEFAULT_MIRROR_SOURCE_URL = 'https://wupeng-engineer.github.io/GH-Release-Downloader/mirrors.json';
export const MIRROR_SOURCE_RAW_URL = 'https://raw.githubusercontent.com/wupeng-engineer/GH-Release-Downloader/master/website/mirrors.json';
const MIRROR_SOURCE_CDN_URL = 'https://cdn.jsdelivr.net/gh/wupeng-engineer/GH-Release-Downloader@master/website/mirrors.json';
export const MIRROR_SOURCE_TTL_MS = 24 * 60 * 60 * 1000;
const MIRROR_SOURCE_TIMEOUT_MS = 8000;
const MAX_MIRROR_SOURCE_BYTES = 200 * 1024;
const MAX_MIRROR_SIGNATURE_BYTES = 8 * 1024;
const MAX_REMOTE_MIRRORS = 20;

export interface MirrorSourceResult {
  url: string;
  text: string;
  mirrors: Mirror[];
}

/** Build the ordered fallback list: official URL, raw/CDN, then GitHub mirrors. */
export function mirrorSourceCandidates(sourceUrl: string, mirrors: Mirror[] = []): string[] {
  const source = sourceUrl.trim() || DEFAULT_MIRROR_SOURCE_URL;
  const urls: string[] = [source];
  const official = source === DEFAULT_MIRROR_SOURCE_URL
    || source === MIRROR_SOURCE_RAW_URL
    || source === MIRROR_SOURCE_CDN_URL;
  if (official) urls.push(MIRROR_SOURCE_RAW_URL, MIRROR_SOURCE_CDN_URL);

  const githubSource = official || /^https:\/\/(?:raw\.githubusercontent\.com|github\.com|[^/]+\.github\.io)\//i.test(source);
  if (githubSource) {
    const target = source === DEFAULT_MIRROR_SOURCE_URL ? MIRROR_SOURCE_RAW_URL : source;
    const combined = [...mirrors, ...DEFAULT_MIRRORS];
    const seenPrefixes = new Set<string>();
    for (const mirror of combined) {
      if (mirror.id === 'direct' || !mirror.prefix) continue;
      const prefix = normalizeMirrorPrefix(mirror.prefix);
      if (!prefix || seenPrefixes.has(prefix)) continue;
      seenPrefixes.add(prefix);
      urls.push(`${prefix}${target}`);
    }
  }
  return Array.from(new Set(urls));
}

export function parseMirrorSource(text: string): Mirror[] {
  const { mirrors } = parseMirrorsImport(text, []);
  const proxies = mirrors.filter((mirror) => mirror.id !== 'direct');
  if (proxies.length === 0) throw new Error('线路源没有可用的代理线路');
  if (proxies.length > MAX_REMOTE_MIRRORS) {
    throw new Error(`线路源最多支持 ${MAX_REMOTE_MIRRORS} 条代理线路`);
  }
  for (const mirror of proxies) {
    if (!mirror.prefix.startsWith('https://')) throw new Error('线路源只能包含 HTTPS 线路');
    if (/^https:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(mirror.prefix)) {
      throw new Error('线路源不能包含本机地址');
    }
    if (mirror.name.length > 80) throw new Error('线路名称过长');
    if (mirror.note.length > 160) throw new Error('线路备注过长');
  }
  return proxies;
}

async function fetchSourceBytes(url: string, timeoutMs: number, maxBytes: number): Promise<Uint8Array> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json, text/plain, */*' },
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new Error('线路源文件过大');
    return bytes;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw new Error('请求超时');
    throw err instanceof Error ? err : new Error('请求失败');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch and validate a remote mirror list. All candidates are tried in
 * parallel and the first valid, signed list wins, so a blocked GitHub endpoint
 * does not prevent the mirror-based fallback from working. The signature is
 * verified locally; a mirror cannot substitute its own list.
 */
export async function fetchMirrorSource(
  sourceUrl: string,
  mirrors: Mirror[] = [],
  timeoutMs = MIRROR_SOURCE_TIMEOUT_MS,
): Promise<MirrorSourceResult> {
  const candidates = mirrorSourceCandidates(sourceUrl, mirrors);
  return new Promise((resolve, reject) => {
    let remaining = candidates.length;
    let settled = false;
    let lastError: unknown;
    if (remaining === 0) {
      reject(new Error('没有可用的线路源地址'));
      return;
    }
    for (const url of candidates) {
      void (async () => {
        const [bytes, signatureBytes] = await Promise.all([
          fetchSourceBytes(url, timeoutMs, MAX_MIRROR_SOURCE_BYTES),
          fetchSourceBytes(`${url}.sig`, timeoutMs, MAX_MIRROR_SIGNATURE_BYTES),
        ]);
        const signature = new TextDecoder().decode(signatureBytes).trim();
        if (!(await verifyMirrorSourceSignature(bytes, signature))) {
          throw new Error('线路源签名校验失败');
        }
        const text = new TextDecoder().decode(bytes);
        const parsed = parseMirrorSource(text);
        if (settled) return;
        settled = true;
        resolve({ url, text, mirrors: parsed });
      })().catch((err) => {
        lastError = err;
        remaining -= 1;
        if (remaining === 0 && !settled) reject(lastError);
      });
    }
  });
}

/**
 * Merge a subscribed mirror list without deleting user-created entries.
 * Remote entries replace built-in entries; custom entries and direct fallback
 * remain. Matching prefixes keep local test/latency history.
 */
export function mergeRemoteMirrors(
  current: Mirror[],
  remote: Mirror[],
): { mirrors: Mirror[]; count: number } {
  const byPrefix = new Map(current.map((mirror) => [normalizeMirrorPrefix(mirror.prefix), mirror]));
  const usedPrefixes = new Set<string>();
  const managed: Mirror[] = [];

  for (const item of remote) {
    const prefix = normalizeMirrorPrefix(item.prefix);
    if (!prefix || usedPrefixes.has(prefix)) continue;
    const previous = byPrefix.get(prefix);
    // A user-created entry with the same prefix wins; do not duplicate it.
    if (previous && !previous.builtin) continue;
    usedPrefixes.add(prefix);
    managed.push({
      ...item,
      id: previous?.id ?? item.id,
      prefix,
      host: mirrorHostFromPrefix(prefix) || item.host,
      builtin: true,
      latencyMs: previous?.lastTestedAt ? previous.latencyMs : item.latencyMs,
      p50Ms: previous?.lastTestedAt ? previous.p50Ms : item.p50Ms,
      lastTestedAt: previous?.lastTestedAt,
      lastTestOk: previous?.lastTestOk,
      lastTestError: previous?.lastTestError,
      preferred: previous?.preferred ?? item.preferred,
    });
  }

  const custom = current.filter((mirror) => mirror.id !== 'direct' && !mirror.builtin);
  const direct = current.find((mirror) => mirror.id === 'direct')
    ?? DEFAULT_MIRRORS.find((mirror) => mirror.id === 'direct');
  return {
    mirrors: [...managed, ...custom, ...(direct ? [{ ...direct }] : [])],
    count: managed.length,
  };
}
