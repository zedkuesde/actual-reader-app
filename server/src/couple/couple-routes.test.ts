import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { createActualFixture } from '../../../fixtures/actual-fixture.ts';
import {
  authenticatedInject,
  makeTestApp,
  testLogin,
} from '../../../fixtures/test-session.ts';
import { FakeActualClient } from '../actual/fake-actual-client.ts';
import { openAppDatabase } from '../cards/card-routes.ts';

const settings = {
  salaryACents: 250_000,
  salaryBCents: 150_000,
  chargesCents: 200_000,
  rule: 'prorata',
};
const advances = '/api/couple/shared-expenses';
const settingsUrl = '/api/couple/settings';
const contribution = '/api/couple/contribution';
const confirmation = `${contribution}/confirm`;
const fakeNow = () => new Date('2025-03-10T12:00:00Z');
const advance = {
  transactionId: 'demo-advance',
  date: '2025-01-30',
  kind: 'shared',
  shareRatio: 5000,
  payer: 'A',
};
const claim = {
  transactionId: 'demo-claim',
  date: '2025-01-31',
  kind: 'third_party',
  claimCents: 2000,
};

function makeActualClient() {
  const fixture = createActualFixture();
  const base = {
    accountId: 'demo-joint',
    categoryId: null,
    payeeId: null,
    notes: '',
  };
  fixture.transactions.push(
    {
      ...base,
      id: advance.transactionId,
      date: advance.date,
      amountCents: -6000,
    },
    { ...base, id: claim.transactionId, date: claim.date, amountCents: -4000 },
    { ...base, id: 'demo-first-day', date: '2025-02-01', amountCents: -200 },
  );
  return new FakeActualClient(fixture);
}

