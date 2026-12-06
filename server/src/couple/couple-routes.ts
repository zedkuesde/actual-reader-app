import type Database from 'better-sqlite3';
import type {
  FastifyInstance,
  FastifyReply,
  RouteShorthandOptions,
} from 'fastify';
import { z } from 'zod';
import { identifierSchema } from '../../../shared/src/actual.ts';
import {
  coupleSettingsSchema,
  monthSchema,
  sharedExpenseInputSchema,
  sharedExpensesSchema,
} from '../../../shared/src/couple.ts';
import { selectQueryTransactions } from '../../../shared/src/query.ts';
import type { ActualService } from '../actual/actual-service.ts';
import { coupleStore } from './couple-store.ts';

const errors = {
  VALIDATION: { status: 400, message: 'Les données du couple sont invalides.' },
  NOT_FOUND: { status: 404, message: 'Cette dépense est introuvable.' },
  ACTUAL_UNAVAILABLE: {
    status: 503,
    message: 'Les données du couple sont momentanément indisponibles.',
  },
} as const;
const monthInput = z.strictObject({ month: monthSchema });
const idInput = z.strictObject({ transactionId: identifierSchema });
const noPayload = z.strictObject({}).default({});
const parisCalendar = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
});

function currentMonth(now: Date) {
  const parts = parisCalendar.formatToParts(now);
  return `${parts.find(({ type }) => type === 'year')?.value.padStart(4, '0')}-${parts.find(({ type }) => type === 'month')?.value}`;
}

function sendError(
  reply: FastifyReply,
  code: keyof typeof errors,
  message: string = errors[code].message,
) {
  return reply.code(errors[code].status).send({ error: { code, message } });
}

export function registerCoupleRoutes(
  app: FastifyInstance,
  db: Database.Database,
  actual: ActualService,
  now: () => Date,
) {
  const store = coupleStore(db, now);
  const onError: RouteShorthandOptions = {
    errorHandler(error, _request, reply) {
      const status = error.statusCode ?? 500;
      return sendError(
        reply,
        status >= 400 && status < 500 ? 'VALIDATION' : 'ACTUAL_UNAVAILABLE',
      );
    },
  };
  app.get('/api/couple/settings', onError, (_request, reply) =>
    reply.send(store.getSettings()),
  );
  app.put('/api/couple/settings', onError, (request, reply) => {
    const body = coupleSettingsSchema.safeParse(request.body);
    return body.success
      ? store.setSettings(body.data)
      : sendError(reply, 'VALIDATION');
  });
  app.get('/api/couple/shared-expenses', onError, () =>
    sharedExpensesSchema.parse(store.expenses()),
  );
  app.post('/api/couple/shared-expenses', onError, async (request, reply) => {
    const body = sharedExpenseInputSchema.safeParse(request.body);
    if (!body.success) return sendError(reply, 'VALIDATION');
    const input = body.data;
    const range = { start: input.date, end: input.date };
    const rows = selectQueryTransactions(
      await actual.listTransactions(range),
      range,
      {
        tags: [],
        accounts: [],
        categories: [],
        payees: [],
      },
    );
    const row = rows.find(({ id }) => id === input.transactionId);
    if (!row) return sendError(reply, 'NOT_FOUND');
    if (row.amountCents >= 0)
      return sendError(
        reply,
        'VALIDATION',
        'Sélectionnez une transaction débitrice.',
      );
    const amountCents = -row.amountCents;
    if (input.kind === 'third_party' && input.claimCents > amountCents)
      return sendError(
        reply,
        'VALIDATION',
        'Le remboursement attendu dépasse la dépense.',
      );
    const expense = store.addExpense(input, amountCents);
    return expense
      ? reply.code(201).send(expense)
      : sendError(
          reply,
          'VALIDATION',
          'Cette transaction a déjà été enregistrée.',
        );
  });
  app.post(
    '/api/couple/shared-expenses/:transactionId/received',
    onError,
    (request, reply) => {
      const params = idInput.safeParse(request.params);
      if (!params.success || !noPayload.safeParse(request.body).success)
        return sendError(reply, 'VALIDATION');
      return (
        store.markReceived(params.data.transactionId) ??
        sendError(reply, 'NOT_FOUND')
      );
    },
  );
  app.get('/api/couple/contribution', onError, (request, reply) => {
    const query = monthInput.safeParse(request.query);
    return query.success
      ? store.summary(query.data.month, currentMonth(now()))
      : sendError(reply, 'VALIDATION');
  });
  app.post('/api/couple/contribution/confirm', onError, (request, reply) => {
    const body = monthInput.safeParse(request.body);
    if (!body.success) return sendError(reply, 'VALIDATION');
    const confirmed = store.confirm(body.data.month, currentMonth(now()));
    if (!confirmed)
      return sendError(
        reply,
        'VALIDATION',
        'Ce mois ne peut pas être confirmé.',
      );
    return reply.code(confirmed.created ? 201 : 200).send(confirmed.view);
  });
}
