import type { PromptDoc } from './card.ts';
import { querySpecSchema } from './query-spec.ts';
import type { QuerySpec } from './query-spec.ts';

export type PromptMention = PromptDoc['mentions'][number];
export type PromptPart = { text: string } | { mention: PromptMention };

export const mentionTriggers = {
  tag: '#',
  period: '@',
  category: '/',
  account: '+',
  payee: '>',
} as const satisfies Record<PromptMention['kind'], string>;

const markerVersion = '[[actual-reader-mentions:v1]]\n';

export function serializePrompt(parts: readonly PromptPart[]): PromptDoc {
  const mentions: PromptMention[] = [];
  const hasMentions = parts.some((part) => 'mention' in part);
  const text = parts
    .map((part) => {
      if ('text' in part) {
        return hasMentions
          ? part.text.replace(/[\\[]/g, (character) => `\\${character}`)
          : part.text;
      }
      const index = mentions.push(part.mention) - 1;
      return `[[${index}]]`;
    })
    .join('');
  return { text: hasMentions ? markerVersion + text : text, mentions };
}

export function deserializePrompt(doc: PromptDoc): PromptPart[] {
  if (!doc.mentions.length || !doc.text.startsWith(markerVersion)) {
    return [{ text: doc.text }];
  }
  const text = doc.text.slice(markerVersion.length);
  const parts: PromptPart[] = [];
  let from = 0;
  let literal = '';
  for (const match of text.matchAll(/\\([\\[])|\[\[(0|[1-9]\d*)\]\]/g)) {
    literal += text.slice(from, match.index);
    from = match.index + match[0].length;
    const mention = doc.mentions[Number(match[2])];
    if (mention) {
      if (literal) parts.push({ text: literal });
      parts.push({ mention });
      literal = '';
    } else {
      literal += match[1] ?? match[0];
    }
  }
  literal += text.slice(from);
  if (literal) parts.push({ text: literal });
  return parts;
}

export function displayPromptText(doc: PromptDoc) {
  return deserializePrompt(doc)
    .map((part) =>
      'text' in part
        ? part.text
        : mentionTriggers[part.mention.kind] + part.mention.label,
    )
    .join('');
}

export function defaultGroupBy(kind: QuerySpec['kind']): QuerySpec['groupBy'] {
  if (kind === 'stat') return null;
  return kind === 'line' ? 'month' : 'category';
}

function periodFromId(id: string): QuerySpec['period'] {
  const periodSchema = querySpecSchema.shape.period;
  const shortcut = periodSchema.safeParse({ type: 'relative', value: id });
  if (shortcut.success) return shortcut.data;
  const dates = /^custom:(\d{4}-\d{2}-\d{2}):(\d{4}-\d{2}-\d{2})$/.exec(id);
  return periodSchema.parse({
    type: 'custom',
    start: dates?.[1],
    end: dates?.[2],
  });
}

export function specFromMentions(
  doc: PromptDoc,
  kind: QuerySpec['kind'],
): QuerySpec {
  const filters = {
    tags: new Set<string>(),
    categories: new Set<string>(),
    accounts: new Set<string>(),
    payees: new Set<string>(),
  };
  const dimensions = {
    tag: 'tags',
    category: 'categories',
    account: 'accounts',
    payee: 'payees',
  } as const;
  let period: QuerySpec['period'] = { type: 'relative', value: 'this_month' };
  for (const { kind: mentionKind, id } of doc.mentions) {
    if (mentionKind === 'period') period = periodFromId(id);
    else filters[dimensions[mentionKind]].add(id);
  }
  return querySpecSchema.parse({
    kind,
    measure: 'sum',
    filters: {
      tags: [...filters.tags],
      categories: [...filters.categories],
      accounts: [...filters.accounts],
      payees: [...filters.payees],
    },
    period,
    groupBy: defaultGroupBy(kind),
  });
}
