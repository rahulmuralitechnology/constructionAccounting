import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const CONFIG_PATH = 'playwright.full-flow.config.ts';
const SPEC_PATH = 'e2e/full-flow/complete-application-flow.spec.ts';
const RESULTS_JSON_PATH = path.join(REPO_ROOT, 'test-results', 'full-flow-results.json');
const HTML_REPORT_PATH = path.join(REPO_ROOT, 'playwright-report', 'full-flow', 'index.html');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function parseCliArgs(argv) {
  let headless = false;
  let noBuild = false;
  const passthrough = [];
  for (const arg of argv) {
    if (arg === '--headless') headless = true;
    else if (arg === '--no-build') noBuild = true;
    else passthrough.push(arg);
  }
  return { headless, noBuild, passthrough };
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function findPgBinDir() {
  const exe = process.platform === 'win32' ? '.exe' : '';
  const candidates = [
    process.env.LEDGERWORKS_PG_BIN,
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'LedgerWorks', 'server', 'pgsql', 'bin')
      : '',
    'C:\\Users\\User\\AppData\\Local\\LedgerWorks\\server\\pgsql\\bin',
    '/usr/lib/postgresql/17/bin',
    '/usr/lib/postgresql/16/bin',
    '/usr/bin',
  ].filter(Boolean);

  for (const dir of candidates) {
    if (existsSync(path.join(dir, `initdb${exe}`)) && existsSync(path.join(dir, `pg_ctl${exe}`))) {
      return dir;
    }
  }
  return '';
}

function pgTool(binDir, name) {
  const exe = process.platform === 'win32' ? '.exe' : '';
  return binDir ? path.join(binDir, `${name}${exe}`) : `${name}${exe}`;
}

// --- Pure Node.js ASN.1 DER self-signed X.509 v3 certificate generator ---
function derLength(len) {
  if (len < 0x80) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag, content) {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
}

function derSeq(...items) {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(...items) {
  return derTag(0x31, Buffer.concat(items));
}

function derInt(value) {
  let buf = Buffer.isBuffer(value) ? value : Buffer.from([value]);
  while (buf.length > 1 && buf[0] === 0 && (buf[1] & 0x80) === 0) {
    buf = buf.subarray(1);
  }
  if (buf[0] & 0x80) buf = Buffer.concat([Buffer.from([0]), buf]);
  return derTag(0x02, buf);
}

function derOid(dotted) {
  const parts = dotted.split('.').map(Number);
  const out = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i += 1) {
    let val = parts[i];
    const octets = [val & 0x7f];
    val >>= 7;
    while (val > 0) {
      octets.unshift((val & 0x7f) | 0x80);
      val >>= 7;
    }
    out.push(...octets);
  }
  return derTag(0x06, Buffer.from(out));
}

function derUtf8(text) {
  return derTag(0x0c, Buffer.from(text, 'utf8'));
}

function derUtcTime(text) {
  return derTag(0x17, Buffer.from(text, 'ascii'));
}

function derBitString(buf) {
  return derTag(0x03, Buffer.concat([Buffer.from([0]), buf]));
}

function derExplicit(num, inner) {
  return derTag(0xa0 | num, inner);
}

