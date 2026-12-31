import type { Host, OwnerRepoPage, ReadmeDoc, Release, RepoFileData, RepoTree, RateInfo, Repo, SearchResult, Scope } from '../lib/types';
import { buildGithubQuery, buildGiteeQuery } from '../lib/parse';
import * as gh from './github';
import * as gt from './gitee';
import { ApiError } from './http';

export interface ApiContext {
  host: Host;
  token?: string;
  signal?: AbortSignal;
  includeSource?: boolean;
}

export async function fetchRepo(host: Host, owner: string, name: string, ctx: Omit<ApiContext, 'host'>): Promise<Repo> {
  return host === 'gitee' ? gt.getGiteeRepo(owner, name, ctx.token, ctx.signal) : gh.getGithubRepo(owner, name, ctx.token, ctx.signal);
}

export async function fetchReleases(
  host: Host,
  owner: string,
  name: string,
  ctx: Omit<ApiContext, 'host'> & { includeSource?: boolean },
): Promise<Release[]> {
  if (host === 'gitee') return gt.getGiteeReleases(owner, name, ctx.token, ctx.signal);
  const releases = await gh.getGithubReleases(owner, name, ctx.token, ctx.signal, ctx.includeSource ?? true);
  return releases.filter((r) => !r.draft);
}

export async function fetchReadme(
  host: Host,
  owner: string,
  name: string,
  ref: string | undefined,
  ctx: Omit<ApiContext, 'host'>,
): Promise<ReadmeDoc> {
  return host === 'gitee'
    ? gt.getGiteeReadme(owner, name, ref, ctx.token, ctx.signal)
    : gh.getGithubReadme(owner, name, ref, ctx.token, ctx.signal);
}

export async function fetchReadmeFile(
  host: Host,
  owner: string,
  name: string,
  ref: string | undefined,
  path: string,
  ctx: Omit<ApiContext, 'host'>,
): Promise<ReadmeDoc> {
  return host === 'gitee'
    ? gt.getGiteeReadmeFile(owner, name, path, ref, ctx.token, ctx.signal)
    : gh.getGithubReadmeFile(owner, name, path, ref, ctx.token, ctx.signal);
}

export async function fetchTree(
  host: Host,
  owner: string,
  name: string,
  ref: string | undefined,
  ctx: Omit<ApiContext, 'host'>,
): Promise<RepoTree> {
  return host === 'gitee'
    ? gt.getGiteeTree(owner, name, ref, ctx.token, ctx.signal)
    : gh.getGithubTree(owner, name, ref, ctx.token, ctx.signal);
}

export async function fetchFileContent(
  host: Host,
  owner: string,
  name: string,
  path: string,
  ref: string | undefined,
  ctx: Omit<ApiContext, 'host'> & { maxBytes?: number },
): Promise<RepoFileData> {
  return host === 'gitee'
    ? gt.getGiteeFileContent(owner, name, path, ref, ctx.token, ctx.signal, ctx.maxBytes)
    : gh.getGithubFileContent(owner, name, path, ref, ctx.token, ctx.signal, ctx.maxBytes);
}

export async function searchRepos(
  host: Host,
  query: string,
  scope: Scope,
  page: number,
  perPage: number,
  ctx: Omit<ApiContext, 'host'>,
): Promise<SearchResult> {
  const started = performance.now();
  let res: { items: Repo[]; total: number; incomplete: boolean };
  let source: SearchResult['source'];
  if (host === 'gitee' && scope === 'user') {
    try {
      res = await gt.listGiteeUserRepos(query, page, perPage, ctx.token, ctx.signal);
    } catch (error) {
      if (ctx.token?.trim() && error instanceof ApiError && error.kind === 'auth') {
        res = await gt.listGiteeUserRepos(query, page, perPage, undefined, ctx.signal);
      } else {
        throw error;
      }
    }
    source = 'gitee-user';
  } else if (host === 'gitee') {
    try {
      res = await gt.searchGiteeIndexRepos(query, page, perPage, ctx.signal);
      source = 'gitee-index';
    } catch (error) {
      if (ctx.signal?.aborted) throw error;
      res = await gt.searchGiteeRepos(buildGiteeQuery(query, scope), page, perPage, ctx.token, ctx.signal);
      source = 'gitee-api';
    }
  } else {
    res = await gh.searchGithubRepos(buildGithubQuery(query, scope), page, perPage, ctx.token, ctx.signal);
    source = 'github';
  }
  return {
    total: res.total,
    items: res.items,
    incomplete: res.incomplete,
    elapsedMs: Math.max(1, Math.round(performance.now() - started)),
    source,
  };
}

export async function fetchOwnerRepos(
  host: Host,
  owner: string,
  page: number,
  perPage: number,
  ctx: Omit<ApiContext, 'host'>,
): Promise<OwnerRepoPage> {
  return host === 'gitee'
    ? gt.listGiteeOwnerRepos(owner, page, perPage, ctx.token, ctx.signal)
    : gh.listGithubOwnerRepos(owner, page, perPage, ctx.token, ctx.signal);
}

export async function fetchRate(host: Host, token?: string): Promise<RateInfo> {
  return host === 'gitee' ? gt.getGiteeRateLimit() : gh.getGithubRateLimit(token);
}

export async function verifyToken(host: Host, token: string): Promise<{ login: string; name?: string }> {
  if (host === 'gitee') {
    const u = await gt.getGiteeUser(token);
    return { login: u.login, name: u.name };
  }
  const u = await gh.getGithubUser(token);
  return { login: u.login, name: u.name };
}

export async function fetchRepoStarred(
  host: Host,
  owner: string,
  name: string,
  token?: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (!token?.trim()) throw new Error('需要访问令牌');
  return host === 'gitee'
    ? gt.getGiteeStarred(owner, name, token, signal)
    : gh.getGithubStarred(owner, name, token, signal);
}

export async function setRepoStarred(
  host: Host,
  owner: string,
  name: string,
  starred: boolean,
  token?: string,
  signal?: AbortSignal,
): Promise<void> {
  if (!token?.trim()) throw new Error('需要访问令牌');
  if (host === 'gitee') return gt.setGiteeStarred(owner, name, starred, token, signal);
  return gh.setGithubStarred(owner, name, starred, token, signal);
}
