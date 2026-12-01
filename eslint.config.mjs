// ESLint flat config (T-26 PR-A): same rules and the same linted files as the former .eslintrc.cjs + .eslintignore.
import js from '@eslint/js';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import prettier from 'eslint-config-prettier/flat';
import globals from 'globals';

export default [
  {
    ignores: [
      '**/dist/**',
      '**/coverage/**',
      '**/node_modules/**',
      '**/playwright-report/**',
      '**/html-report/**',
      '**/tmp-dist/**',
      // Vendored MIT upstream syntax is preserved; security/semantics have dedicated executable tests.
      'vendor/braces/**/*.js',
      '**/dist-coverage/**',
      // Temporary instrumented source copies for strict desktop coverage builds.
      '**/coverage-work/**',
      // Scripts and configs (.cjs / .mjs) were never linted by the eslintrc setup; kept out of scope here.
      '**/*.cjs',
      '**/*.mjs',
    ],
  },
  {
    files: ['**/*.ts', '**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.es2021, ...globals.node, ...globals.browser },
    },
  },
  js.configs.recommended,
  ...tsPlugin.configs['flat/recommended'],
  prettier,
  {
    files: ['**/*.ts', '**/*.js'],
    rules: {
      // 类型安全
      '@typescript-eslint/no-explicit-any': 'error',

      // 最佳实践
      'no-console': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-non-null-assertion': 'error',

      // 代码风格
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/consistent-type-definitions': ['error', 'interface'],

      // 额外严格规则
      '@typescript-eslint/ban-ts-comment': [
        'warn',
        {
          'ts-expect-error': 'allow-with-description',
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-check': false,
          minimumDescriptionLength: 3,
        },
      ],
    },
  },
  {
    // Tests use non-null assertions widely in fixtures and locators (883 sites on
    // main 11ac380). Issue #46: disable the rule in test globs rather than a must() helper.
    files: ['tests/**', '**/*.spec.ts', '**/*.test.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
];
