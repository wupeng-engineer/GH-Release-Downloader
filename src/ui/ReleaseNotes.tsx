import { useMemo } from 'react';
import { renderMarkdown } from '../lib/markdown';
import { Icon } from './Icon';

interface ReleaseNotesProps {
  body?: string | null;
  /** Base URL used to resolve relative links inside the release notes. */
  baseUrl?: string;
}

/**
 * Sanitized Release notes from GitHub/Gitee. Long notes stay inside a bounded
 * scroll area so they never bury the asset list or download actions.
 */
export function ReleaseNotes({ body, baseUrl }: ReleaseNotesProps) {
  const markdown = (body ?? '').trim();
  const html = useMemo(() => renderMarkdown(markdown, baseUrl), [markdown, baseUrl]);

  if (!markdown) {
    return (
      <div className="release-notes release-notes--empty">
        <Icon name="file" size={14} />
        <span>该版本未附带版本日志</span>
      </div>
    );
  }

  return (
    <details className="release-notes">
      <summary>
        <span className="release-notes-title"><Icon name="file" size={14} />版本日志</span>
        <span className="release-notes-hint">
          <span className="release-notes-closed">展开</span>
          <span className="release-notes-open">收起</span>
        </span>
      </summary>
      <div
        className="release-notes-body md-body"
        tabIndex={0}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </details>
  );
}
