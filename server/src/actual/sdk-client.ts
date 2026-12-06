import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { suppressActualBankSyncErrors } from './bank-sync-log-isolation.ts';
import {
  downloadBudget,
  getAccounts,
  getCategories,
  getCategoryGroups,
  getPayees,
  getTransactions,
  init,
  runBankSync,
  shutdown,
  sync,
} from '@actual-app/api';
import { z } from 'zod';
import {
  amountCentsSchema,
  dateRangeSchema,
  identifierSchema,
  isoDateSchema,
} from '../../../shared/src/actual.ts';
import type {
  Account,
  ActualClient,
  Category,
  DateRange,
  Payee,
  RawTransaction,
} from '../../../shared/src/actual.ts';

const configSchema = z.object({
  ACTUAL_SERVER_URL: z.url({ protocol: /^https?$/ }),
  ACTUAL_PASSWORD: z.string().min(1),
  ACTUAL_SYNC_ID: z.string().min(1),
  ACTUAL_E2E_PASSWORD: z.string().optional(),
  DATA_DIR: z.string().min(1).default('.'),
});

const sdkAccountSchema = z.object({
  id: identifierSchema,
  name: z.string(),
  offbudget: z.boolean().default(false),
  closed: z.boolean().default(false),
});

const sdkCategorySchema = z.object({
  id: identifierSchema,
  name: z.string(),
  group_id: identifierSchema,
});

const sdkNamedEntitySchema = z.object({
  id: identifierSchema,
  name: z.string(),
});

const sdkBankSyncResultSchema = z.object({
  updatedAccounts: z.array(z.string().min(1)),
  newTransactions: z.array(z.string().min(1)),
  matchedTransactions: z.array(z.string().min(1)),
});

const sdkTransactionSchema = z.object({
  id: identifierSchema,
  date: isoDateSchema,
  amount: amountCentsSchema,
  account: identifierSchema,
  category: identifierSchema.nullish(),
  payee: identifierSchema.nullish(),
  notes: z.string().nullish(),
  is_parent: z.boolean().nullish(),
  is_child: z.boolean().nullish(),
  parent_id: identifierSchema.nullish(),
  get subtransactions() {
    return z.array(sdkTransactionSchema).nullish();
  },
});

function mapTransaction(
  transaction: z.infer<typeof sdkTransactionSchema>,
): RawTransaction {
  return {
    id: transaction.id,
    date: transaction.date,
    amountCents: transaction.amount,
    accountId: transaction.account,
    categoryId: transaction.category ?? null,
    payeeId: transaction.payee ?? null,
    notes: transaction.notes ?? '',
    isParent: transaction.is_parent ?? undefined,
    isChild: transaction.is_child ?? undefined,
    parentId: transaction.parent_id ?? undefined,
    subtransactions: transaction.subtransactions?.map(mapTransaction),
  };
}

export class SdkActualClient implements ActualClient {
  private opened = false;
  private readonly config: z.infer<typeof configSchema>;

  constructor(env: NodeJS.ProcessEnv) {
    this.config = configSchema.parse(env);
  }

  async listAccounts(): Promise<Account[]> {
    return z
      .array(sdkAccountSchema)
      .parse(await getAccounts())
      .map(({ id, name, offbudget, closed }) => ({
        id,
        name,
        offBudget: offbudget,
        closed,
      }));
  }

  async listCategories(): Promise<Category[]> {
    const categories = z
      .array(sdkCategorySchema)
      .parse(await getCategories({ hidden: true }));
    const groups = z
      .array(sdkNamedEntitySchema)
      .parse(await getCategoryGroups({ hidden: true }));
    const groupNames = new Map(groups.map(({ id, name }) => [id, name]));
    return categories.map(({ id, name, group_id }) => ({
      id,
      name,
      groupName: groupNames.get(group_id) ?? '',
    }));
  }

  async listPayees(): Promise<Payee[]> {
    return z.array(sdkNamedEntitySchema).parse(await getPayees());
  }

  async listTransactions(range: DateRange) {
    const { start, end } = dateRangeSchema.parse(range);
    const accounts = await this.listAccounts();
    const transactions: RawTransaction[] = [];

    for (const { id } of accounts) {
      const rows = z
        .array(sdkTransactionSchema)
        .parse(await getTransactions(id, start, end));
      for (const row of rows) transactions.push(mapTransaction(row));
    }

    return transactions;
  }

  async runBankSync() {
    await this.openAndSync();
    const invokeBankSync = runBankSync as unknown as (
      args?: { accountId?: string },
    ) => Promise<unknown>;
    const result = sdkBankSyncResultSchema.parse(
      await suppressActualBankSyncErrors(() => invokeBankSync()),
    );
    return { added: result.newTransactions.length };
  }

  async sync() {
    await this.openAndSync();
  }

  private async openAndSync() {
    if (!this.opened) {
      const dataDir = resolve(this.config.DATA_DIR, '.actual-cache');
      await mkdir(dataDir, { recursive: true, mode: 0o700 });
      try {
        await init({
          dataDir,
          serverURL: this.config.ACTUAL_SERVER_URL,
          password: this.config.ACTUAL_PASSWORD,
          verbose: false,
        });
        const password = this.config.ACTUAL_E2E_PASSWORD || undefined;
        await downloadBudget(this.config.ACTUAL_SYNC_ID, { password });
        this.opened = true;
      } catch (error) {
        await shutdown().catch(() => undefined);
        throw error;
      }
    }
    await sync();
  }

  async close() {
    if (this.opened) {
      this.opened = false;
      await shutdown();
    }
  }
}
