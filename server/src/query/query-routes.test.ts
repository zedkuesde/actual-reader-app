import { expect, test, vi } from 'vitest';
import type { QuerySpec } from '../../../shared/src/query-spec.ts';
import {
  authenticatedInject,
  makeTestApp,
} from '../../../fixtures/test-session.ts';
import { FakeActualClient } from '../actual/fake-actual-client.ts';

const spec: QuerySpec = {
  kind: 'bar',
  measure: 'sum',
  filters: { tags: [], categories: [], payees: [], accounts: [] },
  period: { type: 'custom', start: '2024-12-31', end: '2025-02-01' },
  groupBy: 'category',
};

const makeActualClient = () => new FakeActualClient();

test('POST /api/query aggregates signed cents and labels the groups from metadata', async () => {
  const app = await makeTestApp({ makeActualClient });
  try {
    const inject = await authenticatedInject(app);
    const response = await inject({
      method: 'POST',
      url: '/api/query',
      payload: { spec },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      total: -2334,
      groups: [
        { key: 'demo-groceries', label: 'Courses', value: -2234 },
        { key: 'demo-leisure', label: 'Loisirs', value: -100 },
      ],
    });
  } finally {
    await app.close();
  }
});

test('direction keeps card totals and transaction list totals identical', async () => {
  const app = await makeTestApp({ makeActualClient });
  try {
    const inject = await authenticatedInject(app);
    for (const direction of ['in', 'out'] as const) {
      const directedSpec = { ...spec, direction };
      const [card, transactions] = await Promise.all([
        inject({
          method: 'POST',
          url: '/api/query',
          payload: { spec: directedSpec },
        }),
        inject({
          method: 'POST',
          url: '/api/transactions',
          payload: { spec: directedSpec },
        }),
      ]);
      expect(card.statusCode).toBe(200);
      expect(transactions.statusCode).toBe(200);
      expect(transactions.json().total).toBe(card.json().total);
    }
  } finally {
    await app.close();
  }
});

test('POST /api/query validates the shape, dates, and filter identifiers', async () => {
  const app = await makeTestApp({ makeActualClient });
  try {
    const inject = await authenticatedInject(app);
    const invalidPayloads = [
      { spec, extra: true },
      { spec: { ...spec, extra: true } },
      { spec: { ...spec, filters: { ...spec.filters, tags: ['Commun'] } } },
      {
        spec: {
          ...spec,
          period: { type: 'custom', start: '2025-02-29', end: '2025-03-01' },
        },
      },
      {
        spec: {
          ...spec,
          period: { type: 'custom', start: '2025-01-02', end: '2025-01-01' },
        },
      },
      ...(['accounts', 'categories', 'payees'] as const).map((dimension) => ({
        spec: {
          ...spec,
          filters: { ...spec.filters, [dimension]: ['unknown-id'] },
        },
      })),
    ];
    for (const payload of invalidPayloads) {
      const response = await inject({
        method: 'POST',
        url: '/api/query',
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toEqual({
        error: {
          code: 'VALIDATION',
          message: 'La requête ou un filtre est invalide.',
        },
      });
    }

    const malformed = await inject({
      method: 'POST',
      url: '/api/query',
      headers: { 'content-type': 'application/json' },
      payload: '{',
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json().error.code).toBe('VALIDATION');
  } finally {
    await app.close();
  }
});

test('a known tag outside the selected period returns zero and an unknown tag returns 422', async () => {
  const app = await makeTestApp({
    makeActualClient,
    now: () => new Date('2025-06-02T10:00:00Z'),
  });
  try {
    const inject = await authenticatedInject(app);
    const request = (tag: string) =>
      inject({
        method: 'POST',
        url: '/api/query',
        payload: {
          spec: {
            ...spec,
            period: { type: 'relative', value: 'this_month' },
            filters: { ...spec.filters, tags: [tag] },
          },
        },
      });
    const known = await request('commun');
    expect(known.statusCode).toBe(200);
    expect(known.json()).toEqual({ total: 0, groups: [] });

    const unknown = await request('tag-inconnu');
    expect(unknown.statusCode).toBe(422);
    expect(unknown.json()).toEqual({
      error: {
        code: 'UNKNOWN_TAG',
        message: 'Un tag sélectionné est inconnu.',
      },
    });
  } finally {
    await app.close();
  }
});

test('an Actual failure returns the public 503 error', async () => {
  const fake = makeActualClient();
  vi.spyOn(fake, 'listCategories').mockRejectedValueOnce(
    new Error('Internal SDK detail'),
  );
  const app = await makeTestApp({ makeActualClient: () => fake });
  try {
    const inject = await authenticatedInject(app);
    const response = await inject({
      method: 'POST',
      url: '/api/query',
      payload: { spec },
    });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      error: {
        code: 'ACTUAL_UNAVAILABLE',
        message: 'Actual est indisponible. Réessayez plus tard.',
      },
    });
  } finally {
    await app.close();
  }
});
