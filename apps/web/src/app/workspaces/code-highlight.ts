import type { ShySelectOption } from '@shyland-dev/ui';
import { Extension } from '@tiptap/core';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { common, createLowlight } from 'lowlight';

/**
 * Syntax highlight dos blocos de código (issue #110). Só exibição: o nó continua o `codeBlock` do
 * schema compartilhado, com o atributo `language` (vira a cerca ```json no Markdown).
 * Sem linguagem escolhida, o highlight.js adivinha pelo conteúdo.
 */
export const lowlight = createLowlight(common);

/** Valor do seletor para "sem linguagem" (o highlight adivinha). */
export const AUTO_LANGUAGE = 'auto';

export const CODE_LANGUAGES: ShySelectOption[] = [
  { value: AUTO_LANGUAGE, label: 'Automático' },
  { value: 'plaintext', label: 'Texto puro' },
  ...(
    [
      ['bash', 'Bash / Shell'],
      ['c', 'C'],
      ['cpp', 'C++'],
      ['csharp', 'C#'],
      ['css', 'CSS'],
      ['diff', 'Diff'],
      ['go', 'Go'],
      ['graphql', 'GraphQL'],
      ['xml', 'HTML / XML'],
      ['ini', 'INI / TOML'],
      ['java', 'Java'],
      ['javascript', 'JavaScript'],
      ['json', 'JSON'],
      ['kotlin', 'Kotlin'],
      ['lua', 'Lua'],
      ['markdown', 'Markdown'],
      ['php', 'PHP'],
      ['python', 'Python'],
      ['ruby', 'Ruby'],
      ['rust', 'Rust'],
      ['scss', 'SCSS'],
      ['sql', 'SQL'],
      ['swift', 'Swift'],
      ['typescript', 'TypeScript'],
      ['yaml', 'YAML'],
    ] as const
  ).map(([value, label]) => ({ value, label })),
];

/**
 * No modo automático o highlight.js só escolhe entre estas: com todas, trechos curtos viram "CSS" ou
 * "INI" com frequência. Quem usa outra linguagem escolhe no seletor.
 */
const AUTO_SUBSET = [
  'json',
  'javascript',
  'typescript',
  'python',
  'bash',
  'sql',
  'xml',
  'yaml',
  'java',
  'go',
  'rust',
  'csharp',
  'php',
  'markdown',
];

const autoLowlight: typeof lowlight = {
  ...lowlight,
  highlightAuto: (value, options) =>
    lowlight.highlightAuto(value, { subset: AUTO_SUBSET, ...options }),
};

/** Bloco de código com highlight, no lugar do bloco simples do StarterKit. */
export const highlightedCodeBlock = CodeBlockLowlight.configure({
  lowlight: autoLowlight,
  defaultLanguage: null,
  // Tab indenta dentro do bloco em vez de tirar o foco do editor.
  enableTabIndentation: true,
});

/** JSON colado como texto (objeto ou lista): devolve o texto, ou null se não for JSON. */
export function pastedJson(text: string): string | null {
  const trimmed = text.trim();
  if (!/^[[{]/.test(trimmed)) return null;
  try {
    JSON.parse(trimmed);
    return trimmed;
  } catch {
    return null;
  }
}

/**
 * Colar um JSON fora de um bloco de código cria um bloco `json`; colar dentro de um bloco sem
 * linguagem marca o bloco como `json`.
 */
export const PasteJsonAsCode = Extension.create({
  name: 'pasteJsonAsCode',
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: new PluginKey('pasteJsonAsCode'),
        props: {
          handlePaste: (_view, event) => {
            const json = pastedJson(event.clipboardData?.getData('text/plain') ?? '');
            if (!json) return false;
            if (editor.isActive('codeBlock')) {
              if (editor.getAttributes('codeBlock')['language']) return false;
              return editor
                .chain()
                .insertContent(json)
                .updateAttributes('codeBlock', { language: 'json' })
                .run();
            }
            return editor
              .chain()
              .insertContent({
                type: 'codeBlock',
                attrs: { language: 'json' },
                content: [{ type: 'text', text: json }],
              })
              .run();
          },
        },
      }),
    ];
  },
});
