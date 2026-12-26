import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const safety = {
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
};

export default [
  { ignores: ['**/node_modules/', '**/dist/', 'coverage/'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 2024,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: safety,
  },
  {
    // Front-ends of the templates and of the bench answers run in the browser.
    files: ['templates/*/src/**/*.js', 'bench/tasks/*/{solution,broken}/src/**/*.js'],
    languageOptions: { globals: { ...globals.browser } },
  },
  ...tseslint.configs.recommended.map((c) => ({ ...c, files: ['**/*.ts'] })),
  {
    files: ['**/*.ts'],
    languageOptions: { globals: { ...globals.node } },
    rules: {
      ...safety,
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
];
