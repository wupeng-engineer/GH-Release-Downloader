import type { Mirror, MirrorId } from './types';

export const DEFAULT_MIRRORS: Mirror[] = [
  {
    id: 'gh-proxy',
    name: 'GH-Proxy',
    host: 'gh-proxy.com',
    note: 'release URL 代理',
    prefix: 'https://gh-proxy.com/',
    latencyMs: 128,
    p50Ms: 164,
    preferred: true,
    builtin: true,
  },
  {
    id: 'ghfast',
    name: 'GHFast',
    host: 'ghfast.top',
    note: '备用加速线路',
    prefix: 'https://ghfast.top/',
    latencyMs: 150,
    p50Ms: 178,
    builtin: true,
  },
  {
    id: 'ghfast-cc',
    name: 'GHFast (cc)',
    host: 'ghfast.cc',
    note: '指定备用线路',
    prefix: 'https://ghfast.cc/',
    latencyMs: 160,
    p50Ms: 190,
    builtin: true,
  },
  {
    id: 'gh-proxy-org',
    name: 'GH-Proxy.org',
    host: 'gh-proxy.org',
    note: '备用加速线路',
    prefix: 'https://gh-proxy.org/',
    latencyMs: 170,
    p50Ms: 205,
    builtin: true,
  },
  {
    id: 'ghproxy-cn',
    name: 'ghproxy.cn',
    host: 'ghproxy.cn',
    note: '备用加速线路',
    prefix: 'https://ghproxy.cn/',
    latencyMs: 190,
    p50Ms: 226,
    builtin: true,
  },
  {
    id: 'ghproxy-net',
    name: 'ghproxy.net',
    host: 'ghproxy.net',
    note: 'release URL 代理',
    prefix: 'https://ghproxy.net/',
    latencyMs: 210,
    p50Ms: 240,
    builtin: true,
  },
  {
    id: 'llkk',
    name: 'LLKK',
    host: 'gh.llkk.cc',
    note: '备用加速线路',
    prefix: 'https://gh.llkk.cc/',
    latencyMs: 225,
    p50Ms: 262,
    builtin: true,
  },
  {
    id: 'gitmirror',
    name: 'GitMirror',
    host: 'mirror.ghproxy.com',
    note: 'release URL 代理',
    prefix: 'https://mirror.ghproxy.com/',
    latencyMs: 356,
    p50Ms: 420,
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

export function cloneMirrors(mirrors: Mirror[] = DEFAULT_MIRRORS): Mirror[] {
  return mirrors.map((m) => ({ ...m }));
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
  const sorted = [...mirrors].sort((a, b) => a.latencyMs - b.latencyMs);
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