function generateSelfSignedCert() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });

  const sha256WithRsa = derSeq(derOid('1.2.840.113549.1.1.11'), derTag(0x05, Buffer.alloc(0)));
  const subject = derSeq(derSet(derSeq(derOid('2.5.4.3'), derUtf8('localhost'))));
  const validity = derSeq(derUtcTime('200101000000Z'), derUtcTime('350101000000Z'));

  const sanEntries = Buffer.concat([
    derTag(0x82, Buffer.from('localhost', 'ascii')),
    derTag(0x82, Buffer.from('audit.localhost', 'ascii')),
    derTag(0x82, Buffer.from('ledgerworks-ts.localhost', 'ascii')),
    derTag(0x87, Buffer.from([127, 0, 0, 1])),
  ]);
  const sanExt = derSeq(derOid('2.5.29.17'), derTag(0x04, derSeq(sanEntries)));
  const bcExt = derSeq(
    derOid('2.5.29.19'),
    derTag(0x01, Buffer.from([0xff])),
    derTag(0x04, derSeq()),
  );
  const extensions = derExplicit(3, derSeq(bcExt, sanExt));

  const serial = crypto.randomBytes(8);
  serial[0] &= 0x7f;

  const tbs = derSeq(
    derExplicit(0, derInt(2)),
    derInt(serial),
    sha256WithRsa,
    subject,
    validity,
    subject,
    spkiDer,
    extensions,
  );

  const signature = crypto.createSign('RSA-SHA256').update(tbs).sign(privateKey);
  const certDer = derSeq(tbs, sha256WithRsa, derBitString(signature));
  const b64 = certDer.toString('base64').match(/.{1,64}/g).join('\n');
  const certPem = `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;

  return { keyPem, certPem };
}

// --- In-process S3-compatible mock ---
function startS3Server() {
  const buckets = new Map(); // bucketName -> Map<key, { body: Buffer, contentType: string }>

  const escapeXml = (str) =>
    str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const rawPath = url.pathname.replace(/^\/+/, '');
    const slashIdx = rawPath.indexOf('/');
    const bucket = decodeURIComponent(slashIdx === -1 ? rawPath : rawPath.slice(0, slashIdx));
    const key = slashIdx === -1 ? '' : decodeURIComponent(rawPath.slice(slashIdx + 1));

    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      if (!bucket) {
        res.writeHead(400).end();
        return;
      }

      if (!key) {
        if (req.method === 'HEAD') {
          res.writeHead(buckets.has(bucket) ? 200 : 404).end();
          return;
        }
        if (req.method === 'PUT') {
          if (!buckets.has(bucket)) buckets.set(bucket, new Map());
          res.writeHead(200).end();
          return;
        }
        if (req.method === 'GET') {
          const store = buckets.get(bucket);
          if (!store) {
            res.writeHead(404, { 'content-type': 'application/xml' });
            res.end('<Error><Code>NoSuchBucket</Code></Error>');
            return;
          }
          const prefix = url.searchParams.get('prefix') ?? '';
          const contents = [];
          for (const [objKey, obj] of store.entries()) {
            if (prefix && !objKey.startsWith(prefix)) continue;
            contents.push(
              `<Contents><Key>${escapeXml(objKey)}</Key><Size>${obj.body.length}</Size></Contents>`,
            );
          }
          const xml =
            `<?xml version="1.0" encoding="UTF-8"?>` +
            `<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">` +
            `<Name>${escapeXml(bucket)}</Name><IsTruncated>false</IsTruncated>` +
            `${contents.join('')}</ListBucketResult>`;
          res.writeHead(200, { 'content-type': 'application/xml' });
          res.end(xml);
          return;
        }
        res.writeHead(405).end();
        return;
      }

      const store = buckets.get(bucket);
      if (!store) {
        res.writeHead(404, { 'content-type': 'application/xml' });
        res.end('<Error><Code>NoSuchBucket</Code></Error>');
        return;
      }

      if (req.method === 'PUT') {
        const contentType = String(req.headers['content-type'] ?? 'application/octet-stream');
        store.set(key, { body, contentType });
        const etag = crypto.createHash('md5').update(body).digest('hex');
        res.writeHead(200, { ETag: `"${etag}"` }).end();
        return;
      }

      if (req.method === 'GET' || req.method === 'HEAD') {
        const obj = store.get(key);
        if (!obj) {
          res.writeHead(404, { 'content-type': 'application/xml' });
          res.end('<Error><Code>NoSuchKey</Code></Error>');
          return;
        }
        res.writeHead(200, {
          'content-type': obj.contentType,
          'content-length': String(obj.body.length),
        });
        res.end(req.method === 'HEAD' ? undefined : obj.body);
        return;
      }

      if (req.method === 'DELETE') {
        store.delete(key);
        res.writeHead(204).end();
        return;
      }

      res.writeHead(405).end();
    });
  });

  return server;
}

