import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from '@aws-sdk/client-s3';
import * as schema from '@ledgerworks/db';
import type { Config } from './config';
import type { HealthChecks } from './app';

const CHECK_TIMEOUT_MS = 2_000;
const POOL_MAX = 24;
const POOL_IDLE_TIMEOUT_MS = 30_000;
const POOL_CONNECTION_TIMEOUT_MS = 10_000;
const FILE_TIMEOUT_MS = 20_000;

export function createServices(config: Config) {
  const pool = new pg.Pool({
    connectionString: config.DATABASE_URL,
    max: POOL_MAX,
    idleTimeoutMillis: POOL_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: POOL_CONNECTION_TIMEOUT_MS,
    options: '-c max_parallel_workers_per_gather=0',
  });
  const db = drizzle(pool, { schema });
  const s3 = new S3Client({
    endpoint: config.S3_ENDPOINT,
    region: config.S3_REGION,
    forcePathStyle: true,
    maxAttempts: 1,
    // SeaweedFS does not accept the SDK's default streaming checksums on uploads.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    credentials: { accessKeyId: config.S3_ACCESS_KEY, secretAccessKey: config.S3_SECRET_KEY },
  });

  return {
    pool,
    db,
    s3,
    async close() {
      await pool.end();
      s3.destroy();
    },
  };
}

export type Services = ReturnType<typeof createServices>;
export type Database = Services['db'];

export function createHealthChecks(services: Services, config: Config): HealthChecks {
  return {
    database: async () => {
      await services.pool.query('select 1');
    },
    storage: async () => {
      await services.s3.send(new HeadBucketCommand({ Bucket: config.S3_BUCKET }), {
        abortSignal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      });
    },
  };
}

export async function runMigrations(services: Services, config: Config) {
  const migrationsFolder =
    config.MIGRATIONS_DIR ??
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../packages/db/migrations');
  await migrate(services.db, { migrationsFolder });
}

export const APP_ROLE = 'ledgerworks_app';

/**
 * Creates or updates the login role the API uses. It owns no tables and cannot bypass
 * row-level security, so company isolation policies always apply to it.
 */
export async function ensureAppRole(services: Services, password: string) {
  const client = await services.pool.connect();
  try {
    await client.query('begin');
    const { rowCount } = await client.query('select 1 from pg_roles where rolname = $1', [
      APP_ROLE,
    ]);
    if (!rowCount) await client.query(`create role ${APP_ROLE} login`);
    await client.query(
      `alter role ${APP_ROLE} with login nosuperuser nocreatedb nocreaterole nobypassrls password ${client.escapeLiteral(password)}`,
    );
    await client.query(`grant usage on schema public to ${APP_ROLE}`);
    await client.query(
      `grant select, insert, update, delete on all tables in schema public to ${APP_ROLE}`,
    );
    await client.query(`grant usage, select on all sequences in schema public to ${APP_ROLE}`);
    // The audit log is append-only; a trigger also rejects changes from any other role.
    await client.query(`revoke update, delete, truncate on audit_log from ${APP_ROLE}`);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

export async function ensureBucket(services: Services, bucket: string) {
  try {
    await services.s3.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch (error) {
    if (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404) {
      await services.s3.send(new CreateBucketCommand({ Bucket: bucket }));
      return;
    }
    throw error;
  }
}

/** Stores and reads attachment files. */
export interface FileStore {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete?(key: string): Promise<void>;
}

export function createFileStore(services: Services, bucket: string): FileStore {
  return {
    async put(key, body, contentType) {
      await services.s3.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
        { abortSignal: AbortSignal.timeout(FILE_TIMEOUT_MS) },
      );
    },
    async get(key) {
      const object = await services.s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }), {
        abortSignal: AbortSignal.timeout(FILE_TIMEOUT_MS),
      });
      return Buffer.from(await object.Body!.transformToByteArray());
    },
    async delete(key) {
      await services.s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }), {
        abortSignal: AbortSignal.timeout(FILE_TIMEOUT_MS),
      });
    },
  };
}

export async function inspectBackupBucket(
  services: Services,
  bucket: string,
  endpoint: string,
): Promise<{
  bucket: string;
  endpoint: string;
  reachable: boolean;
  objectCount: number | null;
  totalBytes: number | null;
}> {
  try {
    let continuationToken: string | undefined;
    let objectCount = 0;
    let totalBytes = 0;
    for (let page = 0; page < 10; page += 1) {
      const response = await services.s3.send(
        new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: continuationToken }),
        { abortSignal: AbortSignal.timeout(CHECK_TIMEOUT_MS) },
      );
      for (const item of response.Contents ?? []) {
        objectCount += 1;
        totalBytes += Number(item.Size ?? 0);
      }
      if (!response.IsTruncated || !response.NextContinuationToken) break;
      continuationToken = response.NextContinuationToken;
    }
    return { bucket, endpoint, reachable: true, objectCount, totalBytes };
  } catch {
    return { bucket, endpoint, reachable: false, objectCount: null, totalBytes: null };
  }
}
