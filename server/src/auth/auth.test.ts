import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RouteOptions } from 'fastify';
import { expect, test, vi } from 'vitest';
import {
  makeTestApp,
  testLogin,
  testName,
  testPassword,
} from '../../../fixtures/test-session.ts';
import { buildApp } from '../app.ts';
import { openAppDatabase } from '../cards/card-routes.ts';
import { createUser } from './auth.ts';

test('scopes the secure session cookie to the configured proxy path', async () => {
  vi.stubEnv('SESSION_COOKIE_PATH', '/reader');
  const app = await makeTestApp();
  try {
    const session = await testLogin(app);
    expect(session.setCookie).toMatch(/^__Secure-actual-reader=/);
    expect(session.setCookie).toContain(
      'Path=/reader; HttpOnly; Secure; SameSite=Strict',
    );
    expect(
      (
        await app.inject({
          url: '/api/cards',
          headers: { cookie: session.cookie },
        })
      ).statusCode,
    ).toBe(200);
  } finally {
    await app.close();
    vi.unstubAllEnvs();
  }
});

test('all registered API routes except login reject requests without a session', async () => {
  const routes: RouteOptions[] = [];
  const app = await buildApp({ onRoute: (route) => routes.push(route) });
  try {
    const api = routes.filter(({ url }) => url.startsWith('/api/'));
    expect(api.map(({ url }) => url)).toEqual(
      expect.arrayContaining([
        '/api/auth/login',
        '/api/auth/logout',
        '/api/meta/accounts',
        '/api/query',
        '/api/cards/reorder',
      ]),
    );
    for (const { method, url } of api) {
      if (url === '/api/auth/login') continue;
      for (const verb of Array.isArray(method) ? method : [method]) {
        const reply = await app.inject({
          method: verb,
          url: url.replace(/:[^/]+/g, 'synthetic-id'),
        });
        expect(reply.statusCode, `${verb} ${url}`).toBe(401);
        if (verb !== 'HEAD')
          expect(reply.json().error.code).toBe('UNAUTHENTICATED');
      }
    }

    expect((await app.inject('/healthz')).statusCode).toBe(200);
    const defaultAccount = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { name: testName, password: testPassword },
    });
    expect(defaultAccount.statusCode).toBe(401);
  } finally {
    await app.close();
  }
});

test('Argon2id hashes users, rotates opaque sessions, and expires them after twelve hours', async () => {
  const database = openAppDatabase(':memory:');
  let time = Date.parse('2025-02-01T10:00:00Z');
  const app = await makeTestApp({ database, now: () => new Date(time) });
  try {
    await expect(
      createUser(database, 'autre-compte-fictif', 'trop court'),
    ).rejects.toThrow();
    const user = database.prepare('SELECT password_hash FROM users').get();
    expect(user).toEqual({
      password_hash: expect.stringMatching(/^argon2id\$v1\$/),
    });
    expect(JSON.stringify(user)).not.toContain(testPassword);

    const first = await testLogin(app);
    expect(first.setCookie).toMatch(
      /^__Host-actual-reader=[A-Za-z0-9_-]{43}; /,
    );
    for (const attribute of [
      'Path=/',
      'HttpOnly',
      'Secure',
      'SameSite=Strict',
      'Max-Age=43200',
    ]) {
      expect(first.setCookie).toContain(attribute);
    }
    expect(first.setCookie).not.toContain('Domain=');
    expect(
      JSON.stringify(database.prepare('SELECT token_hash FROM sessions').get()),
    ).not.toContain(first.cookie.split('=')[1]);

    const rotated = await testLogin(app, { cookie: first.cookie });
    expect(rotated.cookie).not.toBe(first.cookie);
    expect(rotated.csrfToken).not.toBe(first.csrfToken);
    expect(
      (
        await app.inject({
          url: '/api/cards',
          headers: { cookie: first.cookie },
        })
      ).statusCode,
    ).toBe(401);

    const valid = await app.inject({
      url: '/api/cards',
      headers: { cookie: rotated.cookie },
    });
    expect(valid.statusCode).toBe(200);
    expect(valid.headers['x-csrf-token']).toBe(rotated.csrfToken);
    expect(valid.headers['cache-control']).toBe('no-store');
    time += 12 * 60 * 60 * 1000;
    expect(
      (
        await app.inject({
          url: '/api/cards',
          headers: { cookie: rotated.cookie },
        })
      ).statusCode,
    ).toBe(401);
  } finally {
    await app.close();
  }
});

