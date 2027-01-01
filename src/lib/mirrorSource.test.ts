import { afterEach, describe, expect, it, vi } from 'vitest';
import websiteMirrors from '../../website/mirrors.json?raw';
import websiteMirrorsSignature from '../../website/mirrors.json.sig?raw';
import type { Mirror } from './types';
import { verifyMirrorSourceSignature } from './mirrorSignature';
import {
  DEFAULT_MIRROR_SOURCE_URL,
  MIRROR_SOURCE_RAW_URL,
  fetchMirrorSource,
  mergeRemoteMirrors,
  mirrorSourceCandidates,
  parseMirrorSource,
} from './mirrorSource';

function mirror(id: string, prefix: string, builtin = true): Mirror {
  return {
    id,
    name: id,
    host: prefix.replace(/^https:\/\//, '').replace(/\/$/, ''),
    note: 'test',
    prefix,
    latencyMs: 100,
    p50Ms: 120,
    builtin,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('mirror source subscription', () => {
  it('keeps the published website mirrors file valid', () => {
    const mirrors = parseMirrorSource(websiteMirrors);
    expect(mirrors.length).toBeGreaterThanOrEqual(5);
    expect(mirrors.every((item) => item.prefix.startsWith('https://'))).toBe(true);
  });

  it('verifies the published signature and rejects tampered content', async () => {
    const bytes = new TextEncoder().encode(websiteMirrors);
    await expect(verifyMirrorSourceSignature(bytes, websiteMirrorsSignature)).resolves.toBe(true);
    await expect(verifyMirrorSourceSignature(
      new TextEncoder().encode(`${websiteMirrors}\n`),
      websiteMirrorsSignature,
    )).resolves.toBe(false);
  });

  it('builds direct, raw, CDN and mirror candidates for the official source', () => {
    const urls = mirrorSourceCandidates(DEFAULT_MIRROR_SOURCE_URL, [mirror('proxy-a', 'https://a.example/')]);
    expect(urls[0]).toBe(DEFAULT_MIRROR_SOURCE_URL);
    expect(urls).toContain(MIRROR_SOURCE_RAW_URL);
    expect(urls.some((url) => url.startsWith('https://a.example/https://raw.githubusercontent.com/'))).toBe(true);
  });

  it('uses the first valid fallback when the primary source fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === MIRROR_SOURCE_RAW_URL) {
        return new Response(websiteMirrors, { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url === `${MIRROR_SOURCE_RAW_URL}.sig`) {
        return new Response(websiteMirrorsSignature, { status: 200, headers: { 'content-type': 'text/plain' } });
      }
      return new Response('unavailable', { status: 503 });
    }));

    const result = await fetchMirrorSource(DEFAULT_MIRROR_SOURCE_URL, [mirror('proxy-a', 'https://a.example/')]);
    expect(result.url).toBe(MIRROR_SOURCE_RAW_URL);
    expect(result.mirrors.length).toBeGreaterThanOrEqual(5);
  });

  it('replaces managed mirrors but preserves custom mirrors and direct fallback', () => {
    const current: Mirror[] = [
      { ...mirror('old-builtin', 'https://old.example/'), lastTestedAt: 123, lastTestOk: true, latencyMs: 77, preferred: true },
      mirror('custom-line', 'https://custom.example/', false),
      { ...mirror('direct', '', true), prefix: '', host: 'github.com' },
    ];
    const remote = [
      mirror('remote-old', 'https://old.example/'),
      mirror('remote-new', 'https://new.example/'),
    ];
    const result = mergeRemoteMirrors(current, remote);
    expect(result.count).toBe(2);
    expect(result.mirrors.map((item) => item.id)).toEqual(['old-builtin', 'remote-new', 'custom-line', 'direct']);
    expect(result.mirrors[0].lastTestOk).toBe(true);
    expect(result.mirrors[0].latencyMs).toBe(77);
    expect(result.mirrors[1].builtin).toBe(true);
    expect(result.mirrors[2].builtin).toBe(false);
  });

  it('keeps a custom mirror when a remote entry uses the same prefix', () => {
    const current: Mirror[] = [
      mirror('my-proxy', 'https://same.example/', false),
      { ...mirror('direct', '', true), prefix: '', host: 'github.com' },
    ];
    const result = mergeRemoteMirrors(current, [
      mirror('remote-same', 'https://same.example/'),
      mirror('remote-new', 'https://new.example/'),
    ]);
    expect(result.mirrors.map((item) => item.id)).toContain('my-proxy');
    expect(result.mirrors.filter((item) => item.prefix === 'https://same.example/')).toHaveLength(1);
    expect(result.mirrors.find((item) => item.id === 'my-proxy')?.builtin).toBe(false);
  });
});
