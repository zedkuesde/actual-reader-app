import { z } from 'zod';

export const identifierSchema = z.string().min(1);
export const isoDateSchema = z.iso.date();
export const amountCentsSchema = z.int();
const namedEntitySchema = z.strictObject({
  id: identifierSchema,
  name: z.string(),
});

export const accountSchema = namedEntitySchema.extend({
  offBudget: z.boolean(),
  closed: z.boolean(),
});
export const categorySchema = namedEntitySchema.extend({
  groupName: z.string(),
});
export const payeeSchema = namedEntitySchema;
export const tagCountSchema = z.strictObject({
  tag: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/),
  count: z.int().positive(),
});
export const dateRangeSchema = z
  .strictObject({ start: isoDateSchema, end: isoDateSchema })
  .refine(({ start, end }) => start <= end);

export type Account = z.infer<typeof accountSchema>;
export type Category = z.infer<typeof categorySchema>;
export type Payee = z.infer<typeof payeeSchema>;
export type TagCount = z.infer<typeof tagCountSchema>;
export type DateRange = z.infer<typeof dateRangeSchema>;

export interface RawTransaction {
  id: string;
  date: string;
  amountCents: number;
  accountId: string;
  categoryId: string | null;
  payeeId: string | null;
  notes: string;
  isParent?: boolean;
  isChild?: boolean;
  parentId?: string;
  subtransactions?: RawTransaction[];
}

export interface ActualClient {
  listAccounts(): Promise<Account[]>;
  listCategories(): Promise<Category[]>;
  listPayees(): Promise<Payee[]>;
  listTransactions(range: {
    start: string;
    end: string;
  }): Promise<RawTransaction[]>;
  getAccountBalance(accountId: string, cutoff?: string): Promise<number>;
  sync(): Promise<void>;
  runBankSync?(): Promise<{ added: number }>;
  close(): Promise<void>;
}

export function extractTags(notes: string): string[] {
  return [
    ...new Set(
      Array.from(
        notes.matchAll(/(?:^|\s)#([a-z0-9][a-z0-9_-]*)/gi),
        ([, tag]) => tag.toLowerCase(),
      ),
    ),
  ];
}
