import { afterEach, expect, test, vi } from 'vitest';
import { FakeActualClient } from '../actual/fake-actual-client.ts';
import { ActualService } from '../actual/actual-service.ts';
import { openAppDatabase } from '../cards/card-routes.ts';
import { SyncScheduler, setConsentDate, syncStatus } from './sync-service.ts';
import {
  authenticatedInject,
  makeTestApp,
} from '../../../fixtures/test-session.ts';

afterEach(() => vi.restoreAllMocks());

test('opening the app synchronizes the fake bank once and reports freshness', async () => {
  vi.stubEnv('BANK_SYNC_ENABLED', 'true');
  const fake = new FakeActualClient();
  const bank = vi.fn(async () => ({ added: 2 }));
  fake.runBankSync = bank;
  const app = await makeTestApp({ makeActualClient: () => fake });
  try {
    const inject = await authenticatedInject(app);
    const open = () => inject({ method: 'POST', url: '/api/sync/on-open' });
    expect((await open()).json()).toEqual({ status: 'synced' });
    expect((await open()).json()).toEqual({ status: 'fresh' });
    expect(bank).toHaveBeenCalledTimes(1);
  } finally {
    await app.close();
    vi.unstubAllEnvs();
  }
});

test('daily sync records success, serializes duplicate triggers, and stop waits for it', async () => {
  const db = openAppDatabase(':memory:');
  const fake = new FakeActualClient();
  const calls: string[] = [];
  const sync = vi.spyOn(fake, 'sync').mockImplementation(async () => {
    calls.push('sync');
  });
  const started = Promise.withResolvers<void>();
  let release = Promise.withResolvers<void>();
  const runBankSync = vi.fn(async () => {
    calls.push('bank');
    started.resolve();
    await release.promise;
    return { added: 1 };
  });
  fake.runBankSync = runBankSync;
  const actual = new ActualService(() => fake);
  let time = new Date('2026-12-06T10:00:00.000Z');
  const scheduler = new SyncScheduler(db, actual, () => time, true);
  try {
    const first = scheduler.runNow();
    const duplicate = scheduler.runNow();
    await started.promise;
    expect(runBankSync).toHaveBeenCalledTimes(1);
    release.resolve();
    await Promise.all([first, duplicate]);
    time = new Date('2026-12-06T11:00:00.000Z');
    expect(syncStatus(db, time)).toEqual({
      lastSyncAgeHours: 1,
      consentDaysLeft: null,
    });
    expect(db.prepare('SELECT status FROM sync_log').get()).toEqual({
      status: 'success',
    });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['bank', 'sync']);
    expect(db.prepare('SELECT added_count FROM sync_log').get()).toEqual({
      added_count: 1,
    });
    const { duration_ms } = db
      .prepare('SELECT duration_ms FROM sync_log')
      .get() as { duration_ms: number };
    expect(Number.isInteger(duration_ms)).toBe(true);
    expect(duration_ms).toBeGreaterThanOrEqual(0);

    release = Promise.withResolvers<void>();
    const pending = scheduler.runNow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const stopping = scheduler.stop();
    let stopped = false;
    void stopping.then(() => (stopped = true));
    await Promise.resolve();
    expect(stopped).toBe(false);
    release.resolve();
    await Promise.all([pending, stopping]);
  } finally {
    await scheduler.stop();
    await actual.close();
    db.close();
  }
});

test('daily sync refreshes Actual while bank sync is disabled', async () => {
  const db = openAppDatabase(':memory:');
  const fake = new FakeActualClient();
  const runBankSync = vi.spyOn(fake, 'runBankSync');
  const sync = vi.spyOn(fake, 'sync');
  const actual = new ActualService(() => fake);
  const scheduler = new SyncScheduler(
    db,
    actual,
    () => new Date('2026-12-06T10:00:00.000Z'),
  );
  try {
    await scheduler.runNow();
    expect(runBankSync).not.toHaveBeenCalled();
    expect(sync).toHaveBeenCalledTimes(1);
    expect(
      db.prepare('SELECT status, added_count FROM sync_log').get(),
    ).toEqual({
      status: 'success',
      added_count: 0,
    });
    expect(syncStatus(db, new Date('2026-12-06T11:00:00.000Z'))).toEqual({
      lastSyncAgeHours: 1,
      consentDaysLeft: null,
    });
  } finally {
    await scheduler.stop();
    await actual.close();
    db.close();
  }
});

