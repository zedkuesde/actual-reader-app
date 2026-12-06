import type { FastifyInstance, InjectOptions } from 'fastify';
import { z } from 'zod';
import { buildApp } from '../server/src/app.ts';
import type { AppOptions } from '../server/src/app.ts';
import { openAppDatabase } from '../server/src/cards/card-routes.ts';
import { createUser } from '../server/src/auth/auth.ts';

export const testName = 'compte-fictif';
export const testPassword = 'Phrase de passe fictive';
const testSecret = '2a'.repeat(32);
const loginResponse = z.object({ csrfToken: z.string().min(1) });

export async function makeTestApp(options: AppOptions = {}) {
  const database =
    options.database ?? openAppDatabase(options.databaseFile ?? ':memory:');
  try {
    if (!database.prepare('SELECT 1 FROM users WHERE name = ?').get(testName)) {
      await createUser(database, testName, testPassword);
    }
    return await buildApp({
      loginProtocol: 'http:',
      ...options,
      database,
      sessionSecret: testSecret,
    });
  } catch (error) {
    database.close();
    throw error;
  }
}

export async function testLogin(
  app: FastifyInstance,
  headers: Record<string, string> = {},
) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers,
    payload: { name: testName, password: testPassword },
  });
  const setCookie = response.headers['set-cookie'];
  if (response.statusCode !== 200 || typeof setCookie !== 'string') {
    throw new Error(`Fixture sign-in failed: HTTP ${response.statusCode}`);
  }
  const { csrfToken } = loginResponse.parse(response.json());
  return { setCookie, cookie: setCookie.split(';')[0], csrfToken };
}

export async function authenticatedInject(app: FastifyInstance) {
  const session = await testLogin(app);
  return (input: InjectOptions | string) => {
    const request = typeof input === 'string' ? { url: input } : input;
    return app.inject({
      ...request,
      headers: {
        cookie: session.cookie,
        'x-csrf-token': session.csrfToken,
        ...request.headers,
      },
    });
  };
}
