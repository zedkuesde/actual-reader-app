import fc from 'fast-check';
import { expect, test } from 'vitest';
import { extractTags } from './actual.ts';
import type { RawTransaction } from './actual.ts';
import { aggregateQuery, selectQueryTransactions } from './query.ts';
import type { QuerySpec } from './query-spec.ts';
import { querySpecSchema } from './query-spec.ts';

const range = { start: '2024-12-31', end: '2025-02-01' };
const spec: QuerySpec = {
  kind: 'stat',
  measure: 'sum',
  filters: { tags: [], categories: [], payees: [], accounts: [] },
  period: { type: 'custom', ...range },
  groupBy: null,
};

function transaction(overrides: Partial<RawTransaction> = {}): RawTransaction {
  return {
    id: 'one',
    date: '2025-01-31',
    amountCents: -1,
    categoryId: 'groceries',
    payeeId: 'shop',
    accountId: 'joint',
    notes: '',
    ...overrides,
  };
}

test('tag extraction normalizes and deduplicates whole tokens', () => {
  expect(
    extractTags(
      '#Courses mot#hors https://example.com/#hors\t#Abo_1-test #9 #courses #_hors',
    ),
  ).toEqual(['courses', 'abo_1-test', '9']);
});

test('direction defaults to all and can select income or expenses', () => {
  expect(querySpecSchema.parse(spec).direction).toBe('all');
  const rows = [
    transaction({ id: 'expense', amountCents: -10 }),
    transaction({ id: 'income', amountCents: 20 }),
    transaction({ id: 'zero', amountCents: 0 }),
  ];
  expect(
    selectQueryTransactions(rows, range, spec.filters, 'in').map(
      ({ id }) => id,
    ),
  ).toEqual(['income']);
  expect(
    selectQueryTransactions(rows, range, spec.filters, 'out').map(
      ({ id }) => id,
    ),
  ).toEqual(['expense']);
  expect(
    selectQueryTransactions(rows, range, spec.filters).map(({ id }) => id),
  ).toEqual(['expense', 'income', 'zero']);
});

test('income, expenses, and zero amounts partition the original sum', () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: -10_000_000, max: 10_000_000 })),
      (amounts) => {
        const rows = amounts.map((amountCents, index) =>
          transaction({ id: String(index), amountCents }),
        );
        const total = aggregateQuery(
          selectQueryTransactions(rows, range, spec.filters),
          spec,
        ).total;
        const income = aggregateQuery(
          selectQueryTransactions(rows, range, spec.filters, 'in'),
          spec,
        ).total;
        const expenses = aggregateQuery(
          selectQueryTransactions(rows, range, spec.filters, 'out'),
          spec,
        ).total;
        const zeroes = rows
          .filter(({ amountCents }) => amountCents === 0)
          .reduce((sum, { amountCents }) => sum + amountCents, 0);
        expect(income + expenses + zeroes).toBe(total);
      },
    ),
    { seed: 548_624 },
  );
});

test('filters combine OR within dimensions and AND between them, counting split children only', () => {
  const firstChild = transaction({
    id: 'child-1',
    notes: '#Week',
    amountCents: -700,
  });
  const secondChild = transaction({
    id: 'child-2',
    notes: '#Food',
    categoryId: 'leisure',
    amountCents: -300,
  });
  const parent = transaction({
    id: 'parent',
    notes: '#parent',
    amountCents: -1000,
    isParent: true,
    subtransactions: [firstChild, secondChild],
  });
  const rows = selectQueryTransactions(
    [
      parent,
      firstChild,
      transaction({ id: 'untagged', notes: '#parent' }),
      transaction({ id: 'wrong-category', categoryId: null, notes: '#week' }),
      transaction({ id: 'wrong-payee', payeeId: 'other', notes: '#week' }),
      transaction({ id: 'wrong-account', accountId: 'other', notes: '#week' }),
      transaction({ id: 'outside', date: '2025-02-02', notes: '#week' }),
    ],
    range,
    {
      tags: ['week', 'food'],
      categories: ['groceries', 'leisure'],
      payees: ['shop'],
      accounts: ['joint'],
    },
  );
  expect(rows.map(({ id, tags }) => ({ id, tags }))).toEqual([
    { id: 'child-1', tags: ['week'] },
    { id: 'child-2', tags: ['food'] },
  ]);
  expect(aggregateQuery(rows, spec)).toEqual({ total: -1000, groups: [] });
});

test('tag grouping uses one matching tag in alphabetical order and keeps untagged transactions', () => {
  const rows = selectQueryTransactions(
    [transaction({ notes: '#z #a #m' }), transaction({ id: 'two' })],
    range,
    spec.filters,
  );
  expect(aggregateQuery(rows, { ...spec, groupBy: 'tag' })).toEqual({
    total: -2,
    groups: [
      { key: '', label: 'Sans tag', value: -1 },
      { key: 'a', label: 'a', value: -1 },
    ],
  });

  const filters = { ...spec.filters, tags: ['z', 'm'] };
  expect(
    aggregateQuery(selectQueryTransactions(rows, range, filters), {
      ...spec,
      groupBy: 'tag',
      filters,
    }),
  ).toEqual({ total: -1, groups: [{ key: 'm', label: 'm', value: -1 }] });
});

test.each([-1, 1])(
  'averages round half cents away from zero (%s)',
  (amountCents) => {
    const rows = selectQueryTransactions(
      [
        transaction({ amountCents }),
        transaction({ id: 'two', amountCents: 0, date: '2025-02-01' }),
      ],
      range,
      spec.filters,
    );
    expect(
      aggregateQuery(rows, { ...spec, measure: 'avg', groupBy: 'month' }),
    ).toEqual({
      total: amountCents,
      groups: [
        { key: '2025-01', label: '2025-01', value: amountCents },
        { key: '2025-02', label: '2025-02', value: 0 },
      ],
    });
    expect(aggregateQuery([], { ...spec, measure: 'avg' })).toEqual({
      total: 0,
      groups: [],
    });
  },
);

test('sum and count partition across every supported grouping', () => {
  const transactionArbitrary = fc.record({
    amountCents: fc.integer({ min: -10_000_000, max: 10_000_000 }),
    date: fc.constantFrom('2024-12-31', '2025-01-31', '2025-02-01'),
    notes: fc.constantFrom('', '#a #b', '#a #c', '#c'),
    accountId: fc.constantFrom('joint', 'savings'),
    categoryId: fc.constantFrom('groceries', 'leisure', null),
    payeeId: fc.constantFrom('shop', 'other', null),
  });
  const groupByArbitrary = fc.constantFrom<NonNullable<QuerySpec['groupBy']>>(
    'category',
    'payee',
    'tag',
    'account',
    'month',
  );
  const measureArbitrary = fc.constantFrom<QuerySpec['measure']>(
    'sum',
    'count',
  );

  fc.assert(
    fc.property(
      fc.array(transactionArbitrary, { maxLength: 40 }),
      groupByArbitrary,
      measureArbitrary,
      (transactions, groupBy, measure) => {
        const rows = selectQueryTransactions(
          transactions.map((data, index) =>
            transaction({ ...data, id: String(index) }),
          ),
          range,
          spec.filters,
        );
        const result = aggregateQuery(rows, { ...spec, groupBy, measure });
        expect(result.groups.reduce((sum, group) => sum + group.value, 0)).toBe(
          result.total,
        );
      },
    ),
    { seed: 548_624 },
  );
});
