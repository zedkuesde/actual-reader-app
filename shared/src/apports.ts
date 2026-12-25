import { z } from 'zod';
import { amountCentsSchema, identifierSchema } from './actual.ts';
import { monthSchema } from './couple.ts';

const cents = amountCentsSchema.nonnegative();
const name = z.string().trim().min(1).max(40);
export const apportsSettingsSchema = z
  .strictObject({
    nameA: name.default('Lucas'),
    nameB: name.default('Mathilde'),
    salaryACents: cents,
    salaryBCents: cents,
    commonAccountId: identifierSchema.nullable(),
    // Retained for existing settings and the couple endpoints.
    incomeCategoryAId: identifierSchema.nullable().default(null),
    incomeCategoryBId: identifierSchema.nullable().default(null),
    excludedCategoryIds: z.array(identifierSchema).default([]),
    cycleStartDay: z.int().min(2).max(28).default(20),
  })
  .refine((value) => value.salaryACents > 0 || value.salaryBCents > 0);
export const apportsSettingsInputSchema = apportsSettingsSchema;

export const personalExpenseInputSchema = z.strictObject({
  date: z.iso.date(),
  amountCents: cents.positive(),
  payer: z.enum(['A', 'B']),
  categoryId: identifierSchema,
});
export const personalExpenseSchema = personalExpenseInputSchema.extend({
  id: identifierSchema,
});
export const personalExpensesSchema = z.array(personalExpenseSchema);
export const budgetInputSchema = z.strictObject({
  month: monthSchema,
  totalCents: cents.nullable(),
});
export const transferInputSchema = z.strictObject({
  month: monthSchema,
  person: z.enum(['A', 'B']),
  expectedDueCents: amountCentsSchema.nullable(),
});
const transferStatusSchema = z.strictObject({
  confirmedCents: amountCentsSchema.nullable(),
  confirmedAt: z.iso.datetime().nullable(),
  remainingCents: amountCentsSchema,
});
export const transferConfirmationSchema = z.strictObject({
  person: z.enum(['A', 'B']),
  amountCents: amountCentsSchema,
  confirmedAt: z.iso.datetime(),
});
const amounts = z.strictObject({
  aCents: amountCentsSchema,
  bCents: amountCentsSchema,
});
export const apportsSummarySchema = z.strictObject({
  month: monthSchema,
  ratio: z.strictObject({
    aBp: z.int().min(0).max(10_000),
    bBp: z.int().min(0).max(10_000),
  }),
  averageMonths: z.int().min(0).max(3),
  averageCents: cents,
  budgetCents: cents,
  overridden: z.boolean(),
  base: amounts,
  adjustment: amounts,
  due: amounts,
  detail: z.array(
    z.strictObject({
      categoryId: identifierSchema.nullable(),
      label: z.string(),
      averageCents: cents,
    }),
  ),
  personalExpenses: personalExpensesSchema,
  transfers: z.strictObject({
    a: transferStatusSchema,
    b: transferStatusSchema,
  }),
});

export type ApportsSettings = z.infer<typeof apportsSettingsSchema>;
export type ApportsSummary = z.infer<typeof apportsSummarySchema>;
export type PersonalExpense = z.infer<typeof personalExpenseSchema>;
export type TransferConfirmation = z.infer<typeof transferConfirmationSchema>;
export type ApportsTransaction = {
  date: string;
  amountCents: number;
  accountId: string;
  categoryId: string | null;
};

function addMonth(month: string, delta: number) {
  const [year, part] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, part - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}
export function parisDate(date: Date) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
export function nextApportsMonth(date: Date) {
  return addMonth(parisDate(date).slice(0, 7), 1);
}
function roundPositive(numerator: bigint, denominator: bigint) {
  return (numerator * 2n + denominator) / (denominator * 2n);
}
function split(total: bigint, salaryA: bigint, salaryB: bigint) {
  const b = (total * salaryB) / (salaryA + salaryB);
  return { a: total - b, b };
}
function asAmounts(a: bigint, b: bigint) {
  return { aCents: Number(a), bCents: Number(b) };
}

