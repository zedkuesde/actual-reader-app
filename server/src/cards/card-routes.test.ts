import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { expect, test } from 'vitest';
import { cardSchema, cardsSchema } from '../../../shared/src/card.ts';
import type { CardInput } from '../../../shared/src/card.ts';
import {
  authenticatedInject,
  makeTestApp,
} from '../../../fixtures/test-session.ts';
import { openAppDatabase } from './card-routes.ts';

const now = () => new Date('2025-02-01T10:00:00Z');
const input: CardInput = {
  title: 'Carte initiale',
  prompt: {
    text: 'Totaux fictifs',
    mentions: [{ kind: 'tag', id: 'courses', label: 'Courses' }],
  },
  spec: {
    kind: 'bar',
    measure: 'sum',
    direction: 'all',
    groupBy: 'category',
    filters: { tags: ['courses'], categories: [], payees: [], accounts: [] },
    period: { type: 'relative', value: 'last_month' },
  },
};

test('cards survive restart and invalid reorders leave the stored order intact', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'actual-reader-cards-'));
  const databaseFile = join(directory, 'app.sqlite');
  let app = await makeTestApp({ databaseFile, now, demo: true });

  try {
    let inject = await authenticatedInject(app);
    const empty = await inject('/api/cards');
    expect(empty.headers['x-actual-reader-demo']).toBe('true');
    expect(empty.json()).toEqual([]);
    const created = await inject({
      method: 'POST',
      url: '/api/cards',
      payload: input,
    });
    expect(created.statusCode).toBe(201);
    const first = cardSchema.parse(created.json());
    expect(first).toMatchObject({
      ...input,
      position: 0,
      createdAt: now().toISOString(),
    });

    const another = await inject({
      method: 'POST',
      url: '/api/cards',
      payload: { ...input, title: 'Carte suivante' },
    });
    const second = cardSchema.parse(another.json());
    expect(second.position).toBe(1);

    const edit = {
      ...input,
      title: 'Carte modifiée',
      spec: { ...input.spec, kind: 'table' },
    };
    const updated = await inject({
      method: 'PUT',
      url: `/api/cards/${first.id}`,
      payload: edit,
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      ...edit,
      id: first.id,
      position: 0,
    });

    for (const ids of [
      [first.id],
      [first.id, first.id],
      [first.id, 'missing'],
    ]) {
      const invalid = await inject({
        method: 'POST',
        url: '/api/cards/reorder',
        payload: { ids },
      });
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json().error.code).toBe('VALIDATION');
    }
    expect(
      cardsSchema
        .parse((await inject('/api/cards')).json())
        .map(({ id }) => id),
    ).toEqual([first.id, second.id]);

    const reordered = await inject({
      method: 'POST',
      url: '/api/cards/reorder',
      payload: { ids: [second.id, first.id] },
    });
    expect(reordered.statusCode).toBe(200);
    expect(
      cardsSchema
        .parse(reordered.json())
        .map(({ id, position }) => ({ id, position })),
    ).toEqual([
      { id: second.id, position: 0 },
      { id: first.id, position: 1 },
    ]);

    await app.close();
    app = await makeTestApp({ databaseFile, now });
    inject = await authenticatedInject(app);
    const reopened = cardsSchema.parse((await inject('/api/cards')).json());
    expect(reopened.map(({ title }) => title)).toEqual([
      'Carte suivante',
      'Carte modifiée',
    ]);
    expect(reopened[1].prompt).toEqual(input.prompt);
    expect(reopened[1].spec.kind).toBe('table');

    expect(
      (await inject({ method: 'DELETE', url: `/api/cards/${first.id}` }))
        .statusCode,
    ).toBe(204);
    const missing = await inject({
      method: 'DELETE',
      url: `/api/cards/${first.id}`,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe('NOT_FOUND');
    expect(cardsSchema.parse((await inject('/api/cards')).json())).toHaveLength(
      1,
    );
    const invalid = await inject({
      method: 'POST',
      url: '/api/cards',
      payload: { ...input, title: '' },
    });
    expect(invalid.statusCode).toBe(400);
  } finally {
    await app.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('a failed migration rolls back its schema changes and recorded versions', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'actual-reader-migration-'));
  const file = join(directory, 'app.sqlite');
  try {
    const initialized = openAppDatabase(file);
    const applied = initialized
      .prepare<[], { version: number }>(
        'SELECT version FROM schema_migrations ORDER BY version',
      )
      .all();
    initialized.close();
    const nextVersion = (applied.at(-1)?.version ?? 0) + 1;
    const migrations = join(directory, 'migrations');
    await mkdir(migrations);
    await writeFile(
      join(migrations, `${nextVersion}-probe.sql`),
      'CREATE TABLE rollback_probe (id INTEGER);',
    );
    await writeFile(
      join(migrations, `${nextVersion + 1}-invalid.sql`),
      'CREATE TABLE invalid (',
    );
    expect(() => openAppDatabase(file, migrations)).toThrow();

    const db = new Database(file);
    try {
      expect(
        db
          .prepare('SELECT version FROM schema_migrations ORDER BY version')
          .all(),
      ).toEqual(applied);
      expect(
        db
          .prepare('SELECT name FROM sqlite_master WHERE name = ?')
          .get('rollback_probe'),
      ).toBeUndefined();
    } finally {
      db.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
