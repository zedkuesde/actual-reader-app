import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'server/src/**/*.test.ts',
      'shared/src/**/*.test.ts',
      'web/src/**/*.test.{ts,tsx}',
    ],
    coverage: {
      provider: 'v8',
      include: [
        'shared/src/**/*.ts',
        'server/src/query/**/*.ts',
        'server/src/couple/**/*.ts',
        'server/src/apports/**/*.ts',
      ],
      exclude: ['**/*.test.ts'],
      thresholds: {
        'shared/src/**/*.ts': { lines: 80 },
        'server/src/query/**/*.ts': { lines: 80 },
        'server/src/couple/**/*.ts': { lines: 80 },
        'server/src/apports/**/*.ts': { lines: 80 },
      },
      reportsDirectory: 'node_modules/.cache/coverage',
    },
  },
});
