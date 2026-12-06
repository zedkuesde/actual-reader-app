import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import type { FastifyError, FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import {
  cardInputSchema,
  cardOrderSchema,
  cardSchema,
  cardsSchema,
} from '../../../shared/src/card.ts';
import type { CardInput } from '../../../shared/src/card.ts';
import { identifierSchema } from '../../../shared/src/actual.ts';

function migrationDirectory() {
  const directories = [
    new URL('../../migrations/', import.meta.url),
    new URL('../../../../server/migrations/', import.meta.url),
  ].map((url) => fileURLToPath(url));
  const directory = directories.find(existsSync);
  if (!directory) throw new Error('Migration directory is missing');
  return directory;
}

export function defaultDatabaseFile() {
  const fallback =
    process.env.NODE_ENV === 'production'
      ? '/data'
      : resolve(migrationDirectory(), '../../.actual-cache');
  const directory = z
    .string()
    .min(1)
    .default(fallback)
    .parse(process.env.DATA_DIR);
  return resolve(directory, 'app.sqlite');
}

export function openAppDatabase(
  file: string,
  directory = migrationDirectory(),
) {
  if (file !== ':memory:')
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const database = new Database(file);
  try {
    applyMigrations(database, directory);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

function applyMigrations(database: Database.Database, directory: string) {
  const migrations = readdirSync(directory)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const versionPattern = /^(\d+)-[a-z0-9-]+\.sql$/;
  const versions = migrations.map((file) => {
    const match = versionPattern.exec(file);
    if (!match) throw new Error('Invalid migration filename');
    return Number(match[1]);
  });
  if (new Set(versions).size !== versions.length)
    throw new Error('Duplicate migration version');

  database.transaction(() => {
    database.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY)',
    );
    const applied = database.prepare(
      'SELECT version FROM schema_migrations WHERE version = ?',
    );
    const record = database.prepare(
      'INSERT INTO schema_migrations (version) VALUES (?)',
    );
    const ordered = migrations
      .map((file, index) => ({ file, version: versions[index] }))
      .sort((a, b) => a.version - b.version);
    for (const { file, version } of ordered) {
      if (applied.get(version)) continue;
      database.exec(readFileSync(join(directory, file), 'utf8'));
      record.run(version);
    }
  })();
}

const rowSchema = z.object({
  id: z.string(),
  title: z.string(),
  prompt_json: z.string(),
  spec_json: z.string(),
  position: z.int(),
  created_at: z.string(),
  updated_at: z.string(),
});
const idParams = z.strictObject({ id: identifierSchema });

function readCard(data: unknown) {
  const row = rowSchema.parse(data);
  return cardSchema.parse({
    id: row.id,
    title: row.title,
    prompt: JSON.parse(row.prompt_json),
    spec: JSON.parse(row.spec_json),
    position: row.position,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function storedInput(input: CardInput) {
  return [
    input.title,
    JSON.stringify(input.prompt),
    JSON.stringify(input.spec),
  ] as const;
}

const errors = {
  VALIDATION: {
    status: 400,
    message: 'Les données de la carte sont invalides.',
  },
  NOT_FOUND: { status: 404, message: 'Cette carte est introuvable.' },
  ACTUAL_UNAVAILABLE: {
    status: 503,
    message: 'Les cartes sont momentanément indisponibles.',
  },
} as const;

function sendError(reply: FastifyReply, code: keyof typeof errors) {
  const { status, message } = errors[code];
  return reply.code(status).send({ error: { code, message } });
}

export function registerCardRoutes(
  app: FastifyInstance,
  db: Database.Database,
  now: () => Date,
  demo: boolean,
) {
  const list = db.prepare('SELECT * FROM cards ORDER BY position, id');
  const create = db.prepare(`
    INSERT INTO cards (id, title, prompt_json, spec_json, position, created_at, updated_at)
    VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(position) + 1, 0) FROM cards), ?, ?)
    RETURNING *
  `);
  const update = db.prepare(`
    UPDATE cards SET title = ?, prompt_json = ?, spec_json = ?, updated_at = ?
    WHERE id = ? RETURNING *
  `);
  const remove = db.prepare('DELETE FROM cards WHERE id = ?');
  const position = db.prepare(
    'UPDATE cards SET position = ?, updated_at = ? WHERE id = ?',
  );
  const cards = () => cardsSchema.parse(list.all().map(readCard));
  const reorder = db.transaction((ids: string[]) => {
    const existing = new Set(cards().map(({ id }) => id));
    if (
      ids.length !== existing.size ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !existing.has(id))
    )
      return null;
    const time = now().toISOString();
    ids.forEach((id, index) => position.run(index, time, id));
    return cards();
  });
  const options = {
    errorHandler(error: FastifyError, _request: unknown, reply: FastifyReply) {
      const status = error.statusCode ?? 500;
      return sendError(
        reply,
        status >= 400 && status < 500 ? 'VALIDATION' : 'ACTUAL_UNAVAILABLE',
      );
    },
  };

  app.get('/api/cards', options, async (_request, reply) => {
    reply.header('X-Actual-Reader-Demo', String(demo));
    return cards();
  });

  app.post('/api/cards', options, async (request, reply) => {
    const parsed = cardInputSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 'VALIDATION');
    const time = now().toISOString();
    return reply
      .code(201)
      .send(
        readCard(
          create.get(randomUUID(), ...storedInput(parsed.data), time, time),
        ),
      );
  });

  app.put('/api/cards/:id', options, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    const body = cardInputSchema.safeParse(request.body);
    if (!params.success || !body.success) return sendError(reply, 'VALIDATION');
    const row = update.get(
      ...storedInput(body.data),
      now().toISOString(),
      params.data.id,
    );
    return row ? readCard(row) : sendError(reply, 'NOT_FOUND');
  });

  app.delete('/api/cards/:id', options, async (request, reply) => {
    const params = idParams.safeParse(request.params);
    if (!params.success) return sendError(reply, 'VALIDATION');
    return remove.run(params.data.id).changes
      ? reply.code(204).send()
      : sendError(reply, 'NOT_FOUND');
  });

  app.post('/api/cards/reorder', options, async (request, reply) => {
    const parsed = cardOrderSchema.safeParse(request.body);
    if (!parsed.success) return sendError(reply, 'VALIDATION');
    return reorder(parsed.data.ids) ?? sendError(reply, 'VALIDATION');
  });
}
