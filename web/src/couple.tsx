import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { z } from 'zod';
import {
  sharedExpenseInputSchema,
  sharedExpenseSchema,
  sharedExpensesSchema,
} from '../../shared/src/couple.ts';
import type { SharedExpense } from '../../shared/src/couple.ts';
import type { TransactionResponse } from '../../shared/src/transactions.ts';
import { exactCents, decimal } from './money-input.ts';
import { ApportsPanel } from './apports-panel.tsx';

export type ExpenseTransaction = Pick<
  TransactionResponse['items'][number],
  'id' | 'date' | 'amountCents' | 'payee'
>;
interface CoupleProps {
  transaction?: ExpenseTransaction;
  dashboard: () => void;
  formatCents: (amount: number) => string;
  request: <T>(
    path: string,
    method: 'GET' | 'PUT' | 'POST' | 'DELETE',
    schema: z.ZodType<T>,
    body?: unknown,
    signal?: AbortSignal,
  ) => Promise<T>;
}

function ExpenseForm({
  transaction,
  busy,
  request,
  formatCents,
  run,
  names,
}: {
  transaction: ExpenseTransaction;
  busy: boolean;
  request: CoupleProps['request'];
  formatCents: CoupleProps['formatCents'];
  run: (operation: () => Promise<unknown>) => void;
  names: { nameA: string; nameB: string };
}) {
  const [kind, setKind] = useState<'shared' | 'third_party'>('shared');
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = sharedExpenseInputSchema.safeParse({
      transactionId: transaction.id,
      date: transaction.date,
      note: String(form.get('note') ?? ''),
      ...(kind === 'shared'
        ? {
            kind,
            shareRatio: exactCents(form.get('ratio')),
            payer: form.get('payer'),
          }
        : { kind, claimCents: exactCents(form.get('claim')) }),
    });
    run(async () => {
      if (!parsed.success)
        throw new Error('Vérifiez la part ou le remboursement attendu.');
      await request(
        '/api/couple/shared-expenses',
        'POST',
        sharedExpenseSchema,
        parsed.data,
      );
    });
  }
  return (
    <form onSubmit={submit}>
      <p>
        {transaction.date} · {transaction.payee} ·{' '}
        {formatCents(transaction.amountCents)}
      </p>
      <label>
        Suivi de la dépense
        <select
          value={kind}
          onChange={(event) =>
            setKind(
              event.target.value === 'third_party' ? 'third_party' : 'shared',
            )
          }
        >
          <option value="shared">Dépense commune</option>
          <option value="third_party">Remboursement d’un tiers</option>
        </select>
      </label>
      {kind === 'shared' ? (
        <>
          <label>
            Part de {names.nameA} (%)
            <input
              name="ratio"
              inputMode="decimal"
              defaultValue="50"
              required
            />
          </label>
          <label>
            Payé par
            <select name="payer">
              <option value="A">{names.nameA}</option>
              <option value="B">{names.nameB}</option>
            </select>
          </label>
        </>
      ) : (
        <label>
          Remboursement attendu (€)
          <input name="claim" inputMode="decimal" required />
        </label>
      )}
      <label>
        Note facultative
        <input name="note" maxLength={500} />
      </label>
      <button type="submit" className="primary" disabled={busy}>
        Enregistrer la dépense
      </button>
    </form>
  );
}

function ExpenseList({
  expenses,
  formatCents,
  markReceived,
  busy,
  names,
}: {
  expenses: SharedExpense[];
  formatCents: CoupleProps['formatCents'];
  markReceived: (transactionId: string) => void;
  busy: boolean;
  names: { nameA: string; nameB: string };
}) {
  const shared = expenses.filter((item) => item.kind === 'shared');
  const claims = expenses.filter((item) => item.kind === 'third_party');
  return (
    <>
      <h2>Dépenses communes</h2>
      {shared.length === 0 && <p>Aucune dépense commune.</p>}
      <ul>
        {shared.map((item) => (
          <li key={item.transactionId}>
            {item.date} · {formatCents(item.amountCents)} · Part de{' '}
            {names.nameA} {decimal(item.shareRatio)} % · Payé par{' '}
            {item.payer === 'A' ? names.nameA : names.nameB} ·{' '}
            {item.settledAt ? 'Report appliqué' : 'Report à venir'}
            {item.note && ` · ${item.note}`}
          </li>
        ))}
      </ul>
      <h2>Remboursements de tiers</h2>
      {claims.length === 0 && <p>Aucun remboursement en suivi.</p>}
      <ul>
        {claims.map((item) => (
          <li key={item.transactionId}>
            {item.date} · {formatCents(item.claimCents)} ·{' '}
            {item.settledAt ? 'Reçu' : 'En attente'}
            {item.note && ` · ${item.note}`}{' '}
            {!item.settledAt && (
              <button
                type="button"
                disabled={busy}
                onClick={() => markReceived(item.transactionId)}
              >
                Marquer reçu
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function Couple({
  transaction,
  dashboard,
  formatCents,
  request,
}: CoupleProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const [names, setNames] = useState({ nameA: 'Lucas', nameB: 'Mathilde' });
  const [expenses, setExpenses] = useState<SharedExpense[]>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (transaction) title.current?.focus();
  }, [transaction]);

  function report(failure: unknown) {
    setError(
      failure instanceof Error
        ? failure.message
        : 'Une erreur est survenue. Réessayez.',
    );
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError(undefined);
    void request(
      '/api/couple/shared-expenses',
      'GET',
      sharedExpensesSchema,
      undefined,
      signal,
    )
      .then((nextExpenses) => {
        if (signal.aborted) return;
        setExpenses(nextExpenses);
      })
      .catch((failure: unknown) => {
        if (!signal.aborted) report(failure);
      });
    return () => controller.abort();
  }, [request, attempt]);

  async function run(operation: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await operation();
      setAttempt((value) => value + 1);
    } catch (failure) {
      report(failure);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="editor">
      <h1 ref={title} tabIndex={-1}>
        Couple
      </h1>
      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
          <button onClick={() => setAttempt((value) => value + 1)}>
            Réessayer
          </button>
        </div>
      )}
      <ApportsPanel
        request={request}
        formatCents={formatCents}
        onNames={setNames}
      />
      <details className="preview" open={transaction ? true : undefined}>
        <summary>Suivi des dépenses et remboursements</summary>
        <section className="preview">
          <h2>Ajouter une dépense</h2>
          {transaction &&
            expenses &&
            (expenses.some((item) => item.transactionId === transaction.id) ? (
              <p>Cette transaction est enregistrée.</p>
            ) : (
              <ExpenseForm
                transaction={transaction}
                request={request}
                formatCents={formatCents}
                run={run}
                busy={busy}
                names={names}
              />
            ))}
          <p>
            Les dépenses communes et remboursements se suivent depuis les
            transactions du tableau de bord.
          </p>
          <button type="button" onClick={dashboard}>
            Suivre une dépense
          </button>
        </section>
        {expenses && (
          <ExpenseList
            expenses={expenses}
            formatCents={formatCents}
            busy={busy}
            names={names}
            markReceived={(id) => {
              void run(() =>
                request(
                  `/api/couple/shared-expenses/${encodeURIComponent(id)}/received`,
                  'POST',
                  sharedExpenseSchema,
                ),
              );
            }}
          />
        )}
      </details>
    </section>
  );
}
