import { TaskItem, TaskList } from '@tiptap/extension-list';

/**
 * Lista de tarefas (ADR 0038): `- [ ] texto` e `- [x] texto` no Markdown. O responsável é a menção
 * (`@Nome`) dentro da tarefa.
 */
export const Tasks = [
  TaskList,
  TaskItem.extend({
    addNodeView() {
      const create = this.parent?.();
      if (!create) return null;
      return (props) => {
        const view = create(props);
        // Na leitura a caixa só mostra a situação: sem isso ela recebe foco e parece clicável.
        const box = view.dom instanceof HTMLElement && view.dom.querySelector('input');
        if (box) box.disabled = !props.editor.isEditable;
        return view;
      };
    },
  }).configure({
    nested: true,
    // O nome da caixa é só o texto dela, sem o das tarefas de dentro.
    a11y: { checkboxLabel: (node) => node.firstChild?.textContent || '…' },
  }),
];

const TASK_LINE = /^[\s>]*- \[[ x]\] /;

/** Quantas tarefas do Markdown citam cada texto (ex.: `@[Nome]`). */
export function countTasksWith(markdown: string, text: string): number {
  return markdown.split('\n').filter((line) => TASK_LINE.test(line) && line.includes(text)).length;
}
