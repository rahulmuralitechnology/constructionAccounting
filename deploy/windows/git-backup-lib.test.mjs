import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  decryptAes256Gcm,
  encryptAes256Gcm,
  formatBackupBranchName,
  formatLocalDateKey,
  isGitBackupDueToday,
  packEntriesToEncryptedBuffer,
  parseBackupBranch,
  parseGitRemoteHostPort,
  parseRemoteBackupBranchesWithCommits,
  readChunkedEncryptedFiles,
  selectBranchesToPrune,
  toWslPath,
  unpackEncryptedBufferToEntries,
  writeChunkedEncryptedFile,
} from './git-backup-lib.mjs';

describe('git-backup-lib', () => {
  it('formats local date keys and timestamped backup branch names', () => {
    const dt = new Date(2026, 11, 26, 7, 5, 9);
    assert.equal(formatLocalDateKey(dt), '2026-12-26');
    assert.equal(formatBackupBranchName(dt), 'backup/2026-12-26_07-05-09');
    assert.deepEqual(parseBackupBranch('refs/heads/backup/2026-12-26_07-05-09'), {
      branch: 'backup/2026-12-26_07-05-09',
      dateKey: '2026-12-26',
      timeKey: '07-05-09',
    });
    assert.equal(parseBackupBranch('production'), null);
    assert.equal(parseBackupBranch('backup/invalid'), null);
  });

  it('prunes only backup/* branches outside the newest 7 distinct days', () => {
    const branches = [
      'production',
      'main',
      'feature/something',
      'backup/manual-note',
      'backup/2026-12-01_01-00-00',
      'backup/2026-12-02_02-00-00',
      'backup/2026-12-03_03-00-00',
      'backup/2026-12-04_04-00-00',
      'backup/2026-12-05_05-00-00',
      'backup/2026-12-06_06-00-00',
      'backup/2026-12-07_07-00-00',
      'backup/2026-12-08_08-00-00',
      'backup/2026-12-09_09-00-00',
      'backup/2026-12-10_10-00-00',
    ];
    assert.deepEqual(selectBranchesToPrune(branches, 7), [
      'backup/2026-12-01_01-00-00',
      'backup/2026-12-02_02-00-00',
      'backup/2026-12-03_03-00-00',
    ]);
  });

  it('keeps multiple branches on the same day when within 7 distinct days', () => {
    const branches = [
      'backup/2026-12-01_08-00-00',
      'backup/2026-12-01_18-00-00',
      'backup/2026-12-02_08-00-00',
      'backup/2026-12-03_08-00-00',
      'backup/2026-12-04_08-00-00',
      'backup/2026-12-05_08-00-00',
      'backup/2026-12-06_08-00-00',
      'backup/2026-12-07_08-00-00',
      'backup/2026-12-08_08-00-00',
      'backup/2026-12-08_20-00-00',
    ];
    assert.deepEqual(selectBranchesToPrune(branches, 7), [
      'backup/2026-12-01_08-00-00',
      'backup/2026-12-01_18-00-00',
    ]);
  });

  it('does not prune when fewer than 7 distinct backup days exist', () => {
    const branches = [
      'backup/2026-12-24_09-00-00',
      'backup/2026-12-25_09-00-00',
      'backup/2026-12-26_09-00-00',
    ];
    assert.deepEqual(selectBranchesToPrune(branches, 7), []);
  });

  it('evaluates isGitBackupDueToday accurately', () => {
    const today = new Date(2026, 11, 26, 12, 0, 0);
    assert.equal(isGitBackupDueToday(null, today), true);
    assert.equal(isGitBackupDueToday({}, today), true);
    assert.equal(isGitBackupDueToday({ date: '2026-12-25' }, today), true);
    assert.equal(isGitBackupDueToday({ date: '2026-12-26' }, today), false);
  });

  it('round-trips LWENC1 AES-256-GCM encryption and rejects wrong keys/tampering', () => {
    const payload = Buffer.from('PostgreSQL custom dump test payload 123456');
    const key = 'super-secret-backup-key';
    const enc = encryptAes256Gcm(payload, key);
    assert.equal(enc.subarray(0, 6).toString('utf8'), 'LWENC1');

    const dec = decryptAes256Gcm(enc, key);
    assert.deepEqual(dec, payload);

    assert.throws(() => decryptAes256Gcm(enc, 'wrong-key'));

    const badMagic = Buffer.from(enc);
    badMagic[0] = 0x58;
    assert.throws(() => decryptAes256Gcm(badMagic, key), /LWENC1/);

    const badTag = Buffer.from(enc);
    badTag[badTag.length - 1] ^= 0xff;
    assert.throws(() => decryptAes256Gcm(badTag, key));
  });

  it('converts Windows paths to WSL paths', () => {
    assert.equal(
      toWslPath('C:\\Users\\User\\AppData\\Local\\LedgerWorks\\server'),
      '/mnt/c/Users/User/AppData/Local/LedgerWorks/server',
    );
    assert.equal(
      toWslPath('D:\\LedgerWorks-Backups\\staging'),
      '/mnt/d/LedgerWorks-Backups/staging',
    );
    assert.equal(toWslPath('/tmp/already-posix'), '/tmp/already-posix');
  });

  it('parses host and port from SSH and HTTPS git remote URLs', () => {
    assert.deepEqual(
      parseGitRemoteHostPort('git@github.com:rahulmuralitechnology/constructionAccounting.git'),
      { host: 'github.com', port: 22 },
    );
    assert.deepEqual(parseGitRemoteHostPort('ssh://git@git.example.com:2222/org/repo.git'), {
      host: 'git.example.com',
      port: 2222,
    });
    assert.deepEqual(parseGitRemoteHostPort('https://github.com/org/repo.git'), {
      host: 'github.com',
      port: 443,
    });
    assert.deepEqual(parseGitRemoteHostPort('http://git.local/org/repo.git'), {
      host: 'git.local',
      port: 80,
    });
    assert.deepEqual(parseGitRemoteHostPort(''), { host: 'github.com', port: 22 });
  });

  it('parses and sorts remote backup branches with commits newest-first', () => {
    const lsRemoteOut = [
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\trefs/heads/production',
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\trefs/heads/backup/invalid-name',
      '1111111111111111111111111111111111111111\trefs/heads/backup/2026-12-24_08-00-00',
      '2222222222222222222222222222222222222222\trefs/heads/backup/2026-12-26_09-15-00',
      '3333333333333333333333333333333333333333\trefs/heads/backup/2026-12-26_18-30-45',
      '4444444444444444444444444444444444444444\trefs/heads/backup/2026-12-25_12-00-00',
    ].join('\n');

    assert.deepEqual(parseRemoteBackupBranchesWithCommits(lsRemoteOut), [
      {
        branch: 'backup/2026-12-26_18-30-45',
        commit: '3333333333333333333333333333333333333333',
        dateKey: '2026-12-26',
        timeKey: '18-30-45',
      },
      {
        branch: 'backup/2026-12-26_09-15-00',
        commit: '2222222222222222222222222222222222222222',
        dateKey: '2026-12-26',
        timeKey: '09-15-00',
      },
      {
        branch: 'backup/2026-12-25_12-00-00',
        commit: '4444444444444444444444444444444444444444',
        dateKey: '2026-12-25',
        timeKey: '12-00-00',
      },
      {
        branch: 'backup/2026-12-24_08-00-00',
        commit: '1111111111111111111111111111111111111111',
        dateKey: '2026-12-24',
        timeKey: '08-00-00',
      },
    ]);
  });

  it('packs and unpacks LWPACK1 encrypted bundles and rejects wrong key or tampering', () => {
    const key = 'bundle-secret-key';
    const packed = packEntriesToEncryptedBuffer(
      [
        { key: 'server/.env', contentType: 'text/plain', data: Buffer.from('FOO=bar\n') },
        {
          key: 'receipts/a.bin',
          contentType: 'application/octet-stream',
          data: Buffer.from([1, 2, 3, 4, 255]),
        },
      ],
      key,
    );
    assert.equal(packed.entryCount, 2);
    assert.equal(packed.plaintextBytes, 13);

    const unpacked = unpackEncryptedBufferToEntries(packed.encryptedBuf, key);
    assert.equal(unpacked.entries.length, 2);
    assert.equal(unpacked.entries[0].key, 'server/.env');
    assert.equal(unpacked.entries[0].data.toString('utf8'), 'FOO=bar\n');
    assert.deepEqual(unpacked.entries[1].data, Buffer.from([1, 2, 3, 4, 255]));

    assert.throws(() => unpackEncryptedBufferToEntries(packed.encryptedBuf, 'wrong-key'));
    const tampered = Buffer.from(packed.encryptedBuf);
    tampered[tampered.length - 1] ^= 0xff;
    assert.throws(() => unpackEncryptedBufferToEntries(tampered, key));
  });

  it('writes and reads single and multi-part chunked encrypted files', () => {
    const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'lw-chunk-test-'));
    try {
      const smallBuf = Buffer.from('small-payload');
      const smallPaths = writeChunkedEncryptedFile(path.join(tmpDir, 'small.enc'), smallBuf, 100);
      assert.equal(smallPaths.length, 1);
      assert.ok(smallPaths[0].endsWith('small.enc'));
      assert.deepEqual(readChunkedEncryptedFiles(smallPaths), smallBuf);

      const largeBuf = Buffer.alloc(25, 0x42);
      const chunkPaths = writeChunkedEncryptedFile(path.join(tmpDir, 'large.enc'), largeBuf, 10);
      assert.equal(chunkPaths.length, 3);
      assert.ok(chunkPaths[0].endsWith('large.enc.part001'));
      assert.ok(chunkPaths[1].endsWith('large.enc.part002'));
      assert.ok(chunkPaths[2].endsWith('large.enc.part003'));
      assert.deepEqual(readChunkedEncryptedFiles(chunkPaths), largeBuf);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
