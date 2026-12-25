import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { z } from 'zod';
import { askResponseSchema } from '../../shared/src/ask.ts';
import {
  accountSchema,
  categorySchema,
  payeeSchema,
  tagCountSchema,
} from '../../shared/src/actual.ts';
import {
  cardInputSchema,
  cardSchema,
  cardsSchema,
} from '../../shared/src/card.ts';
import type { Card, CardInput, PromptDoc } from '../../shared/src/card.ts';
import { defaultGroupBy } from '../../shared/src/prompt.ts';
import {
  describeQuerySpec,
  promptCompileResponseSchema,
} from '../../shared/src/prompt-compile.ts';
import {
  queryResultSchema,
  querySpecSchema,
} from '../../shared/src/query-spec.ts';
import type { QueryResult, QuerySpec } from '../../shared/src/query-spec.ts';
import {
  transactionResponseSchema,
  transactionsPageSize,
} from '../../shared/src/transactions.ts';
import type { TransactionSort } from '../../shared/src/transactions.ts';
import type { MentionCatalog } from './prompt-editor.tsx';
import { AskPanel } from './ask-panel.tsx';
import { Couple } from './couple.tsx';
import type { ExpenseTransaction } from './couple.tsx';
import { TransactionPanel } from './transaction-panel.tsx';
import type { TransactionSelection } from './transaction-panel.tsx';

const GuidedPromptEditor = lazy(async () => ({
  default: (await import('./prompt-editor.tsx')).PromptEditor,
}));
const emptyCatalog: MentionCatalog = {
  tag: [],
  category: [],
  account: [],
  payee: [],
};
const emptyPrompt: PromptDoc = { text: '', mentions: [] };

const requestError = z.object({ error: z.object({ message: z.string() }) });
const csrfSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const loginResponse = z.strictObject({ csrfToken: csrfSchema });
const readinessSchema = z.strictObject({
  db: z.boolean(),
  lastSyncAgeHours: z.number().nullable(),
  consentDaysLeft: z.number().nullable(),
});
const sessionLostEvent = 'actual-reader:session-lost';
let csrfToken: string | undefined;

function clearSession() {
  csrfToken = undefined;
  document.dispatchEvent(new Event(sessionLostEvent));
}
const genericError = 'Une erreur est survenue. Réessayez.';
const currency = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
});
const numbers = new Intl.NumberFormat('fr-FR');
const colors = [
  '#2457a5',
  '#007f77',
  '#a35413',
  '#7055a1',
  '#a23755',
  '#49729c',
];
const kinds: Record<QuerySpec['kind'], string> = {
  stat: 'Statistique',
  bar: 'Barres',
  line: 'Courbe',
  donut: 'Anneau',
  table: 'Tableau',
};
const emptySpec: QuerySpec = {
  kind: 'stat',
  measure: 'sum',
  filters: { tags: [], categories: [], payees: [], accounts: [] },
  period: { type: 'relative', value: 'this_month' },
  groupBy: null,
};

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : genericError;
}

