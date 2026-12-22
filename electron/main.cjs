const { app, BrowserWindow, ipcMain, dialog, shell, Notification, Menu, session, safeStorage } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const net = require('node:net');
const { pathToFileURL } = require('node:url');

/** @type {Map<string, { controller: AbortController, paused: boolean, cancelled: boolean }>} */
const downloads = new Map();
let mainWindow = null;
/** @type {{ filePath: string, fileName: string, controller: AbortController } | null} */
let pendingFullUpdate = null;

const PROD_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https:",
  "media-src 'self' blob: data: https:",
  "frame-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const DEV_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: http: ws: wss:",
  "media-src 'self' blob: data: https:",
  "frame-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const CREDENTIAL_DEFAULTS = { githubToken: '', giteeToken: '', webdavPassword: '' };
/** @type {Set<string> | null} */
let approvedDirectories = null;

function normalizeCredentials(value) {
  const input = value && typeof value === 'object' ? value : {};
  const pick = (key) => (typeof input[key] === 'string' ? input[key].slice(0, 8192) : '');
  return {
    githubToken: pick('githubToken'),
    giteeToken: pick('giteeToken'),
    webdavPassword: pick('webdavPassword'),
  };
}

function credentialsFile() {
  return path.join(app.getPath('userData'), 'credentials.bin');
}

const LOG_FILE_MAX_BYTES = 512 * 1024;
const LOG_FILE_MAX_LINES = 1000;

function nativeLogFile() {
  return path.join(app.getPath('userData'), 'logs', 'runtime.log');
}

function trimNativeLogFile(file) {
  try {
    if (fs.statSync(file).size <= LOG_FILE_MAX_BYTES) return;
    const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
    const kept = [];
    let bytes = 0;
    for (let i = lines.length - 1; i >= 0 && kept.length < LOG_FILE_MAX_LINES; i -= 1) {
      const size = Buffer.byteLength(lines[i], 'utf8') + 1;
      if (bytes + size > LOG_FILE_MAX_BYTES && kept.length > 0) break;
      kept.push(lines[i]);
      bytes += size;
    }
    fs.writeFileSync(file, `${kept.reverse().join('\n')}\n`, 'utf8');
  } catch {
    // keep the existing file if trimming fails
  }
}

