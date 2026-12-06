import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { z } from 'zod';
import {
  contributionResponseSchema,
  coupleSettingsSchema,
  monthSchema,
  sharedExpenseInputSchema,
  sharedExpenseSchema,
  sharedExpensesSchema,
} from '../../shared/src/couple.ts';
import type { CoupleSettings, SharedExpense } from '../../shared/src/couple.ts';
import type { TransactionResponse } from '../../shared/src/transactions.ts';

export type ExpenseTransaction = Pick<
  TransactionResponse['items'][number],
  'id' | 'date' | 'amountCents' | 'payee'
>;
type CoupleReply = z.infer<typeof contributionResponseSchema>;

interface CoupleProps {
  transaction?: ExpenseTransaction;
  dashboard: () => void;
  formatCents: (amount: number) => string;
  request: <T>(
    path: string,
    method: 'GET' | 'PUT' | 'POST',
    schema: z.ZodType<T>,
    body?: unknown,
    signal?: AbortSignal,
  ) => Promise<T>;
}

function exactCents(value: FormDataEntryValue | null) {
  const match = /^(\d{1,14})(?:[.,](\d{1,2}))?$/.exec(
    String(value ?? '').trim(),
  );
  if (!match) return NaN;
  return Number(
    BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0')),
  );
}

function decimal(cents: number | undefined) {
  if (cents === undefined) return '';
  const amount = BigInt(cents);
  return `${amount / 100n},${String(amount % 100n).padStart(2, '0')}`;
}

function SettingsForm({
  saved,
  busy,
  onSave,
}: {
  saved: CoupleSettings | null;
  busy: boolean;
  onSave: (form: FormData) => void;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave(new FormData(event.currentTarget));
      }}
    >
      <h2>Paramètres du couple</h2>
      <label>
        Salaire de A (€)
        <input
          name="salaryA"
          inputMode="decimal"
          defaultValue={decimal(saved?.salaryACents)}
          required
        />
      </label>
      <label>
        Salaire de B (€)
        <input
          name="salaryB"
          inputMode="decimal"
          defaultValue={decimal(saved?.salaryBCents)}
          required
        />
      </label>
      <label>
        Charges communes du mois (€)
        <input
          name="charges"
          inputMode="decimal"
          defaultValue={decimal(saved?.chargesCents)}
          required
        />
      </label>
      <label>
        Règle de répartition
        <select name="rule" defaultValue={saved?.rule ?? 'prorata'}>
          <option value="prorata">Prorata des salaires</option>
          <option value="equal_leftover">Reste à vivre égal</option>
        </select>
      </label>
      <button type="submit" className="primary" disabled={busy}>
        Enregistrer les paramètres
      </button>
    </form>
  );
}

