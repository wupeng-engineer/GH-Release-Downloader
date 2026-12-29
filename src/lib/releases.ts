import type { Release } from './types';

export interface VisibleReleases {
  releases: Release[];
  /** true when the repository only has pre-release versions and they are shown as a fallback. */
  prereleaseFallback: boolean;
}

/**
 * Apply the "含预发布" preference. Drafts are never public releases.
 * When a repository has no stable release at all, pre-release versions are
 * shown anyway instead of presenting an empty release list.
 */
export function resolveVisibleReleases(releases: Release[], includePrerelease: boolean): VisibleReleases {
  const all = releases
    .filter((release) => !release.draft)
    .slice()
    .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
  const filtered = includePrerelease ? all : all.filter((release) => !release.prerelease);
  if (filtered.length > 0 || all.length === 0) {
    return { releases: filtered, prereleaseFallback: false };
  }
  return { releases: all, prereleaseFallback: true };
}
