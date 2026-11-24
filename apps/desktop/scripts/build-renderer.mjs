import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webDir = path.resolve(desktopDir, '../web');
const rendererDir = path.join(desktopDir, 'renderer');

// The desktop window loads the UI from file://, which needs relative asset paths.
execFileSync(
  'pnpm',
  ['exec', 'vite', 'build', '--base', './', '--outDir', rendererDir, '--emptyOutDir'],
  { cwd: webDir, stdio: 'inherit', shell: process.platform === 'win32' },
);
console.log(`Built the desktop renderer into ${rendererDir}`);
