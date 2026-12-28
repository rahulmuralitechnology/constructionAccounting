import js from '@eslint/js';
import globals from 'globals';

export default [
  // Vendored framework (Git subtree) and generated output are not linted here.
  { ignores: ['engineering-framework/**', 'reports/**', 'evidence-out/**'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: globals.node },
    rules: { eqeqeq: 'error', 'no-var': 'error', 'prefer-const': 'error' },
  },
];
