import type { CSSProperties } from 'react';
import iconSprite from '../assets/icons.svg?raw';

/**
 * 把 SVG sprite 内联进 DOM。
 * 之前用 <use href="icons.svg#..."> 依赖运行时加载外部文件，WebView/Capacitor 下
 * 首次解析及缓存切换时会出现图标消失、延迟很久才出现的问题。
 */
function mountIconSprite(): void {
  if (typeof document === 'undefined' || !document.body) return;
  if (document.getElementById('ghrd-icon-sprite')) return;
  const host = document.createElement('div');
  host.id = 'ghrd-icon-sprite';
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  host.innerHTML = iconSprite;
  document.body.insertBefore(host, document.body.firstChild);
}

mountIconSprite();

/**
 * 图标来源：Tabler outline（与设计稿同一套）。
 * Repo.icon 等数据里存的是无前缀、无 -outline 的名称（如 device-desktop），
 * 这里统一归一化成 sprite 中的 symbol id。
 */
const ALIAS: Record<string, string> = {
  star: 'star-outline',
  scale: 'list-check-outline',
  world: 'world-outline',
  terminal: 'terminal-outline',
  code: 'code-outline',
  file: 'file-outline',
  package: 'package-outline',
  book: 'book-outline',
  server: 'server-outline',
  'device-desktop': 'device-desktop-outline',
  'device-mobile': 'device-mobile-outline',
  'device-tablet': 'device-tablet-outline',
};

const AVAILABLE = new Set([
  'search-outline', 'compass-outline', 'download-outline', 'settings-outline', 'home-outline',
  'star-outline', 'folder-open-outline', 'shield-check-outline', 'book-outline', 'bell-outline',
  'key-outline', 'cloud-outline', 'player-pause-outline', 'player-play-outline', 'trash-outline',
  'clock-outline', 'copy-outline', 'package-outline', 'alert-triangle-outline', 'device-mobile-outline',
  'device-desktop-outline', 'file-outline', 'code-outline', 'terminal-outline', 'chevron-down-outline',
  'chevron-right-outline', 'chevron-left-outline', 'wifi-outline', 'link-outline', 'sun-outline',
  'palette-outline', 'database-outline', 'check-outline', 'circle-check-outline', 'refresh-outline',
  'filter-outline', 'upload-outline', 'shield-outline', 'lock-outline', 'folder-outline',
  'device-tablet-outline', 'server-outline', 'list-check-outline', 'world-outline', 'plus-outline',
  'x-outline', 'users-outline',
]);

export function normalizeIcon(name: string): string {
  if (!name) return 'file-outline';
  const bare = name.startsWith('ic-tabler-') ? name.slice('ic-tabler-'.length) : name;
  const direct = bare.endsWith('-outline') ? bare : (ALIAS[bare] ?? `${bare}-outline`);
  return AVAILABLE.has(direct) ? direct : 'file-outline';
}

export interface IconProps {
  name: string;
  size?: number;
  className?: string;
  style?: CSSProperties;
  title?: string;
}

export function Icon({ name, size = 24, className = 'icon', style, title }: IconProps) {
  mountIconSprite();
  return (
    <svg className={className} width={size} height={size} style={style} aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}>
      {title ? <title>{title}</title> : null}
      <use href={`#ic-tabler-${normalizeIcon(name)}`} />
    </svg>
  );
}

/** 应用品牌图标：与 build/icon.png、Android mipmap 同源的深色圆角方块 + 朱红立方。 */
export function AppLogo({ size = 32, className = 'app-logo', style, title }: Omit<IconProps, 'name'>) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      style={style}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title ? <title>{title}</title> : null}
      <rect width="48" height="48" rx="13" fill="#17201b" />
      <g fill="none" stroke="#e2572f" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M24 9.5 37.5 17.5v15L24 40 10.5 32.5v-15L24 9.5Z" />
        <path d="M10.5 17.5 24 25.5l13.5-8" />
        <path d="M24 25.5v14.5" />
      </g>
    </svg>
  );
}
