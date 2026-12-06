import { expect, test } from 'vitest';
import { resolvePeriod } from './period.ts';
import type { QuerySpec } from './query-spec.ts';

type RelativePeriod = Extract<QuerySpec['period'], { type: 'relative' }>;

test.each([
  ['this_month', '2024-12-31T23:15:00Z', '2025-01-01', '2025-01-31'],
  ['last_month', '2024-02-29T23:30:00Z', '2024-02-01', '2024-02-29'],
  ['last_3_months', '2024-02-29T23:30:00Z', '2023-12-01', '2024-02-29'],
  ['ytd', '2025-06-30T22:15:00Z', '2025-01-01', '2025-07-01'],
] satisfies [RelativePeriod['value'], string, string, string][])(
  '%s uses the civil calendar in Paris',
  (value, instant, start, end) => {
    expect(
      resolvePeriod({ type: 'relative', value }, new Date(instant)),
    ).toEqual({ start, end });
  },
);

test('a custom period keeps both dates unchanged', () => {
  expect(
    resolvePeriod(
      { type: 'custom', start: '2024-12-31', end: '2025-01-01' },
      new Date('2025-06-30T22:15:00Z'),
    ),
  ).toEqual({ start: '2024-12-31', end: '2025-01-01' });
});
