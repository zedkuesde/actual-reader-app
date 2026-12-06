import { expect, test } from 'vitest';
import { buildApp } from './app.ts';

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
