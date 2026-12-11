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
    incomeCategoryAId: identifierSchema.nullable(),
    incomeCategoryBId: identifierSchema.nullable(),
    excludedCategoryIds: z.array(identifierSchema),
    cycleStartDay: z.int().min(2).max(28).default(20),
  })
  .refine((value) => value.salaryACents > 0 || value.salaryBCents > 0);

export const apportsSettingsInputSchema = apportsSettingsSchema;
const partnerAmountsSchema = z.strictObject({ aCents: cents, bCents: cents });
const detailSchema = z.strictObject({
  categoryId: identifierSchema.nullable(),
  label: z.string(),
  averageCents: cents,
  shareACents: cents,
  shareBCents: cents,
});
const leftoverSchema = z.strictObject({
  cents: amountCentsSchema,
  shareACents: amountCentsSchema,
  shareBCents: amountCentsSchema,
  warning: z.string().optional(),
});
const cycleProjectionSchema = z.strictObject({
  month: monthSchema,
  due: partnerAmountsSchema,
});
export const apportsSummarySchema = z.strictObject({
  month: monthSchema,
  status: z.enum(['due', 'up_to_date']),
  ratio: z.strictObject({
    aBp: z.int().min(0).max(10_000),
    bBp: z.int().min(0).max(10_000),
  }),
  averageMonths: z.int().min(0).max(3),
  totalCents: cents,
  due: partnerAmountsSchema,
  paid: partnerAmountsSchema,
  remaining: partnerAmountsSchema,
  surplus: partnerAmountsSchema,
  leftover: leftoverSchema,
  detail: z.array(detailSchema),
  nextCycle: cycleProjectionSchema.optional(),
});

export type ApportsSettings = z.infer<typeof apportsSettingsSchema>;
export type ApportsSummary = z.infer<typeof apportsSummarySchema>;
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
function dateParis(date: Date) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}
export function targetApportsMonth(date: Date, cycleStartDay: number) {
  const day = Number(dateParis(date).slice(-2));
  const current = dateParis(date).slice(0, 7);
  return day >= cycleStartDay ? addMonth(current, 1) : current;
}
function roundHalfAway(numerator: bigint, denominator: bigint) {
  return (numerator * 2n + denominator) / (denominator * 2n);
}
function split(total: bigint, salaryA: bigint, salaryB: bigint) {
  const b = (total * salaryB) / (salaryA + salaryB);
  return { a: total - b, b };
}

