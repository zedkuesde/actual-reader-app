import { z } from 'zod';
import { querySpecSchema } from '../../../shared/src/query-spec.ts';
import type { QuerySpec } from '../../../shared/src/query-spec.ts';

export const askFilterKind = z.enum(['tag', 'category', 'account', 'payee']);
const aliasList = z.array(z.string().min(1).max(64)).max(32);
const askQuerySpec = querySpecSchema.extend({
  filters: z.strictObject({
    tags: querySpecSchema.shape.filters.shape.tags.max(32),
    categories: aliasList,
    accounts: aliasList,
    payees: aliasList,
  }),
});

export const askPlannerInputSchema = z.strictObject({
  question: z.string(),
  aliases: z
    .array(z.strictObject({ kind: askFilterKind, id: z.string().max(64) }))
    .max(32),
});

export const askPlanSchema = z.union([
  z.discriminatedUnion('tool', [
    z.strictObject({
      tool: z.literal('query_transactions'),
      spec: askQuerySpec,
    }),
    z.strictObject({ tool: z.literal('list_categories') }),
    z.strictObject({ tool: z.literal('list_tags') }),
    z.strictObject({ tool: z.literal('list_payees') }),
  ]),
  z.strictObject({ error: z.literal('UNSUPPORTED') }),
]);

export type AskPlan = z.infer<typeof askPlanSchema>;
export type AskFilterKind = z.infer<typeof askFilterKind>;
export type AskPlannerInput = z.infer<typeof askPlannerInputSchema>;

const groupNames = {
  categorie: 'category',
  beneficiaire: 'payee',
  tag: 'tag',
  compte: 'account',
  mois: 'month',
} as const;

export function demoAskPlan(input: string): AskPlan {
  const data = askPlannerInputSchema.parse(JSON.parse(input));
  const question = data.question
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
  if (/\b(liste|lister|quelles?|quels?|enumere)\b/.test(question)) {
    if (/\bcategor/.test(question)) return { tool: 'list_categories' };
    if (/\btags?\b/.test(question)) return { tool: 'list_tags' };
    if (/\bbeneficiair/.test(question)) return { tool: 'list_payees' };
  }
  if (
    !/\b(combien|total|somme|moyenne|depenses?|nombre|transactions?|remboursements?|montant)\b/.test(
      question,
    )
  ) {
    return { error: 'UNSUPPORTED' };
  }
  const dates = question.match(/\b\d{4}-\d{2}-\d{2}\b/g);
  const period =
    dates && dates.length === 2
      ? { type: 'custom', start: dates[0], end: dates[1] }
      : {
          type: 'relative',
          value: /mois (precedent|dernier)/.test(question)
            ? 'last_month'
            : 'this_month',
        };
  const groupBy =
    Object.entries(groupNames).find(([phrase]) =>
      question.includes(`par ${phrase}`),
    )?.[1] ?? null;
  const measure: QuerySpec['measure'] = /\bmoyenne\b/.test(question)
    ? 'avg'
    : /\bnombre\b/.test(question)
      ? 'count'
      : 'sum';
  const ids = (kind: AskFilterKind) =>
    data.aliases.filter((alias) => alias.kind === kind).map(({ id }) => id);
  const result = askPlanSchema.safeParse({
    tool: 'query_transactions',
    spec: {
      kind: groupBy ? 'table' : 'stat',
      measure,
      filters: {
        tags: ids('tag'),
        categories: ids('category'),
        accounts: ids('account'),
        payees: ids('payee'),
      },
      period,
      groupBy,
    },
  });
  return result.success ? result.data : { error: 'UNSUPPORTED' };
}
