import type {
  Account,
  Category,
  Payee,
  RawTransaction,
} from '../shared/src/actual.ts';

export interface ActualFixture {
  accounts: Account[];
  categories: Category[];
  payees: Payee[];
  transactions: RawTransaction[];
}

export function createActualFixture(): ActualFixture {
  const split: RawTransaction = {
    id: 'demo-split',
    date: '2024-12-31',
    amountCents: -1600,
    accountId: 'demo-joint',
    categoryId: null,
    payeeId: 'demo-shop',
    notes: 'Achat fractionné fictif',
    isParent: true,
    subtransactions: [
      {
        id: 'demo-split-1',
        date: '2024-12-31',
        amountCents: -1000,
        accountId: 'demo-joint',
        categoryId: 'demo-groceries',
        payeeId: 'demo-shop',
        notes: '',
        isChild: true,
        parentId: 'demo-split',
      },
      {
        id: 'demo-split-2',
        date: '2024-12-31',
        amountCents: -600,
        accountId: 'demo-joint',
        categoryId: 'demo-leisure',
        payeeId: 'demo-shop',
        notes: '',
        isChild: true,
        parentId: 'demo-split',
      },
    ],
  };
  return {
    accounts: [
      {
        id: 'demo-joint',
        name: 'Compte fictif',
        offBudget: false,
        closed: false,
      },
      {
        id: 'demo-savings',
        name: 'Épargne fictive',
        offBudget: true,
        closed: false,
      },
    ],
    categories: [
      { id: 'demo-groceries', name: 'Courses', groupName: 'Quotidien' },
      { id: 'demo-leisure', name: 'Loisirs', groupName: 'Quotidien' },
    ],
    payees: [{ id: 'demo-shop', name: 'Commerce fictif' }],
    transactions: [
      split,
      {
        id: 'demo-expense',
        date: '2025-01-31',
        amountCents: -1234,
        accountId: 'demo-joint',
        categoryId: 'demo-groceries',
        payeeId: 'demo-shop',
        notes: '#Courses Courses fictives #commun #courses',
      },
      {
        id: 'demo-reimbursement',
        date: '2025-02-01',
        amountCents: 500,
        accountId: 'demo-joint',
        categoryId: 'demo-leisure',
        payeeId: 'demo-shop',
        notes:
          'Remboursement fictif #commun https://example.com/#exclu mot#exclu',
      },
    ],
  };
}
