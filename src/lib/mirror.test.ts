import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MIRRORS,
  buildRouteOrder,
  exportMirrorsJson,
  latencyTone,
  latestMirrorTestAt,
  nextMirror,
  normalizeMirrorPrefix,
  normalizeMirrors,
  parseMirrorsImport,
  probeMirror,
  refreshBuiltinMirrors,
  rewriteUrl,
  validateMirrorSource,
} from './mirror';

describe('mirror routing', () => {
  it('rewrites urls through proxies and keeps direct unchanged', () => {
    const url = 'https://github.com/2dust/v2rayN/releases/download/7.12.0/v2rayN-windows-64.zip';
    expect(rewriteUrl(url, 'sina-dev')).toBe(`https://sina.dev/${url}`);
    expect(rewriteUrl(url, 'direct')).toBe(url);
    const already = `https://sina.dev/${url}`;
    expect(rewriteUrl(already, 'sina-dev')).toBe(already);
    expect(rewriteUrl('github.com/a/b', 'ghproxy-monkeyray')).toBe('https://ghproxy.monkeyray.net/https://github.com/a/b');
  });

  it('orders routes by latency with pinned mirror first', () => {
    expect(buildRouteOrder('auto').map((m) => m.id)).toEqual(['gh-proxy-gdpicp', 'gh-monlor', 'sina-dev', 'direct']);
    expect(buildRouteOrder('sina-dev').map((m) => m.id)).toEqual(['sina-dev', 'gh-proxy-gdpicp', 'gh-monlor', 'direct']);
    expect(nextMirror('gh-proxy-gdpicp', 'auto')).toBe('gh-monlor');
    expect(nextMirror('direct', 'auto')).toBeNull();
    expect(nextMirror('sina-dev', 'sina-dev')).toBe('gh-proxy-gdpicp');
  });

  it('classifies latency and validates mirror source', () => {
    expect(latencyTone(120)).toBe('good');
    expect(latencyTone(300)).toBe('mid');
    expect(latencyTone(500)).toBe('bad');
    expect(validateMirrorSource('')).toBe(true);
    expect(validateMirrorSource('https://example.com/mirrors.json')).toBe(true);
    expect(validateMirrorSource('file:///etc/passwd')).toBe(false);
    expect(DEFAULT_MIRRORS).toHaveLength(7);
  });

  it('requires HTTPS mirror prefixes except loopback hosts', () => {
    expect(normalizeMirrorPrefix('https://gh-proxy.org')).toBe('https://gh-proxy.org/');
    expect(normalizeMirrorPrefix('http://gh-proxy.org/')).toBe('');
    expect(normalizeMirrorPrefix('https://user:pass@gh-proxy.org/')).toBe('');
    expect(normalizeMirrorPrefix('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080/');
    expect(normalizeMirrorPrefix('http://localhost:8080/mirror')).toBe('http://localhost:8080/mirror/');
  });

  it('keeps live probe fields and deprioritizes failed mirrors', () => {
    const mirrors = normalizeMirrors([
      { ...DEFAULT_MIRRORS[0], latencyMs: 50, lastTestedAt: 1000, lastTestOk: false, lastTestError: '超时' },
      { ...DEFAULT_MIRRORS[1], latencyMs: 300, lastTestedAt: 2000, lastTestOk: true },
    ]);
    expect(mirrors[0].lastTestOk).toBe(false);
    expect(mirrors[0].lastTestError).toBe('超时');
    expect(latestMirrorTestAt(mirrors)).toBe(2000);
    expect(buildRouteOrder('auto', mirrors).map((m) => m.id).slice(0, 2)).toEqual([DEFAULT_MIRRORS[1].id, DEFAULT_MIRRORS[0].id]);
  });

  it('probes a proxy with a ranged request and validates content', async () => {
    const seen: Array<{ url: string; range?: string; cacheControl?: string }> = [];
    const mirror = normalizeMirrors([{ ...DEFAULT_MIRRORS[0], prefix: 'https://example.test/' }])[0];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seen.push({
        url: String(input),
        range: headers.get('range') ?? undefined,
        cacheControl: headers.get('cache-control') ?? undefined,
      });
      return new Response('sha256  gh_2.63.2_linux_386.deb', { status: 200 });
    }) as typeof fetch;
    const result = await probeMirror(mirror, { fetchImpl, samples: 2, timeoutMs: 1000 });
    expect(result.ok).toBe(true);
    expect(result.latencyMs).toBeGreaterThan(0);
    expect(result.p50Ms).toBeGreaterThan(0);
    expect(seen).toHaveLength(2);
    expect(seen[0].url).toContain('https://example.test/https://github.com/cli/cli/releases/download/');
    expect(seen[0].range).toBe('bytes=0-2047');
    expect(seen[0].cacheControl).toBeUndefined();
  });

  it('reports failed probes and probes direct via GitHub API', async () => {
    const failed = await probeMirror(DEFAULT_MIRRORS[0], {
      samples: 1,
      timeoutMs: 1000,
      fetchImpl: (async () => { throw new Error('Failed to fetch'); }) as typeof fetch,
    });
    expect(failed).toMatchObject({ ok: false, error: '网络不可达' });

    let calledUrl = '';
    const direct = DEFAULT_MIRRORS.find((m) => m.id === 'direct')!;
    const ok = await probeMirror(direct, {
      samples: 1,
      timeoutMs: 1000,
      fetchImpl: (async (input: RequestInfo | URL) => {
        calledUrl = String(input);
        return new Response(JSON.stringify({ tag_name: 'v2.63.2' }), { status: 200 });
      }) as typeof fetch,
    });
    expect(ok.ok).toBe(true);
    expect(calledUrl).toBe('https://api.github.com/repos/cli/cli/releases/tags/v2.63.2');
  });

  it('exports an editable mirror JSON and imports it back with validation', () => {
    const exported = exportMirrorsJson(DEFAULT_MIRRORS);
    const parsed = JSON.parse(exported) as { format: string; mirrors: Array<{ name: string; prefix: string; note: string }> };
    expect(parsed.format).toBe('ghrd-mirrors');
    expect(parsed.mirrors).toHaveLength(6);
    expect(parsed.mirrors.some((m) => m.prefix === 'https://gh-proxy.gdpicp.top/')).toBe(true);

    const edited = {
      ...parsed,
      mirrors: [...parsed.mirrors, { name: 'My Mirror', prefix: 'https://mirror.example.com', note: '自建线路' }],
    };
    const result = parseMirrorsImport(JSON.stringify(edited), DEFAULT_MIRRORS);
    expect(result.count).toBe(7);
    expect(result.mirrors).toHaveLength(8);
    expect(result.mirrors.find((m) => m.name === 'My Mirror')).toMatchObject({
      prefix: 'https://mirror.example.com/',
      note: '自建线路',
    });
    expect(result.mirrors.some((m) => m.id === 'direct')).toBe(true);
    expect(result.mirrors.find((m) => m.prefix === 'https://sina.dev/')?.id).toBe('sina-dev');
  });

  it('refreshes retired built-in lines and keeps custom lines', () => {
    const legacy = normalizeMirrors([
      { id: 'gh-proxy', name: 'GH-Proxy', prefix: 'https://gh-proxy.com/', builtin: true },
      { id: 'ghfast', name: 'GHFast', prefix: 'https://ghfast.top/', builtin: true },
      { id: 'custom-keep', name: 'My Mirror', prefix: 'https://mirror.example.com/', builtin: false },
      { id: 'direct', name: 'GitHub 直连', prefix: '', builtin: true },
    ]);
    const refreshed = refreshBuiltinMirrors(legacy);
    expect(refreshed.some((m) => m.prefix === 'https://ghfast.top/')).toBe(false);
    expect(refreshed.some((m) => m.prefix === 'https://gh-proxy.gdpicp.top/')).toBe(true);
    expect(refreshed.find((m) => m.id === 'custom-keep')?.name).toBe('My Mirror');
    expect(refreshed.filter((m) => m.id === 'direct')).toHaveLength(1);
    expect(refreshed).toHaveLength(DEFAULT_MIRRORS.length + 1);
    expect(DEFAULT_MIRRORS.every((m) => m.id === 'direct' || m.prefix.startsWith('https://'))).toBe(true);
  });

  it('rejects malformed mirror import files with readable errors', () => {
    expect(() => parseMirrorsImport('{bad json')).toThrow('JSON 格式错误');
    expect(() => parseMirrorsImport('{"foo": 1}')).toThrow('未找到 mirrors 列表');
    expect(() => parseMirrorsImport('{"mirrors": []}')).toThrow('mirrors 列表为空');
    expect(() => parseMirrorsImport('{"mirrors": [{"name": "x", "prefix": "http://example.com"}]}')).toThrow('prefix 无效');
    expect(() =>
      parseMirrorsImport(
        JSON.stringify({
          mirrors: [
            { name: 'a', prefix: 'https://a.example' },
            { name: 'b', prefix: 'https://a.example' },
          ],
        }),
      ),
    ).toThrow('镜像前缀重复');
  });
});
