import { z } from 'zod';
import { querySpecSchema } from './query-spec.ts';
import { transactionViewSchema, transactionsMaxLimit } from './transactions.ts';

export const askRequestSchema = z.strictObject({
  question: z.string().trim().min(1).max(1000),
});

export const askResponseSchema = z.strictObject({
  answer: z.string().min(1),
  specUsed: querySpecSchema.nullable(),
  rows: z.array(transactionViewSchema).max(transactionsMaxLimit).optional(),
});

export type AskResponse = z.infer<typeof askResponseSchema>;
