import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    seed: 'src/seed.ts',
    cli: 'src/cli.ts',
    'seed-scale': 'src/performance/seed-scale.ts',
    'load-test': 'src/performance/load-test.ts',
  },
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  clean: true,
  // Bundle every dependency so the production image needs only `dist/` and the migrations.
  noExternal: [/.*/],
  external: ['pg-native'],
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
});
