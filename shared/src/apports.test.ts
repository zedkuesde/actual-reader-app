import fc from 'fast-check';
import { expect, test } from 'vitest';
import { calculateApports, targetApportsMonth } from './apports.ts';
import type { ApportsSettings, ApportsTransaction } from './apports.ts';

const settings: ApportsSettings = {
  nameA: 'Lucas',
  nameB: 'Mathilde',
  salaryACents: 200_000,
  salaryBCents: 100_000,
  commonAccountId: 'joint',
  incomeCategoryAId: 'income-a',
  incomeCategoryBId: 'income-b',
  excludedCategoryIds: [],
  cycleStartDay: 20,
};
const transactions: ApportsTransaction[] = [-3, -2, -1].flatMap((month) => {
  const date = new Date(Date.UTC(2025, 2 + month, 1)).toISOString().slice(0, 7);
  return [
    {
      date: `${date}-02`,
      amountCents: -90_000,
      accountId: 'joint',
      categoryId: 'rent',
    },
    {
      date: `${date}-10`,
      amountCents: -60_000,
      accountId: 'joint',
      categoryId: 'food',
    },
  ];
});

test('selects the cycle month in Europe/Paris on the inclusive start boundary', () => {
  expect(targetApportsMonth(new Date('2025-03-19T22:30:00Z'), 20)).toBe(
    '2025-03',
  );
  expect(targetApportsMonth(new Date('2025-03-19T23:00:00Z'), 20)).toBe(
    '2025-04',
  );
  expect(targetApportsMonth(new Date('2025-12-20T12:00:00Z'), 20)).toBe(
    '2026-01',
  );
});

test('averages only observed months and nets refunds within each month', () => {
  const calculate = (rows: ApportsTransaction[]) =>
    calculateApports({
      settings,
      transactions: rows,
      categories: [{ id: 'rent', name: 'Loyer' }],
      balanceCents: 0,
      today: new Date('2025-03-10T12:00:00Z'),
      deduct: false,
    });
  const row = (date: string, amountCents: number): ApportsTransaction => ({
    date,
    amountCents,
    accountId: 'joint',
    categoryId: 'rent',
  });

  expect(calculate([row('2025-01-02', -1000)]).averageMonths).toBe(1);
  expect(
    calculate([row('2025-01-02', -1000), row('2025-02-02', -1000)]),
  ).toMatchObject({ averageMonths: 2, totalCents: 1000 });
  expect(calculate([])).toMatchObject({ averageMonths: 0, totalCents: 0 });
  expect(
    calculate([row('2025-01-02', -10_000), row('2025-01-15', 2_500)]),
  ).toMatchObject({ averageMonths: 1, totalCents: 7_500 });
  expect(
    calculate([row('2025-01-02', -10_000), row('2025-01-15', 15_000)]),
  ).toMatchObject({ averageMonths: 1, totalCents: 0 });
});

test('handles the 28th cycle boundary in leap February and a first-of-month cutoff', () => {
  expect(targetApportsMonth(new Date('2024-02-27T12:00:00Z'), 28)).toBe(
    '2024-02',
  );
  expect(targetApportsMonth(new Date('2024-02-28T12:00:00Z'), 28)).toBe(
    '2024-03',
  );
  expect(targetApportsMonth(new Date('2024-03-01T12:00:00Z'), 2)).toBe(
    '2024-03',
  );
  const result = calculateApports({
    settings: { ...settings, cycleStartDay: 28 },
    transactions: [
      {
        date: '2024-02-29',
        amountCents: 1000,
        accountId: 'joint',
        categoryId: 'income-a',
      },
    ],
    categories: [],
    balanceCents: 0,
    today: new Date('2024-03-01T12:00:00Z'),
    deduct: false,
  });
  expect(result.paid.aCents).toBe(1000);
});

test('excludes apport categories from the expense base and reports surplus', () => {
  const result = calculateApports({
    settings,
    transactions: [
      ...transactions,
      {
        date: '2025-01-05',
        amountCents: -300_000,
        accountId: 'joint',
        categoryId: 'income-a',
      },
      {
        date: '2025-03-05',
        amountCents: 120_000,
        accountId: 'joint',
        categoryId: 'income-a',
      },
      {
        date: '2025-03-05',
        amountCents: 60_000,
        accountId: 'joint',
        categoryId: 'income-b',
      },
    ],
    categories: [
      { id: 'rent', name: 'Loyer' },
      { id: 'food', name: 'Courses' },
    ],
    balanceCents: 0,
    today: new Date('2025-03-10T12:00:00Z'),
    deduct: false,
  });
  expect(result).toMatchObject({
    totalCents: 150_000,
    paid: { aCents: 120_000, bCents: 60_000 },
    remaining: { aCents: 0, bCents: 0 },
    surplus: { aCents: 20_000, bCents: 10_000 },
    status: 'up_to_date',
  });
});

