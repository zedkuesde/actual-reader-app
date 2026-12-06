import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import {
  ActualService,
  makeDefaultActualClient,
} from './actual/actual-service.ts';
import type { ActualClientFactory } from './actual/actual-service.ts';
import { registerMetaRoutes } from './actual/meta-routes.ts';
import {
  defaultDatabaseFile,
  openAppDatabase,
  registerCardRoutes,
} from './cards/card-routes.ts';
import { registerQueryRoutes } from './query/query-routes.ts';

interface AppOptions {
  serveWeb?: boolean;
  makeActualClient?: ActualClientFactory;
  now?: () => Date;
  databaseFile?: string;
  webRoot?: string;
  demo?: boolean;
}

export async function buildApp({
  serveWeb = false,
  makeActualClient = makeDefaultActualClient,
  now = () => new Date(),
  databaseFile = ':memory:',
  webRoot = fileURLToPath(new URL('../../../web/dist', import.meta.url)),
  demo = (process.env.DEMO ?? 'true') === 'true',
}: AppOptions = {}) {
  const app = Fastify();
  const db = openAppDatabase(databaseFile);
  const actual = new ActualService(makeActualClient);
  app.get('/healthz', async () => ({ status: 'ok' }));
  registerMetaRoutes(app, actual);
  registerQueryRoutes(app, actual, now);
  registerCardRoutes(app, db, now, demo);
  app.addHook('onClose', async () => {
    try {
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
