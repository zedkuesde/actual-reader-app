import { z } from 'zod';
import {
  amountCentsSchema,
  dateRangeSchema,
  identifierSchema,
  tagCountSchema,
} from './actual.ts';

export const querySpecSchema = z.strictObject({
  kind: z.enum(['stat', 'bar', 'line', 'donut', 'table']),
  measure: z.enum(['sum', 'avg', 'count']),
  direction: z.enum(['all', 'in', 'out']).default('all'),
  filters: z.strictObject({
    tags: z.array(tagCountSchema.shape.tag),
    categories: z.array(identifierSchema),
    payees: z.array(identifierSchema),
    accounts: z.array(identifierSchema),
  }),
  period: z.discriminatedUnion('type', [
    z.strictObject({
      type: z.literal('relative'),
      value: z.enum(['this_month', 'last_month', 'last_3_months', 'ytd']),
    }),
    dateRangeSchema.safeExtend({ type: z.literal('custom') }),
  ]),
  groupBy: z.enum(['category', 'payee', 'tag', 'account', 'month']).nullable(),
});

export const queryResultSchema = z.strictObject({
  total: amountCentsSchema,
  groups: z.array(
    z.strictObject({
      key: z.string(),
      label: z.string(),
      value: amountCentsSchema,
    }),
  ),
});

export type QuerySpec = Omit<z.infer<typeof querySpecSchema>, 'direction'> & {
  direction?: 'all' | 'in' | 'out';
};
export type QueryResult = z.infer<typeof queryResultSchema>;
