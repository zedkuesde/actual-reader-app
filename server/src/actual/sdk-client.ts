import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { suppressActualBankSyncErrors } from './bank-sync-log-isolation.ts';
import {
  downloadBudget,
  getAccounts,
  getAccountBalance,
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

const configSchema = z
  .object({
    ACTUAL_SERVER_URL: z.url({ protocol: /^https?$/ }),
    ACTUAL_PASSWORD: z.string().optional(),
    ACTUAL_API_KEY: z.string().optional(),
    ACTUAL_SYNC_ID: z.string().min(1),
    ACTUAL_E2E_PASSWORD: z.string().optional(),
    DATA_DIR: z.string().min(1).default('.'),
    ACTUAL_ACCOUNT_IDS: z.string().optional(),
  })
  .refine(
    (config) => Boolean(config.ACTUAL_API_KEY || config.ACTUAL_PASSWORD),
    {
      message: 'Actual authentication is required',
    },
  );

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
const sdkCategoryGroupSchema = sdkNamedEntitySchema.extend({
  categories: z.array(sdkNamedEntitySchema).optional(),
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

function parisDayEnd(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  const nextUtcMidnight = Date.UTC(year, month - 1, day + 1);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(nextUtcMidnight));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((item) => item.type === type)?.value);
  const parisAsUtc = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
  const offset = parisAsUtc - nextUtcMidnight;
  return new Date(nextUtcMidnight - offset - 1);
}

export class SdkActualClient implements ActualClient {
  private opened = false;
  private readonly config: z.infer<typeof configSchema>;

  constructor(env: NodeJS.ProcessEnv) {
    this.config = configSchema.parse(env);
  }

  async listAccounts(): Promise<Account[]> {
    const accounts = z
      .array(sdkAccountSchema)
      .parse(await getAccounts())
      .map(({ id, name, offbudget, closed }) => ({
        id,
        name,
        offBudget: offbudget,
        closed,
      }));
    const allowed = this.config.ACTUAL_ACCOUNT_IDS?.split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    return allowed?.length
      ? accounts.filter(({ id }) => allowed.includes(id))
      : accounts;
  }

  async listCategories(): Promise<Category[]> {
    const categories = z.array(sdkCategorySchema).parse(await getCategories());
    const groups = z
      .array(sdkCategoryGroupSchema)
      .parse(await getCategoryGroups());
    const groupNames = new Map(groups.map(({ id, name }) => [id, name]));
    const merged = new Map(
      categories.map(({ id, name, group_id }) => [id, { id, name, group_id }]),
    );
    for (const group of groups) {
      for (const item of group.categories ?? [])
        if (!merged.has(item.id))
          merged.set(item.id, { ...item, group_id: group.id });
    }
    return [...merged.values()].map(({ id, name, group_id }) => ({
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

    for (let index = 0; index < accounts.length; index += 4) {
      const batch = accounts.slice(index, index + 4);
      const rows = await Promise.all(
        batch.map(({ id }) => getTransactions(id, start, end)),
      );
      for (const result of rows) {
        for (const row of z.array(sdkTransactionSchema).parse(result))
          transactions.push(mapTransaction(row));
      }
    }

    return transactions;
  }

  async getAccountBalance(accountId: string, cutoff?: string) {
    const parsedAccountId = identifierSchema.parse(accountId);
    const parsedCutoff =
      cutoff === undefined ? undefined : isoDateSchema.parse(cutoff);
    return amountCentsSchema.parse(
      await getAccountBalance(
        parsedAccountId as Parameters<typeof getAccountBalance>[0],
        parsedCutoff ? parisDayEnd(parsedCutoff) : undefined,
      ),
    );
  }

  async runBankSync() {
    await this.openAndSync();
    const invokeBankSync = runBankSync as unknown as (args?: {
      accountId?: string;
    }) => Promise<unknown>;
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
        const connection = {
          dataDir,
          serverURL: this.config.ACTUAL_SERVER_URL,
          verbose: false,
        };
        await init(
          this.config.ACTUAL_API_KEY
            ? { ...connection, sessionToken: this.config.ACTUAL_API_KEY }
            : { ...connection, password: this.config.ACTUAL_PASSWORD! },
        );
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
