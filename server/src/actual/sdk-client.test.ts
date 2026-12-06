import { afterEach, expect, test, vi } from 'vitest';

const calls = vi.hoisted(() => [] as string[]);

vi.mock('@actual-app/api', () => ({
  downloadBudget: vi.fn(async () => calls.push('download')),
  getAccounts: vi.fn(),
  getCategories: vi.fn(),
  getCategoryGroups: vi.fn(),
  getPayees: vi.fn(),
  getTransactions: vi.fn(),
  init: vi.fn(async () => calls.push('init')),
  runBankSync: vi.fn(async () => {
    calls.push('bank');
    return {
      updatedAccounts: [],
      newTransactions: ['transaction-id'],
      matchedTransactions: [],
    };
  }),
  shutdown: vi.fn(async () => calls.push('shutdown')),
  sync: vi.fn(async () => calls.push('sync')),
}));

import { SdkActualClient } from './sdk-client.ts';

afterEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
});

test('opens, downloads, and syncs the budget before bank sync', async () => {
  const client = new SdkActualClient({
    ACTUAL_SERVER_URL: 'http://actual.test',
    ACTUAL_PASSWORD: 'synthetic-password',
    ACTUAL_SYNC_ID: 'synthetic-budget',
  });
  try {
    await expect(client.runBankSync()).resolves.toEqual({ added: 1 });
    expect(calls).toEqual(['init', 'download', 'sync', 'bank']);
  } finally {
    await client.close();
  }
});
