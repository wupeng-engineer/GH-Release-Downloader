const { contextBridge, ipcRenderer } = require('electron');

const platformMap = { win32: 'windows', darwin: 'macos', linux: 'linux' };
const platform = platformMap[process.platform] || 'windows';

const api = {
  isElectron: true,
  isCapacitor: false,
  platform,
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  pickDirectory: (current) => ipcRenderer.invoke('dialog:pick-directory', current),
  downloadStart: (options) => ipcRenderer.invoke('download:start', options),
  downloadPause: (taskId) => ipcRenderer.invoke('download:pause', taskId),
  downloadCancel: (taskId) => ipcRenderer.invoke('download:cancel', taskId),
  onDownloadEvent: (cb) => {
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('download:event', listener);
    return () => ipcRenderer.removeListener('download:event', listener);
  },
  oauthGithubDeviceCode: (clientId, scope) => ipcRenderer.invoke('oauth:github-device-code', { clientId, scope }),
  oauthGithubAccessToken: (clientId, deviceCode) => ipcRenderer.invoke('oauth:github-access-token', { clientId, deviceCode }),
  saveBlob: async ({ fileName, relativePath, directory, blob }) => {
    const data = await blob.arrayBuffer();
    return ipcRenderer.invoke('file:save-blob', { fileName, relativePath, directory, data });
  },
  notify: (title, body) => ipcRenderer.invoke('app:notify', title, body),
  appendNativeLog: (line) => ipcRenderer.invoke('log:append', line),
  readNativeLogs: () => ipcRenderer.invoke('log:read'),
  clearNativeLogs: () => ipcRenderer.invoke('log:clear'),
  openFile: (target) => ipcRenderer.invoke('shell:open-file', target),
  showItemInFolder: (target) => ipcRenderer.invoke('shell:show-in-folder', target),
  readSecrets: () => ipcRenderer.sendSync('secrets:get'),
  writeSecrets: (credentials) => ipcRenderer.sendSync('secrets:set', credentials),
  getVersion: () => ipcRenderer.sendSync('app:get-version'),
  getUpdateMode: () => ipcRenderer.sendSync('update:mode'),
  desktopUpdateDownload: (options) => ipcRenderer.invoke('update:download', options),
  desktopUpdateInstall: () => ipcRenderer.invoke('update:install'),
  onDesktopUpdateEvent: (cb) => {
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('update:event', listener);
    return () => ipcRenderer.removeListener('update:event', listener);
  },
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => ipcRenderer.sendSync('window:is-maximized'),
  },
};

contextBridge.exposeInMainWorld('ghrd', api);
