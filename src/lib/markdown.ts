import { Marked, type Tokens } from 'marked';
import DOMPurify from 'dompurify';

function isAbsolute(url: string): boolean {
  return /^(https?:|data:|mailto:|#)/i.test(url);
}

function resolveUrl(url: string, baseUrl?: string): string {
  if (!baseUrl || isAbsolute(url)) return url;
  try {
    return new URL(url, baseUrl).href;
  } catch {
    return url;
  }
}

export function renderMarkdown(markdown: string, baseUrl?: string, imageBaseUrl?: string): string {
  if (!markdown.trim()) return '';
  const marked = new Marked({
    gfm: true,
    breaks: false,
    walkTokens(token) {
      const t = token as Tokens.Link | Tokens.Image;
      if (token.type === 'link' && t.href) {
        t.href = resolveUrl(t.href, baseUrl);
      } else if (token.type === 'image' && t.href) {
        t.href = resolveUrl(t.href, imageBaseUrl ?? baseUrl);
      }
    },
  });
  const raw = marked.parse(markdown, { async: false }) as string;
  const sanitized = DOMPurify.sanitize(raw, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel', 'loading', 'decoding', 'referrerpolicy', 'align'],
    FORBID_TAGS: ['style', 'script', 'iframe', 'form'],
    FORBID_ATTR: ['style', 'onerror', 'onclick', 'onload'],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|[#/]|data:image\/(?:png|jpe?g|gif|webp|avif);base64,)/i,
  });
  if (typeof DOMParser === 'undefined') return sanitized;
  const doc = new DOMParser().parseFromString(`<div id="md-root">${sanitized}</div>`, 'text/html');
  const root = doc.getElementById('md-root');
  if (!root) return sanitized;
  root.querySelectorAll('a').forEach((a) => {
    const href = a.getAttribute('href') || '';
    a.classList.add('md-link');
    if (/^https?:/i.test(href)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    }
  });
  root.querySelectorAll('img').forEach((img) => {
    img.classList.add('md-img');
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
    img.setAttribute('referrerpolicy', 'no-referrer');
  });
  root.querySelectorAll('table').forEach((table) => {
    table.classList.add('md-table');
    if (!table.parentElement?.classList.contains('md-table-wrap')) {
      const wrap = doc.createElement('div');
      wrap.className = 'md-table-wrap';
      table.parentNode?.insertBefore(wrap, table);
      wrap.appendChild(table);
    }
  });
  root.querySelectorAll('pre').forEach((pre) => {
    pre.classList.add('md-pre');
    const code = pre.querySelector('code');
    if (code) code.classList.add('md-code');
    const lang = Array.from(code?.classList ?? [])
      .map((c) => c.match(/^language-(.+)$/)?.[1])
      .find(Boolean);
    const wrap = doc.createElement('div');
    wrap.className = 'md-codeblock';
    pre.parentNode?.insertBefore(wrap, pre);
    wrap.appendChild(pre);
    if (lang) {
      const head = doc.createElement('div');
      head.className = 'md-codehead';
      const label = doc.createElement('span');
      label.className = 'md-codelang';
      label.textContent = lang;
      head.appendChild(label);
      wrap.insertBefore(head, pre);
    }
  });
  root.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    const span = doc.createElement('span');
    span.className = 'md-task' + (input.hasAttribute('checked') ? ' is-on' : '');
    span.textContent = input.hasAttribute('checked') ? '✓' : '';
    span.setAttribute('aria-hidden', 'true');
    input.replaceWith(span);
  });
  return root.innerHTML;
}

export function markdownToPlainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/[*_~>|-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface MarkdownHeading {
  level: number;
  text: string;
}

export function extractHeadings(markdown: string): MarkdownHeading[] {
  const out: MarkdownHeading[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const m = line.match(/^(#{1,4})\s+(.+?)\s*$/);
    if (m) out.push({ level: m[1].length, text: m[2].replace(/[*_`]/g, '') });
  }
  return out;
}

/** Pick a README variant (design shows a zh/en switcher). */
export function pickReadmeContent(files: Record<string, string>): { name: string; zh?: string; en?: string } {
  const names = Object.keys(files);
  const zhName = names.find((n) => /readme.*(zh|cn)/i.test(n) || /readme\.zh/i.test(n));
  const enName = names.find((n) => /readme(\.md|\.markdown)?$/i.test(n) && !/zh|cn/i.test(n));
  return {
    name: zhName || enName || names[0] || 'README.md',
    zh: zhName ? files[zhName] : enName ? files[enName] : undefined,
    en: enName ? files[enName] : undefined,
  };
}
