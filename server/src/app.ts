import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';

export async function buildApp({ serveWeb = false } = {}) {
  const app = Fastify();
  app.get('/healthz', async () => ({ status: 'ok' }));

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
