import type { Host, Scope } from './types';

export type ParsedQuery =
  | { kind: 'repo'; host: Host; owner: string; name: string }
  | { kind: 'search'; host: Host; query: string; scope: Scope };

export type SearchPlan =
  | { kind: 'open-repo'; host: Host; owner: string; name: string }
  | { kind: 'search'; query: string; scope: Scope };

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]{0,99})$/;
const NAME_RE = /^[A-Za-z0-9_.-]{1,100}$/;

export function normalizeHost(host: Host): Host {
  return host === 'gitee' ? 'gitee' : 'github';
}

export function splitRepoPath(path: string): { owner: string; name: string } | null {
  const parts = path
    .replace(/^\/+/, '')
    .replace(/\.git(?=$|[?#/])/i, '')
    .split(/[/?#]/)
    .filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0];
  const name = parts[1].replace(/\.git$/i, '');
  if (!OWNER_RE.test(owner) || !NAME_RE.test(name)) return null;
  return { owner, name };
}

function hostFromNetloc(netloc: string): Host | null {
  const lower = netloc.toLowerCase();
  if (/(^|\.)github\.com$/.test(lower)) return 'github';
  if (/(^|\.)gitee\.com$/.test(lower)) return 'gitee';
  return null;
}

/**
 * Parse user input in the lookup box:
 * - full GitHub/Gitee URLs (with/without scheme, extra paths like /releases)
 * - owner/repo shorthand
 * - anything else = keyword search on the active host
 */
export function parseRepoInput(rawInput: string, activeHost: Host, scope: Scope = 'all'): ParsedQuery {
  const input = rawInput.trim();
  const host = normalizeHost(activeHost);

  if (!input) return { kind: 'search', host, query: '', scope };

  // Full URL or bare hostname + path
  const withScheme = /^https?:\/\//i.test(input) ? input : `https://${input}`;
  try {
    const url = new URL(withScheme);
    const urlHost = hostFromNetloc(url.hostname);
    if (urlHost) {
      const parsed = splitRepoPath(url.pathname);
      if (parsed) return { kind: 'repo', host: urlHost, owner: parsed.owner, name: parsed.name };
    }
  } catch {
    // fall through to shorthand / search
  }

  // owner/repo shorthand (no spaces, exactly two segments)
  if (!/\s/.test(input) && input.includes('/')) {
    const parsed = splitRepoPath(input);
    if (parsed && parsed.owner && parsed.name) {
      return { kind: 'repo', host, owner: parsed.owner, name: parsed.name };
    }
  }

  return { kind: 'search', host, query: input, scope };
}

export function scopeLabel(scope: Scope): string {
  switch (scope) {
    case 'repo':
      return '仓库名';
    case 'user':
      return '用户';
    case 'content':
      return '内容';
    default:
      return '全部';
  }
}

/**
 * Decide what a search submission should do.
 * - 只有「全部」维度且明确提交时，URL / owner/repo 才直达详情。
 * - 切换维度（forceKeyword）或选择其他维度时，按维度提取关键词：
 *   用户维度取 owner，仓库名/内容维度取仓库名（普通关键词原样保留）。
 */
export function planSearch(
  rawInput: string,
  activeHost: Host,
  scope: Scope = 'all',
  forceKeyword = false,
): SearchPlan {
  const parsed = parseRepoInput(rawInput, activeHost, scope);
  if (parsed.kind === 'search') return { kind: 'search', query: parsed.query, scope };
  if (scope === 'all' && !forceKeyword) {
    return { kind: 'open-repo', host: parsed.host, owner: parsed.owner, name: parsed.name };
  }
  return { kind: 'search', query: scope === 'user' ? parsed.owner : parsed.name, scope };
}

/** Build GitHub repository search query for each scope. */
export function buildGithubQuery(query: string, scope: Scope): string {
  const q = query.trim();
  if (!q) return '';
  switch (scope) {
    case 'repo':
      return `${q} in:name`;
    case 'user':
      return `user:${q}`;
    case 'content':
      return `${q} in:readme`;
    default:
      return q;
  }
}

export function buildGiteeQuery(query: string, scope: Scope): string {
  // Gitee's repository search accepts a plain keyword (plus separate owner /
  // language filters); GitHub-style `in:name` qualifiers make it return empty.
  void scope;
  return query.trim();
}

export function repoKey(host: Host, owner: string, name: string): string {
  return `${host}:${owner}/${name}`.toLowerCase();
}

export function isRepoInput(raw: string, host: Host): boolean {
  return parseRepoInput(raw, host).kind === 'repo';
}
