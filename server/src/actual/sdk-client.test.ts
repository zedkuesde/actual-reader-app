import { afterEach, expect, test, vi } from 'vitest';
import {
  getAccounts,
  getCategories,
  getCategoryGroups,
  getTransactions,
  init,
} from '@actual-app/api';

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

test('uses a budget API key as the session token when configured', async () => {
  const client = new SdkActualClient({
    ACTUAL_SERVER_URL: 'http://actual.test',
    ACTUAL_API_KEY: 'synthetic-key',
    ACTUAL_SYNC_ID: 'synthetic-budget',
  });
  try {
    await client.sync();
    expect(init).toHaveBeenCalledWith(
      expect.objectContaining({
        serverURL: 'http://actual.test',
        sessionToken: 'synthetic-key',
      }),
    );
    expect(vi.mocked(init).mock.calls[0][0]).not.toHaveProperty('password');
  } finally {
    await client.close();
  }
});

test('requires a password or a budget API key', () => {
  expect(
    () =>
      new SdkActualClient({
        ACTUAL_SERVER_URL: 'http://actual.test',
        ACTUAL_PASSWORD: '',
        ACTUAL_API_KEY: '',
        ACTUAL_SYNC_ID: 'synthetic-budget',
      }),
  ).toThrow();
});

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

test('reads catalogues without filters and merges category groups by id', async () => {
  const expenses = Array.from({ length: 9 }, (_, index) => ({
    id: `expense-${index}`,
    name:
      index === 0
        ? 'Épicerie'
        : index === 1
          ? '🎁 Cadeaux'
          : `Expense ${index}`,
    group_id: 'expenses',
    ...(index === 8 ? { hidden: true } : {}),
  }));
  const income = {
    id: 'salary',
    name: 'Salaire',
    group_id: 'income',
  };
  const groups = [
    {
      id: 'expenses',
      name: 'Dépenses',
      categories: expenses.map(({ id, name, hidden }) => ({
        id,
        name,
        hidden,
      })),
    },
    {
      id: 'income',
      name: 'Entrées',
      categories: [{ id: income.id, name: income.name }],
    },
  ];
  vi.mocked(getCategories).mockImplementation(async (options) =>
    options?.hidden ? ([] as never) : ([...expenses, income] as never),
  );
  vi.mocked(getCategoryGroups).mockImplementation(async (options) =>
    options?.hidden ? ([] as never) : (groups as never),
  );
  const client = new SdkActualClient({
    ACTUAL_SERVER_URL: 'http://actual.test',
    ACTUAL_PASSWORD: 'synthetic-password',
    ACTUAL_SYNC_ID: 'synthetic-budget',
  });
  const categories = await client.listCategories();
  expect(categories).toHaveLength(10);
  expect(categories).toContainEqual({
    id: 'expense-0',
    name: 'Épicerie',
    groupName: 'Dépenses',
  });
  expect(categories).toContainEqual({
    id: 'expense-1',
    name: '🎁 Cadeaux',
    groupName: 'Dépenses',
  });
  expect(categories).toContainEqual({
    id: 'expense-8',
    name: 'Expense 8',
    groupName: 'Dépenses',
  });
  expect(categories).toContainEqual({
    id: 'salary',
    name: 'Salaire',
    groupName: 'Entrées',
  });
  expect(new Set(categories.map(({ id }) => id)).size).toBe(10);
  expect(getCategories).toHaveBeenCalledWith();
  expect(getCategoryGroups).toHaveBeenCalledWith();
});

test('account allowlist limits both account catalog and transaction reads', async () => {
  vi.mocked(getAccounts).mockResolvedValue([
    { id: 'allowed', name: 'Allowed', offbudget: false, closed: false },
    { id: 'hidden', name: 'Hidden', offbudget: false, closed: false },
  ] as never);
  vi.mocked(getTransactions).mockResolvedValue([]);
  const client = new SdkActualClient({
    ACTUAL_SERVER_URL: 'http://actual.test',
    ACTUAL_PASSWORD: 'synthetic-password',
    ACTUAL_SYNC_ID: 'synthetic-budget',
    ACTUAL_ACCOUNT_IDS: 'allowed',
  });
  await expect(client.listAccounts()).resolves.toHaveLength(1);
  await client.listTransactions({ start: '2025-01-01', end: '2025-01-31' });
  expect(getTransactions).toHaveBeenCalledTimes(1);
  expect(getTransactions).toHaveBeenCalledWith(
    'allowed',
    '2025-01-01',
    '2025-01-31',
  );
});

test('reads at most four accounts concurrently', async () => {
  vi.mocked(getAccounts).mockResolvedValue(
    Array.from({ length: 7 }, (_, index) => ({
      id: `account-${index}`,
      name: `Account ${index}`,
      offbudget: false,
      closed: false,
    })) as never,
  );
  let active = 0;
  let maximum = 0;
  vi.mocked(getTransactions).mockImplementation(async () => {
    active++;
    maximum = Math.max(maximum, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
    return [];
  });
  const client = new SdkActualClient({
    ACTUAL_SERVER_URL: 'http://actual.test',
    ACTUAL_PASSWORD: 'synthetic-password',
    ACTUAL_SYNC_ID: 'synthetic-budget',
  });
  await client.listTransactions({ start: '2025-01-01', end: '2025-01-31' });
  expect(maximum).toBe(4);
});
