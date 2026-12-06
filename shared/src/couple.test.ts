import fc from 'fast-check';
import { expect, test } from 'vitest';
import { previewContribution, splitContribution } from './couple.ts';
import type { CoupleSettings, SharedExpense } from './couple.ts';

const settings: CoupleSettings = {
  salaryACents: 250_000,
  salaryBCents: 150_000,
  chargesCents: 200_000,
  rule: 'prorata',
};

test('uses the documented prorata and equal remaining income examples', () => {
  expect(splitContribution(settings)).toEqual({
    baseACents: 125_000,
    baseBCents: 75_000,
  });
  expect(splitContribution({ ...settings, rule: 'equal_leftover' })).toEqual({
    baseACents: 150_000,
    baseBCents: 50_000,
  });
});

test('clamps a negative equal-income share and allocates the leftover cent to A', () => {
  const equal = { ...settings, rule: 'equal_leftover' as const };
  expect(splitContribution({ ...equal, chargesCents: 50_000 })).toEqual({
    baseACents: 50_000,
    baseBCents: 0,
  });
  expect(
    splitContribution({ ...equal, salaryACents: 0, chargesCents: 50_000 }),
  ).toEqual({
    baseACents: 0,
    baseBCents: 50_000,
  });
  for (const rule of ['prorata', 'equal_leftover'] as const) {
    expect(
      splitContribution({
        salaryACents: 100,
        salaryBCents: 100,
        chargesCents: 1,
        rule,
      }),
    ).toEqual({
      baseACents: 1,
      baseBCents: 0,
    });
  }
});

test('credits A 3000 cents when A advances 6000 cents for a 50% share', () => {
  const advance: SharedExpense = {
    transactionId: 'demo-advance',
    kind: 'shared',
    date: '2025-01-31',
    amountCents: 6000,
    shareRatio: 5000,
    payer: 'A',
    settledAt: null,
  };
  const expectedClaim: SharedExpense = {
    transactionId: 'demo-claim',
    kind: 'third_party',
    date: '2025-01-30',
    amountCents: 5000,
    claimCents: 2500,
    settledAt: null,
  };
  expect(
    previewContribution('2025-02', settings, [
      advance,
      expectedClaim,
      { ...advance, transactionId: 'demo-february', date: '2025-02-01' },
      {
        ...advance,
        transactionId: 'demo-already-settled',
        settledAt: '2025-01-31T12:00:00.000Z',
      },
    ]),
  ).toMatchObject({
    transferToACents: 3000,
    contributionACents: 122_000,
    contributionBCents: 78_000,
    expenseIds: ['demo-advance'],
  });
  expect(
    previewContribution('2025-02', settings, [
      { ...advance, payer: 'B', amountCents: 1 },
    ]),
  ).toMatchObject({
    transferToACents: -1,
    contributionACents: 125_001,
    contributionBCents: 74_999,
  });
});

test('conserves total cents after rounding, clamping and partner transfers', () => {
  const input = fc.record({
    salaryACents: fc.integer({ min: 1, max: 1_000_000 }),
    salaryBCents: fc.integer({ min: 0, max: 1_000_000 }),
    chargesCents: fc.integer({ min: 0, max: 1_000_000 }),
    rule: fc.constantFrom('prorata', 'equal_leftover'),
  });
  const advance = fc.record({
    amountCents: fc.integer({ min: 1, max: 100_000 }),
    shareRatio: fc.integer({ min: 0, max: 10_000 }),
    payer: fc.constantFrom('A', 'B'),
  });
  fc.assert(
    fc.property(input, advance, (generated, expense) => {
      const { baseACents, baseBCents } = splitContribution(generated);
      expect(baseACents + baseBCents).toBe(generated.chargesCents);
      expect(Math.min(baseACents, baseBCents)).toBeGreaterThanOrEqual(0);
      const computed = previewContribution('2025-02', generated, [
        {
          ...expense,
          kind: 'shared',
          transactionId: 'demo-advance',
          date: '2025-01-31',
          settledAt: null,
        },
      ]);
      expect(computed.contributionACents + computed.contributionBCents).toBe(
        generated.chargesCents,
      );
    }),
  );
});
