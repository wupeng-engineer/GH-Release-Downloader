import type { Mirror, MirrorId } from './types';

export const DEFAULT_MIRRORS: Mirror[] = [
  {
    id: 'gh-proxy-org',
    name: 'GH-Proxy.org',
    host: 'gh-proxy.org',
    note: '首选加速线路',
    prefix: 'https://gh-proxy.org/',
    latencyMs: 480,
    p50Ms: 560,
    preferred: true,
    builtin: true,
  },
  {
    id: 'gh-monlor',
    name: 'GH-Monlor',
    host: 'gh.monlor.com',
    note: '社区加速线路',
    prefix: 'https://gh.monlor.com/',
    latencyMs: 620,
    p50Ms: 700,
    builtin: true,
  },
  {
    id: 'cors-isteed',
    name: 'ISTEED',
    host: 'cors.isteed.cc',
    note: 'CORS 加速线路',
    prefix: 'https://cors.isteed.cc/',
    latencyMs: 640,
    p50Ms: 720,
    builtin: true,
  },
  {
    id: 'gh-ddlc',
    name: 'DDLC',
    host: 'gh.ddlc.top',
    note: '社区加速线路',
    prefix: 'https://gh.ddlc.top/',
    latencyMs: 700,
    p50Ms: 800,
    builtin: true,
  },
  {
    id: 'gh-proxy-gdpicp',
    name: 'GH-Proxy GDPICP',
    host: 'gh-proxy.gdpicp.top',
    note: '社区加速线路（MirrorHub 巡检）',
    prefix: 'https://gh-proxy.gdpicp.top/',
    latencyMs: 720,
    p50Ms: 820,
    builtin: true,
  },
  {
    id: 'github-ihnic',
    name: 'ihnic',
    host: 'github.ihnic.com',
    note: '社区加速线路（MirrorHub 巡检）',
    prefix: 'https://github.ihnic.com/',
    latencyMs: 760,
    p50Ms: 860,
    builtin: true,
  },
  {
    id: 'ghproxy-monkeyray',
    name: 'MonkeyRay',
    host: 'ghproxy.monkeyray.net',
    note: '社区加速线路',
    prefix: 'https://ghproxy.monkeyray.net/',
    latencyMs: 900,
    p50Ms: 1050,
    builtin: true,
  },
  {
    id: 'gh-proxy',
    name: 'GH-Proxy',
    host: 'gh-proxy.com',
    note: '经典线路',
    prefix: 'https://gh-proxy.com/',
    latencyMs: 1200,
    p50Ms: 1500,
    builtin: true,
  },
  {
    id: 'direct',
    name: 'GitHub 直连',
    host: 'github.com',
    note: '直连回退',
    prefix: '',
    latencyMs: 480,
    p50Ms: 540,
    builtin: true,
  },
];

export const MIRROR_IDS: MirrorId[] = DEFAULT_MIRRORS.map((m) => m.id);

/** Bump when the built-in pool changes so saved pools can be refreshed once. */
export const MIRROR_DEFAULTS_REVISION = 2;
export const MIRROR_REVISION_STORAGE_KEY = 'ghrd.mirrors.revision';

/** Built-in prefixes that were removed after the domains stopped resolving. */
const RETIRED_MIRROR_PREFIXES = new Set([
  'https://ghfast.top/',
  'https://ghfast.cc/',
  'https://ghproxy.cn/',
  'https://gh.llkk.cc/',
  'https://mirror.ghproxy.com/',
]);

/**
 * A small, public GitHub Release asset used for live mirror probes.
 * It is only 1.8 KB, so probes are cheap even when a proxy ignores Range.
 */
export const MIRROR_PROBE_URL = 'https://github.com/cli/cli/releases/download/v2.63.2/gh_2.63.2_checksums.txt';
const MIRROR_PROBE_FILE_MARKER = 'gh_2.63.2_linux_386.deb';
const GITHUB_PROBE_API_URL = 'https://api.github.com/repos/cli/cli/releases/tags/v2.63.2';
export const MIRROR_PROBE_TIMEOUT_MS = 5000;
export const MIRROR_PROBE_SAMPLES = 3;

