import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { config } from 'dotenv';
import { z } from 'zod';

const toolDir = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const accountSchema = z.object({
  id: z.string(),
  offbudget: z.boolean().optional(),
  closed: z.boolean().optional(),
});
const idSchema = z.object({ id: z.string() });
const splitFields = {
  is_parent: z.boolean().nullish(),
  is_child: z.boolean().nullish(),
  parent_id: z.string().nullish(),
  notes: z.string().nullish(),
};
const splitRow = z.looseObject(splitFields);
const transactionRows = z.array(
  z.looseObject({ ...splitFields, subtransactions: z.array(splitRow).nullish() }),
);
const providerSchema = z.enum(['goCardless', 'simpleFin', 'pluggyai', 'enableBanking', 'akahu']);
const syncedAccountRows = z.array(z.object({
  id: z.string(),
  closed: z.boolean().nullish(),
  account_id: z.string().nullish(),
  account_sync_source: z.string().nullish(),
  last_sync: z.string().nullish(),
}));
const tagFormat = /^[a-z0-9][a-z0-9_-]*$/i;
const noteMarker = ' #apitest';

type ActualApi = typeof import('@actual-app/api');
type Query = ReturnType<ActualApi['q']>;
type Transaction = z.infer<typeof transactionRows>[number];
type Account = z.infer<typeof accountSchema>;

interface CheckResult {
  number: number;
  name: string;
  status: 'PASS' | 'FAIL' | 'SKIP';
  durationMs: number;
  details?: Record<string, unknown>;
  message?: string;
}

class CheckProblem extends Error {
  constructor(message: string, readonly status: 'FAIL' | 'SKIP' = 'FAIL') {
    super(message);
  }
}

function skip(message: string): never {
  throw new CheckProblem(message, 'SKIP');
}

function tagsIn(note: string | null | undefined): string[] {
  return Array.from((note ?? '').matchAll(/(?:^|\s)#([a-z0-9][a-z0-9_-]*)/gi), (match) =>
    match[1]!.toLowerCase(),
  );
}

function tagPattern(tag: string): string {
  const pattern = tag.replace(/[a-z]/g, (letter) => '[' + letter + letter.toUpperCase() + ']');
  return '(^|\\s)#' + pattern + '(?![a-zA-Z0-9_-])';
}

function recentRange() {
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - 89);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

function queryData<Schema extends z.ZodType>(value: unknown, schema: Schema): z.output<Schema> {
  return schema.parse(z.object({ data: z.unknown() }).parse(value).data);
}

function splitCounts(rows: Transaction[]) {
  return {
    parents: rows.filter((row) => row.is_parent || row.subtransactions?.length).length,
    inlineChildren: rows.filter((row) => row.is_child || row.parent_id).length,
    nestedChildren: rows.reduce((count, row) => count + (row.subtransactions?.length ?? 0), 0),
  };
}

async function monthlySums(api: ActualApi, query: Query) {
  const rows = queryData(
    await api.runQuery(query.select(['date', 'amount'])),
    z.array(z.object({ date: z.iso.date(), amount: z.int() })),
  );
  const expected = new Map<string, number>();
  for (const row of rows) {
    const month = row.date.slice(0, 7);
    expected.set(month, (expected.get(month) ?? 0) + row.amount);
  }

  const monthExpression = { $month: '$date' };
  try {
    const monthly = queryData(
      await api.runQuery(
        query.groupBy(monthExpression).select([{ month: monthExpression }, { total: { $sum: '$amount' } }]),
      ),
      z.array(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), total: z.int() })),
    );
    return {
      matches: rows.length,
      months: expected.size,
      groupBySupported:
        monthly.length === expected.size &&
        new Set(monthly.map((row) => row.month)).size === expected.size &&
        monthly.every((row) => expected.get(row.month) === row.total),
    };
  } catch {
    return { matches: rows.length, months: expected.size, groupBySupported: false };
  }
}