// --- In-process SMTP + Mailpit-compatible API server ---
function decodeQuotedPrintable(input) {
  const unfolded = input.replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < unfolded.length; i += 1) {
    if (unfolded[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unfolded.charCodeAt(i) & 0xff);
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function parseMimeBody(raw) {
  const sepIdx = raw.search(/\r?\n\r?\n/);
  if (sepIdx === -1) return { headers: {}, text: raw };
  const sepLen = raw.slice(sepIdx).startsWith('\r\n\r\n') ? 4 : 2;
  const headerBlock = raw.slice(0, sepIdx).replace(/\r?\n[ \t]+/g, ' ');
  const body = raw.slice(sepIdx + sepLen);
  const headers = {};
  for (const line of headerBlock.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon > 0) {
      headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
    }
  }

  const contentType = headers['content-type'] ?? '';
  const boundaryMatch = contentType.match(/boundary="?([^";]+)"?/i);
  if (boundaryMatch) {
    const boundary = boundaryMatch[1];
    const parts = body.split(`--${boundary}`);
    let plainText = '';
    for (const part of parts) {
      if (part.trim() === '' || part.trim() === '--') continue;
      const parsed = parseMimeBody(part.replace(/^\r?\n/, ''));
      const ct = (parsed.headers['content-type'] ?? '').toLowerCase();
      if (!ct || ct.includes('text/plain')) {
        plainText = parsed.text;
        break;
      }
      if (!plainText) plainText = parsed.text;
    }
    return { headers, text: plainText || body };
  }

  const cte = (headers['content-transfer-encoding'] ?? '').toLowerCase();
  let decoded = body;
  if (cte.includes('quoted-printable')) decoded = decodeQuotedPrintable(body);
  else if (cte.includes('base64')) {
    decoded = Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('utf8');
  }
  return { headers, text: decoded };
}

function startMailServers() {
  const messages = [];

  const smtpServer = net.createServer((socket) => {
    socket.setEncoding('utf8');
    let buffer = '';
    let inData = false;
    let dataLines = [];
    let recipients = [];

    socket.write('220 localhost ESMTP LedgerWorks-Test\r\n');

    const processLine = (line) => {
      if (inData) {
        if (line === '.') {
          inData = false;
          const raw = dataLines.join('\r\n');
          dataLines = [];
          const parsed = parseMimeBody(raw);
          const toHeader = parsed.headers.to ?? '';
          const subject = parsed.headers.subject ?? '';
          messages.unshift({
            ID: crypto.randomUUID(),
            Subject: subject,
            To: recipients.join(', ') + ' ' + toHeader,
            Text: parsed.text,
          });
          recipients = [];
          socket.write('250 2.0.0 Ok\r\n');
          return;
        }
        dataLines.push(line.startsWith('..') ? line.slice(1) : line);
        return;
      }

      const upper = line.toUpperCase();
      if (upper.startsWith('EHLO')) {
        socket.write('250-localhost\r\n250 SIZE 10485760\r\n');
      } else if (upper.startsWith('HELO')) {
        socket.write('250 localhost\r\n');
      } else if (upper.startsWith('MAIL FROM:')) {
        recipients = [];
        socket.write('250 2.1.0 Ok\r\n');
      } else if (upper.startsWith('RCPT TO:')) {
        const match = line.match(/<([^>]+)>/);
        recipients.push(match ? match[1] : line.slice(8).trim());
        socket.write('250 2.1.5 Ok\r\n');
      } else if (upper === 'DATA') {
        inData = true;
        dataLines = [];
        socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
      } else if (upper === 'RSET') {
        recipients = [];
        socket.write('250 2.0.0 Ok\r\n');
      } else if (upper === 'NOOP') {
        socket.write('250 2.0.0 Ok\r\n');
      } else if (upper === 'QUIT') {
        socket.write('221 2.0.0 Bye\r\n');
        socket.end();
      } else {
        socket.write('250 Ok\r\n');
      }
    };

    socket.on('data', (chunk) => {
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        processLine(line);
      }
    });
  });

  const mailApiServer = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/api/v1/search') {
      const query = url.searchParams.get('query') ?? '';
      const toMatch = query.match(/to:"([^"]+)"/i);
      const needle = (toMatch ? toMatch[1] : query).trim().toLowerCase();
      const matched = messages
        .filter((m) => !needle || m.To.toLowerCase().includes(needle))
        .map((m) => ({ ID: m.ID, Subject: m.Subject }));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ messages: matched }));
      return;
    }

    const msgMatch = url.pathname.match(/^\/api\/v1\/message\/([^/]+)$/);
    if (msgMatch) {
      const msg = messages.find((m) => m.ID === msgMatch[1]);
      if (!msg) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ID: msg.ID, Subject: msg.Subject, Text: msg.Text }));
      return;
    }

    res.writeHead(404).end();
  });

  return { smtpServer, mailApiServer };
}

