import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getGiteeRepo,
  getGiteeReleases,
  getGiteeStarred,
  listGiteeOrgRepos,
  listGiteeOwnerRepos,
  listGiteeUserRepos,
  mapGiteeRepo,
  searchGiteeRepos,
  searchGiteeIndexRepos,
  setGiteeStarred,
  verifyGiteeRepoAccess,
} from './gitee';
import { searchRepos } from './index';

function rawRelease(id: number) {
  return {
    id,
    tag_name: `v1.0.${id}`,
    name: `v1.0.${id}`,
    created_at: '2026-01-01T00:00:00Z',
    released_at: '2026-01-01T00:00:00Z',
    prerelease: false,
    html_url: 'https://gitee.com/owner/repo/releases/tag/x',
    assets: [],
  };
}

describe('gitee releases pagination', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads subsequent pages', async () => {
    const pages: Record<number, unknown[]> = {
      1: Array.from({ length: 20 }, (_, i) => rawRelease(i + 1)),
      2: [rawRelease(21), rawRelease(22)],
    };
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      urls.push(url.toString());
      const page = Number(url.searchParams.get('page') ?? '1');
      return new Response(JSON.stringify(pages[page] ?? []), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }));

    const releases = await getGiteeReleases('owner', 'repo');
    expect(releases).toHaveLength(22);
    expect(urls).toHaveLength(2);
    expect(new URL(urls[1]).searchParams.get('page')).toBe('2');
  });
});

describe('gitee repository star', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses header auth for Gitee star endpoints', async () => {
    const requests: Array<{ url: string; method: string; auth: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      requests.push({
        url: url.toString(),
        method: init?.method ?? 'GET',
        auth: new Headers(init?.headers).get('Authorization') ?? '',
      });
      const method = init?.method ?? 'GET';
      const status = method === 'GET' ? (requests.length === 1 ? 204 : 404) : 204;
      return new Response(null, { status });
    }));

    await expect(getGiteeStarred('owner', 'repo', 'gitee-token')).resolves.toBe(true);
    await expect(getGiteeStarred('owner', 'repo', 'gitee-token')).resolves.toBe(false);
    const check = new URL(requests[0].url);
    expect(check.origin).toBe('https://gitee.com');
    expect(check.pathname).toBe('/api/v5/user/starred/owner/repo');
    expect(check.searchParams.has('access_token')).toBe(false);
    expect(requests[0].auth).toBe('token gitee-token');

    await setGiteeStarred('owner', 'repo', true, 'gitee-token');
    expect(requests[2].method).toBe('PUT');
  });

  it('falls back to the query token when Gitee rejects header auth', async () => {
    const requests: URL[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requests.push(url);
      if (!url.searchParams.has('access_token')) {
        return new Response('{"message":"401 Unauthorized"}', {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(null, { status: 204 });
    }));

    await expect(getGiteeStarred('owner', 'repo', 'gitee-token')).resolves.toBe(true);
    expect(requests).toHaveLength(2);
    expect(requests[0].searchParams.has('access_token')).toBe(false);
    expect(requests[1].searchParams.get('access_token')).toBe('gitee-token');
  });
});

