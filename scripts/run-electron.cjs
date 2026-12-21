// Launch the Electron binary without inheriting ELECTRON_RUN_AS_NODE
// (some Windows shells/CI environments set it globally, which makes
// electron.exe behave like plain Node.js and crash the main process).
const { spawn } = require('node:child_process');
const electron = require('electron');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electron, process.argv.slice(2), {
  stdio: 'inherit',
  env,
  windowsHide: false,
});

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
child.on('error', (err) => {
  console.error('[electron] failed to launch:', err.message);
  process.exit(1);
});
