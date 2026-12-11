import { createActualFixture } from '../../../fixtures/actual-fixture.ts';
import type { ActualClient, DateRange } from '../../../shared/src/actual.ts';

export class FakeActualClient implements ActualClient {
  constructor(private readonly fixture = createActualFixture()) {}

  async listAccounts() {
    return structuredClone(this.fixture.accounts);
  }

  async listCategories() {
    return structuredClone(this.fixture.categories);
  }

  async listPayees() {
    return structuredClone(this.fixture.payees);
  }

  async listTransactions({ start, end }: DateRange) {
    return structuredClone(
      this.fixture.transactions.filter(
        ({ date }) => start <= date && date <= end,
      ),
    );
  }

  async getAccountBalance(accountId: string, cutoff?: string) {
    return this.fixture.transactions
      .flatMap((transaction) =>
        transaction.subtransactions?.length
          ? transaction.subtransactions
          : [transaction],
      )
      .filter(
        (transaction) =>
          transaction.accountId === accountId &&
          (!cutoff || transaction.date <= cutoff),
      )
      .reduce((balance, transaction) => balance + transaction.amountCents, 0);
  }

  async sync() {}

  async runBankSync() {
    return { added: 0 };
  }

  async close() {}
}
