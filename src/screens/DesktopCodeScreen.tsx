import { store, useAppState } from '../state/store';
import { Icon } from '../ui/Icon';
import { CodeBrowser } from '../ui/CodeBrowser';
import { DskSidebar, DskStatusbar, DskTitlebar } from '../ui/DesktopShell';

export default function DesktopCodeScreen() {
  const { detail, params } = useAppState();
  const repo = detail.repo;
  const owner = repo?.owner ?? params.owner ?? '';
  const name = repo?.name ?? params.name ?? '';
  const branch = detail.treeRef || repo?.defaultBranch || 'main';
  const avatarText = (repo?.name ?? '?').slice(0, 2).toUpperCase();

  const retry = () => {
    if (owner && name) store.openRepo(repo?.host ?? params.repoHost, owner, name, 'code');
  };

  const openReleases = () => {
    if (!repo) return;
    store.navigate(`/home?repo=${repo.host}/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.name)}&tab=releases`);
  };

  return (
    <div className="dsk-screen">
      <DskTitlebar crumb={`首页 / ${owner || '仓库'}${name ? `/${name}` : ''} / 代码`} back={{ label: '返回首页', onClick: () => store.navigate('/home') }} />
      <div className="dsk-body">
        <DskSidebar active="home" />
        <main className="dsk-main">
          <div className="dsk-code-page">
            <header className="dsk-code-head">
              <div className="dsk-code-head-main">
                <span className="dsk-avatar" aria-hidden="true">{avatarText}</span>
                <div className="dsk-code-title">
                  <h1>{repo?.name ?? '仓库代码'}</h1>
                  <p>{repo ? `${repo.owner} / ${repo.name} · ${repo.host === 'gitee' ? 'Gitee' : 'GitHub'} · 默认分支 ${branch}` : '读取仓库文件树与文件内容'}</p>
                </div>
              </div>
              <div className="dsk-code-head-actions">
                {detail.repo && (
                  <button
                    className={`btn btn--ghost btn--sm${detail.starred ? ' is-on' : ''}`}
                    type="button"
                    disabled={detail.starLoading}
                    aria-label={detail.starred ? '取消 Star 仓库' : 'Star 仓库'}
                    onClick={() => void store.toggleStar()}
                  >
                    <Icon name="star" size={14} />{detail.starLoading ? '同步中…' : detail.starred ? '已 Star' : 'Star'}
                  </button>
                )}
                {detail.repo && (
                  <button
                    className={`btn btn--ghost btn--sm${store.isFavorite(detail.repo.host, detail.repo.owner, detail.repo.name) ? ' is-on' : ''}`}
                    type="button"
                    onClick={() => store.toggleFavorite(detail.repo!)}
                  >
                    <Icon name="star" size={14} />{store.isFavorite(detail.repo.host, detail.repo.owner, detail.repo.name) ? '已收藏' : '收藏'}
                  </button>
                )}
                {detail.repo && (
                  <button className="btn btn--primary btn--sm" type="button" onClick={openReleases}>
                    <Icon name="package" size={14} />版本与资产
                  </button>
                )}
              </div>
            </header>

            <div className="dsk-code-content">
              {detail.loading && !repo && (
                <div className="dsk-code-state">
                  <span className="spinner" />
                  <strong>正在读取仓库信息…</strong>
                  <span>读取仓库信息并准备文件树。</span>
                </div>
              )}
              {detail.error && !repo && (
                <div className="dsk-code-state">
                  <Icon name="alert-triangle" size={26} />
                  <strong>仓库读取失败</strong>
                  <span>{detail.error}</span>
                  <button className="btn btn--soft btn--sm" type="button" onClick={retry}>重试</button>
                </div>
              )}
              {repo && <CodeBrowser />}
            </div>
          </div>
        </main>
      </div>

      <DskStatusbar
        left={`${owner}/${name} · 分支 ${branch} · 只读浏览`}
        right="代码与文件预览"
      />
    </div>
  );
}