test('consent date is validated and its expiry warning window is reported', () => {
  const db = openAppDatabase(':memory:');
  try {
    expect(() => setConsentDate(db, '2026-02-30')).toThrow();
    setConsentDate(db, '2026-12-06');
    expect(syncStatus(db, new Date('2027-02-20T12:00:00.000Z'))).toEqual({
      lastSyncAgeHours: null,
      consentDaysLeft: 14,
    });
    expect(
      syncStatus(db, new Date('2027-03-07T00:00:00.000Z')).consentDaysLeft,
    ).toBe(-1);
  } finally {
    db.close();
  }
});

test('a sync failure is journaled without exposing internal error text', async () => {
  const db = openAppDatabase(':memory:');
  const fake = new FakeActualClient();
  fake.runBankSync = async () => {
    throw new Error('financial detail');
  };
  const actual = new ActualService(() => fake);
  const scheduler = new SyncScheduler(
    db,
    actual,
    () => new Date('2026-12-06T10:00:00.000Z'),
    true,
  );
  try {
    await scheduler.runNow();
    expect(
      db.prepare('SELECT status, details, added_count FROM sync_log').get(),
    ).toEqual({
      status: 'failed',
      details: 'Synchronisation indisponible',
      added_count: 0,
    });
    expect(
      syncStatus(db, new Date('2026-12-06T10:00:00.000Z')).lastSyncAgeHours,
    ).toBeNull();
    await expect(actual.listAccounts()).resolves.toHaveLength(2);
  } finally {
    await scheduler.stop();
    await actual.close();
    db.close();
  }
});

test('a post-bank sync failure keeps the added count and releases Actual queue', async () => {
  const db = openAppDatabase(':memory:');
  const fake = new FakeActualClient();
  const calls: string[] = [];
  fake.runBankSync = async () => {
    calls.push('bank');
    return { added: 2 };
  };
  let syncCalls = 0;
  vi.spyOn(fake, 'sync').mockImplementation(async () => {
    calls.push('sync');
    syncCalls += 1;
    if (syncCalls === 1) throw new Error('financial detail');
  });
  const actual = new ActualService(() => fake);
  const scheduler = new SyncScheduler(
    db,
    actual,
    () => new Date('2026-12-06T10:00:00.000Z'),
    true,
  );
  try {
    await scheduler.runNow();
    expect(calls).toEqual(['bank', 'sync']);
    expect(
      db.prepare('SELECT status, added_count FROM sync_log').get(),
    ).toEqual({
      status: 'failed',
      added_count: 2,
    });
    await expect(actual.listAccounts()).resolves.toHaveLength(2);
    expect(calls).toEqual(['bank', 'sync', 'sync']);
  } finally {
    await scheduler.stop();
    await actual.close();
    db.close();
  }
});

test('opening refreshes stale bank data only when enabled and tracks bank freshness separately', async () => {
  const db = openAppDatabase(':memory:');
  const fake = new FakeActualClient();
  const actual = new ActualService(() => fake);
  const time = new Date('2026-12-06T12:00:00Z');
  const bank = vi.fn(async () => ({ added: 0 }));
  fake.runBankSync = bank;
  const disabled = new SyncScheduler(db, actual, () => time, false);
  const enabled = new SyncScheduler(db, actual, () => time, true);
  try {
    expect(await disabled.refreshOnOpen()).toBe('bank_disabled');
    expect(bank).not.toHaveBeenCalled();
    expect(await enabled.refreshOnOpen()).toBe('synced');
    expect(await enabled.refreshOnOpen()).toBe('fresh');
    expect(bank).toHaveBeenCalledTimes(1);
    time.setTime(time.getTime() + 37 * 3_600_000);
    bank.mockRejectedValueOnce(new Error('private detail'));
    expect(await enabled.refreshOnOpen()).toBe('failed');
  } finally {
    await disabled.stop();
    await enabled.stop();
    await actual.close();
    db.close();
  }
});
