import { startEphemeralStack } from './ephemeral-stack.mjs';

export default async function globalSetup() {
  if (process.env.LEDGERWORKS_DEPLOY_URL) {
    console.log(`Using configured LedgerWorks URL: ${process.env.LEDGERWORKS_DEPLOY_URL}`);
    return async () => {};
  }

  const stack = await startEphemeralStack();
  Object.assign(process.env, stack.workerEnv);

  return async () => {
    await stack.cleanup();
  };
}