function ExpenseForm({
  transaction,
  busy,
  request,
  formatCents,
  run,
}: {
  transaction: ExpenseTransaction;
  busy: boolean;
  request: CoupleProps['request'];
  formatCents: CoupleProps['formatCents'];
  run: (operation: () => Promise<unknown>) => void;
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
            Part de A (%)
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
              <option value="A">A</option>
              <option value="B">B</option>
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
}: {
  expenses: SharedExpense[];
  formatCents: CoupleProps['formatCents'];
  markReceived: (transactionId: string) => void;
  busy: boolean;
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
            {item.date} · {formatCents(item.amountCents)} · Part de A{' '}
            {decimal(item.shareRatio)} % · Payé par {item.payer} ·{' '}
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

function Contributions({
  data,
  month,
  changeMonth,
  busy,
  loading,
  confirm,
  formatCents,
}: {
  data: CoupleReply;
  month: string;
  changeMonth: (month: string) => void;
  busy: boolean;
  loading: boolean;
  confirm: () => void;
  formatCents: CoupleProps['formatCents'];
}) {
  const item = data.contribution;
  return (
    <section className="preview">
      <h2>Contribution mensuelle</h2>
      <label>
        Mois
        <input
          type="month"
          value={month}
          onChange={(event) => changeMonth(event.target.value)}
        />
      </label>
      {loading ? (
        <p role="status">Chargement de la contribution…</p>
      ) : item ? (
        <>
          <p>Charges communes · {formatCents(item.settings.chargesCents)}</p>
          <p>
            A · {formatCents(item.contributionACents)} · B ·{' '}
            {formatCents(item.contributionBCents)}
          </p>
          {item.transferToACents !== 0 && (
            <p>
              Report en faveur de {item.transferToACents > 0 ? 'A' : 'B'} ·{' '}
              {formatCents(Math.abs(item.transferToACents))}
            </p>
          )}
          {item.confirmedAt && (
            <p>Versement confirmé le {item.confirmedAt.slice(0, 10)}.</p>
          )}
          {data.canConfirm && (
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={confirm}
            >
              Confirmer le versement
            </button>
          )}
        </>
      ) : (
        <p>Enregistrez les paramètres pour afficher la contribution.</p>
      )}
      <h2>Historique des versements</h2>
      {data.history.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mois</th>
                <th>A</th>
                <th>B</th>
              </tr>
            </thead>
            <tbody>
              {data.history.map((entry) => (
                <tr key={entry.month}>
                  <th scope="row">{entry.month}</th>
                  <td>{formatCents(entry.contributionACents)}</td>
                  <td>{formatCents(entry.contributionBCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>Aucun versement confirmé.</p>
      )}
    </section>
  );
}

export function Couple({
  transaction,
  dashboard,
  formatCents,
  request,
}: CoupleProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const [month, setMonth] = useState(() =>
    new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
    }).format(new Date()),
  );
  const [settings, setSettings] = useState<CoupleSettings | null>();
  const [expenses, setExpenses] = useState<SharedExpense[]>();
  const [reply, setReply] = useState<{ month: string; data: CoupleReply }>();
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
    void Promise.all([
      request(
        '/api/couple/settings',
        'GET',
        coupleSettingsSchema.nullable(),
        undefined,
        signal,
      ),
      request(
        '/api/couple/shared-expenses',
        'GET',
        sharedExpensesSchema,
        undefined,
        signal,
      ),
      request(
        `/api/couple/contribution?month=${encodeURIComponent(month)}`,
        'GET',
        contributionResponseSchema,
        undefined,
        signal,
      ),
    ])
      .then(([nextSettings, nextExpenses, data]) => {
        if (signal.aborted) return;
        setSettings(nextSettings);
        setExpenses(nextExpenses);
        setReply({ month, data });
      })
      .catch((failure: unknown) => {
        if (!signal.aborted) report(failure);
      });
    return () => controller.abort();
  }, [request, month, attempt]);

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

  function saveSettings(form: FormData) {
    void run(async () => {
      const parsed = coupleSettingsSchema.safeParse({
        salaryACents: exactCents(form.get('salaryA')),
        salaryBCents: exactCents(form.get('salaryB')),
        chargesCents: exactCents(form.get('charges')),
        rule: form.get('rule'),
      });
      if (!parsed.success)
        throw new Error(
          'Vérifiez les salaires, les charges et la règle choisis.',
        );
      await request(
        '/api/couple/settings',
        'PUT',
        coupleSettingsSchema,
        parsed.data,
      );
    });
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
      {settings !== undefined && (
        <SettingsForm saved={settings} busy={busy} onSave={saveSettings} />
      )}
      {reply && (
        <Contributions
          data={reply.data}
          month={month}
          changeMonth={(value) => {
            if (monthSchema.safeParse(value).success) setMonth(value);
          }}
          busy={busy}
          loading={reply.month !== month}
          formatCents={formatCents}
          confirm={() => {
            void run(() =>
              request(
                '/api/couple/contribution/confirm',
                'POST',
                contributionResponseSchema,
                { month },
              ),
            );
          }}
        />
      )}
      {!reply && !error && (
        <p className="loading" role="status">
          Chargement du couple…
        </p>
      )}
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
            />
          ))}
        <button type="button" onClick={dashboard}>
          Choisir une transaction dans le tableau de bord
        </button>
      </section>
      {expenses && (
        <ExpenseList
          expenses={expenses}
          formatCents={formatCents}
          busy={busy}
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
    </section>
  );
}
