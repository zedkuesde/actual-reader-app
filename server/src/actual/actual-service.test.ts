import { afterEach, expect, test, vi } from 'vitest';
import {
  authenticatedInject,
  makeTestApp,
} from '../../../fixtures/test-session.ts';
import { ActualService } from './actual-service.ts';
import { FakeActualClient } from './fake-actual-client.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

test('sync and read are serialized, and the cache expires on the injected clock', async () => {
  const fake = new FakeActualClient();
  const events: string[] = [];
  const syncing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const listAccounts = fake.listAccounts.bind(fake);
  const listCategories = fake.listCategories.bind(fake);
  let now = 0;
  const actual = new ActualService(
    () => fake,
    () => now,
  );

  vi.spyOn(fake, 'sync')
    .mockImplementationOnce(async () => {
      events.push('sync');
      syncing.resolve();
      await release.promise;
    })
    .mockImplementation(async () => {
      events.push('sync');
    });
  vi.spyOn(fake, 'listAccounts').mockImplementation(async () => {
    events.push('accounts');
    return listAccounts();
  });
  vi.spyOn(fake, 'listCategories').mockImplementation(async () => {
    events.push('categories');
    return listCategories();
  });

  const first = actual.listAccounts();
  const second = actual.listCategories();
  const cached = actual.listAccounts();
  await syncing.promise;
  expect(events).toEqual(['sync']);
  release.resolve();

  const [accounts, , cachedAccounts] = await Promise.all([
    first,
    second,
    cached,
  ]);
  expect(cachedAccounts).toEqual(accounts);
  expect(events).toEqual(['sync', 'accounts', 'sync', 'categories']);

  now = 60_000;
  await actual.listAccounts();
  expect(events.slice(4)).toEqual(['sync', 'accounts']);
});

test('metadata in demo uses fixtures and counts each normalized tag once per transaction', async () => {
  vi.stubEnv('DEMO', undefined);
  vi.stubEnv('ACTUAL_SERVER_URL', 'invalid-server-url');
  const app = await makeTestApp();
  try {
    const inject = await authenticatedInject(app);
    const accounts = await inject('/api/meta/accounts');
    const categories = await inject('/api/meta/categories');
    const payees = await inject('/api/meta/payees');
    const tags = await inject('/api/meta/tags');

    expect([
      accounts.statusCode,
      categories.statusCode,
      payees.statusCode,
      tags.statusCode,
    ]).toEqual([200, 200, 200, 200]);
    expect(accounts.json()).toEqual([
      {
        id: 'demo-joint',
        name: 'Compte fictif',
        offBudget: false,
        closed: false,
      },
      {
        id: 'demo-savings',
        name: 'Épargne fictive',
        offBudget: true,
        closed: false,
      },
    ]);
    expect(categories.json()).toEqual([
      { id: 'demo-groceries', name: 'Courses', groupName: 'Quotidien' },
      { id: 'demo-rent', name: 'Loyer', groupName: 'Logement' },
      { id: 'demo-leisure', name: 'Loisirs', groupName: 'Quotidien' },
      { id: 'demo-income-a', name: 'Income Lucas', groupName: 'Income' },
      { id: 'demo-income-b', name: 'Income Mathilde', groupName: 'Income' },
    ]);
    expect(payees.json()).toEqual([
      { id: 'demo-shop', name: 'Commerce fictif' },
    ]);
    expect(tags.json()).toEqual([
      { tag: 'commun', count: 2 },
      { tag: 'courses', count: 1 },
    ]);
  } finally {
    await app.close();
  }
});

test('a sync failure is sanitized, and health and later reads stay available', async () => {
  const fake = new FakeActualClient();
  vi.spyOn(fake, 'sync').mockRejectedValueOnce(
    new Error('Internal SDK detail'),
  );
  const close = vi.spyOn(fake, 'close');
  const makeActualClient = vi.fn(() => fake);
  const app = await makeTestApp({ makeActualClient });
  try {
    expect((await app.inject('/healthz')).statusCode).toBe(200);
    expect(makeActualClient).not.toHaveBeenCalled();

    const inject = await authenticatedInject(app);
    const failed = await inject('/api/meta/accounts');
    expect(failed.statusCode).toBe(503);
    expect(failed.json()).toEqual({
      error: {
        code: 'ACTUAL_UNAVAILABLE',
        message: 'Actual est indisponible. Réessayez plus tard.',
      },
    });
    expect((await inject('/api/meta/accounts')).statusCode).toBe(200);
  } finally {
    await app.close();
  }
  expect(close).toHaveBeenCalledOnce();
});
