import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGithubReleases, getGithubStarred, listGithubOwnerRepos, mapGithubRepo, setGithubStarred } from './github';

function rawRelease(id: number) {
  return {
    id,
    tag_name: `v1.0.${id}`,
    name: `v1.0.${id}`,
    published_at: '2026-01-01T00:00:00Z',
    created_at: '2026-01-01T00:00:00Z',
    prerelease: false,
    draft: false,
    html_url: 'https://github.com/owner/repo/releases/tag/x',
    assets: [],
  };
}

describe('github releases pagination', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads every page and skips duplicate release ids', async () => {
    const pages: Record<number, unknown[]> = {
      1: Array.from({ length: 100 }, (_, i) => rawRelease(i + 1)),
      2: [rawRelease(101), rawRelease(102), rawRelease(100)],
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

    const releases = await getGithubReleases('owner', 'repo', undefined, undefined, false);
    expect(releases).toHaveLength(102);
    expect(urls).toHaveLength(2);
    expect(new URL(urls[0]).searchParams.get('per_page')).toBe('100');
    expect(new URL(urls[1]).searchParams.get('page')).toBe('2');
  });

  it('keeps the first page when a later page request fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.searchParams.get('page') === '2') throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify(Array.from({ length: 100 }, (_, i) => rawRelease(i + 1))), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }));

    const releases = await getGithubReleases('owner', 'repo', undefined, undefined, false);
    expect(releases).toHaveLength(100);
  });
});

describe('github repository star', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the current account star state from the check endpoint', async () => {
    const urls: string[] = [];
    const auth: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      urls.push(String(input));
      auth.push(new Headers(init?.headers).get('Authorization') ?? '');
      const starred = urls.length === 1;
      return new Response(null, { status: starred ? 204 : 404 });
    }));

    await expect(getGithubStarred('owner', 'repo', 'token-1')).resolves.toBe(true);
    await expect(getGithubStarred('owner', 'repo', 'token-1')).resolves.toBe(false);
    expect(urls[0]).toBe('https://api.github.com/user/starred/owner/repo');
    expect(auth).toEqual(['Bearer token-1', 'Bearer token-1']);
  });

  it('stars and unstars with PUT / DELETE and accepts 304 as already in sync', async () => {
    const methods: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      methods.push(init?.method ?? 'GET');
      return new Response(null, { status: methods.length === 1 ? 204 : 304 });
    }));

    await setGithubStarred('owner', 'repo', true, 'token-1');
    await setGithubStarred('owner', 'repo', false, 'token-1');
    expect(methods).toEqual(['PUT', 'DELETE']);
  });

  it('reports auth failures instead of silently flipping the UI', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ message: 'Resource not accessible by integration' }),
      { status: 403, headers: { 'content-type': 'application/json' } },
    )));

    await expect(setGithubStarred('owner', 'repo', true, 'token-1'))
      .rejects.toThrow('Resource not accessible by integration');
  });
});

describe('github repository mapping', () => {
  it('keeps the owner avatar URL for subscription cards', () => {
    const repo = mapGithubRepo({
      id: 7,
      name: 'demo',
      full_name: 'owner/demo',
      owner: { login: 'owner', avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
      homepage: 'https://owner.github.io/demo/',
    });
    expect(repo.avatarUrl).toBe('https://avatars.githubusercontent.com/u/1?v=4');
    expect(repo.homepage).toBe('https://owner.github.io/demo/');
  });
});

describe('github owner repositories', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads a user public page and reports Link-based pagination', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return new Response(JSON.stringify([{
        id: 1,
        name: 'repo',
        full_name: 'owner/repo',
        owner: { login: 'owner' },
        description: 'demo',
      }]), {
        status: 200,
        headers: {
          'content-type': 'application/json',
          link: '<https://api.github.com/user/1/repos?page=2>; rel="next", <https://api.github.com/user/1/repos?page=9>; rel="last"',
        },
      });
    }));

    const page = await listGithubOwnerRepos('owner', 1, 100);
    expect(page.items[0].fullName).toBe('owner/repo');
    expect(page.total).toBeNull();
    expect(page.hasMore).toBe(true);
    const url = new URL(urls[0]);
    expect(url.pathname).toBe('/users/owner/repos');
    expect(url.searchParams.get('per_page')).toBe('100');
    expect(url.searchParams.get('sort')).toBe('updated');
  });

  it('falls back to the organization endpoint after a user endpoint 404', async () => {
    const paths: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      paths.push(url.pathname);
      if (url.pathname.startsWith('/users/')) {
        return new Response('{"message":"Not Found"}', {
          status: 404,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify([{
        id: 2,
        name: 'project',
        full_name: 'acme/project',
        owner: { login: 'acme' },
      }]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }));

    const page = await listGithubOwnerRepos('acme', 1, 100);
    expect(paths).toEqual(['/users/acme/repos', '/orgs/acme/repos']);
    expect(page.items[0].fullName).toBe('acme/project');
    expect(page.hasMore).toBe(false);
  });
});
