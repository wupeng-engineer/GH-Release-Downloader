import type { Asset, OwnerRepoPage, ReadmeDoc, Release, Repo, RepoFileData, RepoTree, RepoTreeEntry, RateInfo } from '../lib/types';
import { ApiError, buildUrl, requestBinary, requestEmpty, requestJson } from './http';
import { compactNumber } from '../lib/format';
import { assetPlatformLabel, iconForRepo, inferAssetKind, inferPlatform, initials, normalizeAvatarUrl } from '../lib/platform';
import { base64ToBytes, bytesToBase64, isBinaryContent, resolveMime } from '../lib/filePreview';

const BASE = 'https://gitee.com/api/v5';
// Gitee's public search box uses this Indexea widget; the official REST
// search endpoint returns an empty list even with a valid token.
const SEARCH_INDEX_BASE = 'https://api.indexea.com';
const SEARCH_INDEX_WIDGET = 'wong1slagnlmzwvsu5ya';
const SEARCH_INDEX_QUERY_ID = 1048;

interface GiteeRepoRaw {
  id?: number;
  full_name?: string;
  name: string;
  owner?: { login?: string; name?: string; avatar_url?: string };
  description?: string | null;
  stargazers_count?: number;
  language?: string | null;
  license?: string | { name?: string; spdx_id?: string | null } | null;
  default_branch?: string;
  updated_at?: string;
  pushed_at?: string;
  created_at?: string;
  html_url?: string;
  homepage?: string | null;
  topics?: string[];
  archived?: boolean;
}

interface GiteeAssetRaw {
  id: number | string;
  name: string;
  size: number;
  browser_download_url: string;
}

interface GiteeReleaseRaw {
  id: number;
  tag_name: string;
  name?: string | null;
  body?: string | null;
  created_at?: string;
  released_at?: string;
  prerelease?: boolean;
  html_url?: string;
  assets?: GiteeAssetRaw[];
}

interface GiteeUser {
  login: string;
  name?: string;
  avatar_url?: string;
}

function authHeaders(token?: string): Record<string, string> | undefined {
  const value = token?.trim();
  return value ? { Authorization: `token ${value}` } : undefined;
}

function shouldRetryWithQueryToken(error: unknown): boolean {
  return error instanceof ApiError && (error.kind === 'auth' || error.kind === 'not-found');
}

function headerNumber(headers: Headers, name: string): number | null {
  const raw = headers.get(name);
  if (raw == null || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function isAllowedGiteeDownloadUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    return host === 'gitee.com' || host.endsWith('.gitee.com')
      || host === 'giteeusercontent.com' || host.endsWith('.giteeusercontent.com');
  } catch {
    return false;
  }
}

function licenseText(license: GiteeRepoRaw['license']): string {
  if (!license) return '未标注';
  if (typeof license === 'string') return license || '未标注';
  return license.spdx_id || license.name || '未标注';
}

export function mapGiteeRepo(r: GiteeRepoRaw): Repo {
  const fullName = r.full_name || '';
  const [fullOwner, fullRepo] = fullName.split('/');
  // Gitee list endpoints can return an unrelated owner.login for org repos
  // (for example apache/* lists owner.login "starryc"); full_name is the
  // namespace users can actually open.
  const owner = fullOwner || r.owner?.login || r.owner?.name || 'unknown';
  const name = fullRepo || r.name || 'repo';
  const stars = r.stargazers_count ?? 0;
  const updated = r.updated_at || r.pushed_at || new Date().toISOString();
  const desc = (r.description || '').trim();
  // Gitee list responses can pair an unrelated owner.login with full_name.
  // The namespace avatar endpoint is keyed by the real owner path, so prefer
  // owner.avatar_url only when that login matches the namespace.
  const ownerLogin = r.owner?.login || '';
  const ownerAvatar = ownerLogin.toLowerCase() === owner.toLowerCase()
    ? normalizeAvatarUrl(r.owner?.avatar_url)
    : undefined;
  return {
    id: `gitee:${owner}/${name}`.toLowerCase(),
    host: 'gitee',
    owner,
    name,
    fullName: `${owner}/${name}`,
    desc: desc || '暂无描述',
    stars,
    starsText: compactNumber(stars),
    language: r.language || '—',
    license: licenseText(r.license),
    defaultBranch: r.default_branch || 'master',
    updatedAt: updated,
    createdAt: r.created_at,
    topics: r.topics || [],
    htmlUrl: r.html_url || `https://gitee.com/${owner}/${name}`,
    homepage: r.homepage?.trim() || undefined,
    latestVersion: '—',
    platforms: ['all'],
    platformText: '多平台',
    icon: iconForRepo(name, ['all']),
    avatar: initials(name),
    avatarUrl: ownerAvatar ?? normalizeAvatarUrl(`https://gitee.com/${encodeURIComponent(owner)}.png`),
    archived: r.archived,
  };
}

