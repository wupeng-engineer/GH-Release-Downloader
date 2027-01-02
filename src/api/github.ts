import type { Asset, Host, OwnerRepoPage, ReadmeDoc, Release, Repo, RepoFileData, RepoTree, RepoTreeEntry, RateInfo, SearchResult } from '../lib/types';
import { ApiError, buildUrl, requestBinary, requestEmpty, requestJson, requestText } from './http';
import { compactNumber } from '../lib/format';
import { assetPlatformLabel, iconForRepo, inferAssetKind, inferPlatform, initials, normalizeAvatarUrl, PLATFORM_LABELS } from '../lib/platform';
import { normalizeDigest } from '../lib/verify';
import { bytesToBase64, isBinaryContent, resolveMime } from '../lib/filePreview';

const BASE = 'https://api.github.com';

interface GhUser {
  login?: string;
  name?: string;
  avatar_url?: string;
}

interface GhRepo {
  id: number;
  name: string;
  full_name: string;
  owner: GhUser;
  description?: string | null;
  stargazers_count?: number;
  language?: string | null;
  license?: { spdx_id?: string | null; name?: string | null } | null;
  default_branch?: string;
  updated_at?: string;
  pushed_at?: string;
  created_at?: string;
  topics?: string[];
  html_url?: string;
  homepage?: string | null;
  archived?: boolean;
}

interface GhAsset {
  id: number;
  name: string;
  size: number;
  browser_download_url: string;
  content_type?: string;
  digest?: string | null;
  label?: string | null;
}

interface GhRelease {
  id: number;
  tag_name: string;
  name?: string | null;
  published_at?: string | null;
  created_at?: string | null;
  prerelease?: boolean;
  draft?: boolean;
  body?: string | null;
  html_url?: string;
  assets?: GhAsset[];
  zipball_url?: string;
  tarball_url?: string;
}

function headers(token?: string): Record<string, string> {
  const h: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token?.trim()) h.Authorization = `Bearer ${token.trim()}`;
  return h;
}

export function mapGithubRepo(r: GhRepo): Repo {
  const owner = r.owner?.login || r.full_name?.split('/')[0] || 'unknown';
  const name = r.name;
  const stars = r.stargazers_count ?? 0;
  const license = r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : '未标注';
  return {
    id: `github:${owner}/${name}`.toLowerCase(),
    host: 'github',
    owner,
    name,
    fullName: `${owner}/${name}`,
    desc: r.description || '暂无描述',
    stars,
    starsText: compactNumber(stars),
    language: r.language || '—',
    license,
    defaultBranch: r.default_branch || 'main',
    updatedAt: r.pushed_at || r.updated_at || new Date().toISOString(),
    createdAt: r.created_at,
    topics: r.topics || [],
    htmlUrl: r.html_url || `https://github.com/${owner}/${name}`,
    homepage: r.homepage?.trim() || undefined,
    latestVersion: '—',
    platforms: ['all'],
    platformText: '多平台',
    icon: iconForRepo(name, ['all']),
    avatar: initials(name),
    avatarUrl: normalizeAvatarUrl(r.owner?.avatar_url),
    archived: r.archived,
  };
}

export function mapGithubAsset(a: GhAsset): Asset {
  const platform = inferPlatform(a.name);
  const kind = inferAssetKind(a.name, platform);
  return {
    id: String(a.id),
    name: a.name,
    size: a.size,
    platform,
    platformLabel: assetPlatformLabel(a.name, platform),
    kind,
    digest: a.digest ? normalizeDigest(a.digest) : undefined,
    digestSource: a.digest ? 'digest' : undefined,
    downloadUrl: a.browser_download_url,
    htmlUrl: a.browser_download_url,
  };
}

export function mapGithubRelease(r: GhRelease, includeSource = true): Release {
  const assets = (r.assets || []).map(mapGithubAsset);
  if (includeSource) {
    if (r.zipball_url) {
      assets.push({
        id: `src-zip-${r.id}`,
        name: 'Source code (zip)',
        size: 0,
        platform: 'source',
        platformLabel: '源码包',
        kind: 'source',
        downloadUrl: r.zipball_url,
        htmlUrl: r.html_url,
      });
    }
    if (r.tarball_url) {
      assets.push({
        id: `src-tar-${r.id}`,
        name: 'Source code (tar.gz)',
        size: 0,
        platform: 'source',
        platformLabel: '源码包',
        kind: 'source',
        downloadUrl: r.tarball_url,
        htmlUrl: r.html_url,
      });
    }
  }
  return {
    id: String(r.id),
    tag: r.tag_name,
    name: r.name || r.tag_name,
    publishedAt: r.published_at || r.created_at || new Date().toISOString(),
    prerelease: Boolean(r.prerelease),
    draft: Boolean(r.draft),
    body: r.body || '',
    htmlUrl: r.html_url || '',
    assets,
  };
}

