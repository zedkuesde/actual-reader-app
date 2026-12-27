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
import { makeReaderProxy } from './reader-proxy.ts';

test('configure les apports et ajuste le budget et les avances personnelles', async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), 'actual-reader-apports-'));
  let app: Awaited<ReturnType<typeof makeTestApp>> | undefined;
  let proxy: Awaited<ReturnType<typeof makeReaderProxy>> | undefined;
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
    proxy = await makeReaderProxy(url);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(proxy.url);
    await page.getByLabel('Nom', { exact: true }).fill(testName);
    await page.getByLabel('Mot de passe').fill(testPassword);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    const panel = page.getByRole('region', { name: 'Apports du mois' });
    await panel.getByLabel('Salaire de Lucas (€)').fill('2000');
    await panel.getByLabel('Salaire de Mathilde (€)').fill('1000');
    await panel.getByLabel('Compte commun').selectOption('demo-joint');
    await panel
      .getByRole('button', { name: 'Enregistrer les paramètres' })
      .click();
    await expect(panel.getByLabel('Budget mensuel retenu (€)')).toBeVisible();
    await panel.getByLabel('Budget mensuel retenu (€)').fill('1500');
    await panel.getByRole('button', { name: 'Enregistrer le budget' }).click();
    await expect(
      panel.getByText('Montant modifié', { exact: false }),
    ).toBeVisible();
    await panel.getByRole('button', { name: 'Modifier les salaires' }).click();
    await page
      .getByRole('dialog')
      .getByLabel('Salaire de Lucas (€)')
      .fill('2100');
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Enregistrer' })
      .click();
    await expect(panel.getByText('Lucas 67,75 %')).toBeVisible();
    await panel
      .getByRole('button', { name: 'Virement effectué' })
      .first()
      .click();
    await expect(panel.getByText('À jour', { exact: true })).toBeVisible();
    await page.reload();
    await expect(panel.getByText('À jour', { exact: true })).toBeVisible();
    await panel
      .getByRole('button', { name: 'Annuler la confirmation' })
      .click();
    await expect(
      panel.getByRole('button', { name: 'Virement effectué' }),
    ).toHaveCount(2);
    await panel.getByRole('button', { name: 'Détail par catégorie' }).click();
    await expect(panel.getByRole('table').getByText('Loyer')).toBeVisible();
    await panel.getByRole('button', { name: 'Ajouter une avance' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Montant (€)').fill('60');
    await dialog.getByLabel('Catégorie').selectOption('demo-groceries');
    await dialog.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(
      panel.getByRole('button', { name: 'Supprimer' }),
    ).toBeVisible();
    await page.reload();
    await expect(panel.getByText('Lucas 67,75 %')).toBeVisible();
    await expect(
      panel.getByRole('button', { name: 'Supprimer' }),
    ).toBeVisible();
    await panel.getByRole('button', { name: 'Supprimer' }).click();
    await expect(panel.getByRole('button', { name: 'Supprimer' })).toHaveCount(
      0,
    );
  } finally {
    await proxy?.close();
    await app?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('Couple masque le suivi historique des dépenses et remboursements', async ({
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
      page.getByText('Suivi des dépenses et remboursements'),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Suivre une dépense' }),
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Tableau de bord' }).click();
    await expect(
      page.getByRole('button', { name: 'Tableau de bord' }),
    ).toHaveAttribute('aria-current', 'page');
  } finally {
    await app?.close();
    await rm(directory, { recursive: true, force: true });
  }
});
