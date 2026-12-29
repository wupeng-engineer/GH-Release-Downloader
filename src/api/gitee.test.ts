import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGiteeReleases, getGiteeStarred, setGiteeStarred } from './gitee';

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

  it('uses the authenticated star endpoints and keeps the access token in the query only for Gitee', async () => {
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
    expect(check.searchParams.get('access_token')).toBe('gitee-token');
    expect(requests[0].auth).toBe('token gitee-token');

    await setGiteeStarred('owner', 'repo', true, 'gitee-token');
    expect(requests[2].method).toBe('PUT');
  });
});
