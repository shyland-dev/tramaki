import type { ShySelectOption } from '@shyland-dev/ui';
import { Extension } from '@tiptap/core';
import CodeBlockLowlight, {
  type CodeBlockLowlightOptions,
} from '@tiptap/extension-code-block-lowlight';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { common, createLowlight } from 'lowlight';
import { currentMessages } from '../i18n/i18n';
import { drawDiagram, type DrawDiagram } from './mermaid';
import { diagramView } from './mermaid-block';

/**
 * Syntax highlight dos blocos de código (issue #110). Só exibição: o nó continua o `codeBlock` do
 * schema compartilhado, com o atributo `language` (vira a cerca ```json no Markdown).
 * Sem linguagem escolhida, o highlight.js adivinha pelo conteúdo.
 */
export const lowlight = createLowlight(common);
// Sem destaque próprio. Registrado, o highlight não tenta adivinhar outra linguagem.
lowlight.registerAlias({ plaintext: 'mermaid' });

/** Valor do seletor para "sem linguagem" (o highlight adivinha). */
export const AUTO_LANGUAGE = 'auto';

const NAMED_LANGUAGES: ShySelectOption[] = (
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
    ['mermaid', 'Mermaid'],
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
).map(([value, label]) => ({ value, label }));

/** Opções do seletor no idioma atual: "Automático" e "Texto puro" mudam; os nomes, não. */
export function codeLanguages(): ShySelectOption[] {
  const t = currentMessages().pageExtras;
  return [
    { value: AUTO_LANGUAGE, label: t.codeAuto },
    { value: 'plaintext', label: t.codePlain },
    ...NAMED_LANGUAGES,
  ];
}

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

/** Nome exibido da linguagem (ex.: "TypeScript"); linguagens fora da lista aparecem como vieram. */
export function codeLanguageLabel(language: string | null): string {
  if (!language) return currentMessages().pageExtras.codeAuto;
  return codeLanguages().find((option) => option.value === language)?.label ?? language;
}

/**
 * Seletor de linguagem no canto do próprio bloco (#155), sempre à vista, no lugar do seletor que só
 * aparecia na toolbar com o cursor dentro do bloco. Na leitura (Produção, histórico ou quem só lê),
 * vira um rótulo com o nome da linguagem, e some quando o bloco não tem linguagem.
 */
const codeBlockWithLanguagePicker = CodeBlockLowlight.extend<
  CodeBlockLowlightOptions & {
    /** Desenha o bloco `mermaid` (ADR 0043); null deixa só o código. */
    drawDiagram: DrawDiagram | null;
  }
>({
  addOptions() {
    return { ...this.parent!(), drawDiagram };
  },

  addNodeView() {
    const { drawDiagram } = this.options;
    return ({ node, editor, getPos }) => {
      let current = node;
      const dom = document.createElement('div');
      dom.className = 'tramaki-code-block';

      const header = document.createElement('div');
      header.className = 'tramaki-code-language';
      header.contentEditable = 'false';

      const select = document.createElement('select');
      select.setAttribute('aria-label', currentMessages().pageExtras.codeLanguage);
      for (const option of codeLanguages()) {
        select.add(new Option(option.label ?? String(option.value), String(option.value)));
      }
      const label = document.createElement('span');
      header.append(select, label);

      const pre = document.createElement('pre');
      const code = document.createElement('code');
      pre.append(code);
      dom.append(header, pre);
      const diagram = drawDiagram ? diagramView(dom, header, editor, drawDiagram) : null;

      select.addEventListener('change', () => {
        const pos = getPos();
        if (typeof pos !== 'number') return;
        const language = select.value === AUTO_LANGUAGE ? null : select.value;
        editor.view.dispatch(
          editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, language }),
        );
      });

      const refresh = (): void => {
        const language = (current.attrs['language'] as string | null) || null;
        const value = language ?? AUTO_LANGUAGE;
        // Linguagem que veio de um Markdown importado (ex.: "sh") entra na lista para não sumir.
        if (![...select.options].some((option) => option.value === value)) {
          select.add(new Option(value, value));
        }
        select.value = value;
        label.textContent = codeLanguageLabel(language);
        select.hidden = !editor.isEditable;
        label.hidden = editor.isEditable;
        header.hidden = !editor.isEditable && !language;
        diagram?.refresh(language === 'mermaid', current.textContent);
      };
      refresh();
      // setEditable (sessão abre ou fecha) dispara "update": o seletor acompanha.
      editor.on('update', refresh);

      return {
        dom,
        contentDOM: code,
        update: (updated) => {
          if (updated.type !== current.type) return false;
          current = updated;
          refresh();
          return true;
        },
        stopEvent: (event) => header.contains(event.target as Node),
        ignoreMutation: (mutation) =>
          mutation.type !== 'selection' && !code.contains(mutation.target),
        destroy: () => {
          editor.off('update', refresh);
          diagram?.destroy();
        },
      };
    };
  },
});

/** Bloco de código com highlight, no lugar do bloco simples do StarterKit. */
export const highlightedCodeBlock = codeBlockWithLanguagePicker.configure({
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