export function mapGiteeRelease(r: GiteeReleaseRaw): Release {
  const assets: Asset[] = (r.assets || [])
    .filter((a) => a.name)
    .map((a) => {
      const platform = inferPlatform(a.name);
      return {
        id: String(a.id),
        name: a.name,
        size: a.size || 0,
        platform,
        platformLabel: assetPlatformLabel(a.name, platform),
        kind: inferAssetKind(a.name, platform),
        downloadUrl: a.browser_download_url,
        htmlUrl: a.browser_download_url,
      };
    });
  return {
    id: String(r.id),
    tag: r.tag_name,
    name: r.name || r.tag_name,
    publishedAt: r.released_at || r.created_at || new Date().toISOString(),
    prerelease: Boolean(r.prerelease || /-(alpha|beta|rc|pre)/i.test(r.tag_name)),
    draft: false,
    body: r.body || '',
    htmlUrl: r.html_url || '',
    assets,
  };
}

export async function getGiteeRepo(owner: string, name: string, token?: string, signal?: AbortSignal): Promise<Repo> {
  const path = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  try {
    const data = await requestJson<GiteeRepoRaw>(buildUrl(BASE, path), {
      signal,
      headers: authHeaders(token),
    });
    return mapGiteeRepo(data);
  } catch (error) {
    if (!token?.trim() || !shouldRetryWithQueryToken(error)) throw error;
    // Older Gitee deployments only accept access_token in the query string.
    // Keep a fallback so header-capable deployments do not leak the token in URLs.
    const data = await requestJson<GiteeRepoRaw>(
      buildUrl(BASE, path, { access_token: token.trim() }),
      { signal, headers: authHeaders(token) },
    );
    return mapGiteeRepo(data);
  }
}

export async function searchGiteeRepos(
  q: string,
  page: number,
  perPage: number,
  token?: string,
  signal?: AbortSignal,
): Promise<{ items: Repo[]; total: number; incomplete: boolean }> {
  if (!token?.trim()) {
    throw new ApiError('Gitee 仓库搜索需要配置个人访问令牌', 'auth', 401);
  }
  const url = buildUrl(BASE, '/search/repositories', {
    q,
    page,
    per_page: perPage,
    sort: 'stars_count',
    order: 'desc',
    // Gitee's search endpoint reads the documented access_token query
    // parameter; keep the Authorization header as well for compatibility.
    access_token: token.trim(),
  });
  let total: number | null = null;
  const data = await requestJson<GiteeRepoRaw[]>(url, {
    signal,
    headers: authHeaders(token),
    onHeaders: (headers) => {
      total = headerNumber(headers, 'total_count') ?? headerNumber(headers, 'x-total-count');
    },
  });
  const items = (Array.isArray(data) ? data : []).map(mapGiteeRepo);
  return { items, total: total ?? items.length, incomplete: false };
}

interface GiteeSearchIndexResponse {
  hits?: {
    total?: number | { value?: number; relation?: string };
    hits?: Array<{ fields?: Record<string, unknown> }>;
  };
}

function indexFirst(value: unknown): string {
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === 'string' || typeof item === 'number') return String(item);
    }
    return '';
  }
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

