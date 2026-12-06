import { z } from 'zod';
import { identifierSchema } from './actual.ts';
import { querySpecSchema } from './query-spec.ts';

export const promptDocSchema = z.strictObject({
  text: z.string(),
  mentions: z.array(
    z.strictObject({
      kind: z.enum(['tag', 'period', 'category', 'account', 'payee']),
      id: z.string(),
      label: z.string(),
    }),
  ),
});

export const cardInputSchema = z.strictObject({
  title: z.string().trim().min(1),
  prompt: promptDocSchema,
  spec: querySpecSchema,
});

export const cardSchema = cardInputSchema.extend({
  id: identifierSchema,
  position: z.int().nonnegative(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const cardsSchema = z.array(cardSchema);
export const cardOrderSchema = z.strictObject({
  ids: z.array(identifierSchema),
});

export type Card = z.infer<typeof cardSchema>;
export type CardInput = z.infer<typeof cardInputSchema>;
export type PromptDoc = z.infer<typeof promptDocSchema>;
