import {
  MENTION_GROUP_LABELS,
  MENTION_GROUPS,
  mentionGroupId,
  type MentionGroup,
  type SpacePerson,
} from '@tramaki/shared';
import { Mention } from '@tramaki/shared/editor';
import { PluginKey } from '@tiptap/pm/state';
import { Suggestion, type SuggestionOptions } from '@tiptap/suggestion';
import type { Locale } from '../i18n/locale';
import { fold } from './page-links';

/** Quem pode ser citado: uma pessoa ou um grupo (com a explicação ao lado). */
export interface MentionTarget extends SpacePerson {
  note?: string;
}

/** Pessoas e, depois delas, os grupos no idioma da tela. */
export function mentionTargets(
  people: SpacePerson[],
  locale: Locale,
  notes: Record<MentionGroup, string>,
): MentionTarget[] {
  const groups = MENTION_GROUPS.map((group) => ({
    id: mentionGroupId(group),
    name: MENTION_GROUP_LABELS[locale][group],
    note: notes[group],
  }));
  return [...people, ...groups];
}

/** O nó `mention` do shared com as sugestões ao digitar `@` (ADR 0028). O schema é o mesmo. */
export function mentionExtension(
  suggestion: Omit<SuggestionOptions<MentionTarget, MentionTarget>, 'editor'>,
) {
  return Mention.extend({
    addProseMirrorPlugins() {
      return [
        // Só no começo da linha ou depois de espaço (o padrão), para não abrir em emails.
        Suggestion<MentionTarget, MentionTarget>({
          editor: this.editor,
          pluginKey: new PluginKey('mentionSuggestion'),
          char: '@',
          ...suggestion,
        }),
      ];
    },
  });
}

/** Busca sem diferenciar maiúsculas nem acentos, no começo de qualquer parte do nome. */
export function matchPeople<T extends SpacePerson>(people: T[], query: string, limit = 8): T[] {
  const needle = fold(query.trim());
  return people.filter((person) => ` ${fold(person.name)}`.includes(` ${needle}`)).slice(0, limit);
}
