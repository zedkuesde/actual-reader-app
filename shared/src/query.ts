import { extractTags } from './actual.ts';
import type { DateRange, RawTransaction } from './actual.ts';
import type { QueryResult, QuerySpec } from './query-spec.ts';

export type QueryTransaction = RawTransaction & { tags: string[] };
type GroupBy = NonNullable<QuerySpec['groupBy']>;
type LabelDimension = Exclude<GroupBy, 'month' | 'tag'>;
export type QueryLabels = Partial<
  Record<LabelDimension, ReadonlyMap<string, string>>
>;

const groupFields = {
  account: 'accountId',
  category: 'categoryId',
  payee: 'payeeId',
} as const;

const missingLabels = {
  account: 'Sans compte',
  category: 'Sans catégorie',
  payee: 'Sans bénéficiaire',
};

function matches(allowed: string[], id: string | null) {
  return allowed.length === 0 || (id !== null && allowed.includes(id));
}

export function selectQueryTransactions(
  transactions: RawTransaction[],
  range: DateRange,
  filters: QuerySpec['filters'],
  direction: QuerySpec['direction'] = 'all',
): QueryTransaction[] {
  const seen = new Set<string>();
  const selected: QueryTransaction[] = [];

  function visit(transaction: RawTransaction) {
    if (transaction.isParent || transaction.subtransactions?.length) {
      transaction.subtransactions?.forEach(visit);
      return;
    }

    const { id, date, notes, categoryId, payeeId, accountId } = transaction;
    if (
      seen.has(id) ||
      date < range.start ||
      date > range.end ||
      (direction === 'in' && transaction.amountCents <= 0) ||
      (direction === 'out' && transaction.amountCents >= 0) ||
      !matches(filters.categories, categoryId) ||
      !matches(filters.payees, payeeId) ||
      !matches(filters.accounts, accountId)
    )
      return;
    seen.add(id);

    const tags = extractTags(notes);
    if (
      filters.tags.length > 0 &&
      !tags.some((tag) => filters.tags.includes(tag))
    )
      return;
    selected.push({ ...transaction, tags });
  }

  transactions.forEach(visit);
  return selected;
}

export function groupQueryTransaction(
  transaction: QueryTransaction,
  groupBy: GroupBy,
  tagFilter: string[],
  labels: QueryLabels,
) {
  if (groupBy === 'month') {
    const key = transaction.date.slice(0, 7);
    return { key, label: key };
  }
  if (groupBy === 'tag') {
    const tags = transaction.tags.filter(
      (tag) => tagFilter.length === 0 || tagFilter.includes(tag),
    );
    const key = tags.sort()[0] ?? '';
    return { key, label: key || 'Sans tag' };
  }

  const key = transaction[groupFields[groupBy]] ?? '';
  return {
    key,
    label: key ? (labels[groupBy]?.get(key) ?? key) : missingLabels[groupBy],
  };
}

function calculateValue(
  sum: bigint,
  count: number,
  measure: QuerySpec['measure'],
) {
  if (measure === 'count') return count;
  if (measure === 'sum' || count === 0) return Number(sum);
  const divisor = BigInt(count);
  const half = divisor / 2n;
  return Number((sum + (sum < 0n ? -half : half)) / divisor);
}

export function aggregateQuery(
  transactions: QueryTransaction[],
  { measure, groupBy, filters }: QuerySpec,
  labels: QueryLabels = {},
): QueryResult {
  let total = 0n;
  const groups = new Map<
    string,
    { label: string; sum: bigint; count: number }
  >();

  for (const transaction of transactions) {
    const amount = BigInt(transaction.amountCents);
    total += amount;
    if (groupBy === null) continue;

    const { key, label } = groupQueryTransaction(
      transaction,
      groupBy,
      filters.tags,
      labels,
    );
    const group = groups.get(key) ?? { label, sum: 0n, count: 0 };
    group.sum += amount;
    group.count++;
    groups.set(key, group);
  }

  return {
    total: calculateValue(total, transactions.length, measure),
    groups: [...groups]
      .map(([key, { label, sum, count }]) => ({
        key,
        label,
        value: calculateValue(sum, count, measure),
      }))
      .sort((a, b) => a.key.localeCompare(b.key, 'fr')),
  };
}
