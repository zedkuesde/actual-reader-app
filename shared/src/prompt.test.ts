import { expect, test } from 'vitest';
import {
  deserializePrompt,
  displayPromptText,
  serializePrompt,
  specFromMentions,
} from './prompt.ts';
import type { PromptPart } from './prompt.ts';

test('prompt text preserves escaped markers, Unicode, duplicate labels and paragraphs', () => {
  const parts: PromptPart[] = [
    { text: 'Comparer [à la main] [[0]] \\ puis ' },
    { mention: { kind: 'tag', id: 'courses', label: 'Courses' } },
    { text: ' et\nchez ' },
    { mention: { kind: 'payee', id: 'fictif', label: 'Courses' } },
    { text: ' [[12]]' },
  ];
  const stored = serializePrompt(parts);
  expect(deserializePrompt(stored)).toEqual(parts);
  expect(serializePrompt(deserializePrompt(stored))).toEqual(stored);
  expect(displayPromptText(stored)).toBe(
    'Comparer [à la main] [[0]] \\ puis #Courses et\nchez >Courses [[12]]',
  );
  const unrecognized = { ...stored, text: `${stored.text} [[200]]` };
  expect(displayPromptText(unrecognized)).toMatch(/\[\[200\]\]$/);
});

test('plain and historical prompts render their original text', () => {
  const text = '[[actual-reader-mentions:v1]]\nUne note littérale [[0]]';
  expect(serializePrompt([{ text }])).toEqual({ text, mentions: [] });
  expect(displayPromptText({ text, mentions: [] })).toBe(text);
  expect(
    deserializePrompt({
      text: 'Une note historique',
      mentions: [{ kind: 'tag', id: 'courses', label: 'Courses' }],
    }),
  ).toEqual([{ text: 'Une note historique' }]);
});

test('QuerySpec considers every structured mention and uses the last valid period', () => {
  const doc = {
    text: 'Ne pas déduire #hors-sujet, une moyenne ou une période de cette phrase.',
    mentions: [
      { kind: 'tag', id: 'commun', label: 'commun' },
      { kind: 'category', id: 'cat', label: 'Courses' },
      { kind: 'account', id: 'acct', label: 'Commun' },
      { kind: 'payee', id: 'payee', label: 'Magasin' },
      { kind: 'period', id: 'last_month', label: 'Mois précédent' },
      { kind: 'tag', id: 'commun', label: 'commun' },
      {
        kind: 'period',
        id: 'custom:2025-01-31:2025-02-01',
        label: 'Deux jours',
      },
    ],
  } as const;
  expect(
    specFromMentions({ ...doc, mentions: [...doc.mentions] }, 'line'),
  ).toEqual({
    kind: 'line',
    measure: 'sum',
    direction: 'all',
    filters: {
      tags: ['commun'],
      categories: ['cat'],
      accounts: ['acct'],
      payees: ['payee'],
    },
    period: { type: 'custom', start: '2025-01-31', end: '2025-02-01' },
    groupBy: 'month',
  });
  expect(
    specFromMentions({ text: doc.text, mentions: [] }, 'stat'),
  ).toMatchObject({
    filters: { tags: [], categories: [], accounts: [], payees: [] },
    period: { type: 'relative', value: 'this_month' },
    groupBy: null,
  });
  expect(specFromMentions({ text: '', mentions: [] }, 'donut').groupBy).toBe(
    'category',
  );
  expect(() =>
    specFromMentions(
      {
        text: '',
        mentions: [
          {
            kind: 'period',
            id: 'custom:2025-02-02:2025-01-31',
            label: 'Deux dates',
          },
        ],
      },
      'stat',
    ),
  ).toThrow();
});
