import fc from 'fast-check';
import { expect, test } from 'vitest';
import { createActualFixture } from '../../../fixtures/actual-fixture.ts';
import {
  authenticatedInject,
  makeTestApp,
} from '../../../fixtures/test-session.ts';
import {
  aggregateQuery,
  selectQueryTransactions,
} from '../../../shared/src/query.ts';
import { queryResultSchema } from '../../../shared/src/query-spec.ts';
import type { QuerySpec } from '../../../shared/src/query-spec.ts';
import { transactionResponseSchema } from '../../../shared/src/transactions.ts';
import { FakeActualClient } from '../actual/fake-actual-client.ts';
import { transactionPage } from './transaction-page.ts';

const range = { start: '2024-12-31', end: '2025-02-01' };
const spec: QuerySpec = {
  kind: 'table',
  measure: 'sum',
  filters: { tags: [], categories: [], payees: [], accounts: [] },
  period: { type: 'custom', ...range },
  groupBy: 'category',
};

test('the total of the listed rows equals the card or exact segment value', () => {
  const cases = fc.record({
    rows: fc.array(
      fc.record({
        amountCents: fc.integer({ min: -100_000, max: 100_000 }),
        date: fc.constantFrom(
          '2024-12-31',
          '2025-01-01',
          '2025-02-01',
          '2025-02-02',
        ),
        accountId: fc.constantFrom('joint', 'personal'),
        categoryId: fc.constantFrom('groceries', 'leisure', null),
        payeeId: fc.constantFrom('shop', 'refund', null),
        notes: fc.constantFrom('#alice #shared', '#shared', '#bob', ''),
      }),
      { maxLength: 25 },
    ),
    measure: fc.constantFrom('sum', 'avg', 'count'),
    groupBy: fc.constantFrom(
      'category',
      'tag',
      'payee',
      'account',
      'month',
      null,
    ),
    tags: fc.constantFrom([], ['shared'], ['alice', 'bob', 'shared']),
  });
  const labels = {};
  fc.assert(
    fc.property(cases, ({ rows, measure, groupBy, tags }) => {
      const input: QuerySpec = {
        ...spec,
        measure,
        groupBy,
        filters: { ...spec.filters, tags: [...tags] },
      };
      const selected = selectQueryTransactions(
        rows.map((row, i) => ({ id: String(i), ...row })),
        range,
        input.filters,
      );
      const card = aggregateQuery(selected, input);
      const groups = [{ key: undefined, value: card.total }, ...card.groups];
      for (const { key: segment, value } of groups) {
        const { items, total } = transactionPage(selected, input, labels, {
          limit: 200,
          offset: 0,
          sort: 'date_desc',
          segment,
        });
        const sum = items.reduce((amount, row) => amount + row.amountCents, 0);
        const average = items.length
          ? Math.sign(sum) * Math.round(Math.abs(sum) / items.length)
          : 0;
        const measured = { sum, count: items.length, avg: average }[measure];
        expect(measured || 0).toBe(value);
        expect(total).toBe(value);
      }
    }),
  );
});

test('authenticated details use exact groups and preserve signed refunds, split children and stable page totals', async () => {
  const fixture = createActualFixture();
  fixture.transactions.push({
    id: 'demo-uncategorized',
    date: '2025-01-31',
    amountCents: 500,
    accountId: 'demo-joint',
    categoryId: null,
    payeeId: null,
    notes: '',
  });
  const app = await makeTestApp({
    makeActualClient: () => new FakeActualClient(fixture),
  });
  try {
    const inject = await authenticatedInject(app);
    async function detail(
      search = '',
      input: QuerySpec = spec,
      limit = 50,
      offset = 0,
    ) {
      const response = await inject({
        url: '/api/transactions' + search,
        method: 'POST',
        payload: { spec: input, limit, offset },
      });
      expect(response.statusCode).toBe(200);
      return transactionResponseSchema.parse(response.json());
    }

    const whole = await detail();
    expect(whole.total).toBe(-1834);
    expect(whole.items.map(({ id }) => id)).toEqual([
      'demo-reimbursement',
      'demo-expense',
      'demo-uncategorized',
      'demo-split-1',
      'demo-split-2',
    ]);
    const first = await detail('?sort=amount_desc', spec, 1);
    const second = await detail('?sort=amount_desc', spec, 1, 1);
    expect(first.items.map(({ id }) => id)).toEqual(['demo-reimbursement']);
    expect(second.items.map(({ id }) => id)).toEqual(['demo-uncategorized']);
    expect([first.total, second.total]).toEqual([whole.total, whole.total]);
    expect(await detail('?segment=')).toEqual({
      total: 500,
      items: [
        {
          id: 'demo-uncategorized',
          date: '2025-01-31',
          amountCents: 500,
          account: 'Compte fictif',
          category: null,
          payee: 'Sans bénéficiaire',
          notes: '',
          tags: [],
        },
      ],
    });
    const tags: QuerySpec = {
      ...spec,
      groupBy: 'tag',
      filters: { ...spec.filters, tags: ['commun', 'courses'] },
    };
    const byTag = await detail('?segment=commun&sort=date_asc', tags);
    expect(byTag.total).toBe(-734);
    expect(byTag.items.map(({ amountCents }) => amountCents)).toEqual([
      -1234, 500,
    ]);
    expect(byTag.items[0].tags).toEqual(['courses', 'commun']);
    expect(await detail('?segment=courses', tags)).toEqual({
      total: 0,
      items: [],
    });

    for (const measure of ['count', 'avg'] as const) {
      const input = { ...spec, measure };
      const card = await inject({
        url: '/api/query',
        method: 'POST',
        payload: { spec: input },
      });
      const result = queryResultSchema.parse(card.json());
      const segment = await detail('?segment=demo-groceries', input, 1);
      expect(segment.total).toBe(
        result.groups.find(({ key }) => key === 'demo-groceries')?.value,
      );
      expect(segment.items).toHaveLength(1);
    }
  } finally {
    await app.close();
  }
});

test('validates pagination, sort, exact segment options and leaves the existing JSON body unchanged', async () => {
  const app = await makeTestApp({
    makeActualClient: () => new FakeActualClient(),
  });
  try {
    const inject = await authenticatedInject(app);
    const post = (url: string, payload: object) =>
      inject({ url, method: 'POST', payload });
    for (const [url, body] of [
      ['/api/transactions?sort=other', { spec }],
      ['/api/transactions?segment=one&segment=two', { spec }],
      [
        '/api/transactions?segment=demo-groceries',
        { spec: { ...spec, groupBy: null } },
      ],
      ['/api/transactions', { spec, segment: 'demo-groceries' }],
      ['/api/transactions', { spec, limit: 201 }],
      ['/api/transactions', { spec, limit: 0 }],
      ['/api/transactions', { spec, offset: -1 }],
    ] as const) {
      const response = await post(url, body);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ error: { code: 'VALIDATION' } });
    }
    const contract = await post('/api/transactions', { spec });
    expect(contract.statusCode).toBe(200);
    expect(transactionResponseSchema.parse(contract.json()).items).toHaveLength(
      4,
    );
  } finally {
    await app.close();
  }
});
