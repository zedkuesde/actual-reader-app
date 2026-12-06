import { useEffect, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import Document from '@tiptap/extension-document';
import HardBreak from '@tiptap/extension-hard-break';
import Mention from '@tiptap/extension-mention';
import type { MentionNodeAttrs } from '@tiptap/extension-mention';
import Paragraph from '@tiptap/extension-paragraph';
import Text from '@tiptap/extension-text';
import { EditorContent, useEditor } from '@tiptap/react';
import type { SuggestionOptions, SuggestionProps } from '@tiptap/suggestion';
import { z } from 'zod';
import { dateRangeSchema } from '../../shared/src/actual.ts';
import type { PromptDoc } from '../../shared/src/card.ts';
import {
  deserializePrompt,
  mentionTriggers,
  serializePrompt,
} from '../../shared/src/prompt.ts';
import type { PromptMention, PromptPart } from '../../shared/src/prompt.ts';

type MentionKind = PromptMention['kind'];
type MetaKind = Exclude<MentionKind, 'period'>;
export type MentionCatalog = Record<MetaKind, PromptMention[]>;
type ActiveMenu = {
  kind: MentionKind;
  items: PromptMention[];
  index: number;
  command: (item: MentionNodeAttrs) => void;
};

const customAction = 'choose-custom-period';
const periods = [
  { kind: 'period', id: 'this_month', label: 'Ce mois-ci' },
  { kind: 'period', id: 'last_month', label: 'Mois précédent' },
  {
    kind: 'period',
    id: 'last_3_months',
    label: 'Trois mois complets précédents',
  },
  { kind: 'period', id: 'ytd', label: 'Depuis le début de l’année' },
  { kind: 'period', id: customAction, label: 'Dates personnalisées' },
] satisfies PromptMention[];
const triggers = {
  '#': 'tag',
  '@': 'period',
  '/': 'category',
  '+': 'account',
  '>': 'payee',
} as const;
const attributes = z.object({
  id: z.string().min(1),
  label: z.string(),
  mentionSuggestionChar: z.enum(['#', '@', '/', '+', '>']),
});

function normalize(text: string) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');
}

export function filterMentionItems(
  catalog: MentionCatalog,
  kind: MentionKind,
  query: string,
) {
  const options = kind === 'period' ? periods : catalog[kind];
  const search = normalize(query.trim());
  return options
    .filter(({ label }) => normalize(label).includes(search))
    .slice(0, 8);
}

function editorContent(prompt: PromptDoc): JSONContent {
  const paragraphs: JSONContent[] = [];
  let content: JSONContent[] = [];
  for (const part of deserializePrompt(prompt)) {
    if ('mention' in part) {
      const { id, label, kind } = part.mention;
      content.push({
        type: 'mention',
        attrs: { id, label, mentionSuggestionChar: mentionTriggers[kind] },
      });
      continue;
    }
    part.text.split('\n').forEach((line, index) => {
      if (index > 0) {
        paragraphs.push({ type: 'paragraph', content });
        content = [];
      }
      if (line) content.push({ type: 'text', text: line });
    });
  }
  paragraphs.push({ type: 'paragraph', content });
  return { type: 'doc', content: paragraphs };
}

function promptFromEditor(doc: JSONContent): PromptDoc {
  const parts: PromptPart[] = [];
  for (const [index, paragraph] of (doc.content ?? []).entries()) {
    if (index > 0) parts.push({ text: '\n' });
    for (const node of paragraph.content ?? []) {
      if (node.type === 'text' && node.text) parts.push({ text: node.text });
      if (node.type === 'hardBreak') parts.push({ text: '\n' });
      if (node.type !== 'mention') continue;
      const parsed = attributes.safeParse(node.attrs);
      if (parsed.success) {
        const { id, label, mentionSuggestionChar } = parsed.data;
        parts.push({
          mention: { kind: triggers[mentionSuggestionChar], id, label },
        });
      }
    }
  }
  return serializePrompt(parts);
}

