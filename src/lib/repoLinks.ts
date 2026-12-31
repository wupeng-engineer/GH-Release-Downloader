import type { Host } from './types';

export interface RepoLinkContext {
  host: Host;
  owner: string;
  name: string;
  branch: string;
}

export interface RepoContentLink {
  kind: 'file' | 'dir';
  path: string;
}

const CONTENT_HOSTS: Record<Host, string> = {
  github: 'github.com',
  gitee: 'gitee.com',
};

function decodePart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/**
 * Recognize a blob/tree/raw URL that points at content in the same repository
 * and branch as the currently previewed Markdown file.
 *
 * Other repository URLs, external sites, anchors and mail links return null.
 */
export function parseRepoContentLink(href: string, context: RepoLinkContext): RepoContentLink | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== CONTENT_HOSTS[context.host]) return null;

  const segments = url.pathname.split('/').filter(Boolean).map(decodePart);
  if (segments.length < 4) return null;
  if (segments[0].toLowerCase() !== context.owner.toLowerCase()) return null;
  if (segments[1].toLowerCase() !== context.name.toLowerCase()) return null;

  const action = segments[2].toLowerCase();
  if (action !== 'blob' && action !== 'tree' && action !== 'raw') return null;

  const branchParts = context.branch.split('/').filter(Boolean).map(decodePart);
  if (branchParts.length === 0) return null;
  const branchSegments = segments.slice(3, 3 + branchParts.length);
  if (branchSegments.length !== branchParts.length) return null;
  if (!branchSegments.every((part, index) => part === branchParts[index])) return null;

  const path = segments.slice(3 + branchParts.length).join('/');
  const trailingSlash = url.pathname.endsWith('/');
  const kind: RepoContentLink['kind'] = action === 'tree' || trailingSlash || !path ? 'dir' : 'file';
  return { kind, path };
}
