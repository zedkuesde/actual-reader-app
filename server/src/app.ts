import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import type { RouteOptions } from 'fastify';
import type Database from 'better-sqlite3';
import {
  ActualService,
  makeDefaultActualClient,
} from './actual/actual-service.ts';
import type { ActualClientFactory } from './actual/actual-service.ts';
import { registerMetaRoutes } from './actual/meta-routes.ts';
import { installAuth, resolveSessionSecret } from './auth/auth.ts';
import {
  defaultDatabaseFile,
  openAppDatabase,
  registerCardRoutes,
} from './cards/card-routes.ts';
import { registerQueryRoutes } from './query/query-routes.ts';
import { makeDefaultLlmClient } from './llm/client.ts';
import type { LlmClientFactory } from './llm/client.ts';
import { registerPromptRoutes } from './llm/prompt-routes.ts';
import { registerAskRoutes } from './llm/ask-routes.ts';
import { registerCoupleRoutes } from './couple/couple-routes.ts';
import { registerApportsRoutes } from './apports/apports-routes.ts';
import { SyncScheduler, syncStatus } from './sync/sync-service.ts';

const bankSyncEnabledSchema = z.enum(['true', 'false']).default('false');

export interface AppOptions {
  serveWeb?: boolean;
  makeActualClient?: ActualClientFactory;
  makeLlmClient?: LlmClientFactory;
  now?: () => Date;
  databaseFile?: string;
  webRoot?: string;
  demo?: boolean;
  database?: Database.Database;
  sessionSecret?: string;
  loginProtocol?: 'http:' | 'https:';
  onRoute?: (route: RouteOptions) => void;
}

export async function buildApp({
  serveWeb = false,
  makeActualClient = makeDefaultActualClient,
  makeLlmClient,
  now = () => new Date(),
  databaseFile = ':memory:',
  webRoot = fileURLToPath(new URL('../../../web/dist', import.meta.url)),
  demo = (process.env.DEMO ?? 'true') === 'true',
  database,
  sessionSecret,
  loginProtocol = process.env.NODE_ENV === 'production' ? 'https:' : 'http:',
  onRoute,
}: AppOptions = {}) {
  const app = Fastify({
    trustProxy:
      process.env.NODE_ENV === 'production'
        ? (_address, hop) => hop === 0
        : false,
  });
  if (onRoute) app.addHook('onRoute', onRoute);
  app.addHook('onResponse', async (request, reply) => {
    const route = request.routeOptions.url;
    if (
      route === '/api/query' ||
      route === '/api/transactions' ||
      route === '/api/ask' ||
      route === '/api/prompt/compile'
    ) {
      console.info(
        JSON.stringify({
          event: 'query_request',
          route,
          durationMs: Math.round(reply.elapsedTime),
        }),
      );
    }
  });
  const secret = resolveSessionSecret(sessionSecret);
  const db = database ?? openAppDatabase(databaseFile);
  installAuth(app, db, secret, {
    now,
    loginProtocol,
    webRoot: serveWeb ? webRoot : undefined,
  });
  const actual = new ActualService(makeActualClient);
  const bankSyncEnabled =
    bankSyncEnabledSchema.parse(process.env.BANK_SYNC_ENABLED) === 'true';
  const scheduler = new SyncScheduler(db, actual, now, bankSyncEnabled);
  scheduler.start();
  app.post('/api/sync/on-open', async () => ({
    status: await scheduler.refreshOnOpen(),
  }));
  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/readyz', async (_request, reply) => {
    let dbReady: boolean;
    try {
      db.prepare('SELECT version FROM schema_migrations LIMIT 1').get();
      dbReady = true;
    } catch {
      dbReady = false;
    }
    let status = {
      lastSyncAgeHours: null as number | null,
      consentDaysLeft: null as number | null,
    };
    if (dbReady) {
      try {
        status = syncStatus(db, now());
      } catch {
        dbReady = false;
      }
    }
    return reply.code(dbReady ? 200 : 503).send({ db: dbReady, ...status });
  });
  registerMetaRoutes(app, actual);
  registerQueryRoutes(app, actual, now);
  registerCardRoutes(app, db, now, demo);
  registerCoupleRoutes(app, db, actual, now);
  registerApportsRoutes(app, db, actual, now);
  const createLlm = makeLlmClient ?? (() => makeDefaultLlmClient(demo));
  registerPromptRoutes(app, actual, createLlm);
  registerAskRoutes(app, actual, createLlm, now, db);
  app.addHook('onClose', async () => {
    try {
      await scheduler.stop();
      await actual.close();
    } finally {
      db.close();
    }
  });

  if (serveWeb) {
    await app.register(fastifyStatic, {
      root: webRoot,
    });
  }

  return app;
}

if (import.meta.main) {
  const app = await buildApp({
    serveWeb: process.argv.includes('--serve-web'),
    databaseFile: defaultDatabaseFile(),
  });
  await app.listen({ host: '0.0.0.0', port: 3000 });
}
