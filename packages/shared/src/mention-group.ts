import type { Locale } from './locale.ts';
import { can } from './roles.ts';

/**
 * Menção a um grupo (ADR 0028): usa o mesmo nó e o mesmo `@[Nome]` da menção a uma pessoa, com
 * `group:<grupo>` no lugar do id. Só recebe aviso quem está no grupo e vê o space.
 */
export const MENTION_GROUPS = ['all', 'admins', 'reviewers'] as const;
export type MentionGroup = (typeof MENTION_GROUPS)[number];

export const MENTION_GROUP_LABELS: Record<Locale, Record<MentionGroup, string>> = {
  'pt-BR': { all: 'todos', admins: 'admins', reviewers: 'revisores' },
  en: { all: 'everyone', admins: 'admins', reviewers: 'reviewers' },
};

const PREFIX = 'group:';

export function mentionGroupId(group: MentionGroup): string {
  return `${PREFIX}${group}`;
}

/** Grupo do id de uma menção, ou null se for uma pessoa. */
export function mentionGroupOf(id: string): MentionGroup | null {
  return MENTION_GROUPS.find((group) => id === mentionGroupId(group)) ?? null;
}

/** Grupo com este nome, em qualquer idioma do app. */
export function mentionGroupNamed(label: string): MentionGroup | null {
  const name = label.toLowerCase();
  return (
    MENTION_GROUPS.find((group) =>
      Object.values(MENTION_GROUP_LABELS).some((labels) => labels[group] === name),
    ) ?? null
  );
}

/** Admins inclui o dono; revisores são todos os que podem aprovar uma publicação. */
export function inMentionGroup(role: string | null | undefined, group: MentionGroup): boolean {
  if (group === 'all') return true;
  return can(role, group === 'admins' ? 'workspace:manage' : 'promotion:approve');
}

/** Pedaço de um comentário em texto puro: texto ou menção (`@[Nome]`). */
export interface MentionPart {
  text: string;
  mention: boolean;
}

/** Separa as menções de um comentário em texto puro. */
export function splitMentions(text: string): MentionPart[] {
  const parts: MentionPart[] = [];
  let at = 0;
  for (const match of text.matchAll(/@\[((?:\\.|[^[\]\\])+)\]/g)) {
    if (match.index > at) parts.push({ text: text.slice(at, match.index), mention: false });
    parts.push({ text: match[1]!.replace(/\\(.)/g, '$1'), mention: true });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), mention: false });
  return parts;
}

/**
 * Ids citados num comentário, pelos nomes de quem vê o space. Nome repetido é ambíguo e fica de fora,
 * para não avisar a pessoa errada.
 */
export function mentionedIn(
  text: string,
  people: readonly { userId: string; name: string; role: string }[],
): Set<string> {
  const found = new Set<string>();
  for (const { text: name, mention } of splitMentions(text)) {
    if (!mention) continue;
    const same = people.filter((person) => person.name.toLowerCase() === name.toLowerCase());
    if (same.length === 1) found.add(same[0]!.userId);
    const group = same.length ? null : mentionGroupNamed(name);
    if (group)
      for (const person of people) if (inMentionGroup(person.role, group)) found.add(person.userId);
  }
  return found;
}
