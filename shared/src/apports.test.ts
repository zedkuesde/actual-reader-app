import fc from 'fast-check';
import { expect, test } from 'vitest';
import { calculateApports, nextApportsMonth } from './apports.ts';
import type { ApportsSettings } from './apports.ts';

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
const today = new Date('2025-03-10T12:00:00Z');
const rows = ['2024-12', '2025-01', '2025-02'].flatMap((month) => [
  {
    date: `${month}-02`,
    amountCents: -90_000,
    accountId: 'joint',
    categoryId: 'rent',
  },
  {
    date: `${month}-10`,
    amountCents: -60_000,
    accountId: 'joint',
    categoryId: 'food',
  },
]);
const input = {
  settings,
  transactions: rows,
  categories: [
    { id: 'rent', name: 'Loyer' },
    { id: 'food', name: 'Courses' },
  ],
  today,
  personalExpenses: [],
  budgetCents: null,
};

test('always targets the next civil month in Paris', () => {
  expect(nextApportsMonth(new Date('2025-12-31T23:30:00Z'))).toBe('2026-02');
  expect(nextApportsMonth(new Date('2025-03-01T00:00:00Z'))).toBe('2025-04');
  expect(nextApportsMonth(new Date('2025-03-25T12:00:00Z'))).toBe('2025-04');
});

test('averages complete months, nets refunds, excludes income and other accounts', () => {
  const result = calculateApports({
    ...input,
    transactions: [
      ...rows,
      {
        date: '2025-02-20',
        amountCents: 30_000,
        accountId: 'joint',
        categoryId: 'food',
      },
      {
        date: '2025-02-20',
        amountCents: -500_000,
        accountId: 'joint',
        categoryId: 'income-a',
      },
      {
        date: '2025-03-01',
        amountCents: -800_000,
        accountId: 'joint',
        categoryId: 'rent',
      },
      {
        date: '2025-02-20',
        amountCents: -800_000,
        accountId: 'other',
        categoryId: 'rent',
      },
    ],
  });
  expect(result).toMatchObject({
    month: '2025-04',
    averageMonths: 3,
    averageCents: 140_000,
    budgetCents: 140_000,
    base: { aCents: 93_334, bCents: 46_666 },
  });
  expect(result.detail).toHaveLength(2);
  expect(calculateApports({ ...input, transactions: [] })).toMatchObject({
    averageMonths: 0,
    averageCents: 0,
  });
});

test('manual budget and personal advances adjust the next transfer once', () => {
  const result = calculateApports({
    ...input,
    budgetCents: 150_000,
    personalExpenses: [
      {
        id: 'one',
        date: '2025-03-05',
        amountCents: 6000,
        payer: 'A',
        categoryId: 'food',
      },
      {
        id: 'two',
        date: '2025-03-07',
        amountCents: 3000,
        payer: 'B',
        categoryId: 'rent',
      },
      {
        id: 'old',
        date: '2025-02-28',
        amountCents: 9999,
        payer: 'A',
        categoryId: 'food',
      },
      {
        id: 'future',
        date: '2025-03-20',
        amountCents: 9999,
        payer: 'A',
        categoryId: 'food',
      },
    ],
  });
  expect(result).toMatchObject({
    overridden: true,
    base: { aCents: 100_000, bCents: 50_000 },
    adjustment: { aCents: 0, bCents: 0 },
    due: { aCents: 100_000, bCents: 50_000 },
  });
  expect(result.personalExpenses).toHaveLength(2);
  const single = calculateApports({
    ...input,
    budgetCents: 150_000,
    personalExpenses: [
      {
        id: 'one',
        date: '2025-03-05',
        amountCents: 6000,
        payer: 'A',
        categoryId: 'food',
      },
    ],
  });
  expect(single.due).toEqual({ aCents: 98_000, bCents: 52_000 });
});

test('preserves the budget and salary ratio across integer splits', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 1_000_000 }),
      fc.integer({ min: 0, max: 1_000_000 }),
      fc.integer({ min: 0, max: 1_000_000 }),
      (salaryA, salaryB, budgetCents) => {
        const result = calculateApports({
          ...input,
          settings: {
            ...settings,
            salaryACents: salaryA,
            salaryBCents: salaryB,
          },
          budgetCents,
          personalExpenses: [
            {
              id: 'one',
              date: '2025-03-01',
              amountCents: 12345,
              payer: 'A',
              categoryId: 'food',
            },
          ],
        });
        expect(result.due.aCents + result.due.bCents).toBe(budgetCents);
        expect(result.ratio.aBp + result.ratio.bBp).toBe(10_000);
      },
    ),
  );
});
