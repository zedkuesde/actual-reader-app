// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { serializePrompt } from '../../shared/src/prompt.ts';
import { filterMentionItems, PromptEditor } from './prompt-editor.tsx';
import type { MentionCatalog } from './prompt-editor.tsx';

const catalog: MentionCatalog = {
  tag: [{ kind: 'tag', id: 'commun', label: 'commun' }],
  category: [{ kind: 'category', id: 'category', label: 'Courses' }],
  account: [{ kind: 'account', id: 'account', label: 'Épargne' }],
  payee: [{ kind: 'payee', id: 'payee', label: 'Commerce fictif' }],
};

test('mention menus filter the correct sources and offer a calendar', () => {
  expect(filterMentionItems(catalog, 'tag', 'COM')).toEqual(catalog.tag);
  expect(filterMentionItems(catalog, 'category', 'cour')).toEqual(
    catalog.category,
  );
  expect(filterMentionItems(catalog, 'account', 'epargne')).toEqual(
    catalog.account,
  );
  expect(filterMentionItems(catalog, 'payee', 'fictif')).toEqual(catalog.payee);
  expect(filterMentionItems(catalog, 'period', 'personnalise')).toEqual([
    expect.objectContaining({ kind: 'period', label: 'Dates personnalisées' }),
  ]);
  expect(filterMentionItems(catalog, 'tag', 'introuvable')).toEqual([]);
});

test('the TipTap component restores structured mentions in their original places', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const mount = document.createElement('div');
  document.body.append(mount);
  const root = createRoot(mount);
  const initial = serializePrompt([
    { text: 'Lire [[0]] ' },
    { mention: catalog.category[0] },
    { text: '\nPuis ' },
    { mention: catalog.account[0] },
  ]);
  const onChange = vi.fn();

  try {
    await act(async () =>
      root.render(
        <PromptEditor
          initial={initial}
          catalog={catalog}
          onChange={onChange}
        />,
      ),
    );
    const editor = mount.querySelector('[role="textbox"]');
    expect(editor?.getAttribute('aria-label')).toBe('Prompt');
    expect(
      [...editor!.querySelectorAll('p')].map((p) => p.textContent),
    ).toEqual(['Lire [[0]] /Courses', 'Puis +Épargne']);
    expect(
      [...editor!.querySelectorAll('.prompt-mention')].map((node) =>
        node.getAttribute('data-id'),
      ),
    ).toEqual(['category', 'account']);
    expect(document.head.querySelector('[data-tiptap-style]')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    mount.remove();
    vi.unstubAllGlobals();
  }
});
