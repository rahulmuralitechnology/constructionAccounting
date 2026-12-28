import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const outDir = path.join(rootDir, 'reports');
const outPath = path.join(outDir, 'sbom.cdx.json');
mkdirSync(outDir, { recursive: true });

const rootPkg = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const lockfile = readFileSync(path.join(rootDir, 'pnpm-lock.yaml'), 'utf8');

// Extract package keys under the top-level `packages:` section of pnpm-lock.yaml (v9 format).
const components = [];
const seen = new Set();
let inPackages = false;

for (const rawLine of lockfile.split(/\r?\n/)) {
  if (/^packages:\s*$/.test(rawLine)) {
    inPackages = true;
    continue;
  }
  if (!inPackages) continue;
  if (/^[A-Za-z]/.test(rawLine)) {
    break;
  }
  const match = rawLine.match(/^ {2}['"]?([^'":]+?)['"]?:\s*$/);
  if (!match) continue;
  const spec = match[1];
  const atIdx = spec.lastIndexOf('@');
  if (atIdx <= 0) continue;
  const name = spec.slice(0, atIdx);
  const version = spec.slice(atIdx + 1).split('(')[0];
  if (!name || !version) continue;

  const key = `${name}@${version}`;
  if (seen.has(key)) continue;
  seen.add(key);

  let purl;
  if (name.startsWith('@')) {
    const [scope, pkgName] = name.split('/');
    purl = `pkg:npm/%40${scope.slice(1)}/${pkgName}@${version}`;
  } else {
    purl = `pkg:npm/${name}@${version}`;
  }

  components.push({
    type: 'library',
    'bom-ref': key,
    name,
    version,
    purl,
  });
}

components.sort((a, b) => a['bom-ref'].localeCompare(b['bom-ref']));

const sbom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber: `urn:uuid:${randomUUID()}`,
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    tools: [
      {
        vendor: 'LedgerWorks',
        name: 'generate-sbom',
        version: '1.0.0',
      },
    ],
    component: {
      type: 'application',
      name: rootPkg.name ?? 'ledgerworks',
      version: rootPkg.version ?? '0.0.0',
    },
  },
  components,
};

writeFileSync(outPath, `${JSON.stringify(sbom, null, 2)}\n`, 'utf8');
console.log(
  `Generated CycloneDX 1.5 SBOM with ${components.length} components -> reports/sbom.cdx.json`,
);
