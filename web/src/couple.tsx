import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { z } from 'zod';
import {
  coupleSettingsSchema,
  sharedExpenseInputSchema,
  sharedExpenseSchema,
  sharedExpensesSchema,
} from '../../shared/src/couple.ts';
import type { CoupleSettings, SharedExpense } from '../../shared/src/couple.ts';
import type { TransactionResponse } from '../../shared/src/transactions.ts';
import {
  apportsSettingsSchema,
  apportsSummarySchema,
} from '../../shared/src/apports.ts';
import type { ApportsSettings } from '../../shared/src/apports.ts';

const entitiesSchema = z.array(z.object({ id: z.string(), name: z.string() }));

function ApportsPanel({
  request,
  formatCents,
  onNames,
}: Pick<CoupleProps, 'request' | 'formatCents'> & {
  onNames: (names: { nameA: string; nameB: string }) => void;
}) {
  const [settings, setSettings] = useState<ApportsSettings | null>();
  const [legacySettings, setLegacySettings] = useState<CoupleSettings | null>();
  const [summary, setSummary] =
    useState<z.infer<typeof apportsSummarySchema>>();
  const [accounts, setAccounts] = useState<{ id: string; name: string }[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>(
    [],
  );
  const [deduct, setDeduct] = useState(false);
  const [detail, setDetail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void Promise.all([
      request(
        '/api/apports/settings',
        'GET',
        apportsSettingsSchema.nullable(),
        undefined,
        signal,
      ),
      request(
        '/api/couple/settings',
        'GET',
        coupleSettingsSchema.nullable(),
        undefined,
        signal,
      ),
      request('/api/meta/accounts', 'GET', entitiesSchema, undefined, signal),
      request('/api/meta/categories', 'GET', entitiesSchema, undefined, signal),
    ])
      .then(async ([saved, legacy, nextAccounts, nextCategories]) => {
        if (signal.aborted) return;
        setSettings(saved);
        onNames({
          nameA: saved?.nameA ?? 'Lucas',
          nameB: saved?.nameB ?? 'Mathilde',
        });
        setLegacySettings(legacy);
        setAccounts(nextAccounts);
        setCategories(nextCategories);
        if (saved) {
          const result = await request(
            `/api/apports/summary?deduct=${deduct}`,
            'GET',
            apportsSummarySchema,
            undefined,
            signal,
          );
          if (!signal.aborted) setSummary(result);
        }
        setError(undefined);
      })
      .catch((failure: unknown) => {
        if (!signal.aborted)
          setError(
            failure instanceof Error
              ? failure.message
              : 'Les apports sont momentanément indisponibles.',
          );
      });
    return () => controller.abort();
  }, [request, deduct, attempt]);

  async function save(form: FormData) {
    setBusy(true);
    setError(undefined);
    const parsed = apportsSettingsSchema.safeParse({
      nameA: form.get('nameA') ?? settings?.nameA ?? 'Lucas',
      nameB: form.get('nameB') ?? settings?.nameB ?? 'Mathilde',
      salaryACents: form.has('salaryA')
        ? exactCents(form.get('salaryA'))
        : (settings?.salaryACents ?? legacySettings?.salaryACents),
      salaryBCents: form.has('salaryB')
        ? exactCents(form.get('salaryB'))
        : (settings?.salaryBCents ?? legacySettings?.salaryBCents),
      commonAccountId: form.get('account') ?? settings?.commonAccountId,
      incomeCategoryAId: form.get('incomeA') ?? settings?.incomeCategoryAId,
      incomeCategoryBId: form.get('incomeB') ?? settings?.incomeCategoryBId,
      excludedCategoryIds: form.has('excluded')
        ? form.getAll('excluded')
        : (settings?.excludedCategoryIds ?? []),
      cycleStartDay: form.has('cycleStartDay')
        ? Number(form.get('cycleStartDay'))
        : (settings?.cycleStartDay ?? 20),
    });
    try {
      if (!parsed.success)
        throw new Error('Vérifiez les salaires et les paramètres des apports.');
      await request(
        '/api/apports/settings',
        'PUT',
        apportsSettingsSchema,
        parsed.data,
      );
      setAttempt((value) => value + 1);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Impossible d’enregistrer les paramètres.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="preview" aria-labelledby="apports-title">
      <h2 id="apports-title">Apports du mois</h2>
      {error && (
        <p role="alert">
          {error}{' '}
          <button
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
          >
            Réessayer
          </button>
        </p>
      )}
      {settings === undefined ? (
        <p role="status">Chargement des apports…</p>
      ) : settings && summary ? (
        <>
          <p role={summary.averageMonths === 0 ? 'status' : undefined}>
            Mois concerné : <strong>{summary.month}</strong> ·{' '}
            {summary.status === 'up_to_date'
              ? `À jour pour ${summary.month} · `
              : ''}
            {summary.averageMonths
              ? `Moyenne sur ${summary.averageMonths} mois`
              : 'Pas assez de données'}
          </p>
          <p>
            Ratio des salaires : {settings.nameA} {decimal(summary.ratio.aBp)} %
            · {settings.nameB} {decimal(summary.ratio.bBp)} %
          </p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Personne</th>
                  <th>Dû</th>
                  <th>Versé</th>
                  <th>Reste à verser</th>
                  {summary.surplus.aCents + summary.surplus.bCents > 0 && (
                    <th>Surplus</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {(['a', 'b'] as const).map((person) => (
                  <tr key={person}>
                    <th scope="row">
                      {person === 'a' ? settings.nameA : settings.nameB}
                    </th>
                    <td>{formatCents(summary.due[`${person}Cents`])}</td>
                    <td>{formatCents(summary.paid[`${person}Cents`])}</td>
                    <td>{formatCents(summary.remaining[`${person}Cents`])}</td>
                    {summary.surplus.aCents + summary.surplus.bCents > 0 && (
                      <td>{formatCents(summary.surplus[`${person}Cents`])}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Reste du mois dernier : {formatCents(summary.leftover.cents)} ·
            répartition {settings.nameA}{' '}
            {formatCents(summary.leftover.shareACents)}, {settings.nameB}{' '}
            {formatCents(summary.leftover.shareBCents)}
          </p>
          {summary.leftover.warning && (
            <p role="alert">{summary.leftover.warning}</p>
          )}
          <label>
            <input
              type="checkbox"
              checked={deduct}
              onChange={(event) => setDeduct(event.target.checked)}
            />{' '}
            Déduire le solde courant
          </label>
          <button
            type="button"
            onClick={() => setDetail((value) => !value)}
            aria-expanded={detail}
          >
            Détail
          </button>
          {detail && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Catégorie</th>
                    <th>Moyenne</th>
                    <th>Part {settings.nameA}</th>
                    <th>Part {settings.nameB}</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.detail.map((row) => (
                    <tr key={row.categoryId ?? 'uncategorized'}>
                      <th scope="row">{row.label}</th>
                      <td>{formatCents(row.averageCents)}</td>
                      <td>{formatCents(row.shareACents)}</td>
                      <td>{formatCents(row.shareBCents)}</td>
                    </tr>
                  ))}
                  <tr>
                    <th>Total</th>
                    <td>{formatCents(summary.totalCents)}</td>
                    <td>
                      {formatCents(
                        summary.detail.reduce(
                          (sum, row) => sum + row.shareACents,
                          0,
                        ),
                      )}
                    </td>
                    <td>
                      {formatCents(
                        summary.detail.reduce(
                          (sum, row) => sum + row.shareBCents,
                          0,
                        ),
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          {summary.nextCycle && (
            <p>
              Cycle suivant ({summary.nextCycle.month}) : {settings.nameA}{' '}
              {formatCents(summary.nextCycle.due.aCents)} · {settings.nameB}{' '}
              {formatCents(summary.nextCycle.due.bCents)}
            </p>
          )}
        </>
      ) : (
        <p>
          Configurez le compte commun et les catégories Income pour calculer les
          apports.
        </p>
      )}
      <details>
        <summary>Paramètres du couple</summary>
        {settings !== undefined && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void save(new FormData(event.currentTarget));
            }}
          >
            <label>
              Prénom de la première personne
              <input
                name="nameA"
                defaultValue={settings?.nameA ?? 'Lucas'}
                required
                maxLength={40}
              />
            </label>
            <label>
              Prénom de la deuxième personne
              <input
                name="nameB"
                defaultValue={settings?.nameB ?? 'Mathilde'}
                required
                maxLength={40}
              />
            </label>
            <label>
              Salaire de {settings?.nameA ?? 'Lucas'} (€)
              <input
                name="salaryA"
                inputMode="decimal"
                defaultValue={decimal(
                  settings?.salaryACents ?? legacySettings?.salaryACents,
                )}
                required
              />
            </label>
            <label>
              Salaire de {settings?.nameB ?? 'Mathilde'} (€)
              <input
                name="salaryB"
                inputMode="decimal"
                defaultValue={decimal(
                  settings?.salaryBCents ?? legacySettings?.salaryBCents,
                )}
                required
              />
            </label>
            <label>
              Compte commun
              <select
                name="account"
                defaultValue={settings?.commonAccountId ?? ''}
                required
              >
                <option value="">Choisir un compte</option>
                {accounts.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Catégorie Income de {settings?.nameA ?? 'Lucas'}
              <select
                name="incomeA"
                defaultValue={
                  settings?.incomeCategoryAId ??
                  categories.find((item) => item.name === 'Income Lucas')?.id ??
                  ''
                }
                required
              >
                <option value="">Choisir une catégorie</option>
                {categories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Catégorie Income de {settings?.nameB ?? 'Mathilde'}
              <select
                name="incomeB"
                defaultValue={
                  settings?.incomeCategoryBId ??
                  categories.find((item) => item.name === 'Income Mathilde')
                    ?.id ??
                  ''
                }
                required
              >
                <option value="">Choisir une catégorie</option>
                {categories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Catégories exclues des dépenses
              <select
                name="excluded"
                multiple
                defaultValue={settings?.excludedCategoryIds ?? []}
              >
                {categories.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Jour de début du cycle
              <input
                name="cycleStartDay"
                type="number"
                min="2"
                max="28"
                defaultValue={settings?.cycleStartDay ?? 20}
                required
              />
            </label>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Enregistrement…' : 'Enregistrer les paramètres'}
            </button>
          </form>
        )}
      </details>
    </section>
  );
}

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
    </section>
  );
}
