import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  FastifyInstance,
  FastifyReply,
  RouteShorthandOptions,
} from 'fastify';
import { z } from 'zod';
import {
  apportsSettingsSchema,
  budgetInputSchema,
  calculateApports,
  nextApportsMonth,
  parisDate,
  personalExpenseInputSchema,
  personalExpenseSchema,
  transferConfirmationSchema,
  transferInputSchema,
  apportsSummarySchema,
} from '../../../shared/src/apports.ts';
import { ActualService } from '../actual/actual-service.ts';

const errors = {
  VALIDATION: {
    status: 400,
    message: 'Les paramètres des apports sont invalides.',
  },
  NOT_FOUND: {
    status: 404,
    message: 'Le compte, la catégorie ou la dépense est introuvable.',
  },
  ACTUAL_UNAVAILABLE: {
    status: 503,
    message: 'Les données du couple sont momentanément indisponibles.',
  },
} as const;
function sendError(reply: FastifyReply, code: keyof typeof errors) {
  return reply
    .code(errors[code].status)
    .send({ error: { code, message: errors[code].message } });
}
const valueRow = z.object({ value: z.string() });
const expenseRow = z.object({
  id: z.string(),
  date: z.string(),
  amount_cents: z.number(),
  payer: z.string(),
  category_id: z.string(),
});
function parseExpense(row: unknown) {
  const item = expenseRow.parse(row);
  return personalExpenseSchema.parse({
    id: item.id,
    date: item.date,
    amountCents: item.amount_cents,
    payer: item.payer,
    categoryId: item.category_id,
  });
}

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
  const readValue = db.prepare('SELECT value FROM settings WHERE key = ?');
  const writeValue = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  function getSettings() {
    const row = select.get();
    return row === undefined
      ? null
      : apportsSettingsSchema.parse(JSON.parse(valueRow.parse(row).value));
  }
  const onError: RouteShorthandOptions = {
    errorHandler(error, _request, reply) {
      return sendError(
        reply,
        error.statusCode && error.statusCode >= 400 && error.statusCode < 500
          ? 'VALIDATION'
          : 'ACTUAL_UNAVAILABLE',
      );
    },
  };
  app.get('/api/apports/settings', onError, () => getSettings());
  app.put('/api/apports/settings', onError, async (request, reply) => {
    const parsed = apportsSettingsSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 'VALIDATION');
    const [accounts, categories] = await Promise.all([
      actual.listAccounts(),
      actual.listCategories(),
    ]);
    const ids = new Set(categories.map(({ id }) => id));
    const {
      commonAccountId,
      incomeCategoryAId,
      incomeCategoryBId,
      excludedCategoryIds,
    } = parsed.data;
    if (
      !accounts.some(({ id }) => id === commonAccountId) ||
      (incomeCategoryAId !== null && !ids.has(incomeCategoryAId)) ||
      (incomeCategoryBId !== null && !ids.has(incomeCategoryBId)) ||
      excludedCategoryIds.some((id) => !ids.has(id))
    )
      return sendError(reply, 'NOT_FOUND');
    upsert.run(JSON.stringify(parsed.data));
    return getSettings();
  });
  app.put('/api/apports/budget', onError, (request, reply) => {
    const parsed = budgetInputSchema.safeParse(request.body);
    if (!parsed.success || parsed.data.month !== nextApportsMonth(now()))
      return sendError(reply, 'VALIDATION');
    writeValue.run(
      `apports_budget_${parsed.data.month}`,
      JSON.stringify(parsed.data.totalCents),
    );
    return parsed.data;
  });
  app.post(
    '/api/apports/personal-expenses',
    onError,
    async (request, reply) => {
      const parsed = personalExpenseInputSchema.safeParse(request.body);
      const today = parisDate(now());
      if (
        !parsed.success ||
        parsed.data.date.slice(0, 7) !== today.slice(0, 7) ||
        parsed.data.date > today
      )
        return sendError(reply, 'VALIDATION');
      const categories = await actual.listCategories();
      if (!categories.some(({ id }) => id === parsed.data.categoryId))
        return sendError(reply, 'NOT_FOUND');
      const item = { id: randomUUID(), ...parsed.data };
      db.prepare(
        'INSERT INTO personal_expenses (id, date, amount_cents, payer, category_id) VALUES (?, ?, ?, ?, ?)',
      ).run(item.id, item.date, item.amountCents, item.payer, item.categoryId);
      return reply.code(201).send(item);
    },
  );
  app.delete(
    '/api/apports/personal-expenses/:id',
    onError,
    (request, reply) => {
      const params = z
        .object({ id: z.string().uuid() })
        .safeParse(request.params);
      if (!params.success) return sendError(reply, 'VALIDATION');
      const row = db
        .prepare('SELECT * FROM personal_expenses WHERE id = ?')
        .get(params.data.id);
      if (
        !row ||
        parseExpense(row).date.slice(0, 7) !== parisDate(now()).slice(0, 7)
      )
        return sendError(reply, 'NOT_FOUND');
      db.prepare('DELETE FROM personal_expenses WHERE id = ?').run(
        params.data.id,
      );
      return { deleted: true };
    },
  );
  async function getSummary() {
    const settings = getSettings();
    if (!settings?.commonAccountId) return null;
    const today = now();
    const current = parisDate(today).slice(0, 7);
    const [year, month] = current.split('-').map(Number);
    const start = new Date(Date.UTC(year, month - 4, 1))
      .toISOString()
      .slice(0, 10);
    const end = new Date(Date.UTC(year, month - 1, 0))
      .toISOString()
      .slice(0, 10);
    const [transactions, categories] = await Promise.all([
      actual.listTransactions({ start, end }),
      actual.listCategories(),
    ]);
    const flat = transactions.flatMap((transaction) =>
      transaction.subtransactions?.length
        ? transaction.subtransactions
        : [transaction],
    );
    const expenses = db
      .prepare(
        'SELECT * FROM personal_expenses WHERE date LIKE ? ORDER BY date DESC, id',
      )
      .all(`${current}-%`)
      .map(parseExpense);
    const budget = readValue.get(`apports_budget_${nextApportsMonth(today)}`);
    const budgetCents = budget
      ? z
          .number()
          .int()
          .nonnegative()
          .nullable()
          .parse(JSON.parse(valueRow.parse(budget).value))
      : null;
    const targetMonth = nextApportsMonth(today);
    const confirmations = db
      .prepare(
        'SELECT person, amount_cents AS amountCents, confirmed_at AS confirmedAt FROM apports_transfers WHERE month = ?',
      )
      .all(targetMonth)
      .map((row) => transferConfirmationSchema.parse(row));
    return calculateApports({
      settings,
      transactions: flat,
      categories,
      personalExpenses: expenses,
      budgetCents,
      confirmations,
      today,
    });
  }
  app.get('/api/apports/summary', onError, async (_request, reply) => {
    const summary = await getSummary();
    return summary
      ? apportsSummarySchema.parse(summary)
      : sendError(reply, 'NOT_FOUND');
  });
  app.put('/api/apports/transfers', onError, async (request, reply) => {
    const parsed = transferInputSchema.safeParse(request.body);
    if (!parsed.success || parsed.data.month !== nextApportsMonth(now()))
      return sendError(reply, 'VALIDATION');
    const { month, person, expectedDueCents } = parsed.data;
    if (expectedDueCents === null) {
      db.prepare(
        'DELETE FROM apports_transfers WHERE month = ? AND person = ?',
      ).run(month, person);
      return { confirmed: false };
    }
    const summary = await getSummary();
    if (!summary) return sendError(reply, 'NOT_FOUND');
    const due = summary.due[person === 'A' ? 'aCents' : 'bCents'];
    if (summary.month !== month || due !== expectedDueCents)
      return reply
        .code(409)
        .send({
          error: {
            code: 'CONFLICT',
            message:
              'Le montant a changé. Actualisez les apports avant de confirmer.',
          },
        });
    db.prepare(
      `
      INSERT INTO apports_transfers (month, person, amount_cents, confirmed_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(month, person) DO UPDATE SET amount_cents = excluded.amount_cents, confirmed_at = excluded.confirmed_at
      WHERE apports_transfers.amount_cents != excluded.amount_cents
    `,
    ).run(month, person, due, now().toISOString());
    return { confirmed: true };
  });
}
