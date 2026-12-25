import type Database from 'better-sqlite3';
import { performance } from 'node:perf_hooks';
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
  private active?: Promise<boolean>;
  private stopped = false;

  constructor(
    private readonly db: Database.Database,
    private readonly actual: ActualService,
    private readonly now: () => Date = () => new Date(),
    private readonly bankSyncEnabled = false,
  ) {}

  start() {
    if (this.timer) return;
    this.stopped = false;
    this.timer = setInterval(() => void this.runNow(), intervalMs);
    this.timer.unref();
  }

  runNow() {
    if (this.active) return this.active;
    if (this.stopped) return Promise.resolve(false);
    this.active = this.runLogged().finally(() => {
      this.active = undefined;
    });
    return this.active;
  }

  async refreshOnOpen() {
    const now = this.now();
    const bankRow = this.db
      .prepare("SELECT value FROM settings WHERE key = 'bank_sync_at'")
      .get();
    const bankDate = bankRow
      ? z.object({ value: z.string() }).parse(bankRow).value
      : null;
    const age = this.bankSyncEnabled
      ? bankDate === null
        ? null
        : (now.getTime() - Date.parse(bankDate)) / 3_600_000
      : syncStatus(this.db, now).lastSyncAgeHours;
    if (age !== null && Number.isFinite(age) && age >= 0 && age <= 36)
      return this.bankSyncEnabled
        ? ('fresh' as const)
        : ('bank_disabled' as const);
    const success = await this.runNow();
    if (!success) return 'failed' as const;
    return this.bankSyncEnabled
      ? ('synced' as const)
      : ('bank_disabled' as const);
  }

  private async runLogged() {
    const startedAt = this.now().toISOString();
    const startedMs = performance.now();
    let id: number | bigint | undefined;
    let added = 0;
    try {
      id = this.db
        .prepare(
          "INSERT INTO sync_log (started_at, status) VALUES (?, 'running')",
        )
        .run(startedAt).lastInsertRowid;
      if (this.bankSyncEnabled) {
        added = await this.actual.runBankSync();
        await this.actual.sync();
      } else {
        await this.actual.sync();
      }
      this.db
        .prepare(
          "UPDATE sync_log SET finished_at = ?, status = 'success', added_count = ?, duration_ms = ? WHERE id = ?",
        )
        .run(
          this.now().toISOString(),
          added,
          Math.max(0, Math.round(performance.now() - startedMs)),
          id,
        );
      if (this.bankSyncEnabled) {
        this.db
          .prepare(
            "INSERT INTO settings (key, value) VALUES ('bank_sync_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
          )
          .run(this.now().toISOString());
      }
      return true;
    } catch {
      if (id !== undefined) {
        try {
          this.db
            .prepare(
              "UPDATE sync_log SET finished_at = ?, status = 'failed', added_count = ?, duration_ms = ?, details = 'Synchronisation indisponible' WHERE id = ?",
            )
            .run(
              this.now().toISOString(),
              added,
              Math.max(0, Math.round(performance.now() - startedMs)),
              id,
            );
        } catch {
          // A database failure must not create an unhandled timer rejection.
        }
      }
      return false;
    }
  }

  async stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.active;
  }
}
