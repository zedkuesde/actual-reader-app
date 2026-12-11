import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import {
  contributionResponseSchema,
  contributionSchema,
  coupleSettingsSchema,
  previewContribution,
  sharedExpenseSchema,
} from '../../../shared/src/couple.ts';
import { apportsSettingsSchema } from '../../../shared/src/apports.ts';
import type {
  CoupleSettings,
  SharedExpenseInput,
} from '../../../shared/src/couple.ts';

const valueSchema = z.object({ value: z.string() });
const historyRowSchema = z.object({ computed_json: z.string() });
const expenseRowSchema = z.object({
  transaction_id: z.string(),
  expense_date: z.string(),
  amount_cents: z.int(),
  share_ratio: z.int().nullable(),
  payer: z.string().nullable(),
  third_party: z.union([z.literal(0), z.literal(1)]),
  claim_cents: z.int().nullable(),
  settled_at: z.string().nullable(),
  note: z.string().nullable(),
});

function readExpense(raw: unknown) {
  const row = expenseRowSchema.parse(raw);
  const fields = {
    transactionId: row.transaction_id,
    date: row.expense_date,
    amountCents: row.amount_cents,
    settledAt: row.settled_at,
    note: row.note ?? undefined,
  };
  return sharedExpenseSchema.parse(
    row.third_party === 1
      ? { ...fields, kind: 'third_party', claimCents: row.claim_cents }
      : {
          ...fields,
          kind: 'shared',
          shareRatio: row.share_ratio,
          payer: row.payer,
        },
  );
}

export function coupleStore(db: Database.Database, now: () => Date) {
  const settings = db.prepare(
    "SELECT value FROM settings WHERE key = 'couple'",
  );
  const apportsSettings = db.prepare(
    "SELECT value FROM settings WHERE key = 'apports'",
  );
  const saveApports = db.prepare(
    "INSERT INTO settings (key, value) VALUES ('apports', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  );
  const upsert = db.prepare(`
    INSERT INTO settings (key, value) VALUES ('couple', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
  const expenses = db.prepare(
    'SELECT * FROM shared_expenses ORDER BY expense_date DESC, transaction_id',
  );
  const reports = db.prepare(`
    SELECT * FROM shared_expenses WHERE third_party = 0 AND settled_at IS NULL AND expense_date < ?
    ORDER BY expense_date, transaction_id
  `);
  const addExpense = db.prepare(`
    INSERT INTO shared_expenses (transaction_id, expense_date, amount_cents, share_ratio, payer, third_party, claim_cents, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(transaction_id) DO NOTHING
    RETURNING *
  `);
  const settle = db.prepare(`
    UPDATE shared_expenses SET settled_at = ? WHERE transaction_id = ? AND third_party = 0 AND settled_at IS NULL
  `);
  const receive = db.prepare(`
    UPDATE shared_expenses SET settled_at = COALESCE(settled_at, ?)
    WHERE transaction_id = ? AND third_party = 1 RETURNING *
  `);
  const snapshots = db.prepare(
    'SELECT computed_json FROM contributions ORDER BY month DESC',
  );
  const snapshot = db.prepare(`
    INSERT INTO contributions (id, month, computed_json, created_at) VALUES (?, ?, ?, ?)
  `);

  function getSettings() {
    const row = settings.get();
    if (row === undefined) return null;
    const apportsRow = apportsSettings.get();
    const saved = coupleSettingsSchema.parse(
      JSON.parse(valueSchema.parse(row).value),
    );
    if (apportsRow === undefined) return saved;
    const sharedSalaries = apportsSettingsSchema.parse(
      JSON.parse(valueSchema.parse(apportsRow).value),
    );
    return coupleSettingsSchema.parse({
      ...saved,
      salaryACents: sharedSalaries.salaryACents,
      salaryBCents: sharedSalaries.salaryBCents,
    });
  }

  function history() {
    return snapshots
      .all()
      .map((row) =>
        contributionSchema.parse(
          JSON.parse(historyRowSchema.parse(row).computed_json),
        ),
      );
  }

  function summary(month: string, lastAllowedMonth: string) {
    const existing = history();
    const recorded = existing.find((item) => item.month === month);
    const current = getSettings();
    const contribution =
      recorded ??
      (current
        ? previewContribution(
            month,
            current,
            reports.all(`${month}-01`).map(readExpense),
          )
        : null);
    return contributionResponseSchema.parse({
      contribution,
      history: existing,
      canConfirm: Boolean(
        current &&
        !recorded &&
        month <= lastAllowedMonth &&
        (!existing[0] || existing[0].month < month),
      ),
    });
  }

  const confirm = db.transaction((month: string, lastAllowedMonth: string) => {
    const view = summary(month, lastAllowedMonth);
    if (view.contribution?.confirmedAt) return { view, created: false };
    if (!view.canConfirm || !view.contribution) return null;
    const confirmedAt = now().toISOString();
    const saved = contributionSchema.parse({
      ...view.contribution,
      confirmedAt,
    });
    snapshot.run(randomUUID(), month, JSON.stringify(saved), confirmedAt);
    for (const id of saved.expenseIds) {
      if (settle.run(confirmedAt, id).changes !== 1)
        throw new Error('Pending expense changed');
    }
    return {
      view: contributionResponseSchema.parse({
        contribution: saved,
        history: [saved, ...view.history],
        canConfirm: false,
      }),
      created: true,
    };
  });

  return {
    getSettings,
    setSettings(input: CoupleSettings) {
      upsert.run(JSON.stringify(input));
      const current = apportsSettings.get();
      if (current !== undefined) {
        const shared = apportsSettingsSchema.parse(
          JSON.parse(valueSchema.parse(current).value),
        );
        saveApports.run(
          JSON.stringify({
            ...shared,
            salaryACents: input.salaryACents,
            salaryBCents: input.salaryBCents,
          }),
        );
      }
      return getSettings();
    },
    expenses: () => expenses.all().map(readExpense),
    addExpense(input: SharedExpenseInput, amountCents: number) {
      const shared = input.kind === 'shared';
      const row = addExpense.get(
        input.transactionId,
        input.date,
        amountCents,
        shared ? input.shareRatio : null,
        shared ? input.payer : null,
        shared ? 0 : 1,
        shared ? null : input.claimCents,
        input.note || null,
      );
      return row === undefined ? null : readExpense(row);
    },
    markReceived(id: string) {
      const row = receive.get(now().toISOString(), id);
      return row === undefined ? null : readExpense(row);
    },
    summary,
    confirm: confirm.immediate,
  };
}
