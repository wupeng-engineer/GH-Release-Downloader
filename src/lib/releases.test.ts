import { describe, expect, it } from 'vitest';
import { resolveVisibleReleases } from './releases';
import type { Release } from './types';

function release(tag: string, publishedAt: string, extra: Partial<Release> = {}): Release {
  return {
    id: tag,
    tag,
    name: tag,
    publishedAt,
    prerelease: false,
    draft: false,
    body: '',
    htmlUrl: '',
    assets: [],
    ...extra,
  };
}

describe('release visibility', () => {
  it('hides pre-release versions when stable releases exist and the option is off', () => {
    const result = resolveVisibleReleases(
      [
        release('v1.0.0', '2026-01-01T00:00:00Z'),
        release('v2.0.0-beta.1', '2026-02-01T00:00:00Z', { prerelease: true }),
      ],
      false,
    );
    expect(result.releases.map((r) => r.tag)).toEqual(['v1.0.0']);
    expect(result.prereleaseFallback).toBe(false);
  });

  it('shows pre-release versions when the repository has no stable release', () => {
    const result = resolveVisibleReleases(
      [
        release('v0.9.0-rc.1', '2026-01-01T00:00:00Z', { prerelease: true }),
        release('v1.0.0-beta.1', '2026-02-01T00:00:00Z', { prerelease: true }),
      ],
      false,
    );
    expect(result.releases.map((r) => r.tag)).toEqual(['v1.0.0-beta.1', 'v0.9.0-rc.1']);
    expect(result.prereleaseFallback).toBe(true);
  });

  it('includes pre-release versions when enabled, never shows drafts, and sorts newest first', () => {
    const result = resolveVisibleReleases(
      [
        release('v1.0.0', '2026-01-01T00:00:00Z'),
        release('v1.1.0', '2026-03-01T00:00:00Z'),
        release('v2.0.0-beta.1', '2026-02-01T00:00:00Z', { prerelease: true }),
        release('v9.9.9', '2026-04-01T00:00:00Z', { draft: true }),
      ],
      true,
    );
    expect(result.releases.map((r) => r.tag)).toEqual(['v1.1.0', 'v2.0.0-beta.1', 'v1.0.0']);
    expect(result.prereleaseFallback).toBe(false);
  });

  it('returns empty when there are no releases', () => {
    expect(resolveVisibleReleases([], false)).toEqual({ releases: [], prereleaseFallback: false });
  });
});
