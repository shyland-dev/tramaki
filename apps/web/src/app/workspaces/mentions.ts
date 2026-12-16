import type { SpacePerson } from '@tramaki/shared';
import { Mention } from '@tramaki/shared/editor';
import { PluginKey } from '@tiptap/pm/state';
import { Suggestion, type SuggestionOptions } from '@tiptap/suggestion';
import { fold } from './page-links';

/** O nó `mention` do shared com as sugestões ao digitar `@` (ADR 0028). O schema é o mesmo. */
export function mentionExtension(
  suggestion: Omit<SuggestionOptions<SpacePerson, SpacePerson>, 'editor'>,
) {
  return Mention.extend({
    addProseMirrorPlugins() {
      return [
        // Só no começo da linha ou depois de espaço (o padrão), para não abrir em emails.
        Suggestion<SpacePerson, SpacePerson>({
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
export function matchPeople(people: SpacePerson[], query: string, limit = 8): SpacePerson[] {
  const needle = fold(query.trim());
  return people.filter((person) => ` ${fold(person.name)}`.includes(` ${needle}`)).slice(0, limit);
}
