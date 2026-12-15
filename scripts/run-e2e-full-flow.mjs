import { printExecutionSummary, runCommand } from '../e2e/full-flow/ephemeral-stack.mjs';

const CONFIG_PATH = 'playwright.full-flow.config.ts';
const SPEC_PATH = 'e2e/full-flow/complete-application-flow.spec.ts';

function parseCliArgs(argv) {
  let headed = false;
  let noBuild = false;
  const passthrough = [];
  for (const arg of argv) {
    if (arg === '--headed') headed = true;
    else if (arg === '--headless') headed = false;
    else if (arg === '--no-build') noBuild = true;
    else passthrough.push(arg);
  }
  return { headed, noBuild, passthrough };
}

async function main() {
  const { headed, noBuild, passthrough } = parseCliArgs(process.argv.slice(2));

  if (!noBuild && !process.env.LEDGERWORKS_DEPLOY_URL) {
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

  const playwrightArgs = [
    'exec',
    'playwright',
    'test',
    SPEC_PATH,
    `--config=${CONFIG_PATH}`,
    ...(headed ? ['--headed'] : []),
    ...passthrough,
  ];

  const exitCode = await runCommand('pnpm', playwrightArgs);
  printExecutionSummary();
  process.exit(exitCode);
}

await main();
