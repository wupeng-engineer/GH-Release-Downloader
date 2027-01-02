function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function trustedHomepage(owner: string, name: string, homepage: string | undefined): URL | null {
  const value = homepage?.trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase();
    const ownerSlug = slug(owner);
    const nameSlug = slug(name);
    const trusted =
      host.endsWith('.github.io')
      || host === 'github.io'
      || (ownerSlug.length > 0 && host.includes(ownerSlug))
      || (nameSlug.length > 0 && host.includes(nameSlug));
    return trusted ? url : null;
  } catch {
    return null;
  }
}

const ICON_PATHS = [
  'favicon.svg',
  'favicon.ico',
  'apple-touch-icon.png',
  'assets/app-icon.png',
  'assets/icon.png',
  'assets/logo.png',
  'icon.png',
  'logo.png',
];

/**
 * GitHub and Gitee have no standard repository-icon API. Use the project's own
 * webpage favicon/icon when that page belongs to the owner/repo, and otherwise
 * leave the caller to fall back to the owner avatar.
 */
export function repoIconUrls(owner: string, name: string, homepage?: string): string[] {
  const page = trustedHomepage(owner, name, homepage);
  if (!page) return [];
  const out: string[] = [];
  const directory = page.pathname.endsWith('/')
    ? page
    : new URL(`${page.pathname}/`, page.origin);
  for (const path of ICON_PATHS) {
    out.push(new URL(path, directory).href);
  }
  // Sites sometimes keep the favicon only at the origin root.
  for (const path of ICON_PATHS.slice(0, 3)) {
    out.push(new URL(path, page.origin).href);
  }
  return [...new Set(out)];
}
