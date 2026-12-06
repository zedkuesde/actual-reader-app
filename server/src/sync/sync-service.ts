import type Database from 'better-sqlite3';
import { z } from 'zod';
import type { ActualService } from '../actual/actual-service.ts';

const daySchema = z.iso.date();
const consentKey = 'bank_consent_date';
const dayMs = 24 * 60 * 60 * 1000;
const intervalMs = 24 * dayMs;
const consentRowSchema = z.object({ value: z.string() });
const syncRowSchema = z.object({ finished_at: z.string() });

function utcDay(date: Date) {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function syncStatus(db: Database.Database, now: Date) {
  const latest = db
    .prepare(
      "SELECT finished_at FROM sync_log WHERE status = 'success' ORDER BY finished_at DESC LIMIT 1",
    )
    .get();
  const lastSyncAgeHours = latest
    ? Math.max(
        0,
        (now.getTime() - Date.parse(syncRowSchema.parse(latest).finished_at)) /
          3_600_000,
      )
    : null;
  const consent = db
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(consentKey);
  const consentDate = consent
    ? daySchema.parse(consentRowSchema.parse(consent).value)
    : null;
  const consentDaysLeft = consentDate
    ? Math.ceil(
        (Date.parse(`${consentDate}T00:00:00.000Z`) +
          90 * dayMs -
          utcDay(now)) /
          dayMs,
      )
    : null;
  return { lastSyncAgeHours, consentDaysLeft };
}

export function setConsentDate(db: Database.Database, date: string) {
  const value = daySchema.parse(date);
  db.prepare(
    `
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `,
  ).run(consentKey, value);
  return value;
}

export class SyncScheduler {
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;
  private stopped = false;

  constructor(
    private readonly db: Database.Database,
    private readonly actual: ActualService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  start() {
    if (this.timer) return;
    this.stopped = false;
    this.timer = setInterval(() => void this.runNow(), intervalMs);
    this.timer.unref();
  }

  runNow() {
    if (this.active) return this.active;
    if (this.stopped) return Promise.resolve();
    this.active = this.runLogged().finally(() => {
      this.active = undefined;
    });
    return this.active;
  }

  private async runLogged() {
    const startedAt = this.now().toISOString();
    let id: number | bigint | undefined;
    try {
      id = this.db
        .prepare(
          "INSERT INTO sync_log (started_at, status) VALUES (?, 'running')",
        )
        .run(startedAt).lastInsertRowid;
      await this.actual.runBankSync();
      this.db
        .prepare(
          "UPDATE sync_log SET finished_at = ?, status = 'success' WHERE id = ?",
        )
        .run(this.now().toISOString(), id);
    } catch {
      if (id !== undefined) {
        try {
          this.db
            .prepare(
              "UPDATE sync_log SET finished_at = ?, status = 'failed', details = 'Synchronisation indisponible' WHERE id = ?",
            )
            .run(this.now().toISOString(), id);
        } catch {
          // A database failure must not create an unhandled timer rejection.
        }
      }
    }
  }

  async stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.active;
  }
}
