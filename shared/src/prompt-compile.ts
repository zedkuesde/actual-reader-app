import { z } from 'zod';
import { promptDocSchema } from './card.ts';
import { querySpecSchema } from './query-spec.ts';
import type { QuerySpec } from './query-spec.ts';

const boundedMention = promptDocSchema.shape.mentions.element.extend({
  id: z.string().min(1).max(200),
  label: z.string().max(200),
});

export const promptCompileRequestSchema = z.strictObject({
  promptDoc: promptDocSchema
    .extend({
      text: z.string().max(8000),
      mentions: z.array(boundedMention).max(32),
    })
    .refine(
      ({ text, mentions }) => text.trim().length > 0 || mentions.length > 0,
    ),
});

export const promptCompileResponseSchema = z.strictObject({
  spec: querySpecSchema,
  description: z.string().min(1),
});

const measureLabel = {
  sum: 'Somme',
  avg: 'Moyenne',
  count: 'Nombre de transactions',
};
const groupLabel = {
  category: ' par catégorie',
  payee: ' par bénéficiaire',
  tag: ' par tag',
  account: ' par compte',
  month: ' par mois',
};
const periodLabel = {
  this_month: 'ce mois-ci',
  last_month: 'le mois précédent',
  last_3_months: 'sur les trois mois complets précédents',
  ytd: 'depuis le début de l’année',
};

export function describeQuerySpec(spec: QuerySpec): string {
  const { period, groupBy, filters } = spec;
  const dates =
    period.type === 'custom'
      ? `du ${period.start} au ${period.end}`
      : periodLabel[period.value];
  const activeFilters = [
    { count: filters.tags.length, name: 'tag' },
    { count: filters.categories.length, name: 'catégorie' },
    { count: filters.payees.length, name: 'bénéficiaire' },
    { count: filters.accounts.length, name: 'compte' },
  ]
    .filter(({ count }) => count > 0)
    .map(({ count, name }) => `${count} ${name}${count > 1 ? 's' : ''}`);
  const restriction = activeFilters.length
    ? `, avec ${activeFilters.join(', ')}`
    : '';
  const direction =
    spec.direction === 'in'
      ? ' des entrées'
      : spec.direction === 'out'
        ? ' des sorties'
        : '';
  return `${measureLabel[spec.measure]}${direction}${groupBy ? groupLabel[groupBy] : ''} ${dates}${restriction}.`;
}
