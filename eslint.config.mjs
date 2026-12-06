import tseslint from 'typescript-eslint';

export default [
  { ignores: ['**/dist/**', 'tools/**', '**/playwright-report/**'] },
  ...tseslint.configs.recommended,
];
