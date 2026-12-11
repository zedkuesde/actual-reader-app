import { z } from 'zod';
import { dateRangeSchema, extractTags } from '../../../shared/src/actual.ts';
import type {
  ActualClient,
  DateRange,
  RawTransaction,
  TagCount,
} from '../../../shared/src/actual.ts';
import { FakeActualClient } from './fake-actual-client.ts';

const allDates: DateRange = { start: '0001-01-01', end: '9999-12-31' };
const cacheDurationMs = 300_000;
const demoSchema = z.enum(['true', 'false']).default('true');

export async function makeDefaultActualClient(): Promise<ActualClient> {
  if (demoSchema.parse(process.env.DEMO) === 'true') {
    return new FakeActualClient();
  }
  const { SdkActualClient } = await import('./sdk-client.ts');
  return new SdkActualClient(process.env);
}

function countTags(transactions: RawTransaction[]): TagCount[] {
  const toVisit = [...transactions];
  const visited = new Set<string>();
  const counts = new Map<string, number>();

  for (const transaction of toVisit) {
    if (visited.has(transaction.id)) continue;
    visited.add(transaction.id);
    for (const tag of extractTags(transaction.notes)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    if (transaction.subtransactions)
      toVisit.push(...transaction.subtransactions);
  }

  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => a.tag.localeCompare(b.tag, 'fr'));
}

export type ActualClientFactory = () => ActualClient | Promise<ActualClient>;

export class ActualService {
  private queue: Promise<void> = Promise.resolve();
  private client?: ActualClient;
  private lastSyncAt = Number.NEGATIVE_INFINITY;
  private readonly invalidateReads = new Set<() => void>();

  constructor(
    private readonly makeClient: ActualClientFactory,
    private readonly now: () => number = Date.now,
  ) {}

  private runSerially<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private cachedRead<T, A extends unknown[]>(
    read: (client: ActualClient, ...args: A) => Promise<T>,
    cacheKey: (...args: A) => string = () => '',
  ) {
    let cache: { key: string; value: T; expiresAt: number } | undefined;
    this.invalidateReads.add(() => {
      cache = undefined;
    });

    return (...args: A): Promise<T> =>
      this.runSerially(async () => {
        const key = cacheKey(...args);
        if (cache?.key === key && cache.expiresAt > this.now())
          return cache.value;

        const client = (this.client ??= await this.makeClient());
        const startedAt = this.now();
        if (this.now() - this.lastSyncAt >= cacheDurationMs) {
          await client.sync();
          this.lastSyncAt = this.now();
        }
        const value = await read(client, ...args);
        console.info(
          JSON.stringify({
            event: 'actual_read',
            durationMs: this.now() - startedAt,
          }),
        );
        cache = { key, value, expiresAt: this.now() + cacheDurationMs };
        return value;
      });
  }

  readonly listAccounts = this.cachedRead((client) => client.listAccounts());
  readonly listCategories = this.cachedRead((client) =>
    client.listCategories(),
  );
  readonly listPayees = this.cachedRead((client) => client.listPayees());
  readonly listTags = this.cachedRead(async (client) =>
    countTags(await client.listTransactions(allDates)),
  );
  private readonly readTransactions = this.cachedRead(
    (client, range: DateRange) => client.listTransactions(range),
    ({ start, end }) => `${start}/${end}`,
  );
  private readonly readAccountBalance = this.cachedRead(
    (client, accountId: string, cutoff?: string) =>
      client.getAccountBalance(accountId, cutoff),
    (accountId, cutoff) => `${accountId}/${cutoff ?? ''}`,
  );

  async listTransactions(range: DateRange) {
    return this.readTransactions(dateRangeSchema.parse(range));
  }

  getAccountBalance(accountId: string, cutoff: string) {
    return this.readAccountBalance(accountId, cutoff);
  }

  runBankSync() {
    return this.runSerially(async () => {
      const client = (this.client ??= await this.makeClient());
      if (!client.runBankSync) throw new Error('Bank sync is unavailable');
      const { added } = await client.runBankSync();
      this.invalidateReads.forEach((invalidate) => invalidate());
      this.lastSyncAt = Number.NEGATIVE_INFINITY;
      return added;
    });
  }

  sync() {
    return this.runSerially(async () => {
      const client = (this.client ??= await this.makeClient());
      await client.sync();
      this.invalidateReads.forEach((invalidate) => invalidate());
      this.lastSyncAt = this.now();
    });
  }

  close() {
    return this.runSerially(async () => {
      const client = this.client;
      this.client = undefined;
      this.invalidateReads.forEach((invalidate) => invalidate());
      this.lastSyncAt = Number.NEGATIVE_INFINITY;
      await client?.close();
    });
  }
}