export async function getGithubRepo(owner: string, name: string, token?: string, signal?: AbortSignal): Promise<Repo> {
  const url = buildUrl(BASE, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`);
  const data = await requestJson<GhRepo>(url, { headers: headers(token), signal });
  return mapGithubRepo(data);
}

export async function searchGithubRepos(
  q: string,
  page: number,
  perPage: number,
  token?: string,
  signal?: AbortSignal,
): Promise<{ items: Repo[]; total: number; incomplete: boolean }> {
  const url = buildUrl(BASE, '/search/repositories', { q, page, per_page: perPage, sort: 'stars', order: 'desc' });
  const data = await requestJson<{ total_count: number; incomplete_results: boolean; items: GhRepo[] }>(url, {
    headers: headers(token),
    signal,
  });
  return { items: (data.items || []).map(mapGithubRepo), total: data.total_count ?? 0, incomplete: Boolean(data.incomplete_results) };
}

function hasNextLink(headers: Headers): boolean {
  return /\brel="next"/.test(headers.get('link') ?? '');
}

/**
 * List the public repositories owned by a user or organization.
 *
 * GitHub splits these into /users/{login}/repos and /orgs/{org}/repos; a user
 * endpoint can return 404 for an organization, so try that fallback on 404.
 * The endpoint does not report a total count, but exposes pagination through
 * the Link header.
 */
export async function listGithubOwnerRepos(
  owner: string,
  page: number,
  perPage: number,
  token?: string,
  signal?: AbortSignal,
): Promise<OwnerRepoPage> {
  const size = Math.max(1, Math.min(100, perPage));
  const baseParams = {
    per_page: size,
    page,
    sort: 'updated',
    direction: 'desc',
  };
  let hasMore = false;
  const read = async (path: string, params: Record<string, string | number> = {}) => {
    hasMore = false;
    const url = buildUrl(BASE, path, { ...baseParams, ...params });
    return requestJson<GhRepo[]>(url, {
      headers: headers(token),
      signal,
      onHeaders: (responseHeaders) => {
        hasMore = hasNextLink(responseHeaders);
      },
    });
  };

  let data: GhRepo[];
  try {
    data = await read(`/users/${encodeURIComponent(owner)}/repos`);
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'not-found') {
      data = await read(`/orgs/${encodeURIComponent(owner)}/repos`, { type: 'public' });
    } else {
      throw error;
    }
  }
  const items = (Array.isArray(data) ? data : []).map(mapGithubRepo);
  return { items, total: null, hasMore };
}

export async function getGithubReleases(
  owner: string,
  name: string,
  token?: string,
  signal?: AbortSignal,
  includeSource = true,
): Promise<Release[]> {
  const releases: Release[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= 5; page += 1) {
    const url = buildUrl(
      BASE,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/releases`,
      { per_page: 100, page },
    );
    let data: GhRelease[];
    try {
      data = await requestJson<GhRelease[]>(url, { headers: headers(token), signal });
    } catch (error) {
      // Keep the pages already loaded when a later page fails (rate limit, timeout...).
      if (page === 1) throw error;
      break;
    }
    const list = Array.isArray(data) ? data : [];
    for (const item of list) {
      const mapped = mapGithubRelease(item, includeSource);
      if (seen.has(mapped.id)) continue;
      seen.add(mapped.id);
      releases.push(mapped);
    }
    if (list.length < 100) break;
  }
  return releases;
}

export async function getGithubReleaseByTag(
  owner: string,
  name: string,
  tag: string,
  token?: string,
  signal?: AbortSignal,
): Promise<Release> {
  const url = buildUrl(BASE, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/releases/tags/${encodeURIComponent(tag)}`);
  const data = await requestJson<GhRelease>(url, { headers: headers(token), signal });
  return mapGithubRelease(data, true);
}

export async function getGithubReadme(
  owner: string,
  name: string,
  ref?: string,
  token?: string,
  signal?: AbortSignal,
): Promise<ReadmeDoc> {
  const url = buildUrl(BASE, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/readme`, { ref });
  const content = await requestText(url, {
    headers: { ...headers(token), Accept: 'application/vnd.github.raw+json' },
    signal,
  });
  if (!content || /^\s*$/.test(content)) throw new ApiError('该仓库没有 README 文件', 'not-found', 404);
  return {
    name: 'README.md',
    content,
    html: '',
    branch: ref || 'main',
  };
}

