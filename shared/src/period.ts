import type { DateRange } from './actual.ts';
import type { QuerySpec } from './query-spec.ts';

const parisCalendar = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  calendar: 'iso8601',
  numberingSystem: 'latn',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function civilDate(year: number, month: number, day: number): string {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.toISOString().slice(0, 10);
}

function monthRange(
  year: number,
  firstMonth: number,
  lastMonth: number,
): DateRange {
  return {
    start: civilDate(year, firstMonth, 1),
    end: civilDate(year, lastMonth + 1, 0),
  };
}

export function resolvePeriod(
  period: QuerySpec['period'],
  now: Date,
): DateRange {
  if (period.type === 'custom') return { start: period.start, end: period.end };

  const parts = Object.fromEntries(
    parisCalendar.formatToParts(now).map(({ type, value }) => [type, value]),
  );
  const year = Number(parts.year);
  const month = Number(parts.month);

  switch (period.value) {
    case 'this_month':
      return monthRange(year, month, month);
    case 'last_month':
      return monthRange(year, month - 1, month - 1);
    case 'last_3_months':
      return monthRange(year, month - 3, month - 1);
    case 'ytd':
      return {
        start: civilDate(year, 1, 1),
        end: civilDate(year, month, Number(parts.day)),
      };
  }
}
