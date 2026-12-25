import { expect, test } from 'vitest';
import {
  authenticatedInject,
  makeTestApp,
  testLogin,
} from '../../../fixtures/test-session.ts';
import { createActualFixture } from '../../../fixtures/actual-fixture.ts';
import { FakeActualClient } from '../actual/fake-actual-client.ts';

const fakeNow = () => new Date('2025-03-10T12:00:00Z');

test('persists apports settings, shares salaries with J11, and returns a calculated summary', async () => {
  const fixture = createActualFixture();
  fixture.categories.push(
    { id: 'income-a', name: 'Income Lucas', groupName: 'Income' },
    { id: 'income-b', name: 'Income Mathilde', groupName: 'Income' },
  );
  fixture.transactions = [-3, -2, -1].flatMap((offset) => {
    const date = new Date(Date.UTC(2025, 2 + offset, 1))
      .toISOString()
      .slice(0, 7);
    return [
      {
        id: `${offset}-rent`,
        date: `${date}-02`,
        amountCents: -90_000,
        accountId: 'demo-joint',
        categoryId: 'demo-groceries',
        payeeId: null,
        notes: '',
      },
      {
        id: `${offset}-food`,
        date: `${date}-10`,
        amountCents: -60_000,
        accountId: 'demo-joint',
        categoryId: 'demo-leisure',
        payeeId: null,
        notes: '',
      },
    ];
  });
  const app = await makeTestApp({
    makeActualClient: () => new FakeActualClient(fixture),
    now: fakeNow,
  });
  try {
    expect((await app.inject('/api/apports/settings')).statusCode).toBe(401);
    const session = await testLogin(app);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/api/apports/settings',
          headers: { cookie: session.cookie, 'x-csrf-token': 'invalid' },
          payload: {},
        })
      ).statusCode,
    ).toBe(403);
    const inject = await authenticatedInject(app);
    const settings = {
      nameA: 'Lucas',
      nameB: 'Mathilde',
      salaryACents: 200_000,
      salaryBCents: 100_000,
      commonAccountId: 'demo-joint',
      incomeCategoryAId: 'income-a',
      incomeCategoryBId: 'income-b',
      excludedCategoryIds: [],
      cycleStartDay: 20,
    };
    expect((await inject('/api/apports/settings')).json()).toBeNull();
    expect(
      (
        await inject({
          method: 'PUT',
          url: '/api/apports/settings',
          payload: settings,
        })
      ).statusCode,
    ).toBe(200);
    expect((await inject('/api/apports/settings')).json()).toEqual(settings);
    expect((await inject('/api/couple/settings')).json()).toBeNull();
    const result = await inject('/api/apports/summary');
    expect(result.statusCode).toBe(200);
    expect(result.json()).toMatchObject({
      month: '2025-04',
      averageMonths: 3,
      averageCents: 150_000,
      due: { aCents: 100_000, bCents: 50_000 },
    });
    expect(
      (
        await inject({
          method: 'PUT',
          url: '/api/apports/settings',
          payload: { ...settings, commonAccountId: 'missing' },
        })
      ).statusCode,
    ).toBe(404);
    const expense = await inject({
      method: 'POST',
      url: '/api/apports/personal-expenses',
      payload: {
        date: '2025-03-05',
        amountCents: 6000,
        payer: 'A',
        categoryId: 'demo-groceries',
      },
    });
    expect(expense.statusCode).toBe(201);
    expect((await inject('/api/apports/summary')).json()).toMatchObject({
      due: { aCents: 98_000, bCents: 52_000 },
    });
    expect(
      (
        await inject({
          method: 'DELETE',
          url: `/api/apports/personal-expenses/${expense.json().id}`,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await inject({
          method: 'POST',
          url: '/api/apports/personal-expenses',
          payload: {
            date: '2025-02-28',
            amountCents: 6000,
            payer: 'A',
            categoryId: 'demo-groceries',
          },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await inject({
          method: 'PUT',
          url: '/api/apports/budget',
          payload: { month: '2025-04', totalCents: 120_000 },
        })
      ).statusCode,
    ).toBe(200);
    expect((await inject('/api/apports/summary')).json()).toMatchObject({
      overridden: true,
      budgetCents: 120_000,
    });
    const summary = (await inject('/api/apports/summary')).json();
    const confirm = (expectedDueCents: number | null) =>
      inject({
        method: 'PUT',
        url: '/api/apports/transfers',
        payload: { month: '2025-04', person: 'A', expectedDueCents },
      });
    expect((await confirm(summary.due.aCents + 1)).statusCode).toBe(409);
    expect((await confirm(summary.due.aCents)).json()).toEqual({
      confirmed: true,
    });
    expect((await confirm(summary.due.aCents)).statusCode).toBe(200);
    expect((await inject('/api/apports/summary')).json()).toMatchObject({
      transfers: {
        a: { confirmedCents: summary.due.aCents, remainingCents: 0 },
        b: { confirmedCents: null },
      },
    });
    await inject({
      method: 'PUT',
      url: '/api/apports/budget',
      payload: { month: '2025-04', totalCents: 150_000 },
    });
    expect((await inject('/api/apports/summary')).json()).toMatchObject({
      transfers: {
        a: { confirmedCents: summary.due.aCents, remainingCents: 20_000 },
      },
    });
    expect((await confirm(null)).json()).toEqual({ confirmed: false });
    expect((await inject('/api/apports/summary')).json()).toMatchObject({
      transfers: { a: { confirmedCents: null, remainingCents: 100_000 } },
    });
    expect(
      (
        await inject({
          method: 'PUT',
          url: '/api/apports/transfers',
          payload: { month: '2025-05', person: 'A', expectedDueCents: 100_000 },
        })
      ).statusCode,
    ).toBe(400);
  } finally {
    await app.close();
  }
});

test('validates settings and sanitizes unavailable Actual responses', async () => {
  const fake = new FakeActualClient();
  fake.sync = async () => {
    throw new Error('Internal SDK detail with amount 123456');
  };
  const app = await makeTestApp({ makeActualClient: () => fake });
  try {
    const inject = await authenticatedInject(app);
    const invalid = await inject({
      method: 'PUT',
      url: '/api/apports/settings',
      payload: {
        nameA: '',
        nameB: 'Mathilde',
        salaryACents: 100,
        salaryBCents: 100,
        commonAccountId: 'demo-joint',
        incomeCategoryAId: 'demo-income-a',
        incomeCategoryBId: 'demo-income-b',
        excludedCategoryIds: [],
        cycleStartDay: 20,
      },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({
      error: {
        code: 'VALIDATION',
        message: 'Les paramètres des apports sont invalides.',
      },
    });

    const unavailable = await inject({
      method: 'PUT',
      url: '/api/apports/settings',
      payload: {
        nameA: 'Lucas',
        nameB: 'Mathilde',
        salaryACents: 100,
        salaryBCents: 100,
        commonAccountId: 'demo-joint',
        incomeCategoryAId: 'demo-income-a',
        incomeCategoryBId: 'demo-income-b',
        excludedCategoryIds: [],
        cycleStartDay: 20,
      },
    });
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.json()).toEqual({
      error: {
        code: 'ACTUAL_UNAVAILABLE',
        message: 'Les données du couple sont momentanément indisponibles.',
      },
    });
    expect(unavailable.body).not.toContain('123456');
    expect(unavailable.body).not.toContain('Internal SDK detail');
  } finally {
    await app.close();
  }
});
