import type { FastifyInstance, FastifyReply } from 'fastify';
import type Database from 'better-sqlite3';
import { apportsSettingsSchema } from '../../../shared/src/apports.ts';
import {
  askRequestSchema,
  askResponseSchema,
} from '../../../shared/src/ask.ts';
import type { QuerySpec } from '../../../shared/src/query-spec.ts';
import type { ActualService } from '../actual/actual-service.ts';
import { executeQueryDetailed } from '../query/query-routes.ts';
import { collectAskContext, restoreAskSpec } from './ask-context.ts';
import { askPlanSchema } from './ask-plan.ts';
import type { LlmClientFactory } from './client.ts';
import { askPromptSystem } from './prompts.ts';

const rowLimit = 200;
const concurrentLimit = 4;
const requestDeadlineMs = 45_000;
const number = new Intl.NumberFormat('fr-FR');
const euro = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
});
const measureLabel = {
  sum: 'Somme',
  avg: 'Moyenne',
  count: 'Nombre de transactions',
};

const errors = {
  VALIDATION: { status: 400, message: 'La question est invalide.' },
  RATE_LIMITED: {
    status: 429,
    message: 'Trop de questions en cours. Réessayez dans un instant.',
  },
  LLM_INVALID_OUTPUT: {
    status: 502,
    message: 'Le modèle n’a pas produit de requête valide.',
  },
  ACTUAL_UNAVAILABLE: {
    status: 503,
    message: 'Les données sont indisponibles. Réessayez plus tard.',
  },
} as const;

function sendError(
  reply: FastifyReply,
  code: keyof typeof errors,
  message: string = errors[code].message,
) {
  return reply.code(errors[code].status).send({ error: { code, message } });
}

function answerLines(
  summary: string,
  rows: { label: string; value?: string }[],
  total = rows.length,
) {
  const count = total > rowLimit ? ` (${rowLimit} sur ${total})` : '';
  return [
    summary + count,
    ...rows.slice(0, rowLimit).map(({ label, value }) => {
      const cleaned =
        label
          .replace(/[\p{Cc}\u2028\u2029]/gu, ' ')
          .slice(0, 180)
          .trim() || 'Sans libellé';
      return value === undefined ? cleaned : `${cleaned} : ${value}`;
    }),
  ].join('\n');
}

function formatMeasure(measure: QuerySpec['measure'], amount: number) {
  return measure === 'count'
    ? number.format(amount)
    : euro.format(amount / 100);
}

type AskContext = Awaited<ReturnType<typeof collectAskContext>>;

async function queryAnswer(
  actual: ActualService,
  specUsed: QuerySpec,
  context: AskContext,
  now: Date,
) {
  const { result, transactionCount } = await executeQueryDetailed(
    actual,
    specUsed,
    now,
    context.catalog,
  );
  const format = (value: number) => formatMeasure(specUsed.measure, value);
  const answer =
    transactionCount === 0
      ? 'Aucune transaction trouvée pour cette requête.'
      : answerLines(
          `${measureLabel[specUsed.measure]} : ${format(result.total)}`,
          result.groups
            .slice(0, rowLimit)
            .map(({ label, value }) => ({ label, value: format(value) })),
          result.groups.length,
        );
  return askResponseSchema.parse({ answer, specUsed });
}

export function registerAskRoutes(
  app: FastifyInstance,
  actual: ActualService,
  createLlm: LlmClientFactory,
  now: () => Date,
  db: Database.Database,
) {
  let activeRequests = 0;
  app.post(
    '/api/ask',
    {
      bodyLimit: 16_384,
      errorHandler: (_error, _request, reply) => sendError(reply, 'VALIDATION'),
    },
    async (request, reply) => {
      const input = askRequestSchema.safeParse(request.body);
      if (!input.success) return sendError(reply, 'VALIDATION');
      if (activeRequests >= concurrentLimit)
        return sendError(reply, 'RATE_LIMITED');

      const deadline = AbortSignal.timeout(requestDeadlineMs);
      async function answer(question: string) {
        let context: AskContext;
        try {
          const row = db
            .prepare("SELECT value FROM settings WHERE key = 'apports'")
            .get() as { value: string } | undefined;
          let apports = null;
          if (row) {
            const parsed = apportsSettingsSchema.safeParse(
              JSON.parse(row.value),
            );
            if (parsed.success) apports = parsed.data;
          }
          context = await collectAskContext(actual, question, apports);
        } catch {
          return { error: 'ACTUAL_UNAVAILABLE' } as const;
        }
        if (deadline.aborted) return { error: 'ACTUAL_UNAVAILABLE' } as const;

        let spec: QuerySpec;
        try {
          const plan = askPlanSchema.parse(
            await createLlm().completeJson({
              system: askPromptSystem,
              user: JSON.stringify(context.input),
              schemaName: 'AskPlan',
            }),
          );
          if (deadline.aborted) return { error: 'ACTUAL_UNAVAILABLE' } as const;
          if ('error' in plan)
            return {
              error: 'VALIDATION',
              message: 'Cette question ne peut pas être traitée.',
            } as const;

          const lists = {
            list_categories: () =>
              context.catalog.categories.map(({ name }) => ({ label: name })),
            list_tags: () =>
              context.catalog.tags.map(({ tag }) => ({ label: `#${tag}` })),
            list_payees: () =>
              context.catalog.payees.map(({ name }) => ({ label: name })),
          };
          if (plan.tool !== 'query_transactions') {
            const rows = lists[plan.tool]();
            return askResponseSchema.parse({
              answer: rows.length
                ? answerLines('Résultats', rows)
                : 'Aucun résultat trouvé.',
              specUsed: null,
            });
          }
          spec = restoreAskSpec(plan.spec, context.aliases);
          if (context.forceIncome) spec = { ...spec, direction: 'in' };
        } catch {
          return { error: 'LLM_INVALID_OUTPUT' } as const;
        }
        try {
          return await queryAnswer(actual, spec, context, now());
        } catch {
          return { error: 'ACTUAL_UNAVAILABLE' } as const;
        }
      }

      activeRequests++;
      const work = answer(input.data.question).finally(() => activeRequests--);
      const timeout = new Promise<{ error: 'ACTUAL_UNAVAILABLE' }>(
        (resolve) => {
          deadline.addEventListener(
            'abort',
            () => resolve({ error: 'ACTUAL_UNAVAILABLE' }),
            { once: true },
          );
        },
      );
      const output = await Promise.race([work, timeout]);
      if ('error' in output)
        return sendError(
          reply,
          output.error,
          'message' in output ? output.message : undefined,
        );
      return output;
    },
  );
}