async function request(
  path: string,
  method: string,
  body?: unknown,
  signal?: AbortSignal,
) {
  let response: Response;
  try {
    const headers = new Headers();
    if (body !== undefined) headers.set('content-type', 'application/json');
    if (method !== 'GET' && csrfToken) headers.set('x-csrf-token', csrfToken);
    const appRoot = new URL('.', window.location.href);
    response = await fetch(new URL(path.slice(1), appRoot), {
      method,
      signal,
      credentials: 'same-origin',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(genericError);
  }
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/auth/login') clearSession();
    const parsed = requestError.safeParse(
      await response.json().catch(() => undefined),
    );
    throw new Error(parsed.success ? parsed.data.error.message : genericError);
  }
  const token = csrfSchema.safeParse(response.headers.get('X-CSRF-Token'));
  if (token.success && !signal?.aborted) csrfToken = token.data;
  return response;
}

async function parseResponse<T>(response: Response, schema: z.ZodType<T>) {
  const parsed = schema.safeParse(await response.json().catch(() => undefined));
  if (!parsed.success) throw new Error(genericError);
  return parsed.data;
}

async function askQuestion(question: string, signal: AbortSignal) {
  return parseResponse(
    await request('/api/ask', 'POST', { question }, signal),
    askResponseSchema,
  );
}

async function coupleRequest<T>(
  path: string,
  method: 'GET' | 'PUT' | 'POST' | 'DELETE',
  schema: z.ZodType<T>,
  body?: unknown,
  signal?: AbortSignal,
) {
  return parseResponse(await request(path, method, body, signal), schema);
}

async function loadTransactions(
  selection: TransactionSelection,
  offset: number,
  sort: TransactionSort,
  signal: AbortSignal,
) {
  const search = new URLSearchParams({ sort });
  if (selection.segment) search.set('segment', selection.segment.key);
  return parseResponse(
    await request(
      `/api/transactions?${search}`,
      'POST',
      { spec: selection.spec, limit: transactionsPageSize + 1, offset },
      signal,
    ),
    transactionResponseSchema,
  );
}

async function loadMentionCatalog(
  signal: AbortSignal,
): Promise<MentionCatalog> {
  async function getMeta<T>(resource: string, schema: z.ZodType<T>) {
    return parseResponse(
      await request(`/api/meta/${resource}`, 'GET', undefined, signal),
      z.array(schema),
    );
  }
  const [tags, categories, accounts, payees] = await Promise.all([
    getMeta('tags', tagCountSchema),
    getMeta('categories', categorySchema),
    getMeta('accounts', accountSchema),
    getMeta('payees', payeeSchema),
  ]);
  return {
    tag: tags.map(({ tag }) => ({ kind: 'tag', id: tag, label: tag })),
    category: categories.map(({ id, name }) => ({
      kind: 'category',
      id,
      label: name,
    })),
    account: accounts.map(({ id, name }) => ({
      kind: 'account',
      id,
      label: name,
    })),
    payee: payees.map(({ id, name }) => ({ kind: 'payee', id, label: name })),
  };
}

function formatValue(value: number, measure: QuerySpec['measure']) {
  return measure === 'count'
    ? numbers.format(value)
    : currency.format(value / 100);
}

function periodLabel(period: QuerySpec['period']) {
  if (period.type === 'custom') return `Du ${period.start} au ${period.end}`;
  return {
    this_month: 'Ce mois-ci',
    last_month: 'Mois précédent',
    last_3_months: 'Trois mois complets précédents',
    ytd: 'Depuis le début de l’année',
  }[period.value];
}

type Segment = NonNullable<TransactionSelection['segment']>;
type SelectSegment = (segment: Segment) => void;

function focusTransactionTrigger(element: Element) {
  element
    .closest('article')
    ?.querySelector<HTMLButtonElement>('[data-transaction-trigger]')
    ?.focus();
}

function Result({
  spec,
  result,
  onSelect,
}: {
  spec: QuerySpec;
  result: QueryResult;
  onSelect?: SelectSegment;
}) {
  const format = (value: number) => formatValue(value, spec.measure);
  if (spec.kind === 'stat')
    return <output className="stat">{format(result.total)}</output>;

  const rows =
    spec.groupBy === null
      ? [{ key: 'total', label: 'Total', value: result.total }]
      : result.groups;
  if (rows.length === 0)
    return <p className="muted">Aucune donnée sur cette période.</p>;

  const select = spec.groupBy === null ? undefined : onSelect;
  function chartClick(row: Segment | undefined, event: MouseEvent<SVGElement>) {
    if (!select || !row) return;
    event.stopPropagation();
    focusTransactionTrigger(event.currentTarget);
    select(row);
  }

  function segmentButton(row: Segment, text: string) {
    return select ? (
      <button className="segment-button" onClick={() => select(row)}>
        {text}
      </button>
    ) : (
      text
    );
  }

  function legendRow(row: QueryResult['groups'][number]) {
    return segmentButton(row, `${row.label} : ${format(row.value)}`);
  }

  if (spec.kind === 'table')
    return (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Groupe</th>
              <th>Valeur</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.key}
                onClick={
                  select
                    ? (event) => {
                        if (
                          event.target instanceof Element &&
                          event.target.closest('button')
                        )
                          return;
                        event.stopPropagation();
                        event.currentTarget.querySelector('button')?.focus();
                        select(row);
                      }
                    : undefined
                }
              >
                <td>{segmentButton(row, row.label)}</td>
                <td>{format(row.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );

  if (spec.kind === 'donut') {
    const sectors = rows
      .filter(({ value }) => value !== 0)
      .map((row, index) => ({
        ...row,
        magnitude: Math.abs(row.value),
        color: colors[index % colors.length],
      }));
    const colorByKey = new Map(sectors.map(({ key, color }) => [key, color]));
    if (sectors.length === 0 && !select)
      return <p className="muted">Toutes les valeurs sont nulles.</p>;
    return (
      <>
        {sectors.length > 0 && (
          <div className="chart" role="img" aria-label="Graphique en anneau">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={sectors}
                  dataKey="magnitude"
                  nameKey="label"
                  innerRadius="55%"
                  outerRadius="84%"
                  stroke="none"
                  className={select ? 'chart-segment' : undefined}
                  onClick={
                    select
                      ? (_sector, index, event) =>
                          chartClick(sectors[index], event)
                      : undefined
                  }
                >
                  {sectors.map(({ key, color }) => (
                    <Cell key={key} fill={color} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}
        <ul className="legend" aria-label="Valeurs de l’anneau">
          {(select ? rows : sectors).map((row) => (
            <li key={row.key}>
              {colorByKey.has(row.key) && (
                <span
                  aria-hidden="true"
                  style={{ color: colorByKey.get(row.key) }}
                >
                  ●
                </span>
              )}
              {legendRow(row)}
            </li>
          ))}
        </ul>
        {sectors.some(({ value }) => value < 0) && (
          <p className="muted">
            Les parts sont calculées sur la valeur absolue.
          </p>
        )}
      </>
    );
  }

  const axes = [
    <CartesianGrid key="grid" vertical={false} stroke="#dfe7f3" />,
    <XAxis key="x" dataKey="label" />,
    <YAxis key="y" width={76} tickFormatter={format} />,
    <Tooltip key="tip" formatter={(value) => format(Number(value))} />,
  ];
  return (
    <>
      <div
        className="chart"
        role="img"
        aria-label={spec.kind === 'line' ? 'Courbe' : 'Graphique en barres'}
      >
        <ResponsiveContainer width="100%" height="100%">
          {spec.kind === 'line' ? (
            <LineChart data={rows}>
              {axes}
              <Line
                type="linear"
                dataKey="value"
                name="Valeur"
                stroke="#2457a5"
                strokeWidth={2}
                dot={
                  select
                    ? ({ cx, cy, index }) => (
                        <circle
                          className="chart-segment"
                          cx={cx}
                          cy={cy}
                          r={5}
                          fill="#2457a5"
                          onClick={(event) => chartClick(rows[index], event)}
                        />
                      )
                    : undefined
                }
                activeDot={select ? false : undefined}
              />
            </LineChart>
          ) : (
            <BarChart data={rows}>
              {axes}
              <Bar
                dataKey="value"
                name="Valeur"
                fill="#2457a5"
                className={select ? 'chart-segment' : undefined}
                onClick={
                  select
                    ? (_bar, index, event) => chartClick(rows[index], event)
                    : undefined
                }
              />
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
      {select && (
        <ul className="legend" aria-label="Segments du graphique">
          {rows.map((row) => (
            <li key={row.key}>{legendRow(row)}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function QueryValue({
  spec,
  onSelect,
}: {
  spec: QuerySpec;
  onSelect?: SelectSegment;
}) {
  const [result, setResult] = useState<QueryResult>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    setError(undefined);
    void request('/api/query', 'POST', { spec }, controller.signal)
      .then((response) => parseResponse(response, queryResultSchema))
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(messageOf(failure));
      });
    return () => controller.abort();
  }, [spec, attempt]);

  if (error)
    return (
      <div className="error" role="alert">
        <p>{error}</p>
        <button onClick={() => setAttempt((value) => value + 1)}>
          Réessayer
        </button>
      </div>
    );
  if (!result)
    return (
      <p role="status" className="loading">
        Chargement de la carte…
      </p>
    );
  return <Result spec={spec} result={result} onSelect={onSelect} />;
}

function draftSpec(json: string): QuerySpec | undefined {
  try {
    const parsed = querySpecSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

interface EditorProps {
  card: Card | null;
  onSave: (input: CardInput) => Promise<void>;
  onPin: (input: CardInput) => Promise<void>;
  onClose: () => void;
}

function CardEditor({ card, onSave, onPin, onClose }: EditorProps) {
  const [title, setTitle] = useState(card?.title ?? '');
  const initialPrompt = card?.prompt ?? emptyPrompt;
  const [prompt, setPrompt] = useState(initialPrompt);
  const [json, setJson] = useState(
    JSON.stringify(card?.spec ?? emptySpec, null, 2),
  );
  const [preview, setPreview] = useState<{
    spec: QuerySpec;
    description: string;
  }>();
  const [kindOverride, setKindOverride] = useState<QuerySpec['kind']>();
  const [generating, setGenerating] = useState(false);
  const compileRequest = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [catalog, setCatalog] = useState<MentionCatalog>();
  const [catalogError, setCatalogError] = useState(false);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const spec = draftSpec(json);
  useEffect(() => () => compileRequest.current?.abort(), []);

  useEffect(() => {
    const controller = new AbortController();
    void loadMentionCatalog(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setCatalog(result);
        setCatalogError(false);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setCatalog((current) => current ?? emptyCatalog);
        setCatalogError(true);
      });
    return () => controller.abort();
  }, [catalogAttempt]);

  function clearPreview() {
    compileRequest.current?.abort();
    compileRequest.current = null;
    setGenerating(false);
    setPreview(undefined);
  }

  async function generate() {
    clearPreview();
    const controller = new AbortController();
    compileRequest.current = controller;
    setGenerating(true);
    setError(undefined);
    try {
      const compiled = await parseResponse(
        await request(
          '/api/prompt/compile',
          'POST',
          { promptDoc: prompt },
          controller.signal,
        ),
        promptCompileResponseSchema,
      );
      if (controller.signal.aborted) return;
      const generated =
        kindOverride && kindOverride !== compiled.spec.kind
          ? {
              ...compiled.spec,
              kind: kindOverride,
              groupBy: compiled.spec.groupBy ?? defaultGroupBy(kindOverride),
            }
          : compiled.spec;
      setJson(JSON.stringify(generated, null, 2));
      const description =
        generated === compiled.spec
          ? compiled.description
          : describeQuerySpec(generated);
      setPreview({ spec: generated, description });
    } catch (failure) {
      if (!controller.signal.aborted) setError(messageOf(failure));
    } finally {
      if (compileRequest.current === controller) {
        compileRequest.current = null;
        setGenerating(false);
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (generating) return;
    const parsed = cardInputSchema.safeParse({
      title,
      prompt,
      spec,
    });
    if (!parsed.success) {
      setError(
        spec
          ? 'Saisissez un titre pour la carte.'
          : 'Le JSON de la spécification est invalide.',
      );
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await onSave(parsed.data);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="editor">
      <h1>{card ? 'Modifier la carte' : 'Nouvelle carte'}</h1>
      <form onSubmit={submit}>
        <label>
          Titre
          <input
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <Suspense fallback={<p role="status">Chargement de l’éditeur…</p>}>
          {catalog ? (
            <GuidedPromptEditor
              initial={initialPrompt}
              catalog={catalog}
              onChange={(next) => {
                setPrompt(next);
                clearPreview();
              }}
            />
          ) : (
            <p role="status">Chargement des mentions…</p>
          )}
        </Suspense>
        {catalogError && (
          <p className="error" role="alert">
            Aucune catégorie chargée.{' '}
            <button
              type="button"
              onClick={() => setCatalogAttempt((current) => current + 1)}
            >
              Réessayer
            </button>
          </p>
        )}
        {catalog && catalog.category.length === 0 && (
          <p role="status">Aucune catégorie chargée.</p>
        )}
        <label>
          Type de carte
          <select
            value={spec?.kind ?? ''}
            disabled={!spec}
            onChange={(event) => {
              if (!spec) return;
              const kind = querySpecSchema.shape.kind.parse(event.target.value);
              setKindOverride(kind);
              const groupBy = spec.groupBy ?? defaultGroupBy(kind);
              setJson(JSON.stringify({ ...spec, kind, groupBy }, null, 2));
              clearPreview();
            }}
          >
            {!spec && <option value="">JSON invalide</option>}
            {Object.entries(kinds).map(([kind, label]) => (
              <option key={kind} value={kind}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <details>
          <summary>JSON de la spécification</summary>
          <label>
            Modifier le JSON
            <textarea
              className="json-input"
              rows={12}
              value={json}
              spellCheck={false}
              onChange={(event) => {
                setJson(event.target.value);
                setKindOverride(undefined);
                clearPreview();
              }}
            />
          </label>
        </details>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {generating && <p role="status">Génération de la carte…</p>}
        <div className="actions">
          <button
            type="button"
            disabled={busy || generating}
            onClick={generate}
          >
            Générer
          </button>
          <button
            type="submit"
            className="primary"
            disabled={busy || generating}
          >
            Enregistrer
          </button>
          <button
            type="button"
            disabled={!spec || busy || generating}
            onClick={() =>
              spec && setPreview({ spec, description: describeQuerySpec(spec) })
            }
          >
            Afficher l’aperçu
          </button>
          <button type="button" disabled={busy} onClick={onClose}>
            Annuler
          </button>
        </div>
      </form>
      {preview && (
        <div className="preview">
          <h2>Aperçu</h2>
          <p>{preview.description}</p>
          <QueryValue spec={preview.spec} />
        </div>
      )}
      <AskPanel onAsk={askQuestion} onPin={onPin} />
    </section>
  );
}

function LoginForm({ onLogin }: { onLogin: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      const { csrfToken: token } = await parseResponse(
        await request('/api/auth/login', 'POST', {
          name: form.get('name'),
          password: form.get('password'),
        }),
        loginResponse,
      );
      csrfToken = token;
      onLogin();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header>
        <div className="shell">
          <span className="brand">Actual Reader</span>
        </div>
      </header>
      <main className="shell">
        <section className="editor">
          <h1>Connexion</h1>
          <form onSubmit={submit}>
            <label>
              Nom
              <input
                name="name"
                autoComplete="username"
                required
                maxLength={128}
              />
            </label>
            <label>
              Mot de passe
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                maxLength={256}
              />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="primary" disabled={busy}>
              Se connecter
            </button>
          </form>
        </section>
      </main>
    </>
  );
}

function App() {
  const [cards, setCards] = useState<Card[]>();
  const [couple, setCouple] = useState<
    { transaction?: ExpenseTransaction } | undefined
  >({});
  const [transactions, setTransactions] = useState<TransactionSelection>();
  const [editor, setEditor] = useState<{ card: Card | null }>();
  const [demo, setDemo] = useState(false);
  const [readiness, setReadiness] = useState<z.infer<typeof readinessSchema>>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string>();

  useEffect(() => {
    function sessionLost() {
      setCards(undefined);
      setEditor(undefined);
      setCouple({});
      setTransactions(undefined);
      setDemo(false);
      setNeedsLogin(true);
    }
    document.addEventListener(sessionLostEvent, sessionLost);
    return () => document.removeEventListener(sessionLostEvent, sessionLost);
  }, []);

  useEffect(() => {
    if (needsLogin) return;
    const controller = new AbortController();
    setError(undefined);
    void request('/api/cards', 'GET', undefined, controller.signal)
      .then(async (response) => ({
        cards: await parseResponse(response, cardsSchema),
        demo: response.headers.get('X-Actual-Reader-Demo') === 'true',
      }))
      .then(async (data) => {
        if (controller.signal.aborted) return;
        try {
          const result = await parseResponse(
            await request(
              '/api/sync/on-open',
              'POST',
              undefined,
              controller.signal,
            ),
            z.object({
              status: z.enum(['fresh', 'synced', 'failed', 'bank_disabled']),
            }),
          );
          if (!controller.signal.aborted)
            setSyncNotice(
              result.status === 'failed'
                ? 'La synchronisation a échoué. Les données peuvent être anciennes.'
                : result.status === 'bank_disabled'
                  ? 'La synchronisation bancaire est désactivée sur le serveur.'
                  : undefined,
            );
        } catch {
          if (!controller.signal.aborted)
            setSyncNotice(
              'Impossible de vérifier la synchronisation bancaire.',
            );
        }
        if (controller.signal.aborted) return;
        setCards(data.cards);
        setDemo(data.demo);
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setError(messageOf(failure));
      });
    return () => controller.abort();
  }, [attempt, needsLogin]);

  useEffect(() => {
    if (needsLogin) return;
    const controller = new AbortController();
    void request('/readyz', 'GET', undefined, controller.signal)
      .then((response) => parseResponse(response, readinessSchema))
      .then((data) => {
        if (!controller.signal.aborted) setReadiness(data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [attempt, needsLogin]);

  async function save(input: CardInput, previous = editor?.card) {
    const path = previous
      ? `/api/cards/${encodeURIComponent(previous.id)}`
      : '/api/cards';
    const stored = await parseResponse(
      await request(path, previous ? 'PUT' : 'POST', input),
      cardSchema,
    );
    setCards((items) =>
      previous
        ? items?.map((card) => (card.id === stored.id ? stored : card))
        : [...(items ?? []), stored],
    );
    setEditor(undefined);
  }

  async function updateDashboard(operation: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await operation();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  function remove(card: Card) {
    void updateDashboard(async () => {
      await request(`/api/cards/${encodeURIComponent(card.id)}`, 'DELETE');
      setCards((items) => items?.filter(({ id }) => id !== card.id));
    });
  }

  function move(index: number, offset: number) {
    if (!cards) return;
    const ids = cards.map(({ id }) => id);
    const destination = index + offset;
    if (destination < 0 || destination >= ids.length) return;
    [ids[index], ids[destination]] = [ids[destination], ids[index]];
    void updateDashboard(async () => {
      setCards(
        await parseResponse(
          await request('/api/cards/reorder', 'POST', { ids }),
          cardsSchema,
        ),
      );
    });
  }

  if (needsLogin) return <LoginForm onLogin={() => setNeedsLogin(false)} />;

  return (
    <>
      <header>
        <div className="shell navigation">
          <span className="brand">Actual Reader</span>
          <nav aria-label="Navigation principale">
            <button
              aria-current={editor || couple ? undefined : 'page'}
              onClick={() => {
                setEditor(undefined);
                setCouple(undefined);
              }}
            >
              Tableau de bord
            </button>
            <button
              aria-current={editor ? 'page' : undefined}
              onClick={() => {
                setCouple(undefined);
                setEditor({ card: null });
              }}
            >
              Prompt
            </button>
            <button
              aria-current={couple ? 'page' : undefined}
              onClick={() => {
                setEditor(undefined);
                setCouple({});
              }}
            >
              Couple
            </button>
            {readiness && (
              <span
                className={`sync-status ${readiness.lastSyncAgeHours === null || readiness.lastSyncAgeHours > 36 ? 'stale' : 'fresh'}`}
                role="status"
              >
                {readiness.lastSyncAgeHours === null
                  ? 'Synchronisation non confirmée'
                  : readiness.lastSyncAgeHours > 36
                    ? 'Synchronisation à actualiser'
                    : 'Données synchronisées'}
              </span>
            )}
            {syncNotice && (
              <span className="sync-status stale" role="status">
                {syncNotice}
              </span>
            )}
            {cards && (
              <button
                disabled={busy}
                onClick={() =>
                  void updateDashboard(async () => {
                    await request('/api/auth/logout', 'POST');
                    clearSession();
                  })
                }
              >
                Se déconnecter
              </button>
            )}
          </nav>
        </div>
      </header>
      <main className="shell">
        {demo && <p className="banner">Mode démo · Données fictives</p>}
        {readiness?.consentDaysLeft !== null &&
          readiness?.consentDaysLeft !== undefined &&
          readiness.consentDaysLeft <= 14 && (
            <p className="error" role="alert">
              {readiness.consentDaysLeft <= 0
                ? 'Le consentement bancaire a expiré. Renouvelez-le.'
                : `Le consentement bancaire expire dans ${readiness.consentDaysLeft} jours.`}
            </p>
          )}
        {couple && !cards ? (
          error ? (
            <p role="alert">
              {error}{' '}
              <button onClick={() => setAttempt((value) => value + 1)}>
                Réessayer
              </button>
            </p>
          ) : (
            <p role="status">Chargement des apports…</p>
          )
        ) : couple ? (
          <Couple
            transaction={couple.transaction}
            dashboard={() => setCouple(undefined)}
            formatCents={(amount) => formatValue(amount, 'sum')}
            request={coupleRequest}
          />
        ) : editor ? (
          <CardEditor
            key={editor.card?.id ?? 'new'}
            card={editor.card}
            onSave={save}
            onPin={(input) => save(input, null)}
            onClose={() => setEditor(undefined)}
          />
        ) : (
          <>
            <div className="dashboard-title">
              <h1>Tableau de bord</h1>
              {!cards || cards.length > 0 ? (
                <button
                  className="primary"
                  disabled={busy || !cards}
                  onClick={() => setEditor({ card: null })}
                >
                  Ajouter une carte
                </button>
              ) : null}
            </div>
            {error && (
              <div className="error" role="alert">
                <p>{error}</p>
                <button onClick={() => setAttempt((value) => value + 1)}>
                  Réessayer
                </button>
              </div>
            )}
            {!cards && !error && (
              <p className="loading" role="status">
                Chargement du tableau de bord…
              </p>
            )}
            {cards?.length === 0 && (
              <div className="empty">
                <p>Aucune carte pour le moment.</p>
                <button
                  className="primary"
                  onClick={() => setEditor({ card: null })}
                >
                  Ajouter une carte
                </button>
              </div>
            )}
            {cards && cards.length > 0 && (
              <div className="grid">
                {cards.map((card, index) => (
                  <article
                    key={card.id}
                    className="card"
                    aria-label={card.title}
                    data-clickable
                    onClick={(event) => {
                      if (
                        event.target instanceof Element &&
                        event.target.closest('button, details')
                      )
                        return;
                      focusTransactionTrigger(event.currentTarget);
                      setTransactions({ title: card.title, spec: card.spec });
                    }}
                  >
                    <div className="card-top">
                      <div>
                        <h2>{card.title}</h2>
                        <p className="period">
                          {periodLabel(card.spec.period)}
                        </p>
                        {card.spec.direction !== 'all' && (
                          <p className="period">
                            {card.spec.direction === 'in'
                              ? 'Entrées'
                              : 'Sorties'}
                          </p>
                        )}
                      </div>
                      <div className="actions">
                        <button
                          disabled={busy || index === 0}
                          onClick={() => move(index, -1)}
                          aria-label={`Monter ${card.title}`}
                        >
                          ↑
                        </button>
                        <button
                          disabled={busy || index === cards.length - 1}
                          onClick={() => move(index, 1)}
                          aria-label={`Descendre ${card.title}`}
                        >
                          ↓
                        </button>
                      </div>
                    </div>
                    <QueryValue
                      spec={card.spec}
                      onSelect={(segment) =>
                        setTransactions({
                          title: card.title,
                          spec: card.spec,
                          segment,
                        })
                      }
                    />
                    <div className="actions">
                      <button
                        data-transaction-trigger
                        onClick={() =>
                          setTransactions({
                            title: card.title,
                            spec: card.spec,
                          })
                        }
                      >
                        Voir les transactions
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => setEditor({ card })}
                      >
                        Modifier
                      </button>
                      <button
                        disabled={busy}
                        className="danger"
                        onClick={() => remove(card)}
                      >
                        Supprimer
                      </button>
                    </div>
                    <details>
                      <summary>JSON de la spécification</summary>
                      <pre>{JSON.stringify(card.spec, null, 2)}</pre>
                    </details>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </main>
      {transactions && (
        <TransactionPanel
          selection={transactions}
          load={loadTransactions}
          format={formatValue}
          onClose={() => setTransactions(undefined)}
          onPickExpense={(transaction) => {
            setTransactions(undefined);
            setCouple({ transaction });
          }}
        />
      )}
    </>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