export async function getGithubReadmeFile(
  owner: string,
  name: string,
  path: string,
  ref?: string,
  token?: string,
  signal?: AbortSignal,
): Promise<ReadmeDoc> {
  const url = buildUrl(BASE, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${path}`, { ref });
  const content = await requestText(url, {
    headers: { ...headers(token), Accept: 'application/vnd.github.raw+json' },
    signal,
  });
  if (!content || /^\s*$/.test(content)) throw new ApiError(`未找到 ${path}`, 'not-found', 404);
  return { name: path, content, html: '', branch: ref || 'main' };
}

interface GhTreeItem {
  path?: string;
  mode?: string;
  type?: string;
  sha?: string;
  size?: number;
}

interface GhTreeResponse {
  sha?: string;
  tree?: GhTreeItem[];
  truncated?: boolean;
}

export async function getGithubTree(
  owner: string,
  name: string,
  ref?: string,
  token?: string,
  signal?: AbortSignal,
): Promise<RepoTree> {
  const url = buildUrl(
    BASE,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/git/trees/${encodeURIComponent(ref || 'HEAD')}`,
    { recursive: 1 },
  );
  const data = await requestJson<GhTreeResponse>(url, { headers: headers(token), signal, timeoutMs: 30_000 });
  const entries: RepoTreeEntry[] = [];
  for (const item of data.tree ?? []) {
    if (!item.path) continue;
    const type: RepoTreeEntry['type'] =
      item.type === 'tree' ? 'dir' : item.type === 'commit' ? 'submodule' : 'file';
    entries.push({ path: item.path, type, size: item.size, sha: item.sha });
  }
  return { entries, truncated: Boolean(data.truncated), ref: ref || 'HEAD' };
}

export async function getGithubFileContent(
  owner: string,
  name: string,
  path: string,
  ref?: string,
  token?: string,
  signal?: AbortSignal,
  maxBytes = 8 * 1024 * 1024,
): Promise<RepoFileData> {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  const url = buildUrl(BASE, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${encodedPath}`, { ref });
  const res = await requestBinary(url, {
    headers: { ...headers(token), Accept: 'application/vnd.github.raw+json' },
    signal,
    timeoutMs: 45_000,
    maxBytes,
  });
  const binary = isBinaryContent(path, res.bytes);
  const mime = resolveMime(path, res.contentType);
  return {
    path,
    name: path.split('/').pop() || path,
    size: res.bytes.length,
    mime,
    binary,
    ...(binary ? { base64: bytesToBase64(res.bytes) } : { text: new TextDecoder('utf-8').decode(res.bytes) }),
  };
}

export async function getGithubRateLimit(token?: string): Promise<RateInfo> {
  try {
    const data = await requestJson<{ resources?: { core?: { remaining?: number; limit?: number; reset?: number } } }>(
      `${BASE}/rate_limit`,
      { headers: headers(token) },
    );
    const core = data.resources?.core;
    return {
      remaining: core?.remaining ?? null,
      limit: core?.limit ?? null,
      resetAt: core?.reset ? core.reset * 1000 : undefined,
    };
  } catch {
    return { remaining: null, limit: null };
  }
}

export interface GithubUser {
  login: string;
  name?: string;
  avatar_url?: string;
}

export async function getGithubUser(token: string): Promise<GithubUser> {
  return requestJson<GithubUser>(`${BASE}/user`, { headers: headers(token) });
}

/** Whether the authenticated user has starred this repository. */
export async function getGithubStarred(
  owner: string,
  name: string,
  token: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const url = buildUrl(BASE, `/user/starred/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`);
  const status = await requestEmpty(url, { headers: headers(token), signal, okStatuses: [404] });
  return status === 204;
}

/** Star (PUT) or unstar (DELETE) a repository for the authenticated user. */
export async function setGithubStarred(
  owner: string,
  name: string,
  starred: boolean,
  token: string,
  signal?: AbortSignal,
): Promise<void> {
  const url = buildUrl(BASE, `/user/starred/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`);
  await requestEmpty(url, {
    method: starred ? 'PUT' : 'DELETE',
    headers: headers(token),
    signal,
    okStatuses: [304],
  });
}

export function repoAssetsSummary(release: Release | undefined): string {
  if (!release) return PLATFORM_LABELS.other;
  return `${release.assets.length} 个资产`;
}

export function mapHostForGithub(host: Host): string {
  return host === 'github' ? 'GitHub' : 'Gitee';
}
