export function exactCents(value: FormDataEntryValue | null) {
  const match = /^(\d{1,14})(?:[.,](\d{1,2}))?$/.exec(
    String(value ?? '').trim(),
  );
  if (!match) return NaN;
  return Number(
    BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0')),
  );
}

export function decimal(cents: number | undefined) {
  if (cents === undefined) return '';
  const amount = BigInt(cents);
  return `${amount / 100n},${String(amount % 100n).padStart(2, '0')}`;
}