test('confirms a month once, settles its reports in the same commit, and restores the snapshot after reopening', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'actual-reader-couple-'));
  const databaseFile = join(directory, 'app.sqlite');
  let app = await makeTestApp({ databaseFile, makeActualClient, now: fakeNow });
  try {
    let inject = await authenticatedInject(app);
    expect((await inject(settingsUrl)).json()).toBeNull();
    expect((await inject(`${contribution}?month=2025-02`)).json()).toEqual({
      contribution: null,
      history: [],
      canConfirm: false,
    });
    expect(
      (await inject({ method: 'PUT', url: settingsUrl, payload: settings }))
        .statusCode,
    ).toBe(200);
    expect(
      (await inject({ method: 'POST', url: advances, payload: advance }))
        .statusCode,
    ).toBe(201);
    expect(
      (await inject({ method: 'POST', url: advances, payload: claim }))
        .statusCode,
    ).toBe(201);
    expect(
      (
        await inject({
          method: 'POST',
          url: advances,
          payload: {
            ...advance,
            transactionId: 'demo-first-day',
            date: '2025-02-01',
          },
        })
      ).statusCode,
    ).toBe(201);

    const february = await inject(`${contribution}?month=2025-02`);
    expect(february.json()).toMatchObject({
      canConfirm: true,
      history: [],
      contribution: {
        baseACents: 125_000,
        baseBCents: 75_000,
        transferToACents: 3000,
        contributionACents: 122_000,
        contributionBCents: 78_000,
        expenseIds: [advance.transactionId],
        confirmedAt: null,
      },
    });
    const results = await Promise.all(
      [1, 2].map(() =>
        inject({
          method: 'POST',
          url: confirmation,
          payload: { month: '2025-02' },
        }),
      ),
    );
    expect(results.map(({ statusCode }) => statusCode).sort()).toEqual([
      200, 201,
    ]);
    const frozen = results[0].json().contribution;
    expect(results[1].json()).toEqual(results[0].json());
    expect(frozen.confirmedAt).toBe(fakeNow().toISOString());
    expect(
      (await inject(`${contribution}?month=2025-03`)).json(),
    ).toMatchObject({
      history: [frozen],
      contribution: { transferToACents: 100, expenseIds: ['demo-first-day'] },
    });
    expect(
      (
        await inject({
          method: 'POST',
          url: confirmation,
          payload: { month: '2025-01' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await inject({
          method: 'POST',
          url: confirmation,
          payload: { month: '2025-04' },
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await inject({
          method: 'PUT',
          url: settingsUrl,
          payload: { ...settings, rule: 'equal_leftover' },
        })
      ).statusCode,
    ).toBe(200);
    await app.close();

    app = await makeTestApp({ databaseFile, makeActualClient, now: fakeNow });
    inject = await authenticatedInject(app);
    expect((await inject(`${contribution}?month=2025-02`)).json()).toEqual({
      contribution: frozen,
      history: [frozen],
      canConfirm: false,
    });
    expect((await inject(settingsUrl)).json()).toEqual({
      ...settings,
      rule: 'equal_leftover',
    });
    expect((await inject(advances)).json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          transactionId: advance.transactionId,
          settledAt: fakeNow().toISOString(),
        }),
        expect.objectContaining({
          transactionId: claim.transactionId,
          settledAt: null,
        }),
      ]),
    );
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('validates source debits and records third-party receipts separately', async () => {
  const app = await makeTestApp({ makeActualClient, now: fakeNow });
  try {
    const inject = await authenticatedInject(app);
    const add = (payload: object) =>
      inject({ method: 'POST', url: advances, payload });
    expect((await add({ ...advance, amountCents: 123 })).statusCode).toBe(400);
    expect((await add({ ...advance, payer: 'C' })).statusCode).toBe(400);
    expect((await add({ ...advance, shareRatio: 10_001 })).statusCode).toBe(
      400,
    );
    expect((await add({ ...advance, date: '2025-01-31' })).statusCode).toBe(
      404,
    );
    expect(
      (
        await add({
          ...advance,
          transactionId: 'demo-split',
          date: '2024-12-31',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await add({
          ...advance,
          transactionId: 'demo-reimbursement',
          date: '2025-02-01',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await add({
          ...advance,
          transactionId: 'demo-split-1',
          date: '2024-12-31',
        })
      ).json(),
    ).toMatchObject({ amountCents: 1000 });
    expect((await add({ ...claim, claimCents: 4001 })).statusCode).toBe(400);
    expect((await add(claim)).statusCode).toBe(201);
    expect((await add(claim)).statusCode).toBe(400);
    const receive = (transactionId: string) =>
      inject({
        method: 'POST',
        url: `${advances}/${transactionId}/received`,
      });
    expect((await receive('demo-split-1')).statusCode).toBe(404);
    const received = await receive(claim.transactionId);
    expect(received.statusCode).toBe(200);
    expect(received.json()).toMatchObject({
      ...claim,
      amountCents: 4000,
      settledAt: fakeNow().toISOString(),
    });
    expect((await receive(claim.transactionId)).json()).toEqual(
      received.json(),
    );
    expect((await inject(`${contribution}?month=2025-13`)).statusCode).toBe(
      400,
    );
    expect(
      (
        await inject({
          method: 'PUT',
          url: settingsUrl,
          payload: { ...settings, salaryACents: 0, salaryBCents: 0 },
        })
      ).statusCode,
    ).toBe(400);
  } finally {
    await app.close();
  }
});

test('rolls back the confirmation when settling a report fails', async () => {
  const database = openAppDatabase(':memory:');
  const app = await makeTestApp({ database, makeActualClient, now: fakeNow });
  try {
    const inject = await authenticatedInject(app);
    await inject({ method: 'PUT', url: settingsUrl, payload: settings });
    await inject({ method: 'POST', url: advances, payload: advance });
    database.exec(`
      CREATE TRIGGER synthetic_settlement_error BEFORE UPDATE ON shared_expenses
      BEGIN SELECT RAISE(ABORT, 'fixture failure'); END
    `);
    const confirm = () =>
      inject({
        method: 'POST',
        url: confirmation,
        payload: { month: '2025-02' },
      });
    const failure = await confirm();
    expect(failure.statusCode).toBe(503);
    expect(failure.body).not.toContain('fixture failure');
    expect(
      (await inject(`${contribution}?month=2025-02`)).json(),
    ).toMatchObject({
      contribution: { confirmedAt: null, transferToACents: 3000 },
      history: [],
    });
    database.exec('DROP TRIGGER synthetic_settlement_error');
    expect((await confirm()).statusCode).toBe(201);
  } finally {
    await app.close();
  }
});

test('requires authentication and CSRF and sanitizes an unavailable Actual read', async () => {
  const actual = makeActualClient();
  vi.spyOn(actual, 'listTransactions').mockRejectedValueOnce(
    new Error('private fixture detail'),
  );
  const app = await makeTestApp({
    makeActualClient: () => actual,
    now: fakeNow,
  });
  try {
    expect((await app.inject(settingsUrl)).statusCode).toBe(401);
    const session = await testLogin(app);
    for (const [method, url, payload] of [
      ['PUT', settingsUrl, settings],
      ['POST', advances, advance],
      ['POST', confirmation, { month: '2025-02' }],
      ['POST', `${advances}/${claim.transactionId}/received`, {}],
    ] as const) {
      expect(
        (
          await app.inject({
            method,
            url,
            payload,
            headers: { cookie: session.cookie },
          })
        ).statusCode,
      ).toBe(403);
    }
    const inject = await authenticatedInject(app);
    const unavailable = await inject({
      method: 'POST',
      url: advances,
      payload: advance,
    });
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.body).not.toContain('private fixture detail');
  } finally {
    await app.close();
  }
});
