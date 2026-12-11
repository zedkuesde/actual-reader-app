import type Database from 'better-sqlite3';
import type {
  FastifyInstance,
  FastifyReply,
  RouteShorthandOptions,
} from 'fastify';
import { z } from 'zod';
import {
  apportsSettingsSchema,
  apportsSummarySchema,
  calculateApports,
} from '../../../shared/src/apports.ts';
import { ActualService } from '../actual/actual-service.ts';

const querySchema = z.strictObject({
  deduct: z.enum(['true', 'false']).default('false'),
});
const settingsRowSchema = z.strictObject({ value: z.string() });
function sendError(
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
) {
  return reply.code(status).send({ error: { code, message } });
}
const publicErrors = {
  VALIDATION: {
    status: 400,
    message: 'Les paramètres des apports sont invalides.',
  },
  NOT_FOUND: {
    status: 404,
    message: 'Le compte ou une catégorie des apports est introuvable.',
  },
  ACTUAL_UNAVAILABLE: {
    status: 503,
    message: 'Les données du couple sont momentanément indisponibles.',
  },
} as const;

export function registerApportsRoutes(
  app: FastifyInstance,
  db: Database.Database,
  actual: ActualService,
  now: () => Date,
) {
  const select = db.prepare("SELECT value FROM settings WHERE key = 'apports'");
  const upsert = db.prepare(
    "INSERT INTO settings (key, value) VALUES ('apports', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  );
  function getSettings() {
    const row = select.get();
    return row === undefined
      ? null
      : apportsSettingsSchema.parse(
          JSON.parse(settingsRowSchema.parse(row).value),
        );
  }
  const onError: RouteShorthandOptions = {
    errorHandler(error, _request, reply) {
      const code =
        error.statusCode && error.statusCode >= 400 && error.statusCode < 500
          ? 'VALIDATION'
          : 'ACTUAL_UNAVAILABLE';
      return sendError(
        reply,
        publicErrors[code].status,
        code,
        publicErrors[code].message,
      );
    },
  };
  app.get('/api/apports/settings', onError, () => getSettings());
  app.put('/api/apports/settings', onError, async (request, reply) => {
    const parsed = apportsSettingsSchema.safeParse(request.body);
    if (!parsed.success)
      return sendError(
        reply,
        400,
        'VALIDATION',
        publicErrors.VALIDATION.message,
      );
    try {
      const [accounts, categories] = await Promise.all([
        actual.listAccounts(),
        actual.listCategories(),
      ]);
      const ids = new Set(categories.map(({ id }) => id));
      if (
        !accounts.some(({ id }) => id === parsed.data.commonAccountId) ||
        !ids.has(parsed.data.incomeCategoryAId ?? '') ||
        !ids.has(parsed.data.incomeCategoryBId ?? '') ||
        parsed.data.incomeCategoryAId === parsed.data.incomeCategoryBId ||
        parsed.data.excludedCategoryIds.some((id) => !ids.has(id))
      )
        return sendError(
          reply,
          404,
          'NOT_FOUND',
          publicErrors.NOT_FOUND.message,
        );
      upsert.run(JSON.stringify(parsed.data));
      return getSettings();
    } catch {
      return sendError(
        reply,
        503,
        'ACTUAL_UNAVAILABLE',
        publicErrors.ACTUAL_UNAVAILABLE.message,
      );
    }
  });
  app.get('/api/apports/summary', onError, async (request, reply) => {
    const query = querySchema.safeParse(request.query);
    if (!query.success)
      return sendError(
        reply,
        400,
        'VALIDATION',
        publicErrors.VALIDATION.message,
      );
    const settings = getSettings();
    if (!settings)
      return sendError(reply, 404, 'NOT_FOUND', publicErrors.NOT_FOUND.message);
    try {
      const today = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Europe/Paris',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now());
      const month = today.slice(0, 7);
      const date = new Date(`${today}T12:00:00+01:00`);
      const range = {
        start: `${Number(month.slice(0, 4)) - 1}-${month.slice(5, 7)}-01`,
        end: today,
      };
      const [transactions, categories, balanceCents] = await Promise.all([
        actual.listTransactions(range),
        actual.listCategories(),
        actual.getAccountBalance(settings.commonAccountId!, today),
      ]);
      const flat = transactions.flatMap((transaction) =>
        transaction.subtransactions?.length
          ? transaction.subtransactions
          : [transaction],
      );
      const summary = calculateApports({
        settings,
        transactions: flat,
        categories,
        balanceCents,
        today: date,
        deduct: query.data.deduct === 'true',
      });
      return apportsSummarySchema.parse(summary);
    } catch {
      return sendError(
        reply,
        503,
        'ACTUAL_UNAVAILABLE',
        publicErrors.ACTUAL_UNAVAILABLE.message,
      );
    }
  });
}