function appendNativeLogLine(line) {
  try {
    const clean = String(line || '').replace(/[\r\n]+/g, ' ').trim();
    if (!clean) return;
    const file = nativeLogFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${clean}\n`, 'utf8');
    trimNativeLogFile(file);
  } catch {
    // logging must never break the app
  }
}

function readNativeLogs() {
  try {
    const file = nativeLogFile();
    if (!fs.existsSync(file)) return '';
    const buffer = fs.readFileSync(file);
    if (buffer.length <= LOG_FILE_MAX_BYTES) return buffer.toString('utf8');
    const tail = buffer.subarray(buffer.length - LOG_FILE_MAX_BYTES).toString('utf8');
    const newline = tail.indexOf('\n');
    return newline >= 0 ? tail.slice(newline + 1) : tail;
  } catch {
    return '';
  }
}

function clearNativeLogs() {
  try {
    const file = nativeLogFile();
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // best effort
  }
}

function readCredentials() {
  if (!safeStorage.isEncryptionAvailable()) return { available: false, ...CREDENTIAL_DEFAULTS };
  try {
    const file = credentialsFile();
    if (!fs.existsSync(file)) return { available: true, ...CREDENTIAL_DEFAULTS };
    const text = safeStorage.decryptString(fs.readFileSync(file));
    return { available: true, ...normalizeCredentials(JSON.parse(text)) };
  } catch {
    return { available: false, ...CREDENTIAL_DEFAULTS };
  }
}

function writeCredentials(value) {
  if (!safeStorage.isEncryptionAvailable()) return false;
  try {
    const encrypted = safeStorage.encryptString(JSON.stringify(normalizeCredentials(value)));
    const file = credentialsFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, encrypted, { mode: 0o600 });
    fs.renameSync(tmp, file);
    try { fs.chmodSync(file, 0o600); } catch { /* best effort on Windows */ }
    return true;
  } catch {
    return false;
  }
}

function isPathWithin(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

function defaultDownloadRoot() {
  return path.join(app.getPath('downloads'), 'GHReleaseDownloader');
}

function approvedDirectoriesFile() {
  return path.join(app.getPath('userData'), 'approved-dirs.json');
}

function loadApprovedDirectories() {
  if (approvedDirectories) return approvedDirectories;
  approvedDirectories = new Set();
  try {
    const raw = JSON.parse(fs.readFileSync(approvedDirectoriesFile(), 'utf8'));
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (typeof item === 'string' && path.isAbsolute(item)) approvedDirectories.add(path.resolve(item));
      }
    }
  } catch {
    // no persisted approvals yet
  }
  return approvedDirectories;
}

function saveApprovedDirectories() {
  const dirs = [...loadApprovedDirectories()];
  try {
    const file = approvedDirectoriesFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(dirs), 'utf8');
  } catch {
    // approval remains valid for this session
  }
}

function approveDirectory(directory) {
  const resolved = path.resolve(String(directory || ''));
  if (!path.isAbsolute(resolved)) throw new Error('目录路径无效');
  loadApprovedDirectories().add(resolved);
  saveApprovedDirectories();
  return resolved;
}

function isApprovedDirectory(directory) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) return false;
  const resolved = path.resolve(directory);
  const roots = [app.getPath('downloads'), defaultDownloadRoot(), ...loadApprovedDirectories()];
  return roots.some((root) => isPathWithin(root, resolved));
}

function isApprovedLocalFile(target) {
  if (typeof target !== 'string' || !target.trim()) return false;
  const resolved = path.resolve(target);
  const roots = [app.getPath('downloads'), defaultDownloadRoot(), ...loadApprovedDirectories()];
  return roots.some((root) => isPathWithin(root, resolved));
}

function isPrivateHostname(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (net.isIPv4(host)) {
    const parts = host.split('.').map(Number);
    const [a, b] = parts;
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (net.isIPv6(host)) {
    if (host === '::' || host === '::1') return true;
    if (host.startsWith('::ffff:')) return isPrivateHostname(host.slice(7));
    return host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe8') || host.startsWith('fe9')
      || host.startsWith('fea') || host.startsWith('feb') || host.startsWith('ff');
  }
  return false;
}

function isAllowedDownloadUrl(raw) {
  try {
    const url = new URL(String(raw));
    return url.protocol === 'https:' && !url.username && !url.password && !isPrivateHostname(url.hostname);
  } catch {
    return false;
  }
}

function isAllowedExternalUrl(raw) {
  try {
    const value = String(raw);
    if (!value || value.length > 4096) return false;
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

function desktopUpdateMode() {
  if (process.platform !== 'win32' || !app.isPackaged) return 'full';
  if (process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR) return 'full';
  const updateConfig = path.join(process.resourcesPath, 'app-update.yml');
  if (!fs.existsSync(updateConfig)) return 'full';
  const dir = path.dirname(process.execPath);
  const uninstaller = ['Uninstall GH Release Downloader.exe', `Uninstall ${app.getName()}.exe`]
    .some((name) => fs.existsSync(path.join(dir, name)));
  return uninstaller ? 'incremental' : 'full';
}

function isAllowedUpdateAssetUrl(raw) {
  try {
    const url = new URL(String(raw));
    if (!isAllowedDownloadUrl(url.toString())) return false;
    const host = url.hostname.toLowerCase();
    return host === 'github.com' || host === 'api.github.com' || host.endsWith('.githubusercontent.com');
  } catch {
    return false;
  }
}

function sendUpdateEvent(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update:event', payload);
}

function installUpdaterEvents() {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('update-available', (info) => {
    sendUpdateEvent({ type: 'available', version: info && info.version, mode: 'incremental' });
  });
  autoUpdater.on('update-not-available', (info) => {
    sendUpdateEvent({ type: 'not-available', version: info && info.version, mode: 'incremental' });
  });
  autoUpdater.on('download-progress', (progress) => {
    sendUpdateEvent({
      type: 'progress',
      mode: 'incremental',
      percent: typeof progress.percent === 'number' ? progress.percent : undefined,
      transferred: typeof progress.transferred === 'number' ? progress.transferred : undefined,
      total: typeof progress.total === 'number' ? progress.total : undefined,
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateEvent({ type: 'downloaded', version: info && info.version, mode: 'incremental' });
  });
  autoUpdater.on('error', (error) => {
    sendUpdateEvent({
      type: 'error',
      mode: 'incremental',
      message: error && error.message ? error.message : '自动更新出错',
    });
  });
}

function sanitizeUpdateFileName(raw, url) {
  let name = String(raw || '').trim();
  if (!name) {
    try { name = path.basename(new URL(String(url)).pathname); } catch { name = ''; }
  }
  name = path.basename(name);
  if (!name || name.length > 200 || name === '.' || name === '..'
    || !/^GHRD-[A-Za-z0-9._+-]+$/i.test(name)
    || !/\.(exe|msi|zip|dmg|appimage|deb|apk)$/i.test(name)) {
    throw new Error('更新文件名无效');
  }
  return name;
}

async function downloadFullUpdate(url, fileName) {
  const dir = path.join(app.getPath('userData'), 'updates');
  await fsp.mkdir(dir, { recursive: true });
  const target = path.join(dir, fileName);
  const part = `${target}.part`;
  const controller = new AbortController();
  pendingFullUpdate = { filePath: target, fileName, controller };
  let writeStream = null;
  try {
    const response = await fetchWithValidatedRedirects(url, {
      headers: { 'User-Agent': `GHRD/${app.getVersion()}`, Accept: 'application/octet-stream' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`更新下载失败（HTTP ${response.status}）`);
    const total = Number(response.headers.get('content-length') || 0);
    writeStream = fs.createWriteStream(part, { flags: 'w' });
    await new Promise((resolve, reject) => {
      writeStream.once('open', resolve);
      writeStream.once('error', reject);
    });
    let received = 0;
    let lastSent = 0;
    if (response.body) {
      // @ts-ignore Node's fetch body is async-iterable
      for await (const chunk of response.body) {
        if (controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        const buffer = Buffer.from(chunk);
        await new Promise((resolve, reject) => {
          writeStream.write(buffer, (err) => (err ? reject(err) : resolve()));
        });
        received += buffer.length;
        const now = Date.now();
        if (now - lastSent > 200) {
          lastSent = now;
          sendUpdateEvent({
            type: 'progress',
            mode: 'full',
            percent: total > 0 ? Math.min(100, (received / total) * 100) : undefined,
            transferred: received,
            total: total > 0 ? total : undefined,
          });
        }
      }
    }
    await new Promise((resolve, reject) => {
      writeStream.end((err) => (err ? reject(err) : resolve()));
    });
    writeStream = null;
    await fsp.rm(target, { force: true }).catch(() => undefined);
    await fsp.rename(part, target);
    sendUpdateEvent({
      type: 'downloaded',
      mode: 'full',
      filePath: target,
      transferred: received,
      total: total > 0 ? total : undefined,
      percent: 100,
    });
  } catch (error) {
    if (writeStream) {
      try { writeStream.destroy(); } catch { /* ignore */ }
    }
    await fsp.rm(part, { force: true }).catch(() => undefined);
    pendingFullUpdate = null;
    sendUpdateEvent({
      type: 'error',
      mode: 'full',
      message: error && error.message ? error.message : '完整安装包下载失败',
    });
  }
}

async function fetchWithValidatedRedirects(url, init) {
  let current = url;
  for (let i = 0; i < 8; i += 1) {
    const response = await fetch(current, { ...init, redirect: 'manual' });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location');
    if (!location) throw new Error('下载重定向缺少目标地址');
    let next;
    try {
      next = new URL(location, current).toString();
    } catch {
      throw new Error('下载重定向地址无效');
    }
    if (!isAllowedDownloadUrl(next)) throw new Error('下载地址被重定向到不受支持的地址');
    try { await response.body?.cancel(); } catch { /* ignore */ }
    current = next;
  }
  throw new Error('下载重定向次数过多');
}

function sendDownloadEvent(wc, payload) {
  if (wc && !wc.isDestroyed()) wc.send('download:event', payload);
}

async function postGithubOAuth(url, params) {
  const body = new URLSearchParams(params).toString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'GH-Release-Downloader',
      },
      body,
      signal: controller.signal,
    });
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(response.ok ? 'GitHub 授权服务返回了无法解析的响应' : `GitHub 授权服务请求失败（HTTP ${response.status}）`);
    }
    if (!data || typeof data !== 'object') throw new Error('GitHub 授权服务返回了空响应');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function safeBaseDirectory(directory) {
  const raw = String(directory || '').trim();
  if (!raw || raw.startsWith('/storage/') || raw.startsWith('/sdcard/') || !path.isAbsolute(raw)) {
    return defaultDownloadRoot();
  }
  const resolved = path.resolve(raw);
  if (!isApprovedDirectory(resolved)) throw new Error('下载目录未授权，请在设置中重新选择目录');
  return resolved;
}

function safeTarget(base, relativePath, fileName) {
  const segments = String(relativePath || '').split(/[\\/]+/).filter(Boolean);
  if (segments.some((part) => part === '.' || part === '..' || /[:\0]/.test(part))) {
    throw new Error('非法的保存路径');
  }
  const name = path.basename(String(fileName || 'download.bin').trim());
  if (!name || name === '.' || name === '..' || /[:\0]/.test(name)) {
    throw new Error('非法的文件名');
  }
  const target = path.resolve(base, ...segments, name);
  if (path.resolve(target) === path.resolve(base) || !isPathWithin(base, target)) throw new Error('非法的保存路径');
  return target;
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function startDownload(wc, options) {
  const { taskId, url, fileName, directory, relativePath, resume } = options || {};
  if (!taskId || !url) throw new Error('缺少下载参数');
  if (!isAllowedDownloadUrl(url)) throw new Error('仅支持 https 下载地址，且不能指向本机或内网');

  const base = safeBaseDirectory(directory);
  const filePath = safeTarget(base, relativePath, fileName);
  const partPath = `${filePath}.part`;
  await fsp.mkdir(path.dirname(filePath), { recursive: true });

  const controller = new AbortController();
  const entry = { controller, paused: false, cancelled: false };
  downloads.set(taskId, entry);

  let existingBytes = 0;
  try {
    existingBytes = (await fsp.stat(partPath)).size;
  } catch {
    existingBytes = 0;
  }
  let startAt = resume ? existingBytes : 0;
  if (!resume && existingBytes > 0) await fsp.rm(partPath, { force: true });

  const headers = { 'User-Agent': `GHRD/${app.getVersion()}`, Accept: '*/*' };
  if (startAt > 0) headers.Range = `bytes=${startAt}-`;

  let writeStream = null;
  try {
    const response = await fetchWithValidatedRedirects(url, { headers, signal: controller.signal });
    if (!response.ok && response.status !== 206) {
      throw Object.assign(new Error(`HTTP ${response.status}`), { statusCode: response.status });
    }
    const append = startAt > 0 && response.status === 206;
    if (startAt > 0 && response.status !== 206) startAt = 0;
    const contentLength = Number(response.headers.get('content-length') || 0);
    const total = contentLength > 0 ? (append ? startAt + contentLength : contentLength) : undefined;

    writeStream = fs.createWriteStream(partPath, { flags: append ? 'a' : 'w' });
    await new Promise((resolve, reject) => {
      writeStream.once('open', resolve);
      writeStream.once('error', reject);
    });

    let received = startAt;
    let lastBytes = received;
    let lastTime = Date.now();
    const startedAt = Date.now();
    const emitProgress = (force) => {
      const now = Date.now();
      if (!force && now - lastTime < 220) return;
      const elapsed = Math.max(0.001, (now - startedAt) / 1000);
      const speedBps = Math.max(0, (received - startAt) / elapsed);
      lastBytes = received;
      lastTime = now;
      sendDownloadEvent(wc, { taskId, type: 'progress', received, total, speedBps });
      void lastBytes;
    };

    if (response.body) {
      // @ts-ignore Node's fetch body is async-iterable
      for await (const chunk of response.body) {
        if (controller.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        const buffer = Buffer.from(chunk);
        await new Promise((resolve, reject) => {
          writeStream.write(buffer, (err) => (err ? reject(err) : resolve()));
        });
        received += buffer.length;
        emitProgress(false);
      }
    }
    await new Promise((resolve, reject) => {
      writeStream.end((err) => (err ? reject(err) : resolve()));
    });
    writeStream = null;
    emitProgress(true);

    if (entry.cancelled) {
      await fsp.rm(partPath, { force: true });
      sendDownloadEvent(wc, { taskId, type: 'cancelled' });
      return;
    }
    if (entry.paused) {
      sendDownloadEvent(wc, { taskId, type: 'paused', received, total });
      return;
    }
    await fsp.rm(filePath, { force: true });
    await fsp.rename(partPath, filePath);
    const digest = await sha256File(filePath);
    sendDownloadEvent(wc, { taskId, type: 'done', filePath, digest, received, total });
  } catch (error) {
    if (writeStream) {
      try { writeStream.destroy(); } catch { /* ignore */ }
    }
    if (entry.cancelled) {
      await fsp.rm(partPath, { force: true }).catch(() => undefined);
      sendDownloadEvent(wc, { taskId, type: 'cancelled' });
    } else if (entry.paused) {
      sendDownloadEvent(wc, { taskId, type: 'paused' });
    } else if (error && (error.name === 'AbortError' || controller.signal.aborted)) {
      sendDownloadEvent(wc, { taskId, type: 'cancelled' });
    } else {
      sendDownloadEvent(wc, {
        taskId,
        type: 'error',
        message: error && error.message ? error.message : '下载失败',
        statusCode: error && error.statusCode,
      });
    }
  } finally {
    downloads.delete(taskId);
  }
}

function installContentSecurityPolicy() {
  const csp = app.isPackaged ? PROD_CSP : DEV_CSP;
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType !== 'mainFrame') {
      callback({ responseHeaders: details.responseHeaders });
      return;
    }
    callback({
      responseHeaders: {
        ...(details.responseHeaders || {}),
        'Content-Security-Policy': [csp],
      },
    });
  });
}

function isAppNavigationAllowed(target, devUrl, prodUrl) {
  if (app.isPackaged) {
    return target === prodUrl || target.startsWith(`${prodUrl}#`) || target.startsWith(`${prodUrl}?`);
  }
  try {
    const targetUrl = new URL(target);
    const dev = new URL(devUrl);
    return targetUrl.origin === dev.origin;
  } catch {
    return false;
  }
}