export function calculateApports(input: {
  settings: ApportsSettings;
  transactions: ApportsTransaction[];
  categories: { id: string; name: string }[];
  balanceCents: number;
  today: Date;
  deduct: boolean;
}): ApportsSummary {
  const { settings } = input;
  const targetMonth = targetApportsMonth(input.today, settings.cycleStartDay);
  const currentCivilMonth = dateParis(input.today).slice(0, 7);
  const months = [
    addMonth(currentCivilMonth, -3),
    addMonth(currentCivilMonth, -2),
    addMonth(currentCivilMonth, -1),
  ];
  const salaryA = BigInt(settings.salaryACents);
  const salaryB = BigInt(settings.salaryBCents);
  const salaryTotal = salaryA + salaryB;
  const categoryNames = new Map(
    input.categories.map((category) => [category.id, category.name]),
  );
  const ignored = new Set([
    ...settings.excludedCategoryIds,
    settings.incomeCategoryAId,
    settings.incomeCategoryBId,
  ]);
  const expenseByMonth = new Map<string, Map<string | null, bigint>>();
  const observedMonths = new Set<string>();
  for (const tx of input.transactions) {
    if (
      tx.accountId !== settings.commonAccountId ||
      tx.date >= `${currentCivilMonth}-01`
    )
      continue;
    const txMonth = tx.date.slice(0, 7);
    if (!months.includes(txMonth)) continue;
    observedMonths.add(txMonth);
    if (tx.categoryId && ignored.has(tx.categoryId)) continue;
    const rows =
      expenseByMonth.get(txMonth) ?? new Map<string | null, bigint>();
    rows.set(
      tx.categoryId,
      (rows.get(tx.categoryId) ?? 0n) + BigInt(tx.amountCents),
    );
    expenseByMonth.set(txMonth, rows);
  }
  const availableMonths = months.filter((month) => observedMonths.has(month));
  const averageMonths = availableMonths.length;
  const sums = new Map<string | null, bigint>();
  for (const month of availableMonths)
    for (const [categoryId, amount] of expenseByMonth.get(month) ?? []) {
      sums.set(categoryId, (sums.get(categoryId) ?? 0n) - amount);
    }
  const categories = [...sums]
    .filter(([, sum]) => sum > 0n)
    .map(([categoryId, sum]) => ({
      categoryId,
      label:
        categoryId === null
          ? 'Sans catégorie'
          : (categoryNames.get(categoryId) ?? 'Catégorie inconnue'),
      average: averageMonths ? roundHalfAway(sum, BigInt(averageMonths)) : 0n,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  const total = categories.reduce((result, item) => result + item.average, 0n);
  const totalShareB = split(total, salaryA, salaryB).b;
  const lines = categories.map((item) => {
    const numerator = item.average * salaryB;
    const base = numerator / salaryTotal;
    return { ...item, shareB: base, remainder: numerator % salaryTotal };
  });
  const remainderCents =
    totalShareB - lines.reduce((acc, item) => acc + item.shareB, 0n);
  [...lines]
    .sort((a, b) =>
      a.remainder === b.remainder
        ? a.label.localeCompare(b.label, 'fr')
        : a.remainder > b.remainder
          ? -1
          : 1,
    )
    .slice(0, Number(remainderCents))
    .forEach((item) => {
      item.shareB += 1n;
    });
  const cycleStart = `${addMonth(targetMonth, -1)}-${String(settings.cycleStartDay).padStart(2, '0')}`;
  const cycleEnd = dateParis(
    new Date(
      Date.UTC(
        Number(targetMonth.slice(0, 4)),
        Number(targetMonth.slice(5, 7)) - 1,
        settings.cycleStartDay - 1,
      ),
    ),
  );
  const paidA = input.transactions
    .filter(
      (tx) =>
        tx.accountId === settings.commonAccountId &&
        tx.categoryId === settings.incomeCategoryAId &&
        tx.amountCents > 0 &&
        cycleStart <= tx.date &&
        tx.date <= cycleEnd,
    )
    .reduce((sum, tx) => sum + BigInt(tx.amountCents), 0n);
  const paidB = input.transactions
    .filter(
      (tx) =>
        tx.accountId === settings.commonAccountId &&
        tx.categoryId === settings.incomeCategoryBId &&
        tx.amountCents > 0 &&
        cycleStart <= tx.date &&
        tx.date <= cycleEnd,
    )
    .reduce((sum, tx) => sum + BigInt(tx.amountCents), 0n);
  const expenseStart = `${targetMonth}-01`;
  const today = dateParis(input.today);
  const spent = input.transactions
    .filter(
      (tx) =>
        tx.accountId === settings.commonAccountId &&
        tx.amountCents < 0 &&
        expenseStart <= tx.date &&
        tx.date <= today &&
        (!tx.categoryId || !ignored.has(tx.categoryId)),
    )
    .reduce((sum, tx) => sum - BigInt(tx.amountCents), 0n);
  const rawLeftover = BigInt(input.balanceCents) + spent - paidA - paidB;
  const leftoverSplit = split(
    rawLeftover > 0n ? rawLeftover : 0n,
    salaryA,
    salaryB,
  );
  const dueBBase = totalShareB;
  const dueABase = total - dueBBase;
  const dueA = input.deduct
    ? dueABase > leftoverSplit.a
      ? dueABase - leftoverSplit.a
      : 0n
    : dueABase;
  const dueB = input.deduct
    ? dueBBase > leftoverSplit.b
      ? dueBBase - leftoverSplit.b
      : 0n
    : dueBBase;
  const remainingA = dueA > paidA ? dueA - paidA : 0n;
  const remainingB = dueB > paidB ? dueB - paidB : 0n;
  const nextMonth = addMonth(targetMonth, 1);
  const summary = {
    month: targetMonth,
    status:
      remainingA === 0n && remainingB === 0n
        ? ('up_to_date' as const)
        : ('due' as const),
    ratio: {
      bBp: Number((salaryB * 10_000n) / salaryTotal),
      aBp: 10_000 - Number((salaryB * 10_000n) / salaryTotal),
    },
    averageMonths,
    totalCents: Number(total),
    due: { aCents: Number(dueA), bCents: Number(dueB) },
    paid: { aCents: Number(paidA), bCents: Number(paidB) },
    remaining: { aCents: Number(remainingA), bCents: Number(remainingB) },
    surplus: {
      aCents: Number(paidA > dueA ? paidA - dueA : 0n),
      bCents: Number(paidB > dueB ? paidB - dueB : 0n),
    },
    leftover: {
      cents: Number(rawLeftover),
      shareACents: Number(leftoverSplit.a),
      shareBCents: Number(leftoverSplit.b),
      ...(rawLeftover < 0n
        ? {
            warning:
              'Le solde est inférieur aux apports versés : une dépense du mois précédent ou un virement manque.',
          }
        : {}),
    },
    detail: lines.map((item) => ({
      categoryId: item.categoryId,
      label: item.label,
      averageCents: Number(item.average),
      shareACents: Number(item.average - item.shareB),
      shareBCents: Number(item.shareB),
    })),
    ...(remainingA === 0n && remainingB === 0n
      ? {
          nextCycle: {
            month: nextMonth,
            due: { aCents: Number(dueABase), bCents: Number(dueBBase) },
          },
        }
      : {}),
  };
  return apportsSummarySchema.parse(summary);
}
