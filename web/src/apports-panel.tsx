import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import {
  apportsSettingsSchema,
  apportsSummarySchema,
  budgetInputSchema,
  parisDate,
  personalExpenseSchema,
  transferInputSchema,
} from '../../shared/src/apports.ts';
import type {
  ApportsSettings,
  ApportsSummary,
} from '../../shared/src/apports.ts';
import { decimal, exactCents } from './money-input.ts';

const entitiesSchema = z.array(z.object({ id: z.string(), name: z.string() }));
type Request = <T>(
  path: string,
  method: 'GET' | 'PUT' | 'POST' | 'DELETE',
  schema: z.ZodType<T>,
  body?: unknown,
  signal?: AbortSignal,
) => Promise<T>;

export function ApportsPanel({
  request,
  formatCents,
  onNames,
}: {
  request: Request;
  formatCents: (amount: number) => string;
  onNames: (names: { nameA: string; nameB: string }) => void;
}) {
  const [settings, setSettings] = useState<ApportsSettings | null>();
  const [summary, setSummary] = useState<ApportsSummary>();
  const [accounts, setAccounts] = useState<z.infer<typeof entitiesSchema>>([]);
  const [categories, setCategories] = useState<z.infer<typeof entitiesSchema>>(
    [],
  );
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [detail, setDetail] = useState(false);
  const [modal, setModal] = useState<'salary' | 'expense' | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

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
      request('/api/meta/accounts', 'GET', entitiesSchema, undefined, signal),
      request('/api/meta/categories', 'GET', entitiesSchema, undefined, signal),
    ])
      .then(async ([saved, nextAccounts, nextCategories]) => {
        if (signal.aborted) return;
        setSettings(saved);
        onNames({
          nameA: saved?.nameA ?? 'Lucas',
          nameB: saved?.nameB ?? 'Mathilde',
        });
        setAccounts(nextAccounts);
        setCategories(nextCategories);
        setSummary(undefined);
        if (saved?.commonAccountId) {
          const result = await request(
            '/api/apports/summary',
            'GET',
            apportsSummarySchema,
            undefined,
            signal,
          );
          if (!signal.aborted) setSummary(result);
        }
        if (!signal.aborted) setError(undefined);
      })
      .catch((failure: unknown) => {
        if (!signal.aborted)
          setError(
            failure instanceof Error
              ? failure.message
              : 'Chargement impossible.',
          );
      });
    return () => controller.abort();
  }, [request, onNames, attempt]);

  useEffect(() => {
    if (modal && !dialog.current?.open) dialog.current?.showModal();
    if (!modal && dialog.current?.open) dialog.current.close();
  }, [modal]);

  async function perform(operation: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    try {
      await operation();
      setModal(null);
      setAttempt((value) => value + 1);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : 'Enregistrement impossible.',
      );
    } finally {
      setBusy(false);
    }
  }
  function saveSettings(form: FormData) {
    const parsed = apportsSettingsSchema.safeParse({
      nameA: form.get('nameA') ?? settings?.nameA ?? 'Lucas',
      nameB: form.get('nameB') ?? settings?.nameB ?? 'Mathilde',
      salaryACents: form.has('salaryA')
        ? exactCents(form.get('salaryA'))
        : settings?.salaryACents,
      salaryBCents: form.has('salaryB')
        ? exactCents(form.get('salaryB'))
        : settings?.salaryBCents,
      commonAccountId: form.get('account') ?? settings?.commonAccountId,
      incomeCategoryAId: settings?.incomeCategoryAId ?? null,
      incomeCategoryBId: settings?.incomeCategoryBId ?? null,
      excludedCategoryIds: form.has('account')
        ? form.getAll('excluded')
        : (settings?.excludedCategoryIds ?? []),
      cycleStartDay: settings?.cycleStartDay ?? 20,
    });
    if (!parsed.success) {
      setError('Vérifiez les salaires et le compte commun.');
      return;
    }
    void perform(() =>
      request(
        '/api/apports/settings',
        'PUT',
        apportsSettingsSchema,
        parsed.data,
      ),
    );
  }
  function saveBudget(form: FormData) {
    if (!summary) return;
    const parsed = budgetInputSchema.safeParse({
      month: summary.month,
      totalCents: exactCents(form.get('budget')),
    });
    if (!parsed.success) {
      setError('Le montant est invalide.');
      return;
    }
    void perform(() =>
      request('/api/apports/budget', 'PUT', budgetInputSchema, parsed.data),
    );
  }
  function saveExpense(form: FormData) {
    const payload = {
      date: form.get('date'),
      amountCents: exactCents(form.get('amount')),
      payer: form.get('payer'),
      categoryId: form.get('category'),
    };
    void perform(() =>
      request(
        '/api/apports/personal-expenses',
        'POST',
        personalExpenseSchema,
        payload,
      ),
    );
  }
  function confirmTransfer(person: 'A' | 'B', expectedDueCents: number | null) {
    if (!summary) return;
    const payload = transferInputSchema.parse({
      month: summary.month,
      person,
      expectedDueCents,
    });
    void perform(() =>
      request(
        '/api/apports/transfers',
        'PUT',
        z.object({ confirmed: z.boolean() }),
        payload,
      ),
    );
  }
  const salaryFields = settings && (
    <>
      <label>
        Salaire de {settings.nameA} (€)
        <input
          name="salaryA"
          inputMode="decimal"
          defaultValue={decimal(settings.salaryACents)}
          required
        />
      </label>
      <label>
        Salaire de {settings.nameB} (€)
        <input
          name="salaryB"
          inputMode="decimal"
          defaultValue={decimal(settings.salaryBCents)}
          required
        />
      </label>
    </>
  );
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
            Actualiser
          </button>
        </p>
      )}
      {settings === undefined && <p role="status">Chargement des apports…</p>}
      {settings && summary && (
        <>
          <p>
            À virer pour <strong>{summary.month}</strong>
          </p>
          <div className="salary-ratio">
            <span className="partner-a">
              {settings.nameA} {decimal(summary.ratio.aBp)} %
            </span>
            <svg viewBox="0 0 42 42" width="56" height="56" aria-hidden="true">
              <circle
                cx="21"
                cy="21"
                r="15.9"
                fill="none"
                stroke="#b65c87"
                strokeWidth="9"
              />
              <circle
                cx="21"
                cy="21"
                r="15.9"
                fill="none"
                stroke="#237b96"
                strokeWidth="9"
                pathLength="10000"
                strokeDasharray={`${summary.ratio.aBp} 10000`}
                transform="rotate(-90 21 21)"
              />
            </svg>
            <span className="partner-b">
              {settings.nameB} {decimal(summary.ratio.bBp)} %
            </span>
            <button
              type="button"
              aria-label="Modifier les salaires"
              onClick={() => setModal('salary')}
            >
              ✏️
            </button>
          </div>
          <div className="transfer-amounts">
            {(['a', 'b'] as const).map((person) => (
              <div className="transfer-card" key={person}>
                <strong>
                  {person === 'a' ? settings.nameA : settings.nameB}
                </strong>
                <span>
                  {formatCents(summary.transfers[person].remainingCents)}
                </span>
                {summary.transfers[person].confirmedCents !== null && (
                  <p>
                    Confirmé ·{' '}
                    {formatCents(summary.transfers[person].confirmedCents)}
                  </p>
                )}
                {summary.transfers[person].confirmedCents !== null &&
                  summary.transfers[person].remainingCents !== 0 && (
                    <p>Écart à régulariser</p>
                  )}
                {summary.transfers[person].remainingCents !== 0 ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      confirmTransfer(
                        person === 'a' ? 'A' : 'B',
                        summary.due[`${person}Cents`],
                      )
                    }
                  >
                    {summary.transfers[person].confirmedCents === null
                      ? 'Virement effectué'
                      : 'Confirmer l’ajustement'}
                  </button>
                ) : (
                  <p>
                    {summary.transfers[person].confirmedCents === null
                      ? 'Aucun virement nécessaire'
                      : 'À jour'}
                  </p>
                )}
                {summary.transfers[person].confirmedCents !== null && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      confirmTransfer(person === 'a' ? 'A' : 'B', null)
                    }
                  >
                    Annuler la confirmation
                  </button>
                )}
              </div>
            ))}
          </div>
          {summary.adjustment.aCents !== 0 && (
            <p>Avances personnelles prises en compte dans les virements.</p>
          )}
          {summary.due.aCents < 0 || summary.due.bCents < 0 ? (
            <p>
              Un montant négatif correspond à un remboursement à cette personne
              depuis le compte commun.
            </p>
          ) : null}
          <form
            key={
              summary.month +
              ':' +
              summary.budgetCents +
              ':' +
              summary.overridden
            }
            onSubmit={(event) => {
              event.preventDefault();
              saveBudget(new FormData(event.currentTarget));
            }}
          >
            <label>
              Budget mensuel retenu (€)
              <input
                name="budget"
                inputMode="decimal"
                defaultValue={decimal(summary.budgetCents)}
                required
              />
            </label>
            <p>
              Moyenne des dépenses : {formatCents(summary.averageCents)} ·{' '}
              {summary.averageMonths} mois disponibles
              {summary.overridden ? ' · Montant modifié' : ''}
            </p>
            {summary.averageMonths === 0 && (
              <p role="status">
                Aucune dépense historique disponible. Saisissez un budget
                mensuel.
              </p>
            )}
            <button disabled={busy} type="submit">
              Enregistrer le budget
            </button>
            {summary.overridden && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void perform(() =>
                    request('/api/apports/budget', 'PUT', budgetInputSchema, {
                      month: summary.month,
                      totalCents: null,
                    }),
                  )
                }
              >
                Revenir à la moyenne
              </button>
            )}
          </form>
          <button
            type="button"
            aria-expanded={detail}
            onClick={() => setDetail(!detail)}
          >
            Détail par catégorie
          </button>
          {detail && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Catégorie</th>
                    <th>Moyenne</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.detail.map((row) => (
                    <tr key={row.categoryId ?? 'none'}>
                      <th>{row.label}</th>
                      <td>{formatCents(row.averageCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h3>Avances personnelles du mois</h3>
          <p>Pour une dépense commune payée avec une carte personnelle.</p>
          <button type="button" onClick={() => setModal('expense')}>
            Ajouter une avance
          </button>
          <ul>
            {summary.personalExpenses.map((expense) => (
              <li key={expense.id}>
                {expense.date} ·{' '}
                {expense.payer === 'A' ? settings.nameA : settings.nameB} ·{' '}
                {categories.find((c) => c.id === expense.categoryId)?.name ??
                  'Catégorie inconnue'}{' '}
                · {formatCents(expense.amountCents)}{' '}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void perform(() =>
                      request(
                        `/api/apports/personal-expenses/${expense.id}`,
                        'DELETE',
                        z.object({ deleted: z.literal(true) }),
                      ),
                    )
                  }
                >
                  Supprimer
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {settings === null && (
        <p>Configurez le compte commun et les salaires pour commencer.</p>
      )}
      <details open={settings === null || undefined}>
        <summary>Paramètres du compte commun</summary>
        {settings !== undefined && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              saveSettings(new FormData(event.currentTarget));
            }}
          >
            {!settings && (
              <>
                <label>
                  Salaire de Lucas (€)
                  <input name="salaryA" inputMode="decimal" required />
                </label>
                <label>
                  Salaire de Mathilde (€)
                  <input name="salaryB" inputMode="decimal" required />
                </label>
              </>
            )}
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
            <button type="submit" disabled={busy}>
              Enregistrer les paramètres
            </button>
          </form>
        )}
      </details>
      <dialog ref={dialog} onClose={() => setModal(null)}>
        {modal && (
          <>
            {error && <p role="alert">{error}</p>}
            <h3>
              {modal === 'salary'
                ? 'Modifier les salaires'
                : 'Ajouter une avance personnelle'}
            </h3>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                if (modal === 'salary') saveSettings(form);
                else saveExpense(form);
              }}
            >
              {modal === 'salary' ? (
                salaryFields
              ) : (
                <>
                  <label>
                    Date
                    <input
                      type="date"
                      name="date"
                      defaultValue={parisDate(new Date())}
                      required
                    />
                  </label>
                  <label>
                    Montant (€)
                    <input name="amount" inputMode="decimal" required />
                  </label>
                  <label>
                    Payé par
                    <select name="payer">
                      <option value="A">{settings?.nameA}</option>
                      <option value="B">{settings?.nameB}</option>
                    </select>
                  </label>
                  <label>
                    Catégorie
                    <select name="category" required>
                      <option value="">Choisir une catégorie</option>
                      {categories.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <button type="submit" disabled={busy}>
                Enregistrer
              </button>
              <button type="button" onClick={() => setModal(null)}>
                Annuler
              </button>
            </form>
          </>
        )}
      </dialog>
    </section>
  );
}
