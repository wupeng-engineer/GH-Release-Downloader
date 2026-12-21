import { useEffect, useState } from 'react';
import { store, useAppState } from '../state/store';
import { DskSidebar, DskStatusbar, DskTitlebar } from '../ui/DesktopShell';
import { Icon } from '../ui/Icon';
import { APP_VERSION, APP_VERSION_CODE } from '../state/settings';
import { displayHost, formatDate } from '../lib/format';
import { InlineRepoDetail } from '../ui/InlineRepoDetail';

export default function DesktopFavoritesScreen() {
  const { favorites } = useAppState();
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = selectedId ? favorites.find((f) => f.id === selectedId) ?? null : null;

  useEffect(() => {
    if (selectedId && !favorites.some((f) => f.id === selectedId)) setSelectedId(null);
  }, [favorites, selectedId]);

  const closeDetail = () => {
    setSelectedId(null);
    store.closeRepoDesktop();
  };

  return (
    <div className="dsk-screen">
      <DskTitlebar
        crumb={selected ? '我的 / 收藏 / 查看' : '我的 / 收藏'}
        back={{ label: selected ? '返回收藏列表' : '返回首页', onClick: () => (selected ? closeDetail() : store.navigate('/home')) }}
      />
      <div className="dsk-body">
        <DskSidebar active="favorites" />
        <main className="dsk-main">
          <div className="dsk-page dsk-fav-page dsk-mine-page">
            <div className="dsk-page-head">
              <div>
                <div className="dsk-h1">我的收藏</div>
                <div className="dsk-sub">{favorites.length} 个仓库 · 本地保存 · 在右侧查看仓库与最新版本</div>
              </div>
              <button className="btn btn--sm btn--primary" type="button" onClick={() => store.navigate('/home')}>
                <Icon name="search" size={15} />搜索仓库
              </button>
            </div>

            {favorites.length === 0 ? (
              <div className="dsk-empty dsk-page-empty">
                <Icon name="star" size={32} />
                <strong>还没有收藏</strong>
                <span>在仓库详情页点亮星标，仓库就会出现在这里。</span>
                <button className="btn btn--primary" type="button" onClick={() => store.navigate('/home')}>去搜索仓库</button>
              </div>
            ) : (
              <div className="dsk-mine-layout">
                <div className="dsk-mine-list">
                  <div className="dsk-fav-grid">
                    {favorites.map((f) => (
                      <article className={`dsk-fav-card ${selectedId === f.id ? 'is-active' : ''}`} key={f.id}>
                        <button
                          className="dsk-fav-main"
                          type="button"
                          aria-label={`查看 ${f.owner}/${f.name}`}
                          onClick={() => { setConfirmRemove(null); setSelectedId(f.id); }}
                        >
                          <span className="dsk-fav-glyph" aria-hidden="true"><Icon name={f.icon} size={20} /></span>
                          <span className="dsk-fav-name">{f.owner} / {f.name}</span>
                        </button>
                        <span className="dsk-fav-meta">
                          {displayHost(f.host)}{f.version ? ` · ${f.version}` : ''}{f.platforms ? ` · ${f.platforms}` : ''}
                        </span>
                        <span className="dsk-fav-date">{formatDate(f.addedAt)}</span>
                        <button
                          className={`dsk-icon-btn ${confirmRemove === f.id ? 'is-danger' : ''}`}
                          type="button"
                          aria-label={confirmRemove === f.id ? `确认取消收藏 ${f.owner}/${f.name}` : `取消收藏 ${f.owner}/${f.name}`}
                          title={confirmRemove === f.id ? '再次点击确认取消收藏' : '取消收藏'}
                          onClick={() => {
                            if (confirmRemove === f.id) { store.removeFavorite(f.id); setConfirmRemove(null); }
                            else setConfirmRemove(f.id);
                          }}
                        >
                          <Icon name={confirmRemove === f.id ? 'alert-triangle' : 'trash'} size={16} />
                        </button>
                      </article>
                    ))}
                  </div>
                  <div className="dsk-page-note">{confirmRemove ? '再次点击删除按钮确认取消收藏' : '收藏保存在本机，不会上传到任何服务器'}</div>
                </div>
                <div className="dsk-mine-preview">
                  {selected ? (
                    <InlineRepoDetail host={selected.host} owner={selected.owner} name={selected.name} onClose={closeDetail} />
                  ) : (
                    <div className="dsk-mine-placeholder">
                      <Icon name="star" size={32} />
                      <strong>选择一个收藏查看</strong>
                      <span>在左侧点击条目，仓库信息和最新 Release 会显示在这里。</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
      <DskStatusbar left={`收藏 ${favorites.length} 个 · 本地保存`} right={`v${APP_VERSION} (${APP_VERSION_CODE})`} />
    </div>
  );
}
