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
  const parisDate = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [currentYear, currentMonth] = parisDate
    .slice(0, 7)
    .split('-')
    .map(Number);
  const monthDate = (offset: number, day: number) => {
    const date = new Date(
      Date.UTC(currentYear, currentMonth - 1 + offset, day),
    );
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  };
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
      { id: 'demo-rent', name: 'Loyer', groupName: 'Logement' },
      { id: 'demo-leisure', name: 'Loisirs', groupName: 'Quotidien' },
      { id: 'demo-income-a', name: 'Income Lucas', groupName: 'Income' },
      { id: 'demo-income-b', name: 'Income Mathilde', groupName: 'Income' },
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
      ...[-3, -2, -1].flatMap((offset) => [
        {
          id: `demo-month-${offset}-rent`,
          date: monthDate(offset, 3),
          amountCents: -90000,
          accountId: 'demo-joint',
          categoryId: 'demo-rent',
          payeeId: 'demo-shop',
          notes: 'Loyer fictif',
        },
        {
          id: `demo-month-${offset}-food`,
          date: monthDate(offset, 12),
          amountCents: -60000,
          accountId: 'demo-joint',
          categoryId: 'demo-leisure',
          payeeId: 'demo-shop',
          notes: 'Courses fictives',
        },
      ]),
      {
        id: 'demo-apport-a',
        date: monthDate(-1, 20),
        amountCents: 120000,
        accountId: 'demo-joint',
        categoryId: 'demo-income-a',
        payeeId: null,
        notes: 'Apport fictif',
      },
      {
        id: 'demo-apport-b',
        date: monthDate(-1, 20),
        amountCents: 60000,
        accountId: 'demo-joint',
        categoryId: 'demo-income-b',
        payeeId: null,
        notes: 'Apport fictif',
      },
    ],
  };
}
