import { expect, test, vi } from 'vitest';
import type { QuerySpec } from '../../../shared/src/query-spec.ts';
import { buildApp } from '../app.ts';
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
  const app = await buildApp({ makeActualClient });
  try {
    const response = await app.inject({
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

test('POST /api/query validates the shape, dates, and filter identifiers', async () => {
  const app = await buildApp({ makeActualClient });
  try {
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
      const response = await app.inject({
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

    const malformed = await app.inject({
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
  const app = await buildApp({
    makeActualClient,
    now: () => new Date('2025-06-02T10:00:00Z'),
  });
  try {
    const request = (tag: string) =>
      app.inject({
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
  const app = await buildApp({ makeActualClient: () => fake });
  try {
    const response = await app.inject({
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