function createWindow() {
  const isMac = process.platform === 'darwin';
  const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173';
  const prodUrl = pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).toString();
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 980,
    minHeight: 620,
    show: false,
    backgroundColor: '#F2EFE7',
    frame: isMac,
    titleBarStyle: isMac ? 'hiddenInset' : undefined,
    trafficLightPosition: isMac ? { x: 18, y: 16 } : undefined,
    autoHideMenuBar: true,
    title: 'GH Release Downloader',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
  const guardNavigation = (event, target) => {
    if (isAppNavigationAllowed(target, devUrl, prodUrl)) return;
    event.preventDefault();
    if (isAllowedExternalUrl(target)) void shell.openExternal(target);
  };
  mainWindow.webContents.on('will-navigate', guardNavigation);
  mainWindow.webContents.on('will-redirect', guardNavigation);

  if (app.isPackaged) {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  } else {
    void mainWindow.loadURL(devUrl);
  }
  mainWindow.on('closed', () => { mainWindow = null; });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    installContentSecurityPolicy();
    installUpdaterEvents();

    ipcMain.on('secrets:get', (event) => { event.returnValue = readCredentials(); });
    ipcMain.on('secrets:set', (event, value) => { event.returnValue = writeCredentials(value); });
    ipcMain.handle('log:append', async (_event, line) => { appendNativeLogLine(line); });
    ipcMain.handle('log:read', async () => readNativeLogs());
    ipcMain.handle('log:clear', async () => { clearNativeLogs(); });

    ipcMain.on('app:get-version', (event) => { event.returnValue = app.getVersion(); });
    ipcMain.on('update:mode', (event) => { event.returnValue = desktopUpdateMode(); });

    ipcMain.handle('update:download', async (_event, options) => {
      const mode = desktopUpdateMode();
      if (options && options.mode === 'incremental' && mode === 'incremental') {
        try {
          autoUpdater.autoDownload = false;
          const result = await autoUpdater.checkForUpdates();
          const remote = result && result.updateInfo && String(result.updateInfo.version || '').replace(/^v/i, '');
          if (!remote || remote === app.getVersion()) {
            sendUpdateEvent({ type: 'not-available', version: remote || app.getVersion(), mode: 'incremental' });
            return;
          }
          await autoUpdater.downloadUpdate();
        } catch (error) {
          sendUpdateEvent({
            type: 'error',
            mode: 'incremental',
            message: error && error.message ? error.message : '增量更新下载失败',
          });
        }
        return;
      }
      const url = String((options && options.url) || '');
      if (!isAllowedUpdateAssetUrl(url)) throw new Error('不支持的更新下载地址');
      const fileName = sanitizeUpdateFileName(options && options.fileName, url);
      void downloadFullUpdate(url, fileName);
    });

    ipcMain.handle('update:install', async () => {
      if (desktopUpdateMode() === 'incremental') {
        sendUpdateEvent({ type: 'installing', mode: 'incremental' });
        autoUpdater.quitAndInstall(false, true);
        return;
      }
      const filePath = pendingFullUpdate && pendingFullUpdate.filePath;
      const updateDir = path.join(app.getPath('userData'), 'updates');
      if (!filePath || !isPathWithin(updateDir, filePath) || !fs.existsSync(filePath)) {
        throw new Error('没有可安装的更新包，请重新下载');
      }
      sendUpdateEvent({ type: 'installing', mode: 'full', filePath });
      const openError = await shell.openPath(filePath);
      if (openError) throw new Error(openError);
    });

    ipcMain.on('window:minimize', (event) => BrowserWindow.fromWebContents(event.sender)?.minimize());
    ipcMain.on('window:maximize', (event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return;
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    });
    ipcMain.on('window:close', (event) => BrowserWindow.fromWebContents(event.sender)?.close());
    ipcMain.on('window:is-maximized', (event) => {
      event.returnValue = Boolean(BrowserWindow.fromWebContents(event.sender)?.isMaximized());
    });

    ipcMain.handle('shell:open-external', async (_event, url) => {
      if (!isAllowedExternalUrl(url)) throw new Error('仅支持打开 http/https 链接');
      await shell.openExternal(String(url));
    });

    ipcMain.handle('oauth:github-device-code', async (_event, payload) => {
      const clientId = String((payload && payload.clientId) || '').trim();
      const scope = String((payload && payload.scope) || 'public_repo').trim().slice(0, 200) || 'public_repo';
      if (!clientId || clientId.length > 200) throw new Error('GitHub OAuth Client ID 无效');
      return postGithubOAuth('https://github.com/login/device/code', { client_id: clientId, scope });
    });

    ipcMain.handle('oauth:github-access-token', async (_event, payload) => {
      const clientId = String((payload && payload.clientId) || '').trim();
      const deviceCode = String((payload && payload.deviceCode) || '').trim();
      if (!clientId || clientId.length > 200) throw new Error('GitHub OAuth Client ID 无效');
      if (!deviceCode || deviceCode.length > 500) throw new Error('设备码无效');
      return postGithubOAuth('https://github.com/login/oauth/access_token', {
        client_id: clientId,
        device_code: deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      });
    });

    ipcMain.handle('dialog:pick-directory', async (event, current) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      const options = {
        properties: ['openDirectory', 'createDirectory'],
        title: '选择下载目录',
      };
      let dir;
      try {
        dir = safeBaseDirectory(current);
      } catch {
        dir = defaultDownloadRoot();
      }
      if (dir && fs.existsSync(dir)) options.defaultPath = dir;
      const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) return null;
      return approveDirectory(result.filePaths[0]);
    });

    ipcMain.handle('download:start', async (event, options) => {
      void startDownload(event.sender, options).catch((error) => {
        sendDownloadEvent(event.sender, {
          taskId: options && options.taskId,
          type: 'error',
          message: error && error.message ? error.message : '下载失败',
        });
      });
    });

    ipcMain.handle('download:pause', async (_event, taskId) => {
      const entry = downloads.get(taskId);
      if (entry) {
        entry.paused = true;
        entry.controller.abort();
      }
    });

    ipcMain.handle('download:cancel', async (_event, taskId) => {
      const entry = downloads.get(taskId);
      if (entry) {
        entry.cancelled = true;
        entry.controller.abort();
      }
    });

    ipcMain.handle('file:save-blob', async (_event, payload) => {
      const { fileName, relativePath, directory, data } = payload || {};
      const base = safeBaseDirectory(directory);
      const target = safeTarget(base, relativePath, fileName);
      if (!data || typeof data.byteLength !== 'number' || data.byteLength > 200 * 1024 * 1024) {
        throw new Error('非法的文件数据');
      }
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, Buffer.from(data));
      return { saved: true, path: target };
    });

    ipcMain.handle('app:notify', async (_event, title, body) => {
      if (!Notification.isSupported()) return;
      new Notification({ title: String(title || 'GH Release Downloader'), body: String(body || '') }).show();
    });

    ipcMain.handle('shell:open-file', async (_event, target) => {
      if (!target) throw new Error('文件路径为空');
      if (!isApprovedLocalFile(String(target))) throw new Error('不允许打开下载目录之外的文件');
      const error = await shell.openPath(String(target));
      if (error) throw new Error(error);
    });

    ipcMain.handle('shell:show-in-folder', async (_event, target) => {
      if (!target) throw new Error('文件路径为空');
      if (!isApprovedLocalFile(String(target))) throw new Error('不允许显示下载目录之外的文件');
      shell.showItemInFolder(String(target));
    });

    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
