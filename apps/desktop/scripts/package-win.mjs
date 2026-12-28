import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(
  readFileSync(path.join(desktopDir, 'package.json'), 'utf8').replace(/^\uFEFF/, ''),
);

const certFile = process.env.CSC_LINK ?? process.env.WIN_CSC_LINK ?? '';
const certPass = process.env.CSC_KEY_PASSWORD ?? process.env.WIN_CSC_KEY_PASSWORD ?? '';
const allowUnsigned = process.env.LEDGERWORKS_ALLOW_UNSIGNED === '1';

if ((!certFile || !certPass) && !allowUnsigned) {
  console.error(
    'Windows Authenticode signing certificate is required (set CSC_LINK and CSC_KEY_PASSWORD, or LEDGERWORKS_ALLOW_UNSIGNED=1 for local dry builds).',
  );
  process.exit(1);
}

process.chdir(desktopDir);
if (certFile) process.env.CSC_LINK = certFile;
if (certPass) process.env.CSC_KEY_PASSWORD = certPass;

const desktopReq = createRequire(import.meta.url);
if (process.platform === 'win32') {
  // Keep NSIS template include paths under 32-bit makensis.exe's 260-char MAX_PATH.
  const ebPkgPath = desktopReq.resolve('electron-builder/package.json');
  const ebReq = createRequire(ebPkgPath);
  const nsisUtil = ebReq('app-builder-lib/out/targets/nsis/nsisUtil');
  if (typeof nsisUtil.nsisTemplatesDir === 'string' && nsisUtil.nsisTemplatesDir.length > 180) {
    const shortTemplatesDir = execSync(`for %I in ("${nsisUtil.nsisTemplatesDir}") do @echo %~sI`, {
      encoding: 'utf8',
      shell: 'cmd.exe',
    }).trim();
    if (shortTemplatesDir) {
      nsisUtil.nsisTemplatesDir = shortTemplatesDir;
    }
  }
}

const { build } = desktopReq('electron-builder');
await build({
  win: ['nsis'],
  config: 'electron-builder.yml',
  publish: 'never',
});

const expectedManifest = path.join(desktopDir, 'dist-installer', 'latest.yml');
if (!existsSync(expectedManifest)) {
  throw new Error(`Expected NSIS update manifest at ${expectedManifest}`);
}
console.log(`Packaged LedgerWorks Desktop v${pkg.version} NSIS installer into dist-installer/.`);
