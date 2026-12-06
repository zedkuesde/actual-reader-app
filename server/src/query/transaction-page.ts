import {
  aggregateQuery,
  groupQueryTransaction,
} from '../../../shared/src/query.ts';
import type {
  QueryLabels,
  QueryTransaction,
} from '../../../shared/src/query.ts';
import type { QuerySpec } from '../../../shared/src/query-spec.ts';
import { transactionResponseSchema } from '../../../shared/src/transactions.ts';
import type { TransactionSort } from '../../../shared/src/transactions.ts';

interface PageOptions {
  limit: number;
  offset: number;
  sort: TransactionSort;
  segment?: string;
}

function compare(a: string | number, b: string | number) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function transactionPage(
  transactions: QueryTransaction[],
  spec: QuerySpec,
  labels: QueryLabels,
  { limit, offset, sort, segment }: PageOptions,
) {
  const { groupBy } = spec;
  const selected =
    segment === undefined || groupBy === null
      ? transactions
      : transactions.filter(
          (transaction) =>
            groupQueryTransaction(
              transaction,
              groupBy,
              spec.filters.tags,
              labels,
            ).key === segment,
        );
  const { total } = aggregateQuery(selected, { ...spec, groupBy: null });
  const direction = sort.endsWith('_desc') ? -1 : 1;
  const field = sort.startsWith('date_') ? 'date' : 'amountCents';
  const items = selected
    .toSorted(
      (a, b) => direction * compare(a[field], b[field]) || compare(a.id, b.id),
    )
    .slice(offset, offset + limit)
    .map(
      ({
        id,
        date,
        amountCents,
        payeeId,
        categoryId,
        accountId,
        notes,
        tags,
      }) => ({
        id,
        date,
        amountCents,
        payee:
          payeeId === null
            ? 'Sans bénéficiaire'
            : (labels.payee?.get(payeeId) ?? payeeId),
        category:
          categoryId === null
            ? null
            : (labels.category?.get(categoryId) ?? categoryId),
        account: labels.account?.get(accountId) ?? accountId,
        notes,
        tags,
      }),
    );
  return transactionResponseSchema.parse({ total, items });
}
