import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  accountSchema,
  categorySchema,
  payeeSchema,
  tagCountSchema,
} from '../../../shared/src/actual.ts';
import type { ActualService } from './actual-service.ts';

export function registerMetaRoutes(
  app: FastifyInstance,
  actual: ActualService,
) {
  function meta<T>(schema: z.ZodType<T>, fetchRows: () => Promise<T[]>) {
    const rowsSchema = z.array(schema);
    return async (_request: unknown, reply: FastifyReply) => {
      try {
        return rowsSchema.parse(await fetchRows());
      } catch {
        return reply.code(503).send({
          error: {
            code: 'ACTUAL_UNAVAILABLE',
            message: 'Actual est indisponible. Réessayez plus tard.',
          },
        });
      }
    };
  }

  app.get('/api/meta/accounts', meta(accountSchema, actual.listAccounts));
  app.get('/api/meta/categories', meta(categorySchema, actual.listCategories));
  app.get('/api/meta/payees', meta(payeeSchema, actual.listPayees));
  app.get('/api/meta/tags', meta(tagCountSchema, actual.listTags));
}
