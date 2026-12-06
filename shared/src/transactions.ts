import { z } from 'zod';
import {
  amountCentsSchema,
  identifierSchema,
  isoDateSchema,
} from './actual.ts';
import { querySpecSchema } from './query-spec.ts';

export const transactionsPageSize = 50;
export const transactionsMaxLimit = 200;

export const transactionViewSchema = z.strictObject({
  id: identifierSchema,
  date: isoDateSchema,
  amountCents: amountCentsSchema,
  payee: z.string(),
  category: z.string().nullable(),
  account: z.string(),
  notes: z.string(),
  tags: z.array(z.string()),
});

export const transactionRequestSchema = z.strictObject({
  spec: querySpecSchema,
  limit: z
    .int()
    .positive()
    .max(transactionsMaxLimit)
    .default(transactionsPageSize),
  offset: z.int().nonnegative().default(0),
});

export const transactionSortSchema = z.enum([
  'date_desc',
  'date_asc',
  'amount_desc',
  'amount_asc',
]);
export const transactionSearchSchema = z.strictObject({
  segment: z.string().optional(),
  sort: transactionSortSchema.default('date_desc'),
});

export const transactionResponseSchema = z.strictObject({
  total: amountCentsSchema,
  items: z.array(transactionViewSchema).max(transactionsMaxLimit),
});

export type TransactionSort = z.infer<typeof transactionSortSchema>;
export type TransactionResponse = z.infer<typeof transactionResponseSchema>;
