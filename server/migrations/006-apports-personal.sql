CREATE TABLE personal_expenses (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payer TEXT NOT NULL CHECK (payer IN ('A', 'B')),
  category_id TEXT NOT NULL
);
