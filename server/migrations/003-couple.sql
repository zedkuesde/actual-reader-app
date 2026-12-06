CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE contributions (
  id TEXT PRIMARY KEY,
  month TEXT NOT NULL UNIQUE,
  computed_json TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE shared_expenses (
  transaction_id TEXT PRIMARY KEY,
  expense_date TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  share_ratio INTEGER CHECK (share_ratio BETWEEN 0 AND 10000),
  payer TEXT CHECK (payer IN ('A', 'B')),
  third_party INTEGER NOT NULL CHECK (third_party IN (0, 1)),
  claim_cents INTEGER CHECK (claim_cents > 0 AND claim_cents <= amount_cents),
  settled_at TEXT,
  note TEXT,
  CHECK (
    (third_party = 0 AND share_ratio IS NOT NULL AND payer IS NOT NULL AND claim_cents IS NULL)
    OR (third_party = 1 AND share_ratio IS NULL AND payer IS NULL AND claim_cents IS NOT NULL)
  )
) STRICT;
