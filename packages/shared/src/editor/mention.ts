import { mergeAttributes, Node, type JSONContent } from '@tiptap/core';
import { MENTION_GROUP_LABELS, mentionGroupNamed, mentionGroupOf } from '../mention-group.ts';

/**
 * Menção a uma pessoa ou a um grupo (`group:all`) do workspace (ADR 0028). Nó inline atômico: guarda o id da pessoa; `label` é o
 * nome dela no momento (o server atualiza ao salvar a revisão) e vira `@[Nome]` no Markdown.
 */
export const Mention = Node.create({
  name: 'mention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      userId: { default: null },
      label: { default: '' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-mention]',
        getAttrs: (dom) => ({
          userId: dom.getAttribute('data-mention'),
          label: (dom.textContent ?? '').replace(/^@/, ''),
        }),
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-mention': node.attrs['userId'],
        class: 'tramaki-mention',
      }),
      `@${String(node.attrs['label'])}`,
    ];
  },

  renderText({ node }) {
    return `@${String(node.attrs['label'])}`;
  },
});

/** `@[Nome]`: os colchetes marcam onde o nome termina. */
export function mentionMarkdown(label: string): string {
  return `@[${label.replace(/[\\[\]]/g, '\\$&')}]`;
}

/** Pessoas e grupos mencionados no documento (id → nome guardado), na ordem em que aparecem. */
export function collectMentions(doc: JSONContent): Map<string, string> {
  const people = new Map<string, string>();
  const visit = (node: JSONContent) => {
    const userId = node.attrs?.['userId'];
    if (node.type === 'mention' && typeof userId === 'string' && userId && !people.has(userId))
      people.set(userId, String(node.attrs?.['label'] ?? ''));
    node.content?.forEach(visit);
  };
  visit(doc);
  return people;
}

/**
 * Cópia do documento com o nome atual de cada pessoa; quem não está em `names` fica como está. Grupo
 * sempre fica com um dos nomes dele, seja o que for que o cliente mandou.
 */
export function withMentionLabels(doc: JSONContent, names: Map<string, string>): JSONContent {
  const visit = (node: JSONContent): JSONContent => {
    const userId = node.attrs?.['userId'];
    if (node.type === 'mention' && typeof userId === 'string') {
      const group = mentionGroupOf(userId);
      if (group && mentionGroupNamed(String(node.attrs?.['label'] ?? '')) !== group)
        return { ...node, attrs: { ...node.attrs, label: MENTION_GROUP_LABELS['pt-BR'][group] } };
      if (names.has(userId)) return { ...node, attrs: { ...node.attrs, label: names.get(userId) } };
    }
    return node.content ? { ...node, content: node.content.map(visit) } : node;
  };
  return visit(doc);
}
