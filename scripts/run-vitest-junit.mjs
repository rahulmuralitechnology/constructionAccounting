import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const WORKSPACE_PACKAGES = [
  { name: '@ledgerworks/core', dir: 'packages/core' },
  { name: '@ledgerworks/db', dir: 'packages/db' },
  { name: '@ledgerworks/domain', dir: 'packages/domain' },
  { name: '@ledgerworks/ui', dir: 'packages/ui' },
  { name: '@ledgerworks/server', dir: 'apps/server' },
  { name: '@ledgerworks/web', dir: 'apps/web' },
  { name: '@ledgerworks/desktop', dir: 'apps/desktop' },
];

const rootDir = process.cwd();
const outDir = path.join(rootDir, 'reports');
const outPath = path.join(outDir, 'junit.xml');
mkdirSync(outDir, { recursive: true });

const suites = [];
let totalTests = 0;
let totalFailures = 0;
let totalErrors = 0;
let totalSkipped = 0;
let totalTime = 0;
let failed = false;

for (const pkg of WORKSPACE_PACKAGES) {
  const pkgReportDir = path.join(rootDir, pkg.dir, 'reports');
  const pkgJunit = path.join(pkgReportDir, 'junit.xml');
  rmSync(pkgJunit, { force: true });

  console.log(`\n==> Running Vitest JUnit for ${pkg.name}`);
  const result = spawnSync(
    'pnpm',
    [
      '--filter',
      pkg.name,
      'exec',
      'vitest',
      'run',
      '--passWithNoTests',
      '--reporter=default',
      '--reporter=junit',
      '--outputFile=reports/junit.xml',
    ],
    {
      cwd: rootDir,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    },
  );

  if (result.status !== 0) {
    failed = true;
    console.error(`Vitest failed for ${pkg.name} (exit ${result.status ?? 'null'})`);
  }

  if (existsSync(pkgJunit)) {
    const xml = readFileSync(pkgJunit, 'utf8');
    const rootMatch = xml.match(/<testsuites\b([^>]*)>/);
    if (rootMatch) {
      const attrs = rootMatch[1] ?? '';
      totalTests += Number(attrs.match(/\btests="(\d+)"/)?.[1] ?? 0);
      totalFailures += Number(attrs.match(/\bfailures="(\d+)"/)?.[1] ?? 0);
      totalErrors += Number(attrs.match(/\berrors="(\d+)"/)?.[1] ?? 0);
      totalSkipped += Number(attrs.match(/\bskipped="(\d+)"/)?.[1] ?? 0);
      totalTime += Number(attrs.match(/\btime="([^"]+)"/)?.[1] ?? 0);
    }
    const matches = xml.match(/<testsuite\b[\s\S]*?<\/testsuite>/g) ?? [];
    for (const suite of matches) {
      suites.push(suite);
    }
    rmSync(pkgReportDir, { recursive: true, force: true });
  }
}

const merged = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  `<testsuites name="ledgerworks" tests="${totalTests}" failures="${totalFailures}" errors="${totalErrors}" skipped="${totalSkipped}" time="${totalTime.toFixed(3)}">`,
  ...suites,
  '</testsuites>',
  '',
].join('\n');

writeFileSync(outPath, merged, 'utf8');
console.log(
  `\nMerged ${suites.length} test suite(s) (${totalTests} tests, ${totalFailures} failures, ${totalErrors} errors) -> reports/junit.xml`,
);

if (failed || totalFailures > 0 || totalErrors > 0) {
  process.exit(1);
}
