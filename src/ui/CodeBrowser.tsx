import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { store, useAppState } from '../state/store';
import type { Repo, RepoFileData, RepoTreeEntry } from '../lib/types';
import {
  base64ToBytes,
  languageLabel,
  parseDelimited,
  previewKind,
  type FilePreviewKind,
} from '../lib/filePreview';
import { renderMarkdown } from '../lib/markdown';
import { formatBytes } from '../lib/format';
import { parseRepoContentLink } from '../lib/repoLinks';
import { getBridge } from '../platform/bridge';
import { Icon } from './Icon';
import { ConfirmDialog } from './ConfirmDialog';

interface TreeNode {
  name: string;
  path: string;
  type: RepoTreeEntry['type'];
  children: TreeNode[];
}

function buildTree(entries: RepoTreeEntry[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', type: 'dir', children: [] };
  const dirs = new Map<string, TreeNode>();
  dirs.set('', root);
  const ensureDir = (path: string): TreeNode => {
    const existing = dirs.get(path);
    if (existing) return existing;
    const parts = path.split('/');
    const name = parts[parts.length - 1];
    const parentPath = parts.slice(0, -1).join('/');
    const parent = ensureDir(parentPath);
    const node: TreeNode = { name, path, type: 'dir', children: [] };
    parent.children.push(node);
    dirs.set(path, node);
    return node;
  };
  for (const entry of entries) {
    const parts = entry.path.split('/');
    const name = parts[parts.length - 1];
    if (!name) continue;
    if (entry.type === 'dir') {
      ensureDir(entry.path);
    } else {
      const parentPath = parts.slice(0, -1).join('/');
      const parent = ensureDir(parentPath);
      if (!parent.children.some((c) => c.path === entry.path)) {
        parent.children.push({ name, path: entry.path, type: entry.type, children: [] });
      }
    }
  }
  const sort = (node: TreeNode) => {
    node.children.sort((a, b) => {
      if (a.type === 'dir' && b.type !== 'dir') return -1;
      if (a.type !== 'dir' && b.type === 'dir') return 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
    for (const child of node.children) if (child.type === 'dir') sort(child);
  };
  sort(root);
  return root.children;
}

function TreeRow({
  node,
  depth,
  openDirs,
  selectedPath,
  onToggle,
  onPick,
}: {
  node: TreeNode;
  depth: number;
  openDirs: Set<string>;
  selectedPath: string | null;
  onToggle: (path: string) => void;
  onPick: (path: string) => void;
}) {
  if (node.type === 'dir') {
    const open = openDirs.has(node.path);
    return (
        <div className="code-tree-children">
        <button
          type="button"
          className="code-tree-row code-tree-dir"
          style={{ paddingLeft: 8 + depth * 14 }}
          onClick={() => onToggle(node.path)}
          aria-expanded={open}
        >
          <Icon name={open ? 'chevron-down' : 'chevron-right'} size={13} />
          <Icon name="folder" size={14} />
          <span className="code-tree-name">{node.name}</span>
        </button>
        {open && node.children.map((child) => (
          <TreeRow
            key={child.path}
            node={child}
            depth={depth + 1}
            openDirs={openDirs}
            selectedPath={selectedPath}
            onToggle={onToggle}
            onPick={onPick}
          />
        ))}
      </div>
    );
  }
  const selected = selectedPath === node.path;
  return (
    <button
      type="button"
      className={`code-tree-row code-tree-file${selected ? ' is-on' : ''}`}
      style={{ paddingLeft: 24 + depth * 14 }}
      onClick={() => onPick(node.path)}
      title={node.path}
    >
      <Icon name={node.type === 'submodule' ? 'link' : 'file'} size={13} />
      <span className="code-tree-name">{node.name}</span>
    </button>
  );
}

function sourceUrls(repo: Repo, branch: string, path: string) {
  const owner = encodeURIComponent(repo.owner);
  const name = encodeURIComponent(repo.name);
  const branchPath = branch.split('/').map(encodeURIComponent).join('/');
  const dir = path.split('/').slice(0, -1).join('/');
  const dirPrefix = dir ? `${dir.split('/').map(encodeURIComponent).join('/')}/` : '';
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  if (repo.host === 'gitee') {
    const blob = `https://gitee.com/${owner}/${name}/blob/${branchPath}/`;
    const raw = `https://gitee.com/${owner}/${name}/raw/${branchPath}/`;
    return { filePageUrl: blob + encodedPath, linkBase: blob + dirPrefix, imageBase: raw + dirPrefix };
  }
  const blob = `https://github.com/${owner}/${name}/blob/${branchPath}/`;
  const raw = `https://raw.githubusercontent.com/${owner}/${name}/${branchPath}/`;
  return { filePageUrl: blob + encodedPath, linkBase: blob + dirPrefix, imageBase: raw + dirPrefix };
}

function openExternalUrl(url: string): void {
  if (/^mailto:/i.test(url)) {
    if (typeof window !== 'undefined') window.location.href = url;
    return;
  }
  void getBridge().openExternal(url).catch(() => {
    if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    } else {
      store.pushToast('无法打开外部链接', 'warn');
    }
  });
}

const MAX_PREVIEW_CHARS = 400_000;
const MAX_PREVIEW_LINES = 3000;

function CodeLines({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const shown = lines.slice(0, MAX_PREVIEW_LINES);
  return (
    <div className="code-text-scroll">
      <div className="code-lines">
        {shown.map((line, i) => (
          <div className="code-line" key={i}>
            <span className="code-ln" aria-hidden="true">{i + 1}</span>
            <code className="code-src">{line || ' '}</code>
          </div>
        ))}
      </div>
      {lines.length > MAX_PREVIEW_LINES && (
        <div className="code-preview-note">内容较长，仅预览前 {MAX_PREVIEW_LINES} 行；可复制或下载查看完整文件。</div>
      )}
    </div>
  );
}

function FilePreview({
  file,
  repo,
  branch,
  onOpenDirectory,
}: {
  file: RepoFileData;
  repo: Repo;
  branch: string;
  onOpenDirectory: (path: string) => void;
}) {
  const kind: FilePreviewKind = previewKind(file.path, file.mime);
  const [htmlMode, setHtmlMode] = useState<'preview' | 'source'>('preview');
  const [blobUrl, setBlobUrl] = useState('');
  const [externalLink, setExternalLink] = useState<string | null>(null);
  const { filePageUrl, linkBase, imageBase } = useMemo(() => sourceUrls(repo, branch, file.path), [repo, branch, file.path]);

  useEffect(() => {
    let url = '';
    if (file.base64) {
      const bytes = base64ToBytes(file.base64);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      url = URL.createObjectURL(new Blob([copy.buffer], { type: file.mime || 'application/octet-stream' }));
    } else if (file.text != null) {
      url = URL.createObjectURL(new Blob([file.text], { type: file.mime || 'text/plain' }));
    }
    setBlobUrl(url);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);

  const text = file.text ?? '';
  const clipped = text.length > MAX_PREVIEW_CHARS;
  const shownText = clipped ? text.slice(0, MAX_PREVIEW_CHARS) : text;
  const markdownHtml = useMemo(
    () => (kind === 'markdown' ? renderMarkdown(shownText, linkBase, imageBase) : ''),
    [kind, shownText, linkBase, imageBase],
  );
  const jsonText = useMemo(() => {
    if (kind !== 'json') return shownText;
    try {
      return JSON.stringify(JSON.parse(shownText), null, 2);
    } catch {
      return shownText;
    }
  }, [kind, shownText]);
  const table = useMemo(() => {
    if (kind !== 'csv') return null;
    const tsv = file.path.toLowerCase().endsWith('.tsv');
    return parseDelimited(shownText, tsv ? '\t' : undefined);
  }, [kind, shownText, file.path]);

  const copy = () => {
    if (file.text == null) return;
    void navigator.clipboard?.writeText(file.text).then(
      () => store.pushToast('已复制文件内容'),
      () => store.pushToast('复制失败，请检查剪贴板权限', 'warn'),
    );
  };

  const showTextNotice = clipped && kind !== 'csv';
  const isTextKind = kind === 'markdown' || kind === 'json' || kind === 'html' || kind === 'xml' || kind === 'code' || kind === 'text';

  const handleMarkdownClick = (event: MouseEvent<HTMLElement>) => {
    const anchor = (event.target as Element | null)?.closest('a');
    if (!anchor) return;
    const href = anchor.getAttribute('href') || '';
    if (!href) return;

    if (href.startsWith('#')) {
      event.preventDefault();
      let id = href.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        // keep the raw fragment when it is not valid percent-encoding
      }
      const target = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[id]'))
        .find((element) => element.id === id);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    const contentLink = parseRepoContentLink(href, {
      host: repo.host,
      owner: repo.owner,
      name: repo.name,
      branch,
    });
    if (contentLink) {
      event.preventDefault();
      const detail = store.getState().detail;
      const entry = detail.tree.find((item) => item.path === contentLink.path);
      if (contentLink.kind === 'dir' || entry?.type === 'dir') {
        onOpenDirectory(contentLink.path);
        return;
      }
      if (!entry && detail.treeLoaded && !detail.treeTruncated) {
        store.pushToast(`仓库中未找到 ${contentLink.path}`, 'warn');
        return;
      }
      void store.openCodeFile(contentLink.path);
      return;
    }

    if (/^https?:/i.test(href) || /^mailto:/i.test(href)) {
      event.preventDefault();
      setExternalLink(href);
    }
  };

  return (
    <div className="code-file-view">
      <div className="code-file-head">
        <div className="code-file-info">
          <span className="code-file-path" title={file.path}>{file.path}</span>
          <span className="code-file-meta">
            {isTextKind || kind === 'csv' ? languageLabel(file.path) : kind.toUpperCase()} · {formatBytes(file.size)}
          </span>
        </div>
        <div className="code-file-actions">
          {file.text != null && (
            <button className="btn btn--ghost btn--sm" type="button" onClick={copy}>
              <Icon name="copy" size={14} />复制
            </button>
          )}
          {blobUrl && (
            <a className="btn btn--ghost btn--sm" href={blobUrl} download={file.name}>
              <Icon name="download" size={14} />下载
            </a>
          )}
          <a className="btn btn--ghost btn--sm" href={filePageUrl} target="_blank" rel="noreferrer">
            <Icon name="link" size={14} />仓库查看
          </a>
        </div>
      </div>

      {kind === 'markdown' && (
        markdownHtml
          ? <article className="md-body code-md-body" onClick={handleMarkdownClick} dangerouslySetInnerHTML={{ __html: markdownHtml }} />
          : <div className="code-state muted">空 Markdown 文件</div>
      )}

      {kind === 'csv' && table && (
        <div className="code-csv">
          <div className="code-table-meta">
            {file.path.toLowerCase().endsWith('.tsv') ? 'TSV' : 'CSV'} 表格 · {table.totalRows} 行
            {table.truncated ? ` · 仅预览前 ${table.rows.length} 行` : ''}
          </div>
          <div className="code-table-wrap">
            <table className="code-table">
              <thead>
                <tr>{table.rows[0]?.map((cell, i) => <th key={i}>{cell}</th>)}</tr>
              </thead>
              <tbody>
                {table.rows.slice(1).map((row, ri) => (
                  <tr key={ri}>{row.map((cell, ci) => <td key={ci}>{cell}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {kind === 'html' && (
        <div className="code-html">
          <div className="code-mode-row">
            <button type="button" className={`code-mode-btn${htmlMode === 'preview' ? ' is-on' : ''}`} onClick={() => setHtmlMode('preview')}>预览</button>
            <button type="button" className={`code-mode-btn${htmlMode === 'source' ? ' is-on' : ''}`} onClick={() => setHtmlMode('source')}>源码</button>
          </div>
          {htmlMode === 'preview' ? (
            <iframe
              className="code-html-frame"
              title={file.name}
              sandbox=""
              srcDoc={shownText}
              referrerPolicy="no-referrer"
            />
          ) : (
            <CodeLines text={shownText} />
          )}
        </div>
      )}

      {kind === 'image' && (
        <div className="code-image-wrap">
          {blobUrl ? <img className="code-image" src={blobUrl} alt={file.name} /> : <div className="code-state muted">无法加载图片</div>}
        </div>
      )}

      {kind === 'pdf' && (
        <div className="code-pdf-wrap">
          {blobUrl ? <iframe className="code-pdf-frame" title={file.name} src={blobUrl} sandbox="" referrerPolicy="no-referrer" /> : <div className="code-state muted">无法加载 PDF</div>}
          <p className="code-preview-note">如果内嵌 PDF 无法显示，可点击上方「下载」或「仓库查看」打开。</p>
        </div>
      )}

      {kind === 'audio' && (
        <div className="code-media-wrap">
          {blobUrl ? <audio className="code-audio" controls src={blobUrl} /> : <div className="code-state muted">无法加载音频</div>}
        </div>
      )}

      {kind === 'video' && (
        <div className="code-media-wrap">
          {blobUrl ? <video className="code-video" controls src={blobUrl} /> : <div className="code-state muted">无法加载视频</div>}
        </div>
      )}

      {(kind === 'code' || kind === 'json' || kind === 'xml' || kind === 'text') && (
        file.text != null
          ? <CodeLines text={jsonText} />
          : <div className="code-state muted">无法读取文本内容</div>
      )}

      {kind === 'binary' && (
        <div className="code-unsupported">
          <span className="code-unsupported-icon"><Icon name="file" size={34} /></span>
          <strong>暂不支持在线预览此格式</strong>
          <span className="muted">{file.name} · {formatBytes(file.size)}</span>
          <div className="code-unsupported-actions">
            {blobUrl && (
              <a className="btn btn--primary btn--sm" href={blobUrl} download={file.name}>
                <Icon name="download" size={14} />下载文件
              </a>
            )}
            <a className="btn btn--ghost btn--sm" href={filePageUrl} target="_blank" rel="noreferrer">
              <Icon name="link" size={14} />仓库查看
            </a>
          </div>
          <span className="code-unsupported-hint">支持代码/文本、Markdown、CSV/TSV、JSON、HTML、图片、PDF、音频和视频预览（最大 8 MB）。</span>
        </div>
      )}

      {showTextNotice && (
        <div className="code-preview-note">文件较大，仅预览前 {MAX_PREVIEW_CHARS.toLocaleString()} 个字符；可复制或下载查看完整内容。</div>
      )}

      {typeof document !== 'undefined' && createPortal(
        <ConfirmDialog
          open={externalLink !== null}
          title="打开外部链接？"
          confirmLabel={externalLink?.startsWith('mailto:') ? '打开邮件应用' : '用浏览器打开'}
          cancelLabel="取消"
          icon="link"
          danger={false}
          onCancel={() => setExternalLink(null)}
          onConfirm={() => {
            const target = externalLink;
            setExternalLink(null);
            if (target) openExternalUrl(target);
          }}
        >
          <p>{externalLink?.startsWith('mailto:') ? '将调用系统邮件应用打开：' : '将离开应用，使用浏览器打开：'}</p>
          <p className="dialog-url">{externalLink}</p>
        </ConfirmDialog>,
        document.body,
      )}
    </div>
  );
}

export interface CodeBrowserProps {
  compact?: boolean;
}

export function CodeBrowser({ compact = false }: CodeBrowserProps) {
  const { detail } = useAppState();
  const { tree, treeRef, treeLoaded, treeLoading, treeError, treeTruncated, codePath, codeFile, codeFileLoading, codeFileError, repo } = detail;
  const [openDirs, setOpenDirs] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const treeNodes = useMemo(() => buildTree(tree), [tree]);
  const branch = treeRef || repo?.defaultBranch || 'main';

  const openDirectory = (path: string) => {
    if (!path) {
      store.pushToast('已定位到仓库根目录', 'info');
      return;
    }
    const parts = path.split('/').filter(Boolean);
    const ancestors: string[] = [];
    for (let i = 1; i <= parts.length; i += 1) ancestors.push(parts.slice(0, i).join('/'));
    setOpenDirs((prev) => {
      const next = new Set(prev);
      ancestors.forEach((item) => next.add(item));
      return next;
    });
    setFilter('');
    store.pushToast(`已在文件树中展开 ${path}`, 'info');
  };

  useEffect(() => {
    if (!codePath) return;
    const parts = codePath.split('/');
    const ancestors: string[] = [];
    for (let i = 1; i < parts.length; i++) ancestors.push(parts.slice(0, i).join('/'));
    if (!ancestors.length) return;
    setOpenDirs((prev) => {
      if (ancestors.every((a) => prev.has(a))) return prev;
      const next = new Set(prev);
      for (const a of ancestors) next.add(a);
      return next;
    });
  }, [codePath]);

  const toggleDir = (path: string) => {
    setOpenDirs((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const query = filter.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!query) return [];
    return tree.filter((e) => e.type !== 'dir' && e.path.toLowerCase().includes(query)).slice(0, 100);
  }, [tree, query]);

  const fileCount = tree.filter((e) => e.type !== 'dir').length;
  const dirCount = tree.filter((e) => e.type === 'dir').length;

  return (
    <div className={`code-browser${compact ? ' code-browser--compact' : ''}${compact ? '' : ' code-browser--split'}`}>
      <div className="code-browser-body">
        <aside className="code-tree" aria-label="仓库文件">
          <div className="code-tree-head">
            <div className="code-tree-title">
              <Icon name="folder-open" size={15} />
              <span>仓库文件</span>
              <span className="code-tree-branch">{branch}</span>
            </div>
            <div className="code-tree-tools">
              <input
                className="code-tree-filter"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="筛选文件…"
                aria-label="筛选文件"
              />
              <button
                type="button"
                className="icon-btn code-icon-btn"
                aria-label="刷新文件树"
                title="刷新文件树"
                onClick={() => void store.reloadCodeTree()}
                disabled={treeLoading}
              >
                <Icon name="refresh" size={15} />
              </button>
            </div>
          </div>
          <div className="code-tree-scroll">
            {treeLoading && !treeLoaded && (
              <div className="code-tree-loading">
                <span className="spinner" /> 正在读取文件树…
              </div>
            )}
            {treeError && (
              <div className="code-tree-error">
                <p>{treeError}</p>
                <button className="btn btn--soft btn--sm" type="button" onClick={() => void store.reloadCodeTree()}>重试</button>
              </div>
            )}
            {treeLoaded && !treeError && tree.length === 0 && (
              <div className="code-tree-empty">仓库中还没有文件</div>
            )}
            {treeLoaded && !treeError && tree.length > 0 && (
              query ? (
                filtered.length === 0
                  ? <div className="code-tree-empty">没有匹配「{filter}」的文件</div>
                  : (
                    <div className="code-search-results">
                      {filtered.map((e) => (
                        <button
                          key={e.path}
                          type="button"
                          className={`code-tree-row code-tree-file code-search-row${codePath === e.path ? ' is-on' : ''}`}
                          onClick={() => { void store.openCodeFile(e.path); setFilter(''); }}
                          title={e.path}
                        >
                          <Icon name="file" size={13} />
                          <span className="code-tree-name">{e.path}</span>
                        </button>
                      ))}
                    </div>
                  )
              ) : (
                treeNodes.map((node) => (
                  <TreeRow
                    key={node.path}
                    node={node}
                    depth={0}
                    openDirs={openDirs}
                    selectedPath={codePath}
                    onToggle={toggleDir}
                    onPick={(p) => void store.openCodeFile(p)}
                  />
                ))
              )
            )}
          </div>
          <div className="code-tree-foot">
            {treeLoaded && !treeError ? `${fileCount} 个文件 · ${dirCount} 个目录` : treeTruncated ? '文件树较大，已截断' : '文件树'}
            {treeTruncated && treeLoaded ? ' · 部分结果' : ''}
          </div>
        </aside>

        <section className="code-preview" aria-label="文件预览">
          {!codePath && !codeFileLoading && !treeLoading && (
            <div className="code-empty">
              <span className="code-empty-icon"><Icon name="code" size={30} /></span>
              <strong>{treeLoaded ? '选择左侧文件查看内容' : '代码浏览器'}</strong>
              <span>支持查看仓库代码、README、Markdown、CSV/TSV 表格、JSON、HTML、图片、PDF、音视频等文件。</span>
            </div>
          )}
          {codeFileLoading && (
            <div className="code-preview-loading">
              <span className="spinner" />
              <span>正在读取 {codePath}…</span>
            </div>
          )}
          {codeFileError && !codeFileLoading && (
            <div className="code-preview-error">
              <Icon name="alert-triangle" size={24} />
              <strong>文件读取失败</strong>
              <p>{codeFileError}</p>
              <button className="btn btn--soft btn--sm" type="button" onClick={() => store.refreshCodeFile()}>重试</button>
            </div>
          )}
          {codeFile && !codeFileError && repo && (
            <FilePreview file={codeFile} repo={repo} branch={branch} onOpenDirectory={openDirectory} />
          )}
        </section>
      </div>
    </div>
  );
}
