CREATE TABLE apports_transfers (
  month TEXT NOT NULL,
  person TEXT NOT NULL CHECK (person IN ('A', 'B')),
  amount_cents INTEGER NOT NULL,
  confirmed_at TEXT NOT NULL,
  PRIMARY KEY (month, person)
);