function indexRepoPath(fields: Record<string, unknown>): { owner: string; name: string; url: string } | null {
  const rawUrl = indexFirst(fields.url);
  if (rawUrl) {
    try {
      const url = new URL(rawUrl, 'https://gitee.com');
      if (/(^|\.)gitee\.com$/i.test(url.hostname)) {
        const parts = url.pathname.split('/').filter(Boolean);
        if (parts.length >= 2) {
          const owner = decodeURIComponent(parts[0]);
          const name = decodeURIComponent(parts[1]);
          return { owner, name, url: `https://gitee.com/${owner}/${name}` };
        }
      }
    } catch {
      // fall through to owner/path fields
    }
  }
  const owner = indexFirst(fields['owner.path.keyword']);
  const name = indexFirst(fields.path);
  if (!owner || !name) return null;
  return { owner, name, url: `https://gitee.com/${owner}/${name}` };
}

function indexNumber(value: unknown): number {
  const text = indexFirst(value).replace(/,/g, '');
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

function indexTimestamp(value: unknown): string {
  const text = indexFirst(value);
  const local = text.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/);
  if (local) {
    const date = new Date(`${local[1]}T${local[2]}+08:00`);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

export function mapGiteeSearchIndexRepo(fields: Record<string, unknown>): Repo | null {
  const path = indexRepoPath(fields);
  if (!path) return null;
  return mapGiteeRepo({
    full_name: `${path.owner}/${path.name}`,
    name: path.name,
    owner: { login: path.owner },
    description: indexFirst(fields.description),
    stargazers_count: indexNumber(fields['count.star']),
    language: indexFirst(fields.langs) || null,
    license: indexFirst(fields.license) || null,
    updated_at: indexTimestamp(fields.last_push_at),
    html_url: path.url,
  });
}

/**
 * Query the public search index used by gitee.com's own repository search.
 * This does not require a Gitee token and is not rate-limited by the broken
 * REST search endpoint (api/v5/search/repositories).
 */
export async function searchGiteeIndexRepos(
  q: string,
  page: number,
  perPage: number,
  signal?: AbortSignal,
): Promise<{ items: Repo[]; total: number; incomplete: boolean }> {
  const from = Math.max(0, (page - 1) * perPage);
  const size = Math.max(1, Math.min(50, perPage));
  const url = buildUrl(SEARCH_INDEX_BASE, `/v1/search/widget/${SEARCH_INDEX_WIDGET}`, {
    query: SEARCH_INDEX_QUERY_ID,
    q,
    from,
    size,
  });
  const data = await requestJson<GiteeSearchIndexResponse>(url, {
    signal,
    headers: { Accept: 'application/json' },
  });
  const rawHits = data.hits?.hits ?? [];
  const items = rawHits
    .map((hit) => mapGiteeSearchIndexRepo(hit.fields ?? {}))
    .filter((repo): repo is Repo => repo !== null);
  let total: number | null = null;
  let relation = '';
  const rawTotal = data.hits?.total;
  if (typeof rawTotal === 'number') {
    total = rawTotal;
  } else if (rawTotal && typeof rawTotal === 'object') {
    if (typeof rawTotal.value === 'number') total = rawTotal.value;
    relation = rawTotal.relation ?? '';
  }
  return {
    items,
    total: total ?? from + items.length,
    incomplete: relation === 'gte',
  };
}

async function listGiteeRepoCollection(
  path: string,
  page: number,
  perPage: number,
  token?: string,
  signal?: AbortSignal,
): Promise<{ items: Repo[]; total: number; incomplete: boolean }> {
  const read = async (requestUrl: string) => {
    let total: number | null = null;
    const data = await requestJson<GiteeRepoRaw[]>(requestUrl, {
      signal,
      headers: authHeaders(token),
      onHeaders: (headers) => {
        total = headerNumber(headers, 'total_count') ?? headerNumber(headers, 'x-total-count');
      },
    });
    return { data, total };
  };
  const finish = (data: GiteeRepoRaw[], total: number | null) => {
    const items = (Array.isArray(data) ? data : []).map(mapGiteeRepo);
    return { items, total: total ?? items.length, incomplete: false };
  };
  try {
    const { data, total } = await read(buildUrl(BASE, path, { page, per_page: perPage }));
    return finish(data, total);
  } catch (error) {
    if (!token?.trim() || !shouldRetryWithQueryToken(error)) throw error;
    const { data, total } = await read(
      buildUrl(BASE, path, { page, per_page: perPage, access_token: token.trim() }),
    );
    return finish(data, total);
  }
}

/** List the public repositories of a Gitee user for the "user" search scope. */
export async function listGiteeUserRepos(
  username: string,
  page: number,
  perPage: number,
  token?: string,
  signal?: AbortSignal,
): Promise<{ items: Repo[]; total: number; incomplete: boolean }> {
  return listGiteeRepoCollection(
    `/users/${encodeURIComponent(username)}/repos`,
    page,
    perPage,
    token,
    signal,
  );
}

/** List an organization's public repositories for discovery and source pools. */
export async function listGiteeOrgRepos(
  org: string,
  page: number,
  perPage: number,
  token?: string,
  signal?: AbortSignal,
): Promise<{ items: Repo[]; total: number; incomplete: boolean }> {
  return listGiteeRepoCollection(
    `/orgs/${encodeURIComponent(org)}/repos`,
    page,
    perPage,
    token,
    signal,
  );
}

/**
 * List a Gitee user's or organization's public repositories. Gitee exposes
 * separate endpoints, and some organization names return 404 from the user
 * endpoint, so retry the organization route on 404.
 */
export async function listGiteeOwnerRepos(
  owner: string,
  page: number,
  perPage: number,
  token?: string,
  signal?: AbortSignal,
): Promise<OwnerRepoPage> {
  const size = Math.max(1, Math.min(100, perPage));
  let result: { items: Repo[]; total: number; incomplete: boolean };
  try {
    result = await listGiteeUserRepos(owner, page, size, token, signal);
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'not-found') {
      result = await listGiteeOrgRepos(owner, page, size, token, signal);
    } else {
      throw error;
    }
  }
  return {
    items: result.items,
    total: result.total,
    // Gitee reports total_count on most responses. Fall back to the page size
    // when the header is hidden so an exact final page can still stop cleanly.
    hasMore: result.total > page * size || result.items.length >= size,
  };
}

/** Check whether a token can read repository data (requires the projects scope). */
export async function verifyGiteeRepoAccess(token: string, signal?: AbortSignal): Promise<boolean> {
  const value = token.trim();
  if (!value) return false;
  try {
    await requestJson<GiteeRepoRaw[]>(
      buildUrl(BASE, '/user/repos', { page: 1, per_page: 1 }),
      { signal, headers: authHeaders(value) },
    );
    return true;
  } catch (error) {
    if (shouldRetryWithQueryToken(error)) {
      try {
        await requestJson<GiteeRepoRaw[]>(
          buildUrl(BASE, '/user/repos', { page: 1, per_page: 1, access_token: value }),
          { signal, headers: authHeaders(value) },
        );
        return true;
      } catch (retryError) {
        if (retryError instanceof ApiError && retryError.kind === 'auth') return false;
        throw retryError;
      }
    }
    if (error instanceof ApiError && error.kind === 'auth') return false;
    throw error;
  }
}

export async function getGiteeReleases(owner: string, name: string, token?: string, signal?: AbortSignal): Promise<Release[]> {
  const releases: Release[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= 5; page += 1) {
    const url = buildUrl(
      BASE,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/releases`,
      { page, per_page: 20 },
    );
    let data: GiteeReleaseRaw[];
    try {
      data = await requestJson<GiteeReleaseRaw[]>(url, { signal, headers: authHeaders(token) });
    } catch (error) {
      if (page === 1) throw error;
      break;
    }
    const list = Array.isArray(data) ? data : [];
    for (const item of list) {
      const mapped = mapGiteeRelease(item);
      if (seen.has(mapped.id)) continue;
      seen.add(mapped.id);
      releases.push(mapped);
    }
    if (list.length < 20) break;
  }
  return releases;
}

export async function getGiteeReleaseByTag(
  owner: string,
  name: string,
  tag: string,
  token?: string,
  signal?: AbortSignal,
): Promise<Release> {
  const url = buildUrl(BASE, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/releases/tags/${encodeURIComponent(tag)}`);
  const data = await requestJson<GiteeReleaseRaw>(url, { signal, headers: authHeaders(token) });
  return mapGiteeRelease(data);
}

export function decodeBase64Utf8(input: string): string {
  const clean = input.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

export async function getGiteeReadme(
  owner: string,
  name: string,
  ref?: string,
  token?: string,
  signal?: AbortSignal,
): Promise<ReadmeDoc> {
  const url = buildUrl(BASE, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/readme`, { ref });
  const data = await requestJson<{ content?: string; encoding?: string; name?: string; path?: string }>(url, { signal, headers: authHeaders(token) });
  const content = data.content || '';
  if (!content.trim()) throw new Error('该仓库没有 README 文件');
  let text = content;
  if (!data.encoding || data.encoding === 'base64') {
    try {
      text = decodeBase64Utf8(content);
    } catch {
      text = content;
    }
  }
  return {
    name: data.name || data.path || 'README.md',
    content: text,
    html: '',
    branch: ref || 'master',
  };
}

export async function getGiteeReadmeFile(
  owner: string,
  name: string,
  path: string,
  ref?: string,
  token?: string,
  signal?: AbortSignal,
): Promise<ReadmeDoc> {
  const url = buildUrl(BASE, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${path}`, { ref });
  const data = await requestJson<{ content?: string; encoding?: string; name?: string; path?: string }>(url, { signal, headers: authHeaders(token) });
  const content = data.content || '';
  if (!content.trim()) throw new Error(`未找到 ${path}`);
  let text = content;
  if (!data.encoding || data.encoding === 'base64') {
    try {
      text = decodeBase64Utf8(content);
    } catch {
      text = content;
    }
  }
  return { name: data.name || data.path || path, content: text, html: '', branch: ref || 'master' };
}

interface GiteeTreeItem {
  path?: string;
  mode?: string;
  type?: string;
  sha?: string;
  size?: number;
}

interface GiteeTreeResponse {
  sha?: string;
  tree?: GiteeTreeItem[];
  truncated?: boolean;
}

interface GiteeContentItem {
  name?: string;
  path?: string;
  type?: string;
  sha?: string;
  size?: number;
  content?: string;
  encoding?: string;
  download_url?: string;
}

function encPath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

function mapGiteeTreeType(type?: string): RepoTreeEntry['type'] {
  if (type === 'tree' || type === 'dir' || type === 'directory') return 'dir';
  if (type === 'commit' || type === 'submodule') return 'submodule';
  return 'file';
}

export async function getGiteeTree(
  owner: string,
  name: string,
  ref?: string,
  token?: string,
  signal?: AbortSignal,
): Promise<RepoTree> {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  try {
    const url = buildUrl(BASE, `${repoPath}/git/trees/${encodeURIComponent(ref || 'master')}`, { recursive: 1 });
    const data = await requestJson<GiteeTreeResponse>(url, { signal, timeoutMs: 30_000, headers: authHeaders(token) });
    if (Array.isArray(data.tree)) {
      return {
        entries: data.tree
          .filter((item) => Boolean(item.path))
          .map((item) => ({
            path: item.path as string,
            type: mapGiteeTreeType(item.type),
            size: item.size,
            sha: item.sha,
          })),
        truncated: Boolean(data.truncated),
        ref: ref || 'master',
      };
    }
  } catch (err) {
    if (err instanceof ApiError && err.kind === 'cancelled') throw err;
    // fall through to recursive contents API
  }
  return walkGiteeContents(owner, name, ref, token, signal);
}

async function walkGiteeContents(
  owner: string,
  name: string,
  ref: string | undefined,
  token: string | undefined,
  signal: AbortSignal | undefined,
): Promise<RepoTree> {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const entries: RepoTreeEntry[] = [];
  const queue: string[] = [''];
  let truncated = false;
  let dirs = 0;
  while (queue.length > 0) {
    if (signal?.aborted) throw new ApiError('请求已取消', 'cancelled');
    if (entries.length >= 1200 || dirs >= 50) {
      truncated = true;
      break;
    }
    const dir = queue.shift() ?? '';
    dirs += 1;
    const url = buildUrl(BASE, `${repoPath}/contents${dir ? `/${encPath(dir)}` : ''}`, { ref });
    const data = await requestJson<GiteeContentItem[] | GiteeContentItem>(url, { signal, timeoutMs: 30_000, headers: authHeaders(token) });
    const list = Array.isArray(data) ? data : [data];
    for (const item of list) {
      if (!item.path) continue;
      const type = item.type === 'dir' ? 'dir' : 'file';
      entries.push({ path: item.path, type, size: item.size, sha: item.sha });
      if (type === 'dir') queue.push(item.path);
    }
  }
  return { entries, truncated, ref: ref || 'master' };
}

export async function getGiteeFileContent(
  owner: string,
  name: string,
  path: string,
  ref?: string,
  token?: string,
  signal?: AbortSignal,
  maxBytes = 8 * 1024 * 1024,
): Promise<RepoFileData> {
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const url = buildUrl(BASE, `${repoPath}/contents/${encPath(path)}`, { ref });
  const data = await requestJson<GiteeContentItem | GiteeContentItem[]>(url, { signal, timeoutMs: 45_000, headers: authHeaders(token) });
  if (Array.isArray(data)) throw new ApiError('这是一个目录，无法作为文件预览', 'bad-request');
  let bytes: Uint8Array;
  const content = data.content ?? '';
  if (content && (!data.encoding || data.encoding === 'base64')) {
    try {
      bytes = base64ToBytes(content);
    } catch {
      bytes = new TextEncoder().encode(content);
    }
  } else if (content) {
    bytes = new TextEncoder().encode(content);
  } else if (data.download_url) {
    if (!isAllowedGiteeDownloadUrl(data.download_url)) {
      throw new ApiError('Gitee 返回了不受支持的下载地址', 'bad-request');
    }
    const res = await requestBinary(data.download_url, { signal, timeoutMs: 45_000, maxBytes });
    bytes = res.bytes;
  } else {
    bytes = new Uint8Array();
  }
  if (bytes.length > maxBytes) {
    throw new ApiError('文件过大，暂不支持在线预览（最大 8 MB）', 'too-large', 413);
  }
  const binary = isBinaryContent(path, bytes);
  return {
    path,
    name: data.name || path.split('/').pop() || path,
    size: data.size ?? bytes.length,
    mime: resolveMime(path),
    binary,
    ...(binary ? { base64: bytesToBase64(bytes) } : { text: new TextDecoder('utf-8').decode(bytes) }),
  };
}

/** Gitee exposes total_count but not X-RateLimit-* headers to browser CORS requests. */
export async function getGiteeRateLimit(): Promise<RateInfo> {
  return { remaining: null, limit: null };
}

export async function getGiteeUser(token: string): Promise<GiteeUser> {
  return requestJson<GiteeUser>(`${BASE}/user`, { headers: authHeaders(token) });
}

/** Whether the authenticated user has starred this repository. */
export async function getGiteeStarred(
  owner: string,
  name: string,
  token: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const path = `/user/starred/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  try {
    const status = await requestEmpty(buildUrl(BASE, path), {
      headers: authHeaders(token),
      signal,
      okStatuses: [404],
    });
    return status === 204;
  } catch (error) {
    if (!shouldRetryWithQueryToken(error)) throw error;
    const status = await requestEmpty(
      buildUrl(BASE, path, { access_token: token.trim() }),
      { headers: authHeaders(token), signal, okStatuses: [404] },
    );
    return status === 204;
  }
}

/** Star (PUT) or unstar (DELETE) a repository for the authenticated user. */
export async function setGiteeStarred(
  owner: string,
  name: string,
  starred: boolean,
  token: string,
  signal?: AbortSignal,
): Promise<void> {
  const path = `/user/starred/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  try {
    await requestEmpty(buildUrl(BASE, path), {
      method: starred ? 'PUT' : 'DELETE',
      headers: authHeaders(token),
      signal,
      okStatuses: [304],
    });
  } catch (error) {
    if (!shouldRetryWithQueryToken(error)) throw error;
    await requestEmpty(buildUrl(BASE, path, { access_token: token.trim() }), {
      method: starred ? 'PUT' : 'DELETE',
      headers: authHeaders(token),
      signal,
      okStatuses: [304],
    });
  }
}
