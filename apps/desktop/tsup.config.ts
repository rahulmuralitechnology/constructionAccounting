import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: ['src/main.ts'],
    format: ['esm'],
    target: 'node24',
    external: ['electron', 'electron-updater'],
    noExternal: ['@ledgerworks/core', '@ledgerworks/domain', 'hash-wasm'],
  },
  {
    // Sandboxed preload scripts must be CommonJS.
    entry: ['src/preload.ts'],
    format: ['cjs'],
    target: 'node24',
    external: ['electron'],
    noExternal: ['@ledgerworks/core'],
    outExtension: () => ({ js: '.cjs' }),
  },
]);
