import { afterEach, expect, test, vi } from 'vitest';

const calls = vi.hoisted(() => [] as string[]);

vi.mock('@actual-app/api', () => ({
  downloadBudget: vi.fn(async () => calls.push('download')),
  getAccounts: vi.fn(),
  getAccountBalance: vi.fn(async (_id: string, cutoff?: Date) => {
    calls.push(`balance:${cutoff?.toISOString() ?? 'current'}`);
    return 12345;
  }),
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

test('reads an account balance through the cutoff day in integer cents', async () => {
  const client = new SdkActualClient({
    ACTUAL_SERVER_URL: 'http://actual.test',
    ACTUAL_PASSWORD: 'synthetic-password',
    ACTUAL_SYNC_ID: 'synthetic-budget',
  });
  try {
    await expect(
      client.getAccountBalance('demo-account', '2025-03-10'),
    ).resolves.toBe(12345);
    await client.getAccountBalance('demo-account', '2025-03-30');
    expect(calls).toEqual([
      'balance:2025-03-10T22:59:59.999Z',
      'balance:2025-03-30T21:59:59.999Z',
    ]);
  } finally {
    await client.close();
  }
});