// --- In-process HTTPS reverse proxy + SPA static server ---
function startHttpsGateway({ certPem, keyPem, apiPort, webDistDir }) {
  const server = https.createServer({ key: keyPem, cert: certPem }, (req, res) => {
    const rawUrl = req.url ?? '/';
    const hostHeader = String(req.headers.host ?? '');
    const isAuditorHost = hostHeader.split(':')[0]?.toLowerCase() === 'audit.localhost';

    if (rawUrl.startsWith('/api/') || rawUrl === '/api' || rawUrl.startsWith('/updates/')) {
      const targetPath = rawUrl.startsWith('/api/')
        ? rawUrl.slice(4)
        : rawUrl === '/api'
          ? '/'
          : rawUrl;

      const headers = { ...req.headers };
      delete headers['x-ledgerworks-tunnel'];
      delete headers['x-ledgerworks-auditor-host'];
      if (isAuditorHost) {
        headers['x-ledgerworks-tunnel'] = 'cloudflare-auditor';
        headers['x-ledgerworks-auditor-host'] = hostHeader;
      }
      headers['x-forwarded-for'] = '127.0.0.1';
      headers['x-forwarded-proto'] = 'https';
      headers['x-forwarded-host'] = hostHeader;

      const upstream = http.request(
        {
          hostname: '127.0.0.1',
          port: apiPort,
          path: targetPath,
          method: req.method,
          headers,
        },
        (upstreamRes) => {
          res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
          upstreamRes.pipe(res);
        },
      );
      upstream.on('error', (err) => {
        if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
        res.end(`Upstream API error: ${err.message}`);
      });
      req.pipe(upstream);
      return;
    }

    const url = new URL(rawUrl, 'https://localhost');
    let relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (!relPath) relPath = 'index.html';
    const candidate = path.resolve(webDistDir, relPath);
    const insideWeb = candidate.startsWith(path.resolve(webDistDir));
    const filePath =
      insideWeb && existsSync(candidate) && !candidate.endsWith(path.sep)
        ? candidate
        : path.join(webDistDir, 'index.html');

    try {
      const data = readFileSync(filePath);
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'content-type': MIME_TYPES[ext] ?? 'application/octet-stream',
      });
      res.end(data);
    } catch {
      res.writeHead(404).end('Not found');
    }
  });

  return server;
}

function listenServer(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    if (!server) return resolve();
    server.close(() => resolve());
  });
}

