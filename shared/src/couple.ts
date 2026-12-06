import { z } from 'zod';
import {
  amountCentsSchema,
  identifierSchema,
  isoDateSchema,
} from './actual.ts';

const nonnegativeCents = amountCentsSchema.nonnegative();
const positiveCents = amountCentsSchema.positive();
const partnerSchema = z.enum(['A', 'B']);
const shareRatioSchema = z.int().min(0).max(10_000);
const noteSchema = z.string().trim().max(500).optional();
export const monthSchema = z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/);
export const coupleSettingsSchema = z
  .strictObject({
    salaryACents: nonnegativeCents,
    salaryBCents: nonnegativeCents,
    chargesCents: nonnegativeCents,
    rule: z.enum(['prorata', 'equal_leftover']),
  })
  .refine(
    ({ salaryACents, salaryBCents, rule }) =>
      rule !== 'prorata' || salaryACents > 0 || salaryBCents > 0,
  );

const expenseSource = z.strictObject({
  transactionId: identifierSchema,
  date: isoDateSchema,
  note: noteSchema,
});
const sharedInput = expenseSource.extend({
  kind: z.literal('shared'),
  shareRatio: shareRatioSchema,
  payer: partnerSchema,
});
const thirdPartyInput = expenseSource.extend({
  kind: z.literal('third_party'),
  claimCents: positiveCents,
});
export const sharedExpenseInputSchema = z.discriminatedUnion('kind', [
  sharedInput,
  thirdPartyInput,
]);

const storedFields = {
  amountCents: positiveCents,
  settledAt: z.iso.datetime().nullable(),
};
export const sharedExpenseSchema = z.discriminatedUnion('kind', [
  sharedInput.extend(storedFields),
  thirdPartyInput.extend(storedFields),
]);
export const sharedExpensesSchema = z.array(sharedExpenseSchema);
export const contributionSchema = z.strictObject({
  month: monthSchema,
  settings: coupleSettingsSchema,
  baseACents: nonnegativeCents,
  baseBCents: nonnegativeCents,
  transferToACents: amountCentsSchema,
  contributionACents: amountCentsSchema,
  contributionBCents: amountCentsSchema,
  expenseIds: z.array(identifierSchema),
  confirmedAt: z.iso.datetime().nullable(),
});
export const contributionResponseSchema = z.strictObject({
  contribution: contributionSchema.nullable(),
  history: z.array(contributionSchema),
  canConfirm: z.boolean(),
});

export type CoupleSettings = z.infer<typeof coupleSettingsSchema>;
export type SharedExpenseInput = z.infer<typeof sharedExpenseInputSchema>;
export type SharedExpense = z.infer<typeof sharedExpenseSchema>;
export type Contribution = z.infer<typeof contributionSchema>;

export function splitContribution(settings: CoupleSettings) {
  const { rule } = settings;
  const a = BigInt(settings.salaryACents);
  const b = BigInt(settings.salaryBCents);
  const total = BigInt(settings.chargesCents);

  // The unallocated cent goes to A, so compute the integer share of B first.
  let shareB =
    rule === 'prorata' ? (total * b) / (a + b) : (total + b - a) / 2n;
  if (shareB < 0n) shareB = 0n;
  if (shareB > total) shareB = total;
  return { baseACents: Number(total - shareB), baseBCents: Number(shareB) };
}

export function previewContribution(
  month: string,
  settings: CoupleSettings,
  expenses: SharedExpense[],
) {
  const { baseACents, baseBCents } = splitContribution(settings);
  const expenseIds: string[] = [];
  let transfer = 0n;
  for (const expense of expenses) {
    if (
      expense.kind !== 'shared' ||
      expense.settledAt !== null ||
      expense.date >= `${month}-01`
    )
      continue;
    const amount = BigInt(expense.amountCents);
    const shareB = (amount * BigInt(10_000 - expense.shareRatio)) / 10_000n;
    transfer += expense.payer === 'A' ? shareB : shareB - amount;
    expenseIds.push(expense.transactionId);
  }
  return contributionSchema.parse({
    month,
    settings,
    baseACents,
    baseBCents,
    transferToACents: Number(transfer),
    contributionACents: Number(BigInt(baseACents) - transfer),
    contributionBCents: Number(BigInt(baseBCents) + transfer),
    expenseIds,
    confirmedAt: null,
  });
}
