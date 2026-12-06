import { z } from 'zod';
import {
  amountCentsSchema,
  identifierSchema,
  isoDateSchema,
} from './actual.ts';
import { querySpecSchema } from './query-spec.ts';

export const askRequestSchema = z.strictObject({
  question: z.string().trim().min(1).max(1000),
});

export const askResponseSchema = z.strictObject({
  answer: z.string().min(1),
  specUsed: querySpecSchema.nullable(),
  rows: z
    .array(
      z.strictObject({
        id: identifierSchema,
        date: isoDateSchema,
        amountCents: amountCentsSchema,
        payee: z.string(),
        category: z.string().nullable(),
        account: z.string(),
        notes: z.string(),
        tags: z.array(z.string()),
      }),
    )
    .max(200)
    .optional(),
});

export type AskResponse = z.infer<typeof askResponseSchema>;
