import type { PromptDoc } from '../../../shared/src/card.ts';
import {
  deserializePrompt,
  mentionTriggers,
  specFromMentions,
} from '../../../shared/src/prompt.ts';
import type { PromptMention } from '../../../shared/src/prompt.ts';
import type { QuerySpec } from '../../../shared/src/query-spec.ts';
import type { ActualService } from '../actual/actual-service.ts';
import { maskSensitiveText } from './privacy.ts';

type FilterKind = Exclude<PromptMention['kind'], 'period'>;
type PromptProblemCode = 'VALIDATION' | 'UNKNOWN_TAG';

export class PromptInputProblem extends Error {
  readonly code: PromptProblemCode;

  constructor(code: PromptProblemCode, message: string) {
    super(message);
    this.code = code;
  }
}

export class LlmOutputProblem extends Error {}

function getExplicitPeriod(prompt: PromptDoc) {
  const mentions = prompt.mentions.filter(({ kind }) => kind === 'period');
  if (!mentions.length) return undefined;
  try {
    return specFromMentions({ text: '', mentions }, 'stat').period;
  } catch {
    throw new PromptInputProblem(
      'VALIDATION',
      'Une mention de période est invalide.',
    );
  }
}

async function validateIds(prompt: PromptDoc, actual: ActualService) {
  const uses = (kind: FilterKind) =>
    prompt.mentions.some((mention) => mention.kind === kind);
  const [tags, categories, accounts, payees] = await Promise.all([
    uses('tag') ? actual.listTags() : [],
    uses('category') ? actual.listCategories() : [],
    uses('account') ? actual.listAccounts() : [],
    uses('payee') ? actual.listPayees() : [],
  ]);
  const known = {
    tag: new Set(tags.map(({ tag }) => tag)),
    category: new Set(categories.map(({ id }) => id)),
    account: new Set(accounts.map(({ id }) => id)),
    payee: new Set(payees.map(({ id }) => id)),
  };
  for (const { kind, id } of prompt.mentions) {
    if (kind === 'period' || known[kind].has(id)) continue;
    if (kind === 'tag')
      throw new PromptInputProblem(
        'UNKNOWN_TAG',
        'Un tag sélectionné est inconnu.',
      );
    throw new PromptInputProblem(
      'VALIDATION',
      'Une mention sélectionnée est inconnue.',
    );
  }
}

export async function collectPromptContext(
  prompt: PromptDoc,
  actual: ActualService,
) {
  const period = getExplicitPeriod(prompt);
  await validateIds(prompt, actual);
  const byKind: Record<FilterKind, Map<string, string>> = {
    tag: new Map(),
    category: new Map(),
    account: new Map(),
    payee: new Map(),
  };
  const byAlias = new Map<string, string>();
  const mentions = prompt.mentions.map(({ kind, id }) => {
    if (kind === 'period') return { kind, id, label: id };
    const aliases = byKind[kind];
    let alias = aliases.get(id);
    if (!alias) {
      alias = `${kind}-${aliases.size + 1}`;
      aliases.set(id, alias);
      byAlias.set(alias, id);
    }
    return { kind, id: alias, label: alias };
  });
  const display = deserializePrompt(prompt)
    .map((part) => {
      if ('text' in part) {
        let text = part.text;
        for (const [alias, id] of byAlias) {
          if (id.length >= 12) text = text.replaceAll(id, alias);
        }
        return text;
      }
      const { kind, id } = part.mention;
      return (
        mentionTriggers[kind] + (kind === 'period' ? id : byKind[kind].get(id))
      );
    })
    .join('');
  const text = maskSensitiveText(display);
  return { text, mentions, byAlias, period };
}

export type PromptContext = Awaited<ReturnType<typeof collectPromptContext>>;

function equalPeriod(a: QuerySpec['period'], b: QuerySpec['period']) {
  if (a.type === 'relative')
    return b.type === 'relative' && a.value === b.value;
  return b.type === 'custom' && a.start === b.start && a.end === b.end;
}

export function restoreMentionIds(
  spec: QuerySpec,
  context: PromptContext,
): QuerySpec {
  if (context.period && !equalPeriod(context.period, spec.period)) {
    throw new LlmOutputProblem(
      'Respecte exactement la dernière période mentionnée.',
    );
  }
  function resolve(values: string[], kind: FilterKind) {
    const ids = new Set<string>();
    for (const alias of values) {
      const id = alias.startsWith(`${kind}-`)
        ? context.byAlias.get(alias)
        : undefined;
      if (!id)
        throw new LlmOutputProblem(
          'Un filtre contient un alias absent des mentions de sa dimension.',
        );
      ids.add(id);
    }
    return [...ids];
  }
  return {
    ...spec,
    filters: {
      tags: resolve(spec.filters.tags, 'tag'),
      categories: resolve(spec.filters.categories, 'category'),
      accounts: resolve(spec.filters.accounts, 'account'),
      payees: resolve(spec.filters.payees, 'payee'),
    },
  };
}
