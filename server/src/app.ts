import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import {
  ActualService,
  makeDefaultActualClient,
} from './actual/actual-service.ts';
import type { ActualClientFactory } from './actual/actual-service.ts';
import { registerMetaRoutes } from './actual/meta-routes.ts';
import { registerQueryRoutes } from './query/query-routes.ts';

interface AppOptions {
  serveWeb?: boolean;
  makeActualClient?: ActualClientFactory;
  now?: () => Date;
}

export async function buildApp({
  serveWeb = false,
  makeActualClient = makeDefaultActualClient,
  now = () => new Date(),
}: AppOptions = {}) {
  const app = Fastify();
  const actual = new ActualService(makeActualClient);
  app.get('/healthz', async () => ({ status: 'ok' }));
  registerMetaRoutes(app, actual);
  registerQueryRoutes(app, actual, now);
  app.addHook('onClose', async () => actual.close());

  if (serveWeb) {
    await app.register(fastifyStatic, {
      root: fileURLToPath(new URL('../../../web/dist', import.meta.url)),
    });
  }

  return app;
}

if (import.meta.main) {
  const app = await buildApp({
    serveWeb: process.argv.includes('--serve-web'),
  });
  await app.listen({ host: '0.0.0.0', port: 3000 });
}
