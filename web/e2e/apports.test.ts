import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { build } from 'vite';
import {
  makeTestApp,
  testName,
  testPassword,
} from '../../fixtures/test-session.ts';
import { FakeActualClient } from '../../server/src/actual/fake-actual-client.ts';
import { createActualFixture } from '../../fixtures/actual-fixture.ts';

test('configure les apports, affiche le détail et active la déduction du solde', async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), 'actual-reader-apports-'));
  let app: Awaited<ReturnType<typeof makeTestApp>> | undefined;
  try {
    const webRoot = join(directory, 'web');
    await build({
      root: fileURLToPath(new URL('../', import.meta.url)),
      logLevel: 'error',
      build: { outDir: webRoot },
    });
    app = await makeTestApp({
      databaseFile: join(directory, 'app.sqlite'),
      serveWeb: true,
      webRoot,
      makeActualClient: () => new FakeActualClient(createActualFixture()),
      demo: true,
    });
    const url = await app.listen({ host: '127.0.0.1', port: 0 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url);
    await page.getByLabel('Nom', { exact: true }).fill(testName);
    await page.getByLabel('Mot de passe').fill(testPassword);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.getByRole('button', { name: 'Couple', exact: true }).click();
    await page.getByText('Paramètres du couple').click();
    await page.getByLabel('Salaire de Lucas (€)').fill('2000');
    await page.getByLabel('Salaire de Mathilde (€)').fill('1000');
    await page.getByLabel('Compte commun').selectOption('demo-joint');
    await page
      .getByLabel('Catégorie Income de Lucas')
      .selectOption('demo-income-a');
    await page
      .getByLabel('Catégorie Income de Mathilde')
      .selectOption('demo-income-b');
    await page
      .getByRole('region', { name: 'Apports du mois' })
      .getByRole('button', { name: 'Enregistrer les paramètres' })
      .click();
    await expect(page.getByText(/Moyenne sur 3 mois/)).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Couple', exact: true }).click();
    await page.getByText('Paramètres du couple').click();
    await expect(page.getByLabel('Salaire de Lucas (€)')).toHaveValue(
      '2000,00',
    );
    await expect(page.getByText(/Moyenne sur 3 mois/)).toBeVisible();
    await page.getByLabel('Salaire de Lucas (€)').fill('2100');
    await page
      .getByRole('region', { name: 'Apports du mois' })
      .getByRole('button', { name: 'Enregistrer les paramètres' })
      .click();
    await expect(
      page.getByText(/Ratio des salaires : Lucas 67,75 %/),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Détail' }).click();
    await expect(page.getByRole('table').getByText('Loyer')).toBeVisible();
    await page.getByLabel('Déduire le solde courant').check();
    await expect(page.getByLabel('Déduire le solde courant')).toBeChecked();
  } finally {
    await app?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('désactive le calcul quand aucune dépense historique ne permet une moyenne', async ({
  page,
}) => {
  const directory = await mkdtemp(
    join(tmpdir(), 'actual-reader-apports-empty-'),
  );
  let app: Awaited<ReturnType<typeof makeTestApp>> | undefined;
  try {
    const webRoot = join(directory, 'web');
    await build({
      root: fileURLToPath(new URL('../', import.meta.url)),
      logLevel: 'error',
      build: { outDir: webRoot },
    });
    const fixture = createActualFixture();
    const currentMonth = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
    })
      .format(new Date())
      .slice(0, 7);
    fixture.transactions = fixture.transactions.filter(
      (transaction) => transaction.date >= `${currentMonth}-01`,
    );
    app = await makeTestApp({
      databaseFile: join(directory, 'app.sqlite'),
      serveWeb: true,
      webRoot,
      makeActualClient: () => new FakeActualClient(fixture),
      demo: true,
    });
    const url = await app.listen({ host: '127.0.0.1', port: 0 });
    await page.goto(url);
    await page.getByLabel('Nom', { exact: true }).fill(testName);
    await page.getByLabel('Mot de passe').fill(testPassword);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.getByRole('button', { name: 'Couple', exact: true }).click();
    await page.getByText('Paramètres du couple').click();
    await page.getByLabel('Salaire de Lucas (€)').fill('2000');
    await page.getByLabel('Salaire de Mathilde (€)').fill('1000');
    await page.getByLabel('Compte commun').selectOption('demo-joint');
    await page
      .getByLabel('Catégorie Income de Lucas')
      .selectOption('demo-income-a');
    await page
      .getByLabel('Catégorie Income de Mathilde')
      .selectOption('demo-income-b');
    await page
      .getByRole('region', { name: 'Apports du mois' })
      .getByRole('button', { name: 'Enregistrer les paramètres' })
      .click();
    await expect(
      page.getByRole('region', { name: 'Apports du mois' }),
    ).toContainText('Pas assez de données');
    await expect(page.getByRole('button', { name: 'Calculer' })).toHaveCount(0);
  } finally {
    await app?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('Couple retire la contribution mensuelle et mène au tableau de bord pour suivre une dépense', async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), 'actual-reader-couple-'));
  let app: Awaited<ReturnType<typeof makeTestApp>> | undefined;
  try {
    const webRoot = join(directory, 'web');
    await build({
      root: fileURLToPath(new URL('../', import.meta.url)),
      logLevel: 'error',
      build: { outDir: webRoot },
    });
    app = await makeTestApp({
      databaseFile: join(directory, 'app.sqlite'),
      serveWeb: true,
      webRoot,
      makeActualClient: () => new FakeActualClient(createActualFixture()),
      demo: true,
    });
    const url = await app.listen({ host: '127.0.0.1', port: 0 });
    await page.goto(url);
    await page.getByLabel('Nom', { exact: true }).fill(testName);
    await page.getByLabel('Mot de passe').fill(testPassword);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await page.getByRole('button', { name: 'Couple', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Couple' })).toBeVisible();
    await expect(page.getByText('Contribution mensuelle')).toHaveCount(0);
    await expect(
      page.getByText(/dépenses communes et remboursements/),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Suivre une dépense' }).click();
    await expect(
      page.getByRole('button', { name: 'Tableau de bord' }),
    ).toHaveAttribute('aria-current', 'page');
  } finally {
    await app?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