function DatePicker({
  onApply,
  onClose,
}: {
  onApply: (value: MentionNodeAttrs) => void;
  onClose: () => void;
}) {
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [invalid, setInvalid] = useState(false);

  function apply() {
    if (!dateRangeSchema.safeParse({ start, end }).success) {
      setInvalid(true);
      return;
    }
    onApply({ id: `custom:${start}:${end}`, label: `Du ${start} au ${end}` });
  }

  return (
    <fieldset className="prompt-dates">
      <legend>Période personnalisée</legend>
      <div className="prompt-date-fields">
        <label>
          Début
          <input
            type="date"
            value={start}
            onChange={(event) => {
              setStart(event.target.value);
              setInvalid(false);
            }}
          />
        </label>
        <label>
          Fin
          <input
            type="date"
            value={end}
            onChange={(event) => {
              setEnd(event.target.value);
              setInvalid(false);
            }}
          />
        </label>
      </div>
      {invalid && (
        <p className="error" role="alert">
          Choisissez une date de fin égale ou postérieure à la date de début.
        </p>
      )}
      <div className="actions">
        <button type="button" onClick={apply}>
          Insérer la période
        </button>
        <button type="button" onClick={onClose}>
          Fermer le calendrier
        </button>
      </div>
    </fieldset>
  );
}

interface PromptEditorProps {
  initial: PromptDoc;
  catalog: MentionCatalog;
  onChange: (prompt: PromptDoc) => void;
}

export function PromptEditor({
  initial,
  catalog,
  onChange,
}: PromptEditorProps) {
  const menuRef = useRef<ActiveMenu | undefined>(undefined);
  const catalogRef = useRef(catalog);
  const [menu, setMenu] = useState<ActiveMenu>();
  const [picker, setPicker] = useState<{ insert: ActiveMenu['command'] }>();
  useEffect(() => {
    catalogRef.current = catalog;
  }, [catalog]);

  function show(next?: ActiveMenu) {
    menuRef.current = next;
    setMenu(next);
  }

  function choose(active: ActiveMenu, item: PromptMention) {
    if (item.kind === 'period' && item.id === customAction) {
      setPicker({ insert: active.command });
      show();
      return;
    }
    active.command({ id: item.id, label: item.label });
  }

  function suggestion(
    kind: MentionKind,
  ): Omit<SuggestionOptions<PromptMention, MentionNodeAttrs>, 'editor'> {
    return {
      char: mentionTriggers[kind],
      items: ({ query }) => filterMentionItems(catalogRef.current, kind, query),
      render: () => {
        const render = ({
          items,
          command,
        }: SuggestionProps<PromptMention, MentionNodeAttrs>) =>
          show({ kind, items, command, index: 0 });
        return {
          onStart: render,
          onUpdate: render,
          onExit: () => {
            if (menuRef.current?.kind === kind) show();
          },
          onKeyDown: ({ event }) => {
            const active = menuRef.current;
            if (!active || active.kind !== kind) return false;
            if (event.key === 'Escape') {
              show();
              return true;
            }
            if (!active.items.length) return false;
            if (event.key === 'Enter') {
              choose(active, active.items[active.index]);
              return true;
            }
            const direction =
              event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
            if (!direction) return false;
            const index =
              (active.index + direction + active.items.length) %
              active.items.length;
            show({ ...active, index });
            return true;
          },
        };
      },
    };
  }

  const editor = useEditor(
    {
      immediatelyRender: false,
      injectCSS: false,
      content: editorContent(initial),
      editorProps: {
        attributes: {
          class: 'prompt-input',
          role: 'textbox',
          'aria-label': 'Prompt',
          'aria-multiline': 'true',
          'aria-describedby': 'prompt-guide',
        },
      },
      extensions: [
        Document,
        Paragraph,
        Text,
        HardBreak,
        Mention.extend({ parseHTML: () => [] }).configure({
          HTMLAttributes: { class: 'prompt-mention' },
          suggestions: (Object.keys(mentionTriggers) as MentionKind[]).map(
            suggestion,
          ),
        }),
      ],
      onUpdate: ({ editor: current }) => {
        setPicker(undefined);
        onChange(promptFromEditor(current.getJSON()));
      },
    },
    [],
  );

  return (
    <div className="prompt">
      <span className="prompt-label">Prompt</span>
      <p className="muted" id="prompt-guide">
        # tags · @ périodes · / catégories · + comptes · &gt; bénéficiaires
      </p>
      <EditorContent editor={editor} />
      {menu && !picker && (
        <div
          className="prompt-suggestions"
          role="listbox"
          aria-label="Suggestions de mentions"
        >
          {menu.items.map((item, index) => (
            <button
              type="button"
              role="option"
              aria-selected={menu.index === index}
              key={item.id}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(menu, item)}
            >
              {mentionTriggers[item.kind]}
              {item.label}
            </button>
          ))}
          {!menu.items.length && (
            <span className="muted">Aucune suggestion.</span>
          )}
        </div>
      )}
      {picker && (
        <DatePicker
          onApply={(value) => {
            picker.insert(value);
            setPicker(undefined);
          }}
          onClose={() => setPicker(undefined)}
        />
      )}
    </div>
  );
}
