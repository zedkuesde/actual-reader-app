import type {
  FastifyInstance,
  FastifyReply,
  RouteShorthandOptions,
} from 'fastify';
import { z } from 'zod';
import { resolvePeriod } from '../../../shared/src/period.ts';
import {
  aggregateQuery,
  selectQueryTransactions,
} from '../../../shared/src/query.ts';
import {
  queryResultSchema,
  querySpecSchema,
} from '../../../shared/src/query-spec.ts';
import type { QuerySpec } from '../../../shared/src/query-spec.ts';
import {
  transactionRequestSchema,
  transactionSearchSchema,
} from '../../../shared/src/transactions.ts';
import type { ActualService } from '../actual/actual-service.ts';
import type {
  Account,
  Category,
  Payee,
  TagCount,
} from '../../../shared/src/actual.ts';
import { transactionPage } from './transaction-page.ts';

const requestSchema = z.strictObject({ spec: querySpecSchema });
const queryErrors = {
  VALIDATION: { status: 400, message: 'La requête ou un filtre est invalide.' },
  UNKNOWN_TAG: { status: 422, message: 'Un tag sélectionné est inconnu.' },
  ACTUAL_UNAVAILABLE: {
    status: 503,
    message: 'Actual est indisponible. Réessayez plus tard.',
  },
} as const;
type QueryErrorCode = keyof typeof queryErrors;

class QueryInputError extends Error {
  readonly code: 'VALIDATION' | 'UNKNOWN_TAG';

  constructor(code: QueryInputError['code']) {
    super(queryErrors[code].message);
    this.code = code;
  }
}

function labelsById(items: { id: string; name: string }[]) {
  return new Map(items.map(({ id, name }) => [id, name]));
}

export interface QueryCatalog {
  accounts: Account[];
  categories: Category[];
  payees: Payee[];
  tags: TagCount[];
}

async function loadQueryCatalog(
  actual: ActualService,
  spec: QuerySpec,
  allLabels = false,
): Promise<QueryCatalog> {
  const { filters, groupBy } = spec;
  const [accounts, categories, payees, tags] = await Promise.all([
    allLabels || filters.accounts.length || groupBy === 'account'
      ? actual.listAccounts()
      : [],
    allLabels || filters.categories.length || groupBy === 'category'
      ? actual.listCategories()
      : [],
    allLabels || filters.payees.length || groupBy === 'payee'
      ? actual.listPayees()
      : [],
    filters.tags.length ? actual.listTags() : [],
  ]);
  return { accounts, categories, payees, tags };
}

async function selectTransactions(
  actual: ActualService,
  spec: QuerySpec,
  now: Date,
  catalog: QueryCatalog,
) {
  const { filters } = spec;
  const { accounts, categories, payees, tags } = catalog;
  const labels = {
    account: labelsById(accounts),
    category: labelsById(categories),
    payee: labelsById(payees),
  };
  const knownTags = new Set(tags.map(({ tag }) => tag));
  if (filters.tags.some((tag) => !knownTags.has(tag)))
    throw new QueryInputError('UNKNOWN_TAG');
  if (
    filters.accounts.some((id) => !labels.account.has(id)) ||
    filters.categories.some((id) => !labels.category.has(id)) ||
    filters.payees.some((id) => !labels.payee.has(id))
  )
    throw new QueryInputError('VALIDATION');

  const range = resolvePeriod(spec.period, now);
  const transactions = selectQueryTransactions(
    await actual.listTransactions(range),
    range,
    filters,
    spec.direction ?? 'all',
  );
  return { transactions, labels };
}

export async function executeQueryDetailed(
  actual: ActualService,
  spec: QuerySpec,
  now: Date,
  catalog?: QueryCatalog,
) {
  const { transactions, labels } = await selectTransactions(
    actual,
    spec,
    now,
    catalog ?? (await loadQueryCatalog(actual, spec)),
  );
  return {
    result: queryResultSchema.parse(aggregateQuery(transactions, spec, labels)),
    transactionCount: transactions.length,
  };
}

export async function executeQuery(
  actual: ActualService,
  spec: QuerySpec,
  now: Date,
) {
  return (await executeQueryDetailed(actual, spec, now)).result;
}

function sendError(reply: FastifyReply, code: QueryErrorCode) {
  const { status, message } = queryErrors[code];
  return reply.code(status).send({ error: { code, message } });
}

export function registerQueryRoutes(
  app: FastifyInstance,
  actual: ActualService,
  now: () => Date,
) {
  const routeOptions: RouteShorthandOptions = {
    errorHandler: (error, _request, reply) => {
      if (error instanceof QueryInputError) return sendError(reply, error.code);
      const status = error.statusCode ?? 500;
      if (status >= 400 && status < 500) return sendError(reply, 'VALIDATION');
      return sendError(reply, 'ACTUAL_UNAVAILABLE');
    },
  };
  app.post('/api/query', routeOptions, async (request, reply) => {
    const parsed = requestSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 'VALIDATION');
    return executeQuery(actual, parsed.data.spec, now());
  });
  app.post('/api/transactions', routeOptions, async (request, reply) => {
    const body = transactionRequestSchema.safeParse(request.body);
    const search = transactionSearchSchema.safeParse(request.query);
    if (!body.success || !search.success) return sendError(reply, 'VALIDATION');
    const { spec, limit, offset } = body.data;
    const { sort, segment } = search.data;
    if (spec.groupBy === null && segment !== undefined)
      return sendError(reply, 'VALIDATION');
    const catalog = await loadQueryCatalog(actual, spec, true);
    const { transactions, labels } = await selectTransactions(
      actual,
      spec,
      now(),
      catalog,
    );
    return transactionPage(transactions, spec, labels, {
      limit,
      offset,
      sort,
      segment,
    });
  });
}