test('clamps a negative leftover to zero before deducting the due amounts', () => {
  const result = calculateApports({
    settings,
    transactions: [
      ...transactions,
      {
        date: '2025-03-05',
        amountCents: -10_000,
        accountId: 'joint',
        categoryId: 'rent',
      },
      {
        date: '2025-03-05',
        amountCents: 12_000,
        accountId: 'joint',
        categoryId: 'income-a',
      },
    ],
    categories: [
      { id: 'rent', name: 'Loyer' },
      { id: 'food', name: 'Courses' },
    ],
    balanceCents: -50_000,
    today: new Date('2025-03-10T12:00:00Z'),
    deduct: true,
  });
  expect(result.leftover).toMatchObject({ cents: -52_000 });
  expect(result.due).toEqual({ aCents: 100_000, bCents: 50_000 });
  expect(result.remaining).toEqual({ aCents: 88_000, bCents: 50_000 });
});

test('averages three complete months, splits the cent residual to A, and deducts leftover', () => {
  const data = calculateApports({
    settings,
    transactions: [
      ...transactions,
      {
        date: '2025-02-20',
        amountCents: 120_000,
        accountId: 'joint',
        categoryId: 'income-a',
      },
      {
        date: '2025-02-20',
        amountCents: 60_000,
        accountId: 'joint',
        categoryId: 'income-b',
      },
      {
        date: '2025-03-05',
        amountCents: -100,
        accountId: 'joint',
        categoryId: 'rent',
      },
    ],
    categories: [
      { id: 'rent', name: 'Loyer' },
      { id: 'food', name: 'Courses' },
    ],
    balanceCents: 90_000,
    today: new Date('2025-03-10T12:00:00Z'),
    deduct: true,
  });
  expect(data).toMatchObject({
    month: '2025-03',
    status: 'up_to_date',
    averageMonths: 3,
    totalCents: 150_000,
    due: { aCents: 100_000, bCents: 50_000 },
    paid: { aCents: 120_000, bCents: 60_000 },
    surplus: { aCents: 20_000, bCents: 10_000 },
    leftover: { cents: -89_900 },
  });
  expect(data.detail.reduce((sum, item) => sum + item.averageCents, 0)).toBe(
    data.totalCents,
  );
});

test('preserves the total and detail shares for generated salaries and expenses', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 1_000_000 }),
      fc.integer({ min: 1, max: 1_000_000 }),
      fc.array(fc.integer({ min: 1, max: 100_000 }), {
        minLength: 3,
        maxLength: 3,
      }),
      (salaryA, salaryB, costs) => {
        const rows = [-3, -2, -1].flatMap((month, monthIndex) =>
          costs.map((cost, categoryIndex) => ({
            date: `${new Date(Date.UTC(2025, 2 + month, 1)).toISOString().slice(0, 7)}-05`,
            amountCents:
              -cost - (monthIndex === 0 && categoryIndex === 0 ? 1 : 0),
            accountId: 'joint',
            categoryId: `category-${categoryIndex}`,
          })),
        );
        const result = calculateApports({
          settings: {
            ...settings,
            salaryACents: salaryA,
            salaryBCents: salaryB,
          },
          transactions: rows,
          categories: costs.map((_, index) => ({
            id: `category-${index}`,
            name: `Catégorie ${index}`,
          })),
          balanceCents: 0,
          today: new Date('2025-03-10T12:00:00Z'),
          deduct: false,
        });
        expect(
          result.detail.reduce((sum, item) => sum + item.averageCents, 0),
        ).toBe(result.totalCents);
        expect(
          result.detail.reduce((sum, item) => sum + item.shareACents, 0),
        ).toBe(result.due.aCents);
        expect(
          result.detail.reduce((sum, item) => sum + item.shareBCents, 0),
        ).toBe(result.due.bCents);
        expect(result.due.aCents + result.due.bCents).toBe(result.totalCents);
        expect(result.ratio.aBp + result.ratio.bBp).toBe(10_000);
      },
    ),
  );
});
