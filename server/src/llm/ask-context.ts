import { querySpecSchema } from '../../../shared/src/query-spec.ts';
import type { QuerySpec } from '../../../shared/src/query-spec.ts';
import type { ActualService } from '../actual/actual-service.ts';
import type { QueryCatalog } from '../query/query-routes.ts';
import { askPlannerInputSchema } from './ask-plan.ts';
import type { AskFilterKind } from './ask-plan.ts';
import { maskSensitiveText } from './privacy.ts';
import type { ApportsSettings } from '../../../shared/src/apports.ts';

const triggers = { tag: '#', category: '/', account: '+', payee: '>' };
const aliasLimit = 32;

interface Entity {
  kind: AskFilterKind;
  id: string;
  label: string;
  forceIncome?: boolean;
}

interface Match {
  start: number;
  end: number;
  entity: Entity;
}

function fold(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

function foldWithPositions(text: string) {
  let normalized = '';
  let offset = 0;
  const positions: { start: number; end: number }[] = [];
  for (const character of text) {
    const part = fold(character);
    const end = offset + character.length;
    normalized += part;
    for (let index = 0; index < part.length; index++)
      positions.push({ start: offset, end });
    offset = end;
  }
  return { normalized, positions };
}

function redactQuestion(question: string, entities: Entity[]) {
  const source = question.normalize('NFC');
  const { normalized, positions } = foldWithPositions(source);
  const matches: Match[] = [];
  for (const entity of entities) {
    const label = fold(entity.label.trim());
    if (!label || !normalized.includes(label)) continue;
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}_-])${escaped}(?![\\p{L}\\p{N}_-])`,
      'gu',
    );
    for (const match of normalized.matchAll(pattern)) {
      const start = positions[match.index].start;
      const end = positions[match.index + label.length - 1].end;
      const prefix = source[start - 1];
      if (prefix === triggers[entity.kind]) {
        matches.push({ start: start - 1, end, entity });
      } else if (
        entity.kind === 'tag' &&
        /\btag\s+$/i.test(normalized.slice(0, match.index))
      ) {
        matches.push({ start, end, entity });
      } else if (
        entity.kind !== 'tag' &&
        label.length >= 2 &&
        !Object.values(triggers).includes(prefix)
      ) {
        matches.push({ start, end, entity });
      }
    }
  }

  matches.sort((a, b) => a.start - b.start || b.end - a.end);
  const aliases = new Map<string, Entity>();
  const aliasByEntity = new Map<string, string>();
  let cursor = 0;
  let redacted = '';
  for (let index = 0; index < matches.length;) {
    const first = matches[index++];
    if (first.start < cursor) continue;
    const replacements = new Set<string>();
    for (let match: Match | undefined = first; match;) {
      const { entity } = match;
      const key = `${entity.kind}:${entity.id}`;
      let id = aliasByEntity.get(key);
      if (!id && aliases.size < aliasLimit) {
        id = `${entity.kind}-${aliases.size + 1}`;
        aliasByEntity.set(key, id);
        aliases.set(id, entity);
      }
      if (id) replacements.add(id);
      const next = matches[index];
      match =
        next?.start === first.start && next.end === first.end
          ? matches[index++]
          : undefined;
    }
    redacted +=
      source.slice(cursor, first.start) +
      `[${Array.from(replacements).join(' ou ') || 'filtre omis'}]`;
    cursor = first.end;
  }
  redacted += source.slice(cursor);

  return {
    aliases,
    forceIncome: matches.some(({ entity }) => entity.forceIncome),
    input: askPlannerInputSchema.parse({
      question: maskSensitiveText(redacted),
      aliases: Array.from(aliases, ([id, { kind }]) => ({ id, kind })),
    }),
  };
}

export async function collectAskContext(
  actual: ActualService,
  question: string,
  apports?: ApportsSettings | null,
) {
  const [accounts, categories, payees, tags] = await Promise.all([
    actual.listAccounts(),
    actual.listCategories(),
    actual.listPayees(),
    actual.listTags(),
  ]);
  const catalog: QueryCatalog = { accounts, categories, payees, tags };
  const entities: Entity[] = [
    ...accounts.map(({ id, name }) => ({
      kind: 'account' as const,
      id,
      label: name,
    })),
    ...categories.map(({ id, name }) => ({
      kind: 'category' as const,
      id,
      label: name,
    })),
    ...(apports?.incomeCategoryAId
      ? [
          {
            kind: 'category' as const,
            id: apports.incomeCategoryAId,
            label: apports.nameA,
            forceIncome: true,
          },
        ]
      : []),
    ...(apports?.incomeCategoryBId
      ? [
          {
            kind: 'category' as const,
            id: apports.incomeCategoryBId,
            label: apports.nameB,
            forceIncome: true,
          },
        ]
      : []),
    ...payees.map(({ id, name }) => ({
      kind: 'payee' as const,
      id,
      label: name,
    })),
    ...tags.map(({ tag }) => ({ kind: 'tag' as const, id: tag, label: tag })),
  ];
  return { catalog, ...redactQuestion(question, entities) };
}

export function restoreAskSpec(
  spec: QuerySpec,
  aliases: ReadonlyMap<string, Entity>,
) {
  function restore(kind: AskFilterKind, ids: string[]) {
    return [
      ...new Set(
        ids.map((id) => {
          const entity = aliases.get(id);
          if (!entity || entity.kind !== kind)
            throw new Error('Invalid filter alias');
          return entity.id;
        }),
      ),
    ];
  }
  return querySpecSchema.parse({
    ...spec,
    filters: {
      accounts: restore('account', spec.filters.accounts),
      categories: restore('category', spec.filters.categories),
      payees: restore('payee', spec.filters.payees),
      tags: restore('tag', spec.filters.tags),
    },
  });
}
