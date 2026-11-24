import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(path.join(desktopDir, 'package.json'), 'utf8')) as {
  version: string;
};

const certFile = process.env.CSC_LINK ?? process.env.WIN_CSC_LINK ?? '';
const certPass = process.env.CSC_KEY_PASSWORD ?? process.env.WIN_CSC_KEY_PASSWORD ?? '';
const allowUnsigned = process.env.LEDGERWORKS_ALLOW_UNSIGNED === '1';

if ((!certFile || !certPass) && !allowUnsigned) {
  console.error(
    'Windows Authenticode signing certificate is required (set CSC_LINK and CSC_KEY_PASSWORD, or LEDGERWORKS_ALLOW_UNSIGNED=1 for local dry builds).',
  );
  process.exit(1);
}

execFileSync(
  'pnpm',
  ['exec', 'electron-builder', '--win', 'nsis', '--config', 'electron-builder.yml', '--publish', 'never'],
  {
    cwd: desktopDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      ...(certFile ? { CSC_LINK: certFile } : {}),
      ...(certPass ? { CSC_KEY_PASSWORD: certPass } : {}),
    },
    shell: process.platform === 'win32',
  },
);

const expectedManifest = path.join(desktopDir, 'dist-installer', 'latest.yml');
if (!existsSync(expectedManifest)) {
  throw new Error(`Expected NSIS update manifest at ${expectedManifest}`);
}
console.log(`Packaged LedgerWorks Desktop v${pkg.version} NSIS installer into dist-installer/.`);
