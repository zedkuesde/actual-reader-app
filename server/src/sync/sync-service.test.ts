import { afterEach, expect, test, vi } from 'vitest';
import { FakeActualClient } from '../actual/fake-actual-client.ts';
import { ActualService } from '../actual/actual-service.ts';
import { openAppDatabase } from '../cards/card-routes.ts';
import { SyncScheduler, setConsentDate, syncStatus } from './sync-service.ts';

afterEach(() => vi.restoreAllMocks());

test('daily sync records success, serializes duplicate triggers, and stop waits for it', async () => {
  const db = openAppDatabase(':memory:');
  const fake = new FakeActualClient();
  const started = Promise.withResolvers<void>();
  let release = Promise.withResolvers<void>();
  const runBankSync = vi.fn(async () => {
    started.resolve();
    await release.promise;
    return { added: 1 };
  });
  fake.runBankSync = runBankSync;
  const actual = new ActualService(() => fake);
  let time = new Date('2026-12-06T10:00:00.000Z');
  const scheduler = new SyncScheduler(db, actual, () => time);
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
  );
  try {
    await scheduler.runNow();
    expect(db.prepare('SELECT status, details FROM sync_log').get()).toEqual({
      status: 'failed',
      details: 'Synchronisation indisponible',
    });
    expect(
      syncStatus(db, new Date('2026-12-06T10:00:00.000Z')).lastSyncAgeHours,
    ).toBeNull();
  } finally {
    await scheduler.stop();
    await actual.close();
    db.close();
  }
});