export function calculateApports(input: {
  settings: ApportsSettings;
  transactions: ApportsTransaction[];
  categories: { id: string; name: string }[];
  personalExpenses: PersonalExpense[];
  budgetCents: number | null;
  confirmations?: TransferConfirmation[];
  today: Date;
}): ApportsSummary {
  const { settings } = input;
  const currentMonth = parisDate(input.today).slice(0, 7);
  const months = [-3, -2, -1].map((offset) => addMonth(currentMonth, offset));
  const observed = new Set<string>();
  const sums = new Map<string | null, bigint>();
  const ignored = new Set([
    ...settings.excludedCategoryIds,
    settings.incomeCategoryAId,
    settings.incomeCategoryBId,
  ]);
  for (const tx of input.transactions) {
    const month = tx.date.slice(0, 7);
    if (tx.accountId !== settings.commonAccountId || !months.includes(month))
      continue;
    observed.add(month);
    if (tx.categoryId && ignored.has(tx.categoryId)) continue;
    sums.set(
      tx.categoryId,
      (sums.get(tx.categoryId) ?? 0n) - BigInt(tx.amountCents),
    );
  }
  const names = new Map(input.categories.map(({ id, name }) => [id, name]));
  const detail = [...sums]
    .filter(([, sum]) => sum > 0n)
    .map(([categoryId, sum]) => ({
      categoryId,
      label:
        categoryId === null
          ? 'Sans catégorie'
          : (names.get(categoryId) ?? 'Catégorie inconnue'),
      averageCents: Number(roundPositive(sum, BigInt(observed.size))),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  const average = detail.reduce(
    (sum, row) => sum + BigInt(row.averageCents),
    0n,
  );
  const budget =
    input.budgetCents === null ? average : BigInt(input.budgetCents);
  const salaryA = BigInt(settings.salaryACents);
  const salaryB = BigInt(settings.salaryBCents);
  const totalSalary = salaryA + salaryB;
  const base = split(budget, salaryA, salaryB);
  let adjustmentA = 0n;
  let adjustmentB = 0n;
  const personalExpenses = input.personalExpenses.filter(
    (expense) =>
      expense.date.slice(0, 7) === currentMonth &&
      expense.date <= parisDate(input.today),
  );
  for (const expense of personalExpenses) {
    const shares = split(BigInt(expense.amountCents), salaryA, salaryB);
    if (expense.payer === 'A') {
      adjustmentA -= shares.b;
      adjustmentB += shares.b;
    } else {
      adjustmentA += shares.a;
      adjustmentB -= shares.a;
    }
  }
  const bBp = Number((salaryB * 10_000n) / totalSalary);
  const transferStatus = (person: 'A' | 'B', due: bigint) => {
    const confirmation = input.confirmations?.find(
      (item) => item.person === person,
    );
    return {
      confirmedCents: confirmation?.amountCents ?? null,
      confirmedAt: confirmation?.confirmedAt ?? null,
      remainingCents: Number(due - BigInt(confirmation?.amountCents ?? 0)),
    };
  };
  return apportsSummarySchema.parse({
    month: nextApportsMonth(input.today),
    ratio: { aBp: 10_000 - bBp, bBp },
    averageMonths: observed.size,
    averageCents: Number(average),
    budgetCents: Number(budget),
    overridden: input.budgetCents !== null,
    base: asAmounts(base.a, base.b),
    adjustment: asAmounts(adjustmentA, adjustmentB),
    due: asAmounts(base.a + adjustmentA, base.b + adjustmentB),
    detail,
    personalExpenses,
    transfers: {
      a: transferStatus('A', base.a + adjustmentA),
      b: transferStatus('B', base.b + adjustmentB),
    },
  });
}