export interface MirrorProbeOptions {
  fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  probeUrl?: string;
  timeoutMs?: number;
  samples?: number;
  signal?: AbortSignal;
  githubToken?: string;
}

export interface MirrorProbeResult {
  ok: boolean;
  latencyMs: number | null;
  p50Ms: number | null;
  error?: string;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function probeErrorMessage(err: unknown): string {
  if (!(err instanceof Error)) return '请求失败';
  if (err.name === 'AbortError') return '超时';
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(err.message)) return '网络不可达';
  return err.message || '请求失败';
}

/** Run one real probe through a mirror and return its latency stats. */
export async function probeMirror(mirror: Mirror, options: MirrorProbeOptions = {}): Promise<MirrorProbeResult> {
  const fetchImpl = options.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const probeUrl = options.probeUrl ?? MIRROR_PROBE_URL;
  const isDirect = mirror.id === 'direct' || !mirror.prefix;
  const target = isDirect ? GITHUB_PROBE_API_URL : rewriteUrl(probeUrl, mirror.id, [mirror]);
  const timeoutMs = options.timeoutMs ?? MIRROR_PROBE_TIMEOUT_MS;
  const sampleCount = Math.max(1, Math.round(options.samples ?? MIRROR_PROBE_SAMPLES));
  const timings: number[] = [];
  let lastError = '请求失败';

  for (let sample = 0; sample < sampleCount; sample += 1) {
    if (options.signal?.aborted) {
      lastError = '已取消';
      break;
    }
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const started = nowMs();
    try {
      const headers: Record<string, string> = isDirect
        ? { Accept: 'application/vnd.github+json' }
        : { Range: 'bytes=0-2047' };
      if (isDirect && options.githubToken) headers.Authorization = `Bearer ${options.githubToken}`;
      const res = await fetchImpl(target, {
        method: 'GET',
        headers,
        cache: 'no-store',
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.arrayBuffer();
      if (body.byteLength === 0) throw new Error('返回内容为空');
      const preview = new TextDecoder().decode(body);
      if (isDirect) {
        let tag = '';
        try {
          tag = String((JSON.parse(preview) as { tag_name?: unknown }).tag_name ?? '');
        } catch {
          tag = '';
        }
        if (tag !== 'v2.63.2') throw new Error('返回内容异常');
      } else if (!preview.includes(MIRROR_PROBE_FILE_MARKER)) {
        throw new Error('返回内容异常');
      }
      timings.push(Math.max(1, Math.round(nowMs() - started)));
    } catch (err) {
      lastError = probeErrorMessage(err);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
    }
  }

  if (timings.length === 0) return { ok: false, latencyMs: null, p50Ms: null, error: lastError };
  const sorted = [...timings].sort((a, b) => a - b);
  const p50 = sorted[Math.floor((sorted.length - 1) / 2)];
  const mean = Math.round(timings.reduce((sum, value) => sum + value, 0) / timings.length);
  return { ok: true, latencyMs: mean, p50Ms: p50 };
}

export function latestMirrorTestAt(mirrors: Mirror[]): number | null {
  let latest: number | null = null;
  for (const mirror of mirrors) {
    if (typeof mirror.lastTestedAt !== 'number' || !Number.isFinite(mirror.lastTestedAt)) continue;
    if (latest === null || mirror.lastTestedAt > latest) latest = mirror.lastTestedAt;
  }
  return latest;
}

export function cloneMirrors(mirrors: Mirror[] = DEFAULT_MIRRORS): Mirror[] {
  return mirrors.map((m) => ({ ...m }));
}

/**
 * Refresh a persisted pool from an older app version: replace old built-in
 * lines with the current verified defaults, keep user-added lines, and always
 * keep the GitHub direct fallback.
 */
export function refreshBuiltinMirrors(current: Mirror[]): Mirror[] {
  const defaults = cloneMirrors(DEFAULT_MIRRORS);
  const seenPrefixes = new Set(defaults.map((mirror) => mirror.prefix));
  const custom = current.filter((mirror) => {
    if (mirror.id === 'direct' || !mirror.prefix || mirror.builtin) return false;
    if (RETIRED_MIRROR_PREFIXES.has(mirror.prefix)) return false;
    if (seenPrefixes.has(mirror.prefix)) return false;
    seenPrefixes.add(mirror.prefix);
    return true;
  });
  const directIndex = defaults.findIndex((mirror) => mirror.id === 'direct');
  if (directIndex >= 0) defaults.splice(directIndex, 0, ...custom);
  else defaults.push(...custom);
  return normalizeMirrors(defaults);
}

export function mirrorById(id: string | undefined | null, mirrors: Mirror[] = DEFAULT_MIRRORS): Mirror {
  return mirrors.find((m) => m.id === id) ?? mirrors[0] ?? DEFAULT_MIRRORS[0];
}

export function isMirrorId(value: string): value is MirrorId {
  return typeof value === 'string' && value.length > 0;
}

function withProtocol(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/** Normalize a user-supplied mirror prefix to an HTTPS URL ending with `/` (HTTP only for loopback). */
export function normalizeMirrorPrefix(prefix: string): string {
  const raw = prefix.trim();
  if (!raw) return '';
  try {
    const u = new URL(withProtocol(raw));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (u.username || u.password) return '';
    const loopback = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]' || u.hostname === '::1';
    if (u.protocol === 'http:' && !loopback) return '';
    let path = u.pathname || '/';
    if (!path.endsWith('/')) path += '/';
    return `${u.origin}${path}`;
  } catch {
    return '';
  }
}

export function isValidMirrorPrefix(prefix: string): boolean {
  return normalizeMirrorPrefix(prefix) !== '';
}

export function mirrorHostFromPrefix(prefix: string): string {
  try {
    return new URL(withProtocol(prefix)).hostname;
  } catch {
    return '';
  }
}

export interface MirrorDraft {
  name: string;
  prefix: string;
  note?: string;
  latencyMs?: number;
  p50Ms?: number;
}

export function buildMirrorFromDraft(draft: MirrorDraft, existing?: Mirror): Mirror {
  const direct = existing?.id === 'direct';
  const prefix = direct ? '' : normalizeMirrorPrefix(draft.prefix);
  const host = direct ? existing?.host || 'github.com' : mirrorHostFromPrefix(prefix) || prefix || '自定义线路';
  const latencyMs = Math.max(1, Math.round(draft.latencyMs ?? existing?.latencyMs ?? 260));
  const p50Ms = Math.max(1, Math.round(draft.p50Ms ?? existing?.p50Ms ?? latencyMs + 30));
  return {
    id: existing?.id ?? `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: draft.name.trim() || host,
    host,
    note: (draft.note ?? existing?.note ?? '自定义线路').trim() || '自定义线路',
    prefix,
    latencyMs,
    p50Ms,
    preferred: existing?.preferred,
    builtin: existing?.builtin,
  };
}

/** Sanitize persisted/imported mirror arrays; always keeps a direct fallback and valid ids. */
export function normalizeMirrors(raw: unknown): Mirror[] {
  if (!Array.isArray(raw)) return cloneMirrors(DEFAULT_MIRRORS);
  const seen = new Set<string>();
  const result: Mirror[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<Mirror>;
    const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
    if (!id || seen.has(id)) continue;
    const name = typeof candidate.name === 'string' && candidate.name.trim() ? candidate.name.trim() : id;
    const direct = id === 'direct';
    const prefix = direct ? '' : normalizeMirrorPrefix(typeof candidate.prefix === 'string' ? candidate.prefix : '');
    if (!direct && !prefix) continue;
    const host = direct
      ? (typeof candidate.host === 'string' && candidate.host.trim() ? candidate.host.trim() : 'github.com')
      : mirrorHostFromPrefix(prefix) || hostOf(prefix);
    const latencyMs = Math.max(1, Number(candidate.latencyMs) || 260);
    const p50Ms = Math.max(1, Number(candidate.p50Ms) || latencyMs + 30);
    seen.add(id);
    result.push({
      id,
      name,
      host,
      note: typeof candidate.note === 'string' && candidate.note.trim() ? candidate.note.trim() : '线路代理',
      prefix,
      latencyMs,
      p50Ms,
      lastTestedAt:
        typeof candidate.lastTestedAt === 'number' && Number.isFinite(candidate.lastTestedAt)
          ? candidate.lastTestedAt
          : undefined,
      lastTestOk: typeof candidate.lastTestOk === 'boolean' ? candidate.lastTestOk : undefined,
      lastTestError:
        typeof candidate.lastTestError === 'string' && candidate.lastTestError.trim()
          ? candidate.lastTestError.trim().slice(0, 120)
          : undefined,
      preferred: Boolean(candidate.preferred),
      builtin: Boolean(candidate.builtin),
    });
  }
  if (result.length === 0) return cloneMirrors(DEFAULT_MIRRORS);
  if (!result.some((m) => m.id === 'direct')) {
    const direct = DEFAULT_MIRRORS.find((m) => m.id === 'direct');
    if (direct) result.push({ ...direct });
  }
  return result;
}

/** Human-editable mirror export format. GitHub direct is always kept automatically on import. */
export function exportMirrorsJson(mirrors: Mirror[]): string {
  return JSON.stringify(
    {
      format: 'ghrd-mirrors',
      version: 1,
      exportedAt: new Date().toISOString(),
      help: 'mirrors 为代理线路列表：name 是显示名称，prefix 是镜像前缀（http/https，通常以 / 结尾），note 是备注（可选）。GitHub 直连会自动保留，无需填写。修改数组后可导入。',
      mirrors: mirrors
        .filter((m) => m.id !== 'direct')
        .map((m) => ({ name: m.name, prefix: m.prefix, note: m.note })),
    },
    null,
    2,
  );
}

/** Parse a mirror JSON file exported by this app (or a compatible array) and replace the proxy list. */
export function parseMirrorsImport(text: string, existing: Mirror[] = []): { mirrors: Mirror[]; count: number } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('JSON 格式错误，请检查文件内容');
  }
  const record = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { mirrors?: unknown; format?: unknown }) : null;
  if (record && record.format !== undefined && record.format !== 'ghrd-mirrors' && !Array.isArray(record.mirrors)) {
    throw new Error('不是本应用导出的镜像列表（format 应为 ghrd-mirrors）');
  }
  const list = Array.isArray(raw) ? raw : record && Array.isArray(record.mirrors) ? record.mirrors : null;
  if (!list) {
    throw new Error('未找到 mirrors 列表，请导入从本应用导出的 JSON 文件');
  }
  if (list.length === 0) {
    throw new Error('mirrors 列表为空，至少需要一条代理线路');
  }
  const seenPrefixes = new Set<string>();
  const existingByPrefix = new Map(existing.map((m) => [normalizeMirrorPrefix(m.prefix), m]));
  const proxies: Mirror[] = [];
  list.forEach((item, index) => {
    const label = `第 ${index + 1} 项线路`;
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`${label} 不是对象`);
    }
    const obj = item as Partial<Mirror>;
    const rawPrefix = typeof obj.prefix === 'string' ? obj.prefix.trim() : '';
    const prefix = normalizeMirrorPrefix(rawPrefix);
    if (!rawPrefix || !isValidMirrorPrefix(prefix)) {
      throw new Error(`${label} 的 prefix 无效：需要 https:// 地址（本机调试可用 http://127.0.0.1 或 http://localhost）`);
    }
    if (seenPrefixes.has(prefix)) {
      throw new Error(`${label} 的镜像前缀重复：${prefix}`);
    }
    seenPrefixes.add(prefix);
    const matched = existingByPrefix.get(prefix);
    const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : mirrorHostFromPrefix(prefix);
    const note = typeof obj.note === 'string' && obj.note.trim() ? obj.note.trim() : matched?.note ?? '自定义线路';
    proxies.push(buildMirrorFromDraft({ name, prefix, note }, matched));
  });
  const direct = existing.find((m) => m.id === 'direct') ?? DEFAULT_MIRRORS.find((m) => m.id === 'direct');
  const mirrors = normalizeMirrors(direct ? [...proxies, { ...direct }] : proxies);
  return { mirrors, count: proxies.length };
}

