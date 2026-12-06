import { useEffect, useRef, useState } from 'react';
import {
  transactionsPageSize,
  transactionSortSchema,
} from '../../shared/src/transactions.ts';
import type {
  TransactionResponse,
  TransactionSort,
} from '../../shared/src/transactions.ts';
import type { QuerySpec } from '../../shared/src/query-spec.ts';

export interface TransactionSelection {
  title: string;
  spec: QuerySpec;
  segment?: { key: string; label: string };
}

interface TransactionPanelProps {
  selection: TransactionSelection;
  load: (
    selection: TransactionSelection,
    offset: number,
    sort: TransactionSort,
    signal: AbortSignal,
  ) => Promise<TransactionResponse>;
  format: (value: number, measure: QuerySpec['measure']) => string;
  onClose: () => void;
  onPickExpense: (item: TransactionResponse['items'][number]) => void;
}

const totalLabels = {
  sum: 'Total',
  avg: 'Moyenne',
  count: 'Nombre de transactions',
};

export function TransactionPanel({
  selection,
  load,
  format,
  onClose,
  onPickExpense,
}: TransactionPanelProps) {
  const panel = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState<TransactionSort>('date_desc');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<TransactionResponse>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    const node = panel.current;
    const trigger = document.activeElement;
    if (!node) return;
    node.showModal();
    closeButton.current?.focus();
    return () => {
      if (node.open) node.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    setError(undefined);
    void load(selection, offset, sort, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(
            failure instanceof Error
              ? failure.message
              : 'La liste est indisponible.',
          );
        }
      });
    return () => controller.abort();
  }, [selection, load, offset, sort, attempt]);

  const items = result?.items.slice(0, transactionsPageSize) ?? [];
  const hasNext = (result?.items.length ?? 0) > transactionsPageSize;
  const previous = () =>
    setOffset((current) => Math.max(0, current - transactionsPageSize));

  return (
    <dialog
      ref={panel}
      className="transaction-panel"
      aria-labelledby="transactions-title"
      onClose={onClose}
    >
      <div className="panel-title">
        <h2 id="transactions-title">Transactions</h2>
        <form method="dialog">
          <button ref={closeButton} type="submit">
            Fermer
          </button>
        </form>
      </div>
      <p className="muted">
        {selection.title}
        {selection.segment && ` · ${selection.segment.label}`}
      </p>
      <label className="transaction-sort">
        Trier par
        <select
          value={sort}
          onChange={(event) => {
            setSort(transactionSortSchema.parse(event.target.value));
            setOffset(0);
          }}
        >
          <option value="date_desc">Date, de la plus récente</option>
          <option value="date_asc">Date, de la plus ancienne</option>
          <option value="amount_desc">Montant décroissant</option>
          <option value="amount_asc">Montant croissant</option>
        </select>
      </label>
      {error && (
        <div className="error" role="alert">
          <p>{error}</p>
          <button onClick={() => setAttempt((value) => value + 1)}>
            Réessayer
          </button>
        </div>
      )}
      {!result && !error && (
        <p className="loading" role="status">
          Chargement des transactions…
        </p>
      )}
      {result && (
        <>
          {items.length > 0 ? (
            <div className="table-wrap">
              <table aria-label="Transactions retenues">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Bénéficiaire</th>
                    <th>Catégorie</th>
                    <th>Compte</th>
                    <th>Tags</th>
                    <th>Montant</th>
                    <th>Couple</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <time dateTime={item.date}>{item.date}</time>
                      </td>
                      <td>{item.payee}</td>
                      <td>{item.category ?? 'Sans catégorie'}</td>
                      <td>{item.account}</td>
                      <td>{item.tags.map((tag) => `#${tag}`).join(', ')}</td>
                      <td>{format(item.amountCents, 'sum')}</td>
                      <td>
                        {item.amountCents < 0 && (
                          <button
                            type="button"
                            onClick={() => onPickExpense(item)}
                          >
                            Suivre cette dépense
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Aucune transaction sur cette page.</p>
          )}
          <p className="transaction-total" role="status">
            {totalLabels[selection.spec.measure]} :{' '}
            {format(result.total, selection.spec.measure)}
          </p>
        </>
      )}
      {(offset > 0 || hasNext) && (
        <nav className="actions" aria-label="Pages de transactions">
          <button
            onClick={previous}
            disabled={offset === 0 || (!result && !error)}
          >
            Précédente
          </button>
          <span>Page {offset / transactionsPageSize + 1}</span>
          <button
            onClick={() =>
              setOffset((current) => current + transactionsPageSize)
            }
            disabled={!hasNext}
          >
            Suivante
          </button>
        </nav>
      )}
    </dialog>
  );
}
