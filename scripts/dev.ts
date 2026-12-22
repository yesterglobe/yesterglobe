import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, watch } from 'node:fs';

/** Starts the API and the web app together and stops both when one of them ends. */
if (!existsSync('build/atlas/atlas.db')) {
  console.log('First start: building the atlas …');
  const { build } = await import('../packages/compiler/src/build/index.ts');
  if (!(await build())) process.exit(1);
}

let stopping = false;
let restarting = false;
let api: ChildProcess;
const startApi = () => {
  api = spawn(process.execPath, ['--watch', '--watch-preserve-output', 'apps/api/src/main.ts'], {
    stdio: 'inherit',
  });
  api.on('exit', () => !restarting && stop());
};
// Every build replaces the folder, so the server has to open the new database.
let pending: ReturnType<typeof setTimeout> | undefined;
watch('build', (_, name) => {
  if (name !== 'atlas') return;
  clearTimeout(pending);
  pending = setTimeout(() => {
    if (!existsSync('build/atlas/atlas.db')) return;
    restarting = true;
    api.once('exit', () => {
      restarting = false;
      if (!stopping) startApi();
    });
    api.kill();
  }, 300);
});

// Started without npm in between, which would not pass on the signal to stop.
const web = spawn(process.execPath, ['../../node_modules/vite/bin/vite.js'], {
  cwd: 'apps/web',
  stdio: 'inherit',
});
web.on('exit', () => stop());
startApi();

function stop(): void {
  if (stopping) return;
  stopping = true;
  api.kill();
  web.kill();
  setTimeout(() => process.exit(), 500);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
