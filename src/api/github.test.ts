import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGithubReleases } from './github';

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
