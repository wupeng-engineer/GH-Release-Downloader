import { describe, expect, it } from 'vitest';
import { DEFAULT_MIRRORS, buildRouteOrder, latencyTone, nextMirror, normalizeMirrorPrefix, rewriteUrl, validateMirrorSource } from './mirror';

describe('mirror routing', () => {
  it('rewrites urls through proxies and keeps direct unchanged', () => {
    const url = 'https://github.com/2dust/v2rayN/releases/download/7.12.0/v2rayN-windows-64.zip';
    expect(rewriteUrl(url, 'gh-proxy')).toBe(`https://gh-proxy.com/${url}`);
    expect(rewriteUrl(url, 'direct')).toBe(url);
    const already = `https://gh-proxy.com/${url}`;
    expect(rewriteUrl(already, 'gh-proxy')).toBe(already);
    expect(rewriteUrl('github.com/a/b', 'ghproxy-net')).toBe('https://ghproxy.net/https://github.com/a/b');
  });

  it('orders routes by latency with pinned mirror first', () => {
    expect(buildRouteOrder('auto').map((m) => m.id)).toEqual(['gh-proxy', 'ghfast', 'ghfast-cc', 'direct']);
    expect(buildRouteOrder('gitmirror').map((m) => m.id)).toEqual(['gitmirror', 'gh-proxy', 'ghfast', 'direct']);
    expect(nextMirror('gh-proxy', 'auto')).toBe('ghfast');
    expect(nextMirror('direct', 'auto')).toBeNull();
    expect(nextMirror('gitmirror', 'gitmirror')).toBe('gh-proxy');
  });

  it('classifies latency and validates mirror source', () => {
    expect(latencyTone(120)).toBe('good');
    expect(latencyTone(300)).toBe('mid');
    expect(latencyTone(500)).toBe('bad');
    expect(validateMirrorSource('')).toBe(true);
    expect(validateMirrorSource('https://example.com/mirrors.json')).toBe(true);
    expect(validateMirrorSource('file:///etc/passwd')).toBe(false);
    expect(DEFAULT_MIRRORS).toHaveLength(9);
  });

  it('requires HTTPS mirror prefixes except loopback hosts', () => {
    expect(normalizeMirrorPrefix('https://ghfast.top')).toBe('https://ghfast.top/');
    expect(normalizeMirrorPrefix('http://ghfast.top/')).toBe('');
    expect(normalizeMirrorPrefix('https://user:pass@ghfast.top/')).toBe('');
    expect(normalizeMirrorPrefix('http://127.0.0.1:8080')).toBe('http://127.0.0.1:8080/');
    expect(normalizeMirrorPrefix('http://localhost:8080/mirror')).toBe('http://localhost:8080/mirror/');
  });
});
