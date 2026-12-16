import type { Blame } from '@tramaki/shared';
import {
  YDOC_FIELD,
  documentText,
  documentToYUpdate,
  yUpdatesToDocument,
} from '@tramaki/shared/editor';
import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { Authorship } from './authorship.ts';

const now = new Date('2026-12-16T10:00:00Z');
const doc = (...paragraphs: string[]) => ({
  type: 'doc',
  content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});

/** Servidor com um documento e a autoria dele; cada pessoa tem a própria cópia, como no navegador. */
function session(content: object, blame: Blame | null = null) {
  const server = new Y.Doc();
  Y.applyUpdate(server, documentToYUpdate(content));
  const authorship = new Authorship(server, blame);
  const current = () => yUpdatesToDocument([Y.encodeStateAsUpdate(server)]);
  return {
    server,
    authorship,
    /** `userId` edita na cópia dele e o resultado chega pela conexão dele. */
    edit(userId: string, change: (root: Y.XmlFragment) => void, clientID?: number) {
      const local = new Y.Doc();
      if (clientID !== undefined) local.clientID = clientID;
      Y.applyUpdate(local, Y.encodeStateAsUpdate(server));
      const before = Y.encodeStateVector(local);
      local.transact(() => change(local.getXmlFragment(YDOC_FIELD)));
      const update = Y.encodeStateAsUpdate(local, before);
      Y.applyUpdate(server, update);
      authorship.record(update, userId);
      return local.clientID;
    },
    read() {
      const blame = authorship.settle(server, current(), now)!;
      const { text } = documentText(current());
      let at = 0;
      return blame.runs
        .flatMap((length, i) =>
          i % 2
            ? []
            : `${blame.stamps[blame.runs[i + 1]!]!.id ?? '?'}:${text.slice(at, (at += length))}`,
        )
        .join('|');
    },
  };
}

const textOf = (root: Y.XmlFragment, paragraph: number) =>
  (root.get(paragraph) as Y.XmlElement).get(0) as Y.XmlText;

describe('Authorship', () => {
  it('duas pessoas no mesmo parágrafo, entre duas gravações: cada palavra com quem escreveu', () => {
    const s = session(doc('A porta é 80.'));
    s.edit('ana', (root) => textOf(root, 0).insert(2, 'nova '));
    s.edit('bia', (root) => textOf(root, 0).insert(textOf(root, 0).length, ' Pronto'));
    expect(s.read()).toBe('?:A |ana:nova |?:porta é 80.|bia: Pronto|?:\n');
  });

  it('continua da autoria gravada e só credita o que mudou', () => {
    const first = session(doc('um dois'));
    first.edit('ana', (root) => textOf(root, 0).insert(7, ' três'));
    const blame = first.authorship.settle(
      first.server,
      yUpdatesToDocument([Y.encodeStateAsUpdate(first.server)]),
      now,
    );
    const second = session(doc('um dois três'), blame);
    second.edit('bia', (root) => textOf(root, 0).delete(0, 3));
    expect(second.read()).toBe('?:dois|ana: três|?:\n');
  });

  it('recriar o bloco (virar título ou lista) não muda o autor do texto', () => {
    const s = session(doc('texto da equipe'));
    s.edit('bia', (root) => {
      root.delete(0, 1);
      const heading = new Y.XmlElement('heading');
      heading.setAttribute('level', 2 as never);
      heading.insert(0, [new Y.XmlText('texto da equipe')]);
      root.insert(0, [heading]);
    });
    expect(s.read()).toBe('?:texto da equipe\n');
  });

  it('usar o clientID de outra pessoa não assina por ela', () => {
    const s = session(doc('base'));
    const client = s.edit('ana', (root) => textOf(root, 0).insert(4, ' ana'));
    s.edit('bia', (root) => textOf(root, 0).insert(8, ' falso'), client);
    expect(s.read()).toBe('?:base|ana: ana|bia: falso|?:\n');
  });

  it('palavra que mudou só por letras apagadas é de quem apagou', () => {
    const s = session(doc('casas azuis'));
    s.edit('ana', (root) => textOf(root, 0).delete(4, 1));
    expect(s.read()).toBe('ana:casa|?: azuis\n');
  });

  it('página nova: abre com o documento vazio e o que for escrito é de quem escreveu', () => {
    const server = new Y.Doc();
    const authorship = new Authorship(server, null);
    const local = new Y.Doc();
    const paragraph = new Y.XmlElement('paragraph');
    paragraph.insert(0, [new Y.XmlText('olá')]);
    local.getXmlFragment(YDOC_FIELD).insert(0, [paragraph]);
    const update = Y.encodeStateAsUpdate(local);
    Y.applyUpdate(server, update);
    authorship.record(update, 'ana');
    const blame = authorship.settle(server, yUpdatesToDocument([update]), now)!;
    expect(blame.stamps.map((stamp) => stamp.id)).toEqual(['ana']);
    expect(blame.runs).toEqual([4, 0]);
  });

  it('falha na conta da autoria não impede de salvar o texto', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const s = session(doc('texto'));
    expect(s.authorship.settle(s.server, { type: 'inexistente' }, now)).toBeNull();
    expect(errors).toHaveBeenCalledOnce();
    errors.mockRestore();
  });

  it('autoria que não bate com o documento é descartada', () => {
    const broken: Blame = {
      stamps: [{ type: 'user', id: 'ana', name: '', at: null }],
      runs: [2, 0],
    };
    expect(session(doc('texto'), broken).read()).toBe('?:texto\n');
  });
});
