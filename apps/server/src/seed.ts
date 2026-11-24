import { systemInfo, uuidv7 } from '@ledgerworks/db';
import { loadConfig } from './config';
import { createServices, ensureAppRole, ensureBucket, runMigrations } from './services';

/** Prepares a fresh or existing installation. Safe to run repeatedly. */
const config = loadConfig();
const services = createServices(config);

try {
  await runMigrations(services, config);
  console.log('Database migrations applied');

  if (!config.APP_DB_PASSWORD) throw new Error('APP_DB_PASSWORD must be set for the setup job');
  await ensureAppRole(services, config.APP_DB_PASSWORD);
  console.log('Application database role ready');

  await ensureBucket(services, config.S3_BUCKET);
  console.log(`Storage bucket "${config.S3_BUCKET}" ready`);

  await ensureBucket(services, config.BACKUP_S3_BUCKET);
  console.log(`Backup bucket "${config.BACKUP_S3_BUCKET}" ready`);

  await services.db
    .insert(systemInfo)
    .values({ id: 1, deploymentId: uuidv7(), appVersion: config.APP_VERSION })
    .onConflictDoUpdate({ target: systemInfo.id, set: { appVersion: config.APP_VERSION } });
  console.log(`Installation recorded (version ${config.APP_VERSION})`);
} finally {
  await services.close();
}