async function waitForHealth(httpsPort, timeoutMs = 30_000) {
  const started = Date.now();
  const agent = new https.Agent({ rejectUnauthorized: false });
  while (Date.now() - started < timeoutMs) {
    try {
      const ok = await new Promise((resolve) => {
        const req = https.get(
          `https://localhost:${httpsPort}/api/health`,
          { agent, timeout: 2_000 },
          (res) => {
            let body = '';
            res.on('data', (d) => (body += d));
            res.on('end', () => {
              try {
                const parsed = JSON.parse(body);
                resolve(res.statusCode === 200 && parsed.status === 'ok');
              } catch {
                resolve(false);
              }
            });
          },
        );
        req.on('error', () => resolve(false));
        req.on('timeout', () => {
          req.destroy();
          resolve(false);
        });
      });
      if (ok) return;
    } catch {
      // Retry until timeout.
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for https://localhost:${httpsPort}/api/health`);
}

function runCommand(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: REPO_ROOT,
      stdio: 'inherit',
      shell: process.platform === 'win32' && !path.isAbsolute(cmd),
      ...opts,
    });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

function printExecutionSummary() {
  if (!existsSync(RESULTS_JSON_PATH)) return;
  try {
    const report = JSON.parse(readFileSync(RESULTS_JSON_PATH, 'utf8'));
    const stats = report.stats ?? {};
    const expected = Number(stats.expected ?? 0);
    const unexpected = Number(stats.unexpected ?? 0);
    const flaky = Number(stats.flaky ?? 0);
    const skipped = Number(stats.skipped ?? 0);
    const total = expected + unexpected + flaky + skipped;
    console.log('\n=== Full-Flow E2E Execution Summary ===');
    console.log(
      `Total: ${total} | Passed: ${expected + flaky} | Failed: ${unexpected} | Skipped: ${skipped}`,
    );
    console.log(`JSON results : ${RESULTS_JSON_PATH}`);
    console.log(`HTML report  : ${HTML_REPORT_PATH}`);
  } catch {
    // Ignore malformed JSON summary errors.
  }
}

async function main() {
  const { headless, noBuild, passthrough } = parseCliArgs(process.argv.slice(2));
  const playwrightArgs = [
    'exec',
    'playwright',
    'test',
    SPEC_PATH,
    `--config=${CONFIG_PATH}`,
    ...(headless ? [] : ['--headed']),
    ...passthrough,
  ];
  const headlessEnv = headless ? { LEDGERWORKS_E2E_HEADLESS: '1' } : {};

  // If caller explicitly pointed to an external deployment, run directly against it.
  if (process.env.LEDGERWORKS_DEPLOY_URL) {
    console.log(`Running full-flow Playwright suite against ${process.env.LEDGERWORKS_DEPLOY_URL}`);
    const code = await runCommand('pnpm', playwrightArgs, {
      env: { ...process.env, ...headlessEnv },
    });
    printExecutionSummary();
    process.exit(code);
  }

  if (!noBuild) {
    console.log('Building @ledgerworks/server and @ledgerworks/web...');
    const buildCode = await runCommand('pnpm', [
      'turbo',
      'run',
      'build',
      '--filter=@ledgerworks/server',
      '--filter=@ledgerworks/web',
    ]);
    if (buildCode !== 0) process.exit(buildCode);
  }

  const serverEntry = path.join(REPO_ROOT, 'apps', 'server', 'dist', 'index.js');
  const seedEntry = path.join(REPO_ROOT, 'apps', 'server', 'dist', 'seed.js');
  const webDistDir = path.join(REPO_ROOT, 'apps', 'web', 'dist');
  if (!existsSync(serverEntry) || !existsSync(seedEntry) || !existsSync(path.join(webDistDir, 'index.html'))) {
    throw new Error('Built server or web artifacts are missing. Re-run without --no-build.');
  }

  const pgBinDir = findPgBinDir();
  const tmpRoot = path.join(os.tmpdir(), `ledgerworks-e2e-full-flow-${process.pid}-${Date.now()}`);
  const pgDataDir = path.join(tmpRoot, 'pgdata');
  const pgLogPath = path.join(tmpRoot, 'postgres.log');
  const updatesDir = path.join(tmpRoot, 'updates');
  mkdirSync(tmpRoot, { recursive: true });
  mkdirSync(updatesDir, { recursive: true });

  const [pgPort, s3Port, smtpPort, mailApiPort, apiPort, httpsPort] = await Promise.all([
    getFreePort(),
    getFreePort(),
    getFreePort(),
    getFreePort(),
    getFreePort(),
    getFreePort(),
  ]);

  const appDbPassword = crypto.randomBytes(18).toString('hex');
  const mfaEncryptionKey = crypto.randomBytes(32).toString('hex');
  const adminDbUrl = `postgres://postgres@127.0.0.1:${pgPort}/ledgerworks_e2e`;
  const appDbUrl = `postgres://ledgerworks_app:${appDbPassword}@127.0.0.1:${pgPort}/ledgerworks_e2e`;
  const publicUrl = `https://localhost:${httpsPort}`;
  const mailpitUrl = `http://127.0.0.1:${mailApiPort}`;
  const s3Endpoint = `http://127.0.0.1:${s3Port}`;

  let pgStarted = false;
  let apiChild = null;
  let s3Server = null;
  let smtpServer = null;
  let mailApiServer = null;
  let httpsServer = null;

  const cleanup = async () => {
    if (apiChild && apiChild.exitCode === null) {
      apiChild.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 800));
      if (apiChild.exitCode === null) apiChild.kill('SIGKILL');
    }
    await Promise.all([
      closeServer(httpsServer),
      closeServer(mailApiServer),
      closeServer(smtpServer),
      closeServer(s3Server),
    ]);
    if (pgStarted) {
      try {
        execFileSync(pgTool(pgBinDir, 'pg_ctl'), ['-D', pgDataDir, '-m', 'fast', '-w', 'stop'], {
          stdio: 'ignore',
        });
      } catch {
        // Ignore stop errors during teardown.
      }
    }
    try {
      rmSync(tmpRoot, { recursive: true, force: true });
    } catch {
      // Ignore locked temp dir cleanup errors on Windows.
    }
  };

  process.once('SIGINT', async () => {
    await cleanup();
    process.exit(130);
  });
  process.once('SIGTERM', async () => {
    await cleanup();
    process.exit(143);
  });

  try {
    console.log(`Starting isolated ephemeral Postgres on 127.0.0.1:${pgPort}...`);
    execFileSync(
      pgTool(pgBinDir, 'initdb'),
      ['-D', pgDataDir, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-locale'],
      { stdio: 'pipe' },
    );
    execFileSync(
      pgTool(pgBinDir, 'pg_ctl'),
      ['-D', pgDataDir, '-l', pgLogPath, '-o', `-h 127.0.0.1 -p ${pgPort}`, '-w', 'start'],
      { stdio: 'ignore' },
    );
    pgStarted = true;
    execFileSync(
      pgTool(pgBinDir, 'createdb'),
      ['-h', '127.0.0.1', '-p', String(pgPort), '-U', 'postgres', 'ledgerworks_e2e'],
      { stdio: 'pipe' },
    );

    s3Server = startS3Server();
    await listenServer(s3Server, s3Port);

    ({ smtpServer, mailApiServer } = startMailServers());
    await listenServer(smtpServer, smtpPort);
    await listenServer(mailApiServer, mailApiPort);

    const sharedServerEnv = {
      ...process.env,
      NODE_ENV: 'test',
      APP_VERSION: '1.0.6-e2e',
      S3_ENDPOINT: s3Endpoint,
      S3_REGION: 'us-east-1',
      S3_ACCESS_KEY: 'e2e',
      S3_SECRET_KEY: 'e2e-secret',
      S3_BUCKET: 'ledgerworks',
      BACKUP_S3_BUCKET: 'ledgerworks-backups',
      UPDATES_DIR: updatesDir,
      PUBLIC_URL: publicUrl,
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtpPort),
      SMTP_SECURE: 'false',
      MFA_ENCRYPTION_KEY: mfaEncryptionKey,
    };

    console.log('Running database migrations and storage bootstrap...');
    const seedCode = await runCommand(process.execPath, [seedEntry], {
      env: {
        ...sharedServerEnv,
        DATABASE_URL: adminDbUrl,
        APP_DB_PASSWORD: appDbPassword,
      },
    });
    if (seedCode !== 0) {
      throw new Error(`Seed/bootstrap failed with exit code ${seedCode}`);
    }

    const { keyPem, certPem } = generateSelfSignedCert();
    httpsServer = startHttpsGateway({ certPem, keyPem, apiPort, webDistDir });
    await listenServer(httpsServer, httpsPort);

    console.log(`Starting isolated API server on 127.0.0.1:${apiPort} (gateway ${publicUrl})...`);
    apiChild = spawn(process.execPath, [serverEntry], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...sharedServerEnv,
        HOST: '127.0.0.1',
        PORT: String(apiPort),
        TRUST_PROXY: 'true',
        DATABASE_URL: appDbUrl,
        LOGIN_MAX_FAILURES: '25',
        LOGIN_MAX_FAILURES_PER_IP: '200',
        PASSWORD_RESET_MAX_PER_HOUR: '20',
      },
    });
    apiChild.stderr.on('data', (chunk) => {
      process.stderr.write(chunk);
    });

    await waitForHealth(httpsPort);
    console.log(`Ephemeral LedgerWorks stack healthy at ${publicUrl}`);

    const testExitCode = await runCommand('pnpm', playwrightArgs, {
      env: {
        ...sharedServerEnv,
        ...headlessEnv,
        LEDGERWORKS_E2E_NATIVE: '1',
        LEDGERWORKS_DEPLOY_URL: publicUrl,
        LEDGERWORKS_MAILPIT_URL: mailpitUrl,
        LEDGERWORKS_E2E_DATABASE_URL: adminDbUrl,
        LEDGERWORKS_E2E_PSQL: pgTool(pgBinDir, 'psql'),
        LEDGERWORKS_E2E_MFA_KEY: mfaEncryptionKey,
      },
    });

    printExecutionSummary();
    process.exitCode = testExitCode;
  } finally {
    await cleanup();
  }
}

await main();