test('mutations require the matching CSRF token and logout revokes the session', async () => {
  const app = await makeTestApp();
  try {
    const session = await testLogin(app);
    for (const csrfToken of [undefined, 'x'.repeat(43)]) {
      const denied = await app.inject({
        method: 'POST',
        url: '/api/auth/logout',
        headers: {
          cookie: session.cookie,
          ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}),
        },
      });
      expect(denied.statusCode).toBe(403);
      expect(denied.json().error.code).toBe('FORBIDDEN_CSRF');
    }

    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: session.cookie, 'x-csrf-token': session.csrfToken },
    });
    expect(logout.statusCode).toBe(204);
    expect(logout.headers['set-cookie']).toContain('Max-Age=0');
    expect(
      (
        await app.inject({
          url: '/api/cards',
          headers: { cookie: session.cookie },
        })
      ).statusCode,
    ).toBe(401);
  } finally {
    await app.close();
  }
});

test('login accepts the same origin and rejects a different origin even with forwarded headers', async () => {
  const app = await makeTestApp({ loginProtocol: 'https:' });
  try {
    const payload = { name: testName, password: testPassword };
    const host = 'reader.example';
    const rejected = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: {
        host,
        origin: 'https://other.example',
        'x-forwarded-host': 'other.example',
        'x-forwarded-proto': 'https',
      },
      payload,
    });
    expect(rejected.statusCode).toBe(403);
    expect(rejected.json().error.code).toBe('FORBIDDEN_CSRF');
    expect(rejected.headers['set-cookie']).toBeUndefined();
    const allowed = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { host, origin: 'https://reader.example' },
      payload,
    });
    expect(allowed.statusCode).toBe(200);
  } finally {
    await app.close();
  }
});

test('the fifth failed login locks the normalized name and IP for fifteen minutes across restart', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'actual-reader-auth-'));
  let time = Date.parse('2025-02-01T10:00:00Z');
  const options = {
    databaseFile: join(directory, 'app.sqlite'),
    now: () => new Date(time),
  };
  let app = await makeTestApp(options);
  const tryLogin = (
    name: string,
    password: string,
    remoteAddress = '192.0.2.1',
  ) =>
    app.inject({
      method: 'POST',
      url: '/api/auth/login',
      remoteAddress,
      payload: { name, password },
    });
  try {
    for (let attempt = 1; attempt <= 5; attempt++) {
      const failed = await tryLogin(
        `  ${testName.toUpperCase()}  `,
        'mot fictif différent',
      );
      expect(failed.statusCode).toBe(attempt === 5 ? 429 : 401);
    }
    await app.close();
    app = await makeTestApp(options);
    expect((await tryLogin(testName, testPassword)).statusCode).toBe(429);
    expect(
      (await tryLogin(testName, testPassword, '192.0.2.2')).statusCode,
    ).toBe(200);
    time += 15 * 60 * 1000;
    expect((await tryLogin(testName, testPassword)).statusCode).toBe(200);
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('the general request limit expires and security headers apply to public and protected endpoints', async () => {
  let time = Date.parse('2025-02-01T10:00:00Z');
  const app = await buildApp({ now: () => new Date(time) });
  try {
    for (let count = 0; count < 120; count++) {
      expect((await app.inject('/api/cards')).statusCode).toBe(401);
    }
    const limited = await app.inject('/api/cards');
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.code).toBe('RATE_LIMITED');
    const health = await app.inject('/healthz');
    expect(health.statusCode).toBe(200);
    for (const { headers } of [health, limited]) {
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['referrer-policy']).toBe('no-referrer');
      expect(headers['x-frame-options']).toBe('DENY');
      for (const directive of [
        "script-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
      ]) {
        expect(headers['content-security-policy']).toContain(directive);
      }
    }
    time += 60_000;
    expect((await app.inject('/api/cards')).statusCode).toBe(401);
  } finally {
    await app.close();
  }
});