async function verifyWrite(api: ActualApi, id: string) {
  const schema = z.array(z.object({
    id: z.string(),
    notes: z.string().nullable(),
    is_parent: z.boolean().nullish(),
    is_child: z.boolean().nullish(),
    transfer_id: z.string().nullish(),
  }));

  async function readTransaction() {
    const rows = queryData(await api.runQuery(
      api.q('transactions').options({ splits: 'all' }).filter({ id }).select([
        'id', 'notes', 'is_parent', 'is_child', 'transfer_id',
      ]),
    ), schema);
    const transaction = rows[0];
    if (rows.length !== 1 || !transaction) throw new CheckProblem('La transaction de test est introuvable.');
    return transaction;
  }

  await api.sync();
  const original = await readTransaction();
  if (original.is_parent || original.is_child || original.transfer_id) {
    skip('Choisis une transaction de test simple, sans transfert ni fractionnement.');
  }
  if (tagsIn(original.notes).includes('apitest')) {
    skip('La transaction de test contient déjà le tag de vérification.');
  }

  // The SDK declaration omits SQL NULL from the writable notes field.
  const updateNotes = api.updateTransaction as (transactionId: string, fields: {
    notes: string | null;
  }) => Promise<unknown>;
  const marked = (original.notes ?? '') + noteMarker;
  try {
    z.array(idSchema).parse(await updateNotes(id, { notes: marked }));
    if ((await readTransaction()).notes !== marked) {
      throw new CheckProblem('La relecture après ajout du tag a échoué.');
    }
  } finally {
    const current = await readTransaction().catch(() => {
      throw new CheckProblem('Impossible de vérifier ou de restaurer la note de test.');
    });
    if (current.notes === marked) {
      try {
        z.array(idSchema).parse(await updateNotes(id, { notes: original.notes }));
        if ((await readTransaction()).notes !== original.notes) throw new Error();
      } catch {
        throw new CheckProblem('Le retour de la note à son état initial reste à vérifier.');
      }
    } else if (current.notes !== original.notes) {
      throw new CheckProblem('La note a changé pendant le test. Vérifie son état dans Actual.');
    }
  }
  await api.sync();
  if ((await readTransaction()).notes !== original.notes) {
    throw new CheckProblem('Le retour à l’état initial a échoué après synchronisation.');
  }
}

