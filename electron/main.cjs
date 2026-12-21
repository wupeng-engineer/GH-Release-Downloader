const { app, BrowserWindow, ipcMain, dialog, shell, Notification, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');

/** @type {Map<string, { controller: AbortController, paused: boolean, cancelled: boolean }>} */
const downloads = new Map();
let mainWindow = null;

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
  if (!raw || raw.startsWith('/storage/') || raw.startsWith('/sdcard/')) {
    return path.join(app.getPath('downloads'), 'GHReleaseDownloader');
  }
  return path.resolve(raw);
}

function safeTarget(base, relativePath, fileName) {
  const segments = String(relativePath || '')
    .split(/[\\/]+/)
    .filter((part) => part && part !== '.' && part !== '..');
  const name = path.basename(String(fileName || 'download.bin'));
  const target = path.resolve(base, ...segments, name);
  const baseWithSep = base.endsWith(path.sep) ? base : base + path.sep;
  if (!target.startsWith(baseWithSep)) throw new Error('非法的保存路径');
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
  const { taskId, url, fileName, directory, relativePath, token, resume } = options || {};
  if (!taskId || !url) throw new Error('缺少下载参数');
  if (!/^https?:\/\//i.test(url)) throw new Error('仅支持 http/https 下载地址');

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
  if (token) headers.Authorization = /^Bearer\s/i.test(token) ? token : `Bearer ${token}`;
  if (startAt > 0) headers.Range = `bytes=${startAt}-`;

  let writeStream = null;
  try {
    const response = await fetch(url, { redirect: 'follow', headers, signal: controller.signal });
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

function createWindow() {
  const isMac = process.platform === 'darwin';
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
      sandbox: false,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  if (app.isPackaged) {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  } else {
    const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173';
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
    createWindow();

    ipcMain.on('app:get-version', (event) => { event.returnValue = app.getVersion(); });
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
      if (!/^https?:\/\//i.test(String(url || ''))) throw new Error('仅支持打开 http/https 链接');
      await shell.openExternal(url);
    });

    ipcMain.handle('oauth:github-device-code', async (_event, payload) => {
      const clientId = String((payload && payload.clientId) || '').trim();
      const scope = String((payload && payload.scope) || 'repo').trim().slice(0, 200) || 'repo';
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
      const dir = safeBaseDirectory(current);
      if (dir && fs.existsSync(dir)) options.defaultPath = dir;
      const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) return null;
      return result.filePaths[0];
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
      const error = await shell.openPath(String(target));
      if (error) throw new Error(error);
    });

    ipcMain.handle('shell:show-in-folder', async (_event, target) => {
      if (target) shell.showItemInFolder(String(target));
    });

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
