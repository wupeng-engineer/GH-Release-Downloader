import { useEffect, useState, type ReactNode } from 'react';
import { normalizeAvatarUrl } from '../lib/platform';

interface RepoAvatarProps {
  /** Owner/org avatar URL from the repository API. */
  src?: string;
  /** Local glyph used when no avatar is stored or the image cannot be loaded. */
  fallback: ReactNode;
  /** Existing avatar container style, e.g. rr-icon / dsk-fav-glyph / hero-avatar. */
  className?: string;
}

export function RepoAvatar({ src, fallback, className = '' }: RepoAvatarProps) {
  const safeSrc = normalizeAvatarUrl(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [safeSrc]);

  return (
    <span className={`repo-avatar ${className}`.trim()} aria-hidden="true">
      {safeSrc && !failed ? (
        <img
          src={safeSrc}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : fallback}
    </span>
  );
}
