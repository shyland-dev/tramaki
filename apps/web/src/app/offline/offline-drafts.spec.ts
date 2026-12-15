import * as Y from 'yjs';
import { continuesFrom, offlineChanges } from './offline-drafts';

/** Documento com o texto da página num Y.Text (o editor usa um XmlFragment; a regra é a mesma). */
function docWith(text: string): Y.Doc {
  const doc = new Y.Doc();
  doc.getText('t').insert(0, text);
  return doc;
}

const copy = (doc: Y.Doc): Y.Doc => {
  const clone = new Y.Doc();
  Y.applyUpdate(clone, Y.encodeStateAsUpdate(doc));
  return clone;
};

describe('rascunho offline (ADR 0024)', () => {
  it('mesma sessão (ou continuação do rascunho): junta as edições offline às dos outros', () => {
    const server = docWith('Passos');
    const device = copy(server);
    const base = Y.encodeStateVector(device);
    // Offline aqui; online, outra pessoa também edita.
    device.getText('t').insert(6, ' offline');
    server.getText('t').insert(0, 'Novos ');

    const next = copy(server);
    expect(continuesFrom(base, Y.encodeStateVector(next))).toBe(true);
    Y.applyUpdate(next, offlineChanges(Y.encodeStateAsUpdate(device), base));
    expect(next.getText('t').toString()).toBe('Novos Passos offline');
  });

  it('apagar offline também entra', () => {
    const server = docWith('Passos antigos');
    const device = copy(server);
    const base = Y.encodeStateVector(device);
    device.getText('t').delete(6, 8);
    const next = copy(server);
    Y.applyUpdate(next, offlineChanges(Y.encodeStateAsUpdate(device), base));
    expect(next.getText('t').toString()).toBe('Passos');
  });

  it('sessão recomeçada de uma revisão nova: não junta (duplicaria o texto)', () => {
    const server = docWith('Passos');
    const device = copy(server);
    const base = Y.encodeStateVector(device);
    device.getText('t').insert(6, ' offline');
    const restarted = docWith('Passos');
    expect(continuesFrom(base, Y.encodeStateVector(restarted))).toBe(false);
  });
});
