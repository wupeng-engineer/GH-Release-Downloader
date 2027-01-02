import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: ipc: http://ipc.localhost",
  "media-src 'self' blob: data: https:",
  "frame-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function cspPlugin(): Plugin {
  return {
    name: 'ghrd-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<head>',
        `<head>\n    <meta http-equiv="Content-Security-Policy" content="${PROD_CSP}" />`,
      );
    },
  };
}

/** Include license texts in dist so Android / Tauri web assets and static builds ship them too. */
function licenseAssetsPlugin(): Plugin {
  const files = ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'RUST_THIRD_PARTY_NOTICES.md'];
  return {
    name: 'ghrd-license-assets',
    apply: 'build',
    generateBundle() {
      for (const file of files) {
        this.emitFile({
          type: 'asset',
          fileName: file,
          source: readFileSync(new URL(file, import.meta.url)),
        });
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), cspPlugin(), licenseAssetsPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
  },
});