async function run(flags: string[]) {
  const dotenv = config({ path: join(toolDir, '.env'), quiet: true });
  const results: CheckResult[] = [];
  const { start, end } = recentRange();
  let api: ActualApi | undefined;
  let cacheDir: string | undefined;
  let accounts: Account[] | undefined;
  let recentTransactions: Transaction[][] | undefined;
  let categories: string[] | undefined;
  let ready = false;
  let llmAccess = false;
  let apiVersion = 'inconnue';
  let initMs: number | undefined;
  let downloadMs: number | undefined;
  let tagsInNotes = 'untested';
  let groupBy = 'untested';
  let splits = 'non testé';
  let enableBanking = 'untested';

  async function check(number: number, name: string, action: () => Promise<Record<string, unknown> | void>) {
    const started = performance.now();
    const result: CheckResult = { number, name, status: 'PASS', durationMs: 0 };
    try {
      const details = await action();
      if (details) result.details = details;
    } catch (error) {
      result.status = error instanceof CheckProblem ? error.status : 'FAIL';
      result.message = error instanceof CheckProblem
        ? error.message
        : error instanceof z.ZodError
          ? 'Configuration ou format de réponse invalide.'
          : 'L’opération a échoué.';
    }
    result.durationMs = Math.round(performance.now() - started);
    results.push(result);
    process.stdout.write(number + '. ' + result.status + ' — ' + name + ' (' + result.durationMs + ' ms)' +
      (result.message ? ' — ' + result.message : '') + '\n');
    return result.status;
  }

  function budgetApi() {
    if (!api || !ready) skip('Le budget Actual est indisponible.');
    return api;
  }

  try {
    await check(0, 'Accès HTTPS et authentification Actual', async () => {
      if (dotenv.error && !('code' in dotenv.error && dotenv.error.code === 'ENOENT')) {
        throw new CheckProblem('Le fichier de configuration local est illisible.');
      }
      const settings = z.object({
        ACTUAL_SERVER_URL: z.url({ protocol: /^https$/ }).refine((value) => {
          const url = new URL(value);
          return !url.username && !url.password && !url.search && !url.hash;
        }),
        ACTUAL_PASSWORD: z.string().min(1),
        ACTUAL_DATA_DIR: z.string().optional(),
      }).parse(process.env);
      const cacheRoot = resolve(toolDir, settings.ACTUAL_DATA_DIR || '.actual-cache');
      await mkdir(cacheRoot, { recursive: true, mode: 0o700 });
      cacheDir = await mkdtemp(join(cacheRoot, '.actual-cache-'));
      const packageFile = new URL('../package.json', pathToFileURL(require.resolve('@actual-app/api')));
      apiVersion = z.object({ version: z.string().regex(/^\d+\.\d+\.\d+$/) })
        .parse(JSON.parse(await readFile(packageFile, 'utf8'))).version;
      api = await import('@actual-app/api');
      const started = performance.now();
      await api.init({
        serverURL: settings.ACTUAL_SERVER_URL,
        password: settings.ACTUAL_PASSWORD,
        dataDir: cacheDir,
        verbose: false,
      });
      initMs = Math.round(performance.now() - started);
      return { initMs };
    });

    await check(1, 'Initialisation et téléchargement du budget', async () => {
      if (!api || initMs === undefined) skip('La connexion Actual a échoué.');
      const syncId = z.string().min(1).parse(process.env.ACTUAL_SYNC_ID);
      const started = performance.now();
      try {
        await api.downloadBudget(syncId, { password: process.env.ACTUAL_E2E_PASSWORD || undefined });
        ready = true;
      } finally {
        downloadMs = Math.round(performance.now() - started);
      }
      return { initMs, downloadMs };
    });

    await check(2, 'Comptes', async () => {
      accounts = z.array(accountSchema).parse(await budgetApi().getAccounts());
      const offBudget = accounts.filter((account) => account.offbudget).length;
      return {
        total: accounts.length,
        onBudget: accounts.length - offBudget,
        offBudget,
        closed: accounts.filter((account) => account.closed).length,
      };
    });

    await check(3, 'Catégories et groupes', async () => {
      const client = budgetApi();
      categories = z.array(idSchema).parse(await client.getCategories({ hidden: true })).map(({ id }) => id);
      const groups = z.array(idSchema).parse(await client.getCategoryGroups({ hidden: true }));
      return { categories: categories.length, groups: groups.length };
    });

    await check(4, 'Bénéficiaires', async () => ({
      payees: z.array(idSchema).parse(await budgetApi().getPayees()).length,
    }));

    await check(5, 'Disponibilité de getTags', async () => {
      const client = budgetApi();
      if (typeof client.getTags !== 'function') skip('Cette version de l’API ne fournit pas getTags.');
      return { tags: z.array(idSchema).parse(await client.getTags()).length };
    });

    await check(6, 'Transactions des 90 derniers jours', async () => {
      const client = budgetApi();
      if (!accounts) skip('Les comptes sont indisponibles.');
      const batches: Transaction[][] = [];
      for (const account of accounts) {
        batches.push(transactionRows.parse(await client.getTransactions(account.id, start, end)));
      }
      recentTransactions = batches;
      const rows = batches.flat();
      const keys = rows.flatMap((row) => [row, ...(row.subtransactions ?? [])]).flatMap(Object.keys);
      return {
        rowsPerAccount: batches.map((batch, index) => ({ accountNumber: index + 1, rows: batch.length })),
        keys: [...new Set(keys)].sort(),
      };
    });

    await check(7, 'Tags dans les notes', async () => {
      if (!recentTransactions) skip('Les transactions des 90 derniers jours sont indisponibles.');
      const occurrences = new Map<string, number>();
      for (const row of recentTransactions.flat().flatMap((row) => [row, ...(row.subtransactions ?? [])])) {
        for (const tag of tagsIn(row.notes)) occurrences.set(tag, (occurrences.get(tag) ?? 0) + 1);
      }
      tagsInNotes = occurrences.size > 0 ? 'yes' : 'no';
      const occurrencesPerTag = [...occurrences.values()].sort((left, right) => right - left);
      return {
        distinctTags: occurrences.size,
        occurrences: occurrencesPerTag.reduce((total, count) => total + count, 0),
        occurrencesPerTag,
      };
    });

    await check(8, 'Sommes mensuelles avec runQuery', async () => {
      const client = budgetApi();
      const tag = z.string().trim().transform((value) => value.replace(/^#/, '').toLowerCase())
        .pipe(z.string().regex(tagFormat)).parse(process.env.TEST_TAG || 'apitest');
      const base = client.q('transactions').options({ splits: 'inline' })
        .filter({ $and: [{ date: { $gte: start } }, { date: { $lte: end } }] });
      const tagResult = await monthlySums(client, base.filter({ notes: { $regexp: tagPattern(tag) } }));
      const configuredCategory = process.env.TEST_CATEGORY_ID?.trim();
      if (configuredCategory && !categories?.includes(configuredCategory)) {
        throw new CheckProblem('TEST_CATEGORY_ID ne correspond à aucune catégorie du budget.');
      }
      const categoryId = configuredCategory ?? categories?.[0];
      const categoryResult = categoryId ? await monthlySums(client, base.filter({ category: categoryId })) : null;
      const checks = [tagResult, ...(categoryResult ? [categoryResult] : [])];
      if (checks.some((result) => !result.groupBySupported)) groupBy = 'no';
      else groupBy = 'yes';
      return { tag: tagResult, category: categoryResult, groupBy };
    });

    await check(9, 'Représentation des transactions fractionnées', async () => {
      const client = budgetApi();
      if (!recentTransactions) skip('Les résultats getTransactions sont indisponibles.');
      const base = client.q('transactions')
        .filter({ $and: [{ date: { $gte: start } }, { date: { $lte: end } }] }).select('*');
      const getTransactions = splitCounts(recentTransactions.flat());
      const inline = splitCounts(queryData(await client.runQuery(base.options({ splits: 'inline' })), transactionRows));
      const grouped = splitCounts(queryData(await client.runQuery(base.options({ splits: 'grouped' })), transactionRows));
      if (!getTransactions.parents && !getTransactions.inlineChildren && !getTransactions.nestedChildren &&
          !inline.parents && !inline.inlineChildren && !inline.nestedChildren &&
          !grouped.parents && !grouped.inlineChildren && !grouped.nestedChildren) {
        splits = 'aucun fractionnement observé sur 90 jours';
        skip('Aucun fractionnement observé sur 90 jours.');
      }
      const describe = ({ parents, inlineChildren, nestedChildren }: ReturnType<typeof splitCounts>) =>
        [parents && 'parents', inlineChildren && 'enfants à plat', nestedChildren && 'enfants imbriqués']
          .filter(Boolean).join(' et ') || 'aucun élément fractionné';
      splits = 'getTransactions : ' + describe(getTransactions) +
        ' | runQuery inline : ' + describe(inline) + ' | runQuery grouped : ' + describe(grouped);
      return { getTransactions, inline, grouped };
    });

    await check(10, 'Synchronisation après lecture', async () => {
      await budgetApi().sync();
    });

    await check(11, 'Synchronisation bancaire', async () => {
      if (!flags.includes('--bank-sync')) skip('Option --bank-sync absente.');
      const client = budgetApi();
      if (typeof client.runBankSync !== 'function') skip('runBankSync est indisponible.');
      const accountsQuery = client.q('accounts')
        .select(['id', 'closed', 'account_id', 'account_sync_source', 'last_sync']);
      const before = queryData(await client.runQuery(accountsQuery), syncedAccountRows);
      const linked = before.filter((account) => !account.closed && account.account_id && account.account_sync_source);
      const hasEnableBanking = linked.some((account) => account.account_sync_source === 'enableBanking');
      if (hasEnableBanking) enableBanking = 'no';
      const result = z.object({
        updatedAccounts: z.array(z.string()),
        newTransactions: z.array(z.string()),
        matchedTransactions: z.array(z.string()),
      }).parse(await client.runBankSync());
      const updatedIds = new Set(result.updatedAccounts);
      const after = queryData(await client.runQuery(accountsQuery), syncedAccountRows);
      const latestSync = new Map(after.map((account) => [account.id, account.last_sync] as const));
      // SDK updatedAccounts only includes accounts that imported a new transaction.
      const processed = linked.filter((account) => {
        const lastSync = latestSync.get(account.id);
        return updatedIds.has(account.id) || (lastSync && lastSync !== account.last_sync);
      });
      const providers = new Set<string>();
      for (const account of processed) {
        const provider = providerSchema.safeParse(account.account_sync_source);
        providers.add(provider.success ? provider.data : 'inconnu');
      }
      if (providers.has('enableBanking')) enableBanking = 'yes';
      else if (!hasEnableBanking) enableBanking = 'untested';
      return {
        accountsProcessed: new Set([...updatedIds, ...processed.map((account) => account.id)]).size,
        transactionsAdded: result.newTransactions.length,
        transactionsMatched: result.matchedTransactions.length,
        providers: [...providers].sort(),
      };
    });

    await check(12, 'Écriture réversible', async () => {
      if (!flags.includes('--write')) skip('Option --write absente.');
      const id = process.env.TEST_TRANSACTION_ID?.trim();
      if (!id) throw new CheckProblem('L’option --write exige TEST_TRANSACTION_ID.');
      await verifyWrite(budgetApi(), z.string().regex(/^[\w-]+$/).parse(id));
    });

    await check(13, 'Réponse JSON structurée du LLM', async () => {
      const env = process.env;
      if (!env.LLM_BASE_URL && !env.LLM_API_KEY && !env.LLM_MODEL) skip('Le LLM est absent de la configuration.');
      const settings = z.object({
        LLM_BASE_URL: z.url({ protocol: /^https?$/ }),
        LLM_API_KEY: z.string().min(1),
        LLM_MODEL: z.string().min(1),
      }).parse(env);
      const endpoint = new URL(settings.LLM_BASE_URL);
      if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
        throw new CheckProblem('L’URL du LLM doit être une URL de base sans identifiants ni paramètres.');
      }
      const basePath = endpoint.pathname.replace(/\/+$/, '');
      endpoint.pathname = basePath.endsWith('/chat/completions') ? basePath : basePath + '/chat/completions';
      const response = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
        headers: { authorization: 'Bearer ' + settings.LLM_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({
          model: settings.LLM_MODEL,
          messages: [{ role: 'user', content: 'Réponds uniquement en JSON avec la clé test et la valeur booléenne true.' }],
          response_format: { type: 'json_object' },
        }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new CheckProblem('Le point d’accès LLM a renvoyé un statut HTTP ' + response.status + '.');
      }
      llmAccess = true;
      const completion = z.object({
        choices: z.tuple([z.object({ message: z.object({ content: z.string() }) })]).rest(z.unknown()),
      }).parse(await response.json());
      z.strictObject({ test: z.literal(true) }).parse(JSON.parse(completion.choices[0].message.content));
    });
  } finally {
    await check(14, 'Fermeture de l’API Actual', async () => {
      try {
        if (!api) skip('Le SDK Actual n’a pas été chargé.');
        await api.shutdown();
      } finally {
        if (cacheDir) await rm(cacheDir, { recursive: true, force: true });
      }
    });
  }

  const statusOf = (number: number) => results.find((result) => result.number === number)?.status;
  const capability = (number: number) => statusOf(number) === 'PASS' ? 'yes' : statusOf(number) === 'FAIL' ? 'no' : 'untested';
  const fields = {
    NODE_VERSION: process.version,
    ACTUAL_API_VERSION: apiVersion,
    DOWNLOAD_SECONDS: downloadMs === undefined ? 'untested' : (downloadMs / 1000).toFixed(3),
    GETTAGS: statusOf(5) === 'SKIP' && ready ? 'no' : capability(5),
    TAGS_IN_NOTES: tagsInNotes,
    RUNQUERY_GROUP_BY_MONTH: groupBy,
    SPLITS_BEHAVIOR: splits,
    RUNBANKSYNC_ENABLE_BANKING: enableBanking,
    WRITE_REVERSIBLE: capability(12),
    LLM_STRUCTURED_OUTPUT: statusOf(13) === 'PASS' ? 'yes' : 'no',
    ACCESS_ACTUAL: statusOf(0) === 'PASS' ? 'ok' : 'ko',
    ACCESS_LLM: llmAccess ? 'ok' : 'ko',
  };
  const rawDir = join(toolDir, 'api-test-raw');
  await mkdir(rawDir, { recursive: true, mode: 0o700 });
  await writeFile(join(rawDir, 'report-' + randomUUID() + '.json'),
    JSON.stringify({ capabilities: fields, checks: results }, null, 2) + '\n',
    { mode: 0o600, flag: 'wx' },
  );
  const lines = [
    'STATUS: NOT_VALIDATED',
    '',
    '# Capacités de l’API Actual (résultat du J0)',
    '',
    ...Object.entries(fields).map(([field, value]) => field + ': ' + value),
    '',
    '## Conclusions pour l’app',
    '',
    '- Extraire les tags des notes selon la règle de CONTRATS.md.',
    groupBy === 'yes' ? '- Le regroupement mensuel ActualQL a été vérifié sur les données de test.'
      : '- Le regroupement mensuel reste à réaliser côté application tant que la capacité est non confirmée.',
    '- Fractionnements : ' + splits + '.',
    '- Vérifier ce rapport avant de valider le jalon J0.',
    '',
  ];
  await writeFile(resolve(toolDir, '../../docs/api-capabilities.md'), lines.join('\n'), 'utf8');
  process.exitCode = results.some((result) => result.status === 'FAIL') ? 1 : 0;
}

const args = process.argv.slice(2);
const usage = 'Utilisation : npm run api-test -- [--bank-sync] [--write]\n';
if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write(usage);
} else if (args.some((arg) => arg !== '--bank-sync' && arg !== '--write')) {
  process.stderr.write(usage);
  process.exitCode = 1;
} else {
  // The SDK emits warning and error details even with verbose disabled.
  for (const method of ['debug', 'error', 'info', 'log', 'warn'] as const) {
    console[method] = () => {};
  }
  try {
    await run(args);
  } catch {
    process.stderr.write('Impossible de terminer le diagnostic ou d’écrire ses rapports.\n');
    process.exitCode = 1;
  }
}