function hostOf(prefix: string): string {
  try {
    return new URL(prefix).hostname || prefix;
  } catch {
    return prefix;
  }
}

/** Rewrite an upstream asset URL through the chosen mirror (direct returns original). */
export function rewriteUrl(url: string, mirrorId: MirrorId, mirrors: Mirror[] = DEFAULT_MIRRORS): string {
  const mirror = mirrors.find((m) => m.id === mirrorId);
  if (!mirror || mirror.id === 'direct' || !mirror.prefix) return url;
  // Avoid double proxying if the URL is already rewritten.
  if (mirror.prefix && url.startsWith(mirror.prefix)) return url;
  const base = mirror.prefix.endsWith('/') ? mirror.prefix : `${mirror.prefix}/`;
  return `${base}${withProtocol(url)}`;
}

/**
 * Fixed route first, then remaining candidates by latency; at most `maxAttempts` routes.
 * The direct fallback is retained as the last slot whenever available.
 */
export function buildRouteOrder(fixed: MirrorId | 'auto', mirrors: Mirror[] = DEFAULT_MIRRORS, maxAttempts = 4): Mirror[] {
  const sorted = [...mirrors].sort((a, b) => {
    const aFailed = a.lastTestOk === false ? 1 : 0;
    const bFailed = b.lastTestOk === false ? 1 : 0;
    if (aFailed !== bFailed) return aFailed - bFailed;
    return a.latencyMs - b.latencyMs;
  });
  const direct = sorted.find((m) => m.id === 'direct');
  const proxies = sorted.filter((m) => m.id !== 'direct');
  const limit = Math.max(1, maxAttempts);
  if (fixed === 'auto') {
    const proxySlots = Math.max(1, limit - (direct ? 1 : 0));
    const picked = proxies.slice(0, proxySlots);
    return (direct ? [...picked, direct] : picked).slice(0, limit);
  }
  const pinned = sorted.find((m) => m.id === fixed);
  if (!pinned) {
    const proxySlots = Math.max(1, limit - (direct ? 1 : 0));
    const picked = proxies.slice(0, proxySlots);
    return (direct ? [...picked, direct] : picked).slice(0, limit);
  }
  if (pinned.id === 'direct') {
    return [pinned, ...proxies].slice(0, limit);
  }
  const rest = proxies.filter((m) => m.id !== pinned.id);
  const restSlots = Math.max(0, limit - 1 - (direct ? 1 : 0));
  const picked = rest.slice(0, restSlots);
  return (direct ? [pinned, ...picked, direct] : [pinned, ...picked]).slice(0, limit);
}

