export interface SemverVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string | null;
}

const SEMVER_REGEX = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

export function parseSemver(raw: string): SemverVersion | null {
  const match = raw.trim().match(SEMVER_REGEX);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
  };
}

export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    if (a === b) return 0;
    return a > b ? 1 : -1;
  }
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (pa.prerelease === pb.prerelease) return 0;
  // Release version is newer than pre-release of same tuple.
  if (pa.prerelease === null) return 1;
  if (pb.prerelease === null) return -1;
  return pa.prerelease > pb.prerelease ? 1 : -1;
}

export interface GenericUpdateFile {
  url: string;
  sha512: string;
  size?: number;
}

export interface GenericUpdateManifest {
  version: string;
  path: string;
  sha512: string;
  size?: number;
  releaseDate: string;
  releaseNotes?: string;
  files: GenericUpdateFile[];
}

function unquoteYaml(val: string): string {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Parses an electron-builder `latest.yml` generic provider update manifest.
 */
export function parseGenericUpdateManifest(yamlText: string): GenericUpdateManifest {
  const lines = yamlText.replace(/\r\n/g, '\n').split('\n');
  let version = '';
  let filePath = '';
  let sha512 = '';
  let size: number | undefined;
  let releaseDate = '';
  let releaseNotes: string | undefined;
  const files: GenericUpdateFile[] = [];
  let inFiles = false;
  let currentFile: Partial<GenericUpdateFile> | null = null;

  const flushFile = () => {
    if (currentFile?.url && currentFile?.sha512) {
      files.push({
        url: currentFile.url,
        sha512: currentFile.sha512,
        ...(currentFile.size !== undefined ? { size: currentFile.size } : {}),
      });
    }
    currentFile = null;
  };

  for (const rawLine of lines) {
    if (!rawLine.trim() || rawLine.trim().startsWith('#')) continue;
    const indent = rawLine.search(/\S/);
    const trimmed = rawLine.trim();

    if (indent === 0) {
      flushFile();
      inFiles = false;
      const colonIdx = trimmed.indexOf(':');
      if (colonIdx <= 0) continue;
      const key = trimmed.slice(0, colonIdx).trim();
      const val = unquoteYaml(trimmed.slice(colonIdx + 1));
      if (key === 'version') version = val;
      else if (key === 'path') filePath = val;
      else if (key === 'sha512') sha512 = val;
      else if (key === 'size' && Number.isFinite(Number(val))) size = Number(val);
      else if (key === 'releaseDate') releaseDate = val;
      else if (key === 'releaseNotes') releaseNotes = val;
      else if (key === 'files') inFiles = true;
    } else if (inFiles) {
      const clean = trimmed.startsWith('- ') ? trimmed.slice(2).trim() : trimmed;
      if (trimmed.startsWith('- ')) flushFile();
      if (!currentFile) currentFile = {};
      const colonIdx = clean.indexOf(':');
      if (colonIdx <= 0) continue;
      const key = clean.slice(0, colonIdx).trim();
      const val = unquoteYaml(clean.slice(colonIdx + 1));
      if (key === 'url') currentFile.url = val;
      else if (key === 'sha512') currentFile.sha512 = val;
      else if (key === 'size' && Number.isFinite(Number(val))) currentFile.size = Number(val);
    }
  }
  flushFile();

  if (!version || !parseSemver(version)) {
    throw new Error('Update manifest is missing a valid version.');
  }
  const primaryFile = files[0];
  const resolvedPath = filePath || primaryFile?.url || '';
  const resolvedSha = sha512 || primaryFile?.sha512 || '';
  if (!resolvedPath || !resolvedSha) {
    throw new Error('Update manifest is missing path or sha512 digest.');
  }
  return {
    version,
    path: resolvedPath,
    sha512: resolvedSha,
    ...(size !== undefined
      ? { size }
      : primaryFile?.size !== undefined
        ? { size: primaryFile.size }
        : {}),
    releaseDate: releaseDate || new Date().toISOString(),
    ...(releaseNotes ? { releaseNotes } : {}),
    files:
      files.length > 0
        ? files
        : [{ url: resolvedPath, sha512: resolvedSha, ...(size !== undefined ? { size } : {}) }],
  };
}

export function formatGenericUpdateManifest(manifest: GenericUpdateManifest): string {
  const lines: string[] = [`version: ${manifest.version}`, 'files:'];
  const files =
    manifest.files.length > 0
      ? manifest.files
      : [
          {
            url: manifest.path,
            sha512: manifest.sha512,
            ...(manifest.size !== undefined ? { size: manifest.size } : {}),
          },
        ];
  for (const file of files) {
    lines.push(`  - url: ${file.url}`);
    lines.push(`    sha512: ${file.sha512}`);
    if (file.size !== undefined) lines.push(`    size: ${file.size}`);
  }
  lines.push(`path: ${manifest.path}`);
  lines.push(`sha512: ${manifest.sha512}`);
  lines.push(`releaseDate: '${manifest.releaseDate}'`);
  if (manifest.releaseNotes) {
    lines.push(`releaseNotes: '${manifest.releaseNotes.replaceAll("'", "''")}'`);
  }
  return `${lines.join('\n')}\n`;
}

export function isUpdateAvailable(currentVersion: string, candidateVersion: string): boolean {
  return compareSemver(candidateVersion, currentVersion) > 0;
}
