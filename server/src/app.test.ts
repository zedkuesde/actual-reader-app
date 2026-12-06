import { expect, test, vi } from 'vitest';
import {
  authenticatedInject,
  makeTestApp,
} from '../../fixtures/test-session.ts';
import { buildApp } from './app.ts';
import { openAppDatabase } from './cards/card-routes.ts';

test('GET /healthz returns the public process health check', async () => {
  const app = await buildApp();
  try {
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok' });
  } finally {
    await app.close();
  }
});

test('GET /readyz requires a session and reports SQLite without contacting Actual', async () => {
  const database = openAppDatabase(':memory:');
  const makeActualClient = vi.fn(() => {
    throw new Error('Actual is not required for readiness');
  });
  const app = await makeTestApp({ database, makeActualClient });
  try {
    expect((await app.inject('/readyz')).statusCode).toBe(401);
    const inject = await authenticatedInject(app);
    const available = await inject('/readyz');
    expect(available.statusCode).toBe(200);
    expect(available.json()).toEqual({
      db: true,
      lastSyncAgeHours: null,
      consentDaysLeft: null,
    });

    vi.spyOn(database, 'prepare').mockImplementationOnce(() => {
      throw new Error('SQLite failed');
    });
    const unavailable = await inject('/readyz');
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.json()).toEqual({
      db: false,
      lastSyncAgeHours: null,
      consentDaysLeft: null,
    });
    expect(makeActualClient).not.toHaveBeenCalled();
  } finally {
    await app.close();
  }
});
