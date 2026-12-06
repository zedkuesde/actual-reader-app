import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { build } from 'vite';
import { createActualFixture } from '../../fixtures/actual-fixture.ts';
import {
  makeTestApp,
  testName,
  testPassword,
} from '../../fixtures/test-session.ts';
import { FakeActualClient } from '../../server/src/actual/fake-actual-client.ts';

test('gérer les cartes et épingler une question depuis le tableau de bord', async ({
  page,
}) => {
  const directory = await mkdtemp(join(tmpdir(), 'actual-reader-playwright-'));
  let app: Awaited<ReturnType<typeof makeTestApp>> | undefined;
  try {
    const webRoot = join(directory, 'web');
    await build({
      root: fileURLToPath(new URL('../', import.meta.url)),
      logLevel: 'error',
      build: { outDir: webRoot },
    });
    const fixture = createActualFixture();
    fixture.transactions.push(
      ...Array.from({ length: 51 }, (_, index) => ({
        id: `demo-page-${String(index).padStart(2, '0')}`,
        date: '2025-03-02',
        amountCents: -100,
        accountId: 'demo-joint',
        categoryId: null,
        payeeId: null,
        notes: '',
      })),
    );
    app = await makeTestApp({
      databaseFile: join(directory, 'app.sqlite'),
      serveWeb: true,
      webRoot,
      makeActualClient: () => new FakeActualClient(fixture),
      now: () => new Date('2025-03-10T12:00:00Z'),
      demo: true,
    });
    const url = await app.listen({ host: '127.0.0.1', port: 0 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url);
    await expect(
      page.getByRole('heading', { name: 'Connexion' }),
    ).toBeVisible();
    await expect(page.locator('header')).toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    await page.getByLabel('Nom', { exact: true }).fill(testName);
    await page.getByLabel('Mot de passe').fill(testPassword);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByText('Mode démo')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Mode démo')).toBeVisible();
    await page.getByRole('button', { name: 'Ajouter une carte' }).click();
    await page.getByRole('textbox', { name: 'Titre' }).fill('Carte fictive');
    const prompt = page.getByRole('textbox', { name: 'Prompt', exact: true });
    await prompt.pressSequentially('Afficher #co');
    await page.getByRole('option', { name: '#commun', exact: true }).click();
    await prompt.pressSequentially('@');
    await page.getByRole('option', { name: '@Dates personnalisées' }).click();
    await page.getByLabel('Début', { exact: true }).fill('2024-12-31');
    await page.getByLabel('Fin', { exact: true }).fill('2025-02-01');
    await page.getByRole('button', { name: 'Insérer la période' }).click();
    await page.getByRole('button', { name: 'Générer', exact: true }).click();
    await expect(
      page.getByText('Somme du 2024-12-31 au 2025-02-01, avec 1 tag.'),
    ).toBeVisible();
    await expect(page.locator('.preview').getByRole('status')).toContainText(
      '7,34',
    );
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    const created = page.getByRole('article', {
      name: 'Carte fictive',
      exact: true,
    });
    await expect(created.getByRole('status')).toContainText('7,34');

    await created.getByRole('status').click();
    const transactions = page.getByRole('dialog', { name: 'Transactions' });
    await expect(transactions.getByRole('status')).toContainText('-7,34');
    await expect(
      transactions.getByRole('button', { name: 'Fermer' }),
    ).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(transactions).toHaveCount(0);
    await expect(
      created.getByRole('button', { name: 'Voir les transactions' }),
    ).toBeFocused();

    await created.getByRole('button', { name: 'Modifier' }).click();
    await expect(transactions).toHaveCount(0);
    await expect(prompt.locator('.prompt-mention')).toHaveText([
      '#commun',
      '@Du 2024-12-31 au 2025-02-01',
    ]);
    await page
      .getByRole('textbox', { name: 'Titre' })
      .fill('Carte fictive modifiée');
    const updated = page.getByRole('article', {
      name: 'Carte fictive modifiée',
    });
    for (const [kind, label, segment] of [
      ['bar', 'Graphique en barres', '.recharts-bar-rectangle path'],
      ['line', 'Courbe', 'circle.chart-segment'],
      ['donut', 'Graphique en anneau', '.recharts-pie-sector path'],
    ]) {
      await page.getByLabel('Type de carte').selectOption(kind);
      await page.getByRole('button', { name: 'Afficher l’aperçu' }).click();
      await expect(
        page.getByRole('img', { name: label }).locator('svg.recharts-surface'),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Enregistrer' }).click();
      const segmentShape = updated
        .getByRole('img', { name: label })
        .locator(segment)
        .first();
      await expect(segmentShape).toBeVisible();
      await segmentShape.dispatchEvent('click');
      await expect(transactions.getByRole('status')).toContainText('-12,34');
      await page.keyboard.press('Escape');
      await expect(transactions).toHaveCount(0);
      await updated.getByRole('button', { name: 'Modifier' }).click();
    }
    await page.getByLabel('Type de carte').selectOption('table');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await expect(updated.getByRole('table')).toContainText('Courses');
    const groceries = updated.getByRole('button', {
      name: 'Courses',
      exact: true,
    });
    await groceries.click();
    await expect(transactions.getByRole('status')).toContainText('-12,34');
    await expect(transactions.getByRole('table')).toContainText('2025-01-31');
    await expect(transactions.getByRole('table')).not.toContainText(
      '2025-02-01',
    );
    await transactions.getByLabel('Trier par').selectOption('amount_asc');
    await expect(transactions.getByRole('status')).toContainText('-12,34');
    await transactions.getByRole('button', { name: 'Fermer' }).click();
    await expect(transactions).toHaveCount(0);
    await expect(groceries).toBeFocused();
    await updated.getByText('JSON de la spécification').click();
    await expect(updated.locator('pre')).toContainText('"kind": "table"');
    await expect(updated.locator('pre')).toContainText('"commun"');

    await updated.getByRole('button', { name: 'Supprimer' }).click();
    await expect(transactions).toHaveCount(0);
    await expect(page.getByText('Aucune carte pour le moment.')).toBeVisible();
    await expect(updated).toHaveCount(0);
    await page.getByRole('button', { name: 'Prompt', exact: true }).click();
    const question = 'Somme du 2024-12-31 au 2025-02-01';
    await page
      .getByRole('textbox', { name: 'Question sur le budget' })
      .fill(question);
    await page.getByRole('button', { name: 'Poser la question' }).click();
    const answer = page.getByRole('region', { name: 'Réponse' });
    await expect(answer).toContainText('23,34');
    await answer.getByText('JSON de la spec exécutée').click();
    const executedSpec = await answer.locator('pre').textContent();
    expect(executedSpec).toContain('2024-12-31');
    await answer.getByRole('button', { name: 'Épingler' }).click();
    const pinned = page.getByRole('article', { name: question, exact: true });
    await expect(pinned.getByRole('status')).toContainText('23,34');
    await pinned.getByText('JSON de la spécification').click();
    expect(await pinned.locator('pre').textContent()).toBe(executedSpec);

    await page.getByRole('button', { name: 'Prompt', exact: true }).click();
    const pageQuestion = 'Nombre du 2025-03-01 au 2025-03-31';
    await page
      .getByRole('textbox', { name: 'Question sur le budget' })
      .fill(pageQuestion);
    await page.getByRole('button', { name: 'Poser la question' }).click();
    await expect(answer).toContainText('51');
    await answer.getByRole('button', { name: 'Épingler' }).click();
    await page
      .getByRole('article', { name: pageQuestion, exact: true })
      .getByRole('button', { name: 'Voir les transactions' })
      .click();
    const transactionRows = transactions.getByRole('table').locator('tbody tr');
    await expect(transactionRows).toHaveCount(50);
    await transactions.getByRole('button', { name: 'Suivante' }).click();
    await expect(transactionRows).toHaveCount(1);
    await expect(transactions.getByRole('status')).toContainText('51');
    await expect(
      transactions.getByRole('button', { name: 'Suivante' }),
    ).toBeDisabled();
    await transactions.getByRole('button', { name: 'Précédente' }).click();
    await expect(transactionRows).toHaveCount(50);
    await page.keyboard.press('Escape');

    await pinned.getByRole('button', { name: 'Voir les transactions' }).click();
    await transactions
      .getByRole('row')
      .filter({ hasText: '2025-01-31' })
      .getByRole('button', { name: 'Suivre cette dépense' })
      .click();
    await expect(
      page.getByRole('heading', { name: 'Couple', exact: true }),
    ).toBeFocused();
    await page.getByLabel('Salaire de A (€)').fill('2500');
    await page.getByLabel('Salaire de B (€)').fill('1500');
    await page.getByLabel('Charges communes du mois (€)').fill('2000');
    await page
      .getByRole('button', { name: 'Enregistrer les paramètres' })
      .click();
    await page.getByRole('button', { name: 'Enregistrer la dépense' }).click();
    await expect(
      page.getByText('Cette transaction est enregistrée.'),
    ).toBeVisible();
    await page.getByLabel('Mois', { exact: true }).fill('2025-02');
    await expect(page.getByText(/Report en faveur de A.*6,17/)).toBeVisible();
    await page.getByRole('button', { name: 'Confirmer le versement' }).click();
    await expect(
      page.getByText('Versement confirmé le 2025-03-10.'),
    ).toBeVisible();
    await expect(
      page.getByRole('rowheader', { name: '2025-02' }),
    ).toBeVisible();
    await page.getByLabel('Mois', { exact: true }).fill('2025-03');
    await expect(
      page.getByRole('button', { name: 'Confirmer le versement' }),
    ).toBeVisible();
    await expect(page.getByText(/Report en faveur de A/)).toHaveCount(0);

    await page.getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(
      page.getByRole('heading', { name: 'Connexion' }),
    ).toBeVisible();
  } finally {
    try {
      await app?.close();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
});
