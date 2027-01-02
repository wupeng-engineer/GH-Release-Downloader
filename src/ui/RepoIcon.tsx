import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { normalizeAvatarUrl } from '../lib/platform';
import { repoIconUrls } from '../lib/repoIcon';
import { Icon } from './Icon';

interface RepoIconProps {
  owner: string;
  name: string;
  homepage?: string;
  /** Existing generic icon used when no repository/owner image can be loaded. */
  icon: string;
  avatarUrl?: string;
  /** Local initials or another glyph shown behind the image and on failure. */
  fallback?: ReactNode;
  className?: string;
  size?: number;
}

/**
 * Prefer the app icon shipped inside the repository, then the owner avatar.
 * A generic glyph or initials stay visible if every candidate fails.
 */
export function RepoIcon({
  owner,
  name,
  homepage,
  icon,
  avatarUrl,
  fallback,
  className = '',
  size = 24,
}: RepoIconProps) {
  const sources = useMemo(() => {
    const raw = repoIconUrls(owner, name, homepage);
    if (avatarUrl) raw.push(avatarUrl);
    return [...new Set(
      raw.map(normalizeAvatarUrl).filter((url): url is string => Boolean(url)),
    )];
  }, [owner, name, homepage, avatarUrl]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setAttempt(0);
  }, [sources]);

  const src = sources[attempt];
  return (
    <span className={`repo-icon ${className}`.trim()} aria-hidden="true">
      <span className="repo-icon-fallback">{fallback ?? <Icon name={icon} size={size} />}</span>
      {src ? (
        <img
          key={src}
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setAttempt((current) => current + 1)}
        />
      ) : null}
    </span>
  );
}