export function nextMirror(current: MirrorId, fixed: MirrorId | 'auto', mirrors: Mirror[] = DEFAULT_MIRRORS, maxAttempts = 4): MirrorId | null {
  const order = buildRouteOrder(fixed, mirrors, maxAttempts);
  const index = order.findIndex((m) => m.id === current);
  if (index < 0 || index === order.length - 1) return null;
  return order[index + 1].id;
}

export type LatencyTone = 'good' | 'mid' | 'bad';

export function latencyTone(ms: number): LatencyTone {
  if (ms <= 250) return 'good';
  if (ms <= 400) return 'mid';
  return 'bad';
}

export function latencyBars(ms: number): number {
  const tone = latencyTone(ms);
  return tone === 'good' ? 4 : tone === 'mid' ? 3 : 2;
}

export function latencyNote(mirror: Mirror): string {
  if (mirror.lastTestOk === false) return mirror.lastTestError || '不可用';
  if (mirror.id === 'direct') return '直连回退';
  if (mirror.id === 'gitmirror') return '超时较多';
  return mirror.note || '';
}

/** Validate mirror source URL: allow https/http URLs only. */
export function validateMirrorSource(source: string): boolean {
  if (!source) return true;
  try {
    const u = new URL(source);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSafeUpstreamUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}