describe('gitee repository search', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('requires a token for repository search', async () => {
    await expect(searchGiteeRepos('react', 1, 20, undefined))
      .rejects.toThrow('Gitee 仓库搜索需要配置个人访问令牌');
  });

  it('reads total_count and sends the plain keyword with the token', async () => {
    const requests: Array<{ url: URL; auth: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      requests.push({ url, auth: new Headers(init?.headers).get('Authorization') ?? '' });
      return new Response(JSON.stringify([{
        id: 1,
        full_name: 'owner/repo',
        name: 'repo',
        owner: { login: 'owner' },
        description: 'demo',
        stargazers_count: 12,
        language: 'TypeScript',
      }]), {
        status: 200,
        headers: { 'content-type': 'application/json', total_count: '42' },
      });
    }));

    const result = await searchGiteeRepos('react', 1, 20, 'gitee-token');
    expect(result.total).toBe(42);
    expect(result.items[0].owner).toBe('owner');
    expect(requests[0].url.searchParams.get('q')).toBe('react');
    expect(requests[0].url.searchParams.get('access_token')).toBe('gitee-token');
    expect(requests[0].url.searchParams.get('sort')).toBe('stars_count');
    expect(requests[0].url.searchParams.get('order')).toBe('desc');
    expect(requests[0].auth).toBe('token gitee-token');
  });

  it('lists a user public repositories without exposing the access token in the URL', async () => {
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requests.push(url.toString());
      return new Response(JSON.stringify([{
        id: 2,
        full_name: 'owner/repo',
        name: 'repo',
        owner: { login: 'owner' },
      }]), {
        status: 200,
        headers: { 'content-type': 'application/json', total_count: '3' },
      });
    }));

    const result = await listGiteeUserRepos('owner', 1, 20);
    expect(result.total).toBe(3);
    expect(requests[0]).toContain('/api/v5/users/owner/repos');
    expect(requests[0]).not.toContain('access_token');
  });

  it('lists organization repositories without exposing the token in the URL', async () => {
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requests.push(url.toString());
      return new Response(JSON.stringify([{
        id: 3,
        full_name: 'dromara/sa-token',
        name: 'sa-token',
        owner: { login: 'dromara' },
        language: 'Java',
      }]), {
        status: 200,
        headers: { 'content-type': 'application/json', total_count: '95' },
      });
    }));

    const result = await listGiteeOrgRepos('dromara', 1, 100, 'gitee-token');
    expect(result.total).toBe(95);
    expect(requests[0]).toContain('/api/v5/orgs/dromara/repos');
    expect(requests[0]).not.toContain('access_token');
  });

  it('falls back to query auth for organization listings when needed', async () => {
    const requests: URL[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requests.push(url);
      if (!url.searchParams.has('access_token')) {
        return new Response('{"message":"401 Unauthorized"}', {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify([{
        id: 3,
        full_name: 'dromara/sa-token',
        name: 'sa-token',
        owner: { login: 'dromara' },
      }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }));

    const result = await listGiteeOrgRepos('dromara', 1, 100, 'gitee-token');
    expect(result.items).toHaveLength(1);
    expect(requests).toHaveLength(2);
    expect(requests[0].searchParams.has('access_token')).toBe(false);
    expect(requests[1].searchParams.get('access_token')).toBe('gitee-token');
  });

  it('falls back to organization repositories for an owner with no user endpoint', async () => {
    const paths: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      paths.push(url.pathname);
      if (url.pathname.startsWith('/api/v5/users/')) {
        return new Response('{"message":"404 Not Found"}', {
          status: 404,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify([{
        id: 6,
        full_name: 'acme/project',
        name: 'project',
        owner: { login: 'acme' },
      }]), {
        status: 200,
        headers: { 'content-type': 'application/json', total_count: '95' },
      });
    }));

    const page = await listGiteeOwnerRepos('acme', 1, 100);
    expect(paths).toEqual(['/api/v5/users/acme/repos', '/api/v5/orgs/acme/repos']);
    expect(page.items[0].fullName).toBe('acme/project');
    expect(page.total).toBe(95);
    expect(page.hasMore).toBe(false);
  });

  it('uses header auth for repository detail requests', async () => {
    const requests: Array<{ url: string; auth: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      requests.push({ url: url.toString(), auth: new Headers(init?.headers).get('Authorization') ?? '' });
      return new Response(JSON.stringify({
        id: 4,
        full_name: 'owner/repo',
        name: 'repo',
        owner: { login: 'owner' },
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }));

    await getGiteeRepo('owner', 'repo', 'gitee-token');
    expect(requests[0].url).toContain('/api/v5/repos/owner/repo');
    expect(requests[0].url).not.toContain('access_token');
    expect(requests[0].auth).toBe('token gitee-token');
  });

  it('falls back to the query token for repository detail when needed', async () => {
    const requests: URL[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      requests.push(url);
      if (!url.searchParams.has('access_token')) {
        return new Response('{"message":"401 Unauthorized"}', {
          status: 401,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({
        id: 4,
        full_name: 'owner/repo',
        name: 'repo',
        owner: { login: 'owner' },
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }));

    const repo = await getGiteeRepo('owner', 'repo', 'gitee-token');
    expect(repo.fullName).toBe('owner/repo');
    expect(requests).toHaveLength(2);
    expect(requests[0].searchParams.has('access_token')).toBe(false);
    expect(requests[1].searchParams.get('access_token')).toBe('gitee-token');
  });

  it('detects whether a token can read repositories', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })));
    await expect(verifyGiteeRepoAccess('gitee-token')).resolves.toBe(true);

    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"message":"401 Unauthorized"}', {
      status: 401,
      headers: { 'content-type': 'application/json' },
    })));
    await expect(verifyGiteeRepoAccess('bad-token')).resolves.toBe(false);
  });

  it('uses full_name for the repository route when owner.login is unrelated', () => {
    const repo = mapGiteeRepo({
      id: 5,
      full_name: 'apache/dubbo',
      name: 'Dubbo',
      owner: { login: 'starryc', avatar_url: 'https://foruda.gitee.com/avatar/starryc.png' },
      description: 'demo',
    });
    expect(repo.owner).toBe('apache');
    expect(repo.name).toBe('dubbo');
    expect(repo.id).toBe('gitee:apache/dubbo');
    expect(repo.avatarUrl).toBe('https://gitee.com/apache.png');
  });

  it('uses the API owner avatar when the login matches the namespace', () => {
    const repo = mapGiteeRepo({
      id: 6,
      full_name: 'alice/demo',
      name: 'demo',
      owner: { login: 'alice', avatar_url: 'https://foruda.gitee.com/avatar/alice.png' },
      homepage: 'https://alice.github.io/demo/',
    });
    expect(repo.avatarUrl).toBe('https://foruda.gitee.com/avatar/alice.png');
    expect(repo.homepage).toBe('https://alice.github.io/demo/');
  });

  it('queries the public Gitee search index and maps its hits', async () => {
    const requests: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      requests.push(String(input));
      return new Response(JSON.stringify({
        hits: {
          total: { value: 200, relation: 'gte' },
          hits: [
            {
              fields: {
                title: ['fasiondog/hikyuu'],
                url: ['https://gitee.com/fasiondog/hikyuu'],
                description: ['量化交易框架'],
                'count.star': [2346],
                langs: ['C++', 'Lua'],
                license: ['Apache-2.0'],
                last_push_at: ['2026-12-30 04:55:33'],
              },
            },
            {
              fields: {
                title: ['VNoteX/vnote'],
                url: ['https://gitee.com/vnotex/vnote'],
                description: ['A pleasant note-taking platform'],
                'count.star': [486],
                langs: ['C++'],
              },
            },
          ],
        },
      }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }));

    const result = await searchGiteeIndexRepos('a', 1, 20);
    const request = new URL(requests[0]);
    expect(request.hostname).toBe('api.indexea.com');
    expect(request.pathname).toContain('/v1/search/widget/wong1slagnlmzwvsu5ya');
    expect(request.searchParams.get('query')).toBe('1048');
    expect(request.searchParams.get('q')).toBe('a');
    expect(request.searchParams.get('from')).toBe('0');
    expect(request.searchParams.get('size')).toBe('20');
    expect(request.searchParams.has('access_token')).toBe(false);
    expect(result.total).toBe(200);
    expect(result.incomplete).toBe(true);
    expect(result.items).toHaveLength(2);
    expect(result.items[0].owner).toBe('fasiondog');
    expect(result.items[0].name).toBe('hikyuu');
    expect(result.items[0].stars).toBe(2346);
    expect(result.items[0].language).toBe('C++');
    expect(result.items[1].owner).toBe('vnotex');
  });

  it('uses the public index as the first Gitee keyword search source', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      hits: {
        total: { value: 1, relation: 'eq' },
        hits: [{
          fields: {
            title: ['owner/repo'],
            url: ['https://gitee.com/owner/repo'],
            'count.star': [12],
          },
        }],
      },
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })));

    const result = await searchRepos('gitee', 'repo', 'all', 1, 20, {});
    expect(result.source).toBe('gitee-index');
    expect(result.items[0].fullName).toBe('owner/repo');
  });
});
