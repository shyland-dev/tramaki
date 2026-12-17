import { describe, expect, it } from 'vitest';
import { anchorOf, commentCreateSchema, findAnchor, quoteText } from './comment.ts';

const text = 'Antes do deploy, rode os testes.\nDepois do deploy, avise o time no canal.\n';
const at = (quote: string, from = 0) => {
  const start = text.indexOf(quote, from);
  return anchorOf(text, start, start + quote.length)!;
};
const found = (now: string, anchor: ReturnType<typeof at>) => {
  const range = findAnchor(now, anchor);
  return range && now.slice(range.from, range.to);
};

describe('âncora dos comentários (ADR 0036)', () => {
  it('tira os espaços das pontas e recusa seleção vazia', () => {
    const from = text.indexOf(' rode');
    expect(anchorOf(text, from, from + 6)).toMatchObject({ quote: 'rode', start: from + 1 });
    expect(anchorOf(text, 5, 6)).toBeNull();
  });

  it('acha a repetição certa, mesmo com texto novo antes', () => {
    const second = at('deploy', text.indexOf('Depois'));
    const now = `Introdução nova, com deploy no meio.\n${text}`;
    expect(findAnchor(now, second)!.from).toBe(now.lastIndexOf('deploy'));
  });

  it('segue o trecho editado pelo que está em volta', () => {
    const anchor = at('avise o time');
    expect(found(text.replace('avise o time', 'avise todo mundo'), anchor)).toBe(
      'avise todo mundo',
    );
  });

  it('trecho apagado não gruda em outro lugar', () => {
    expect(found(text.replace(' avise o time', ''), at('avise o time'))).toBeNull();
    expect(found('Um deploy qualquer.\n', at('deploy'))).toBeNull();
    expect(found('', at('deploy'))).toBeNull();
  });

  it('trecho igual à página inteira não tem contexto e ainda é achado', () => {
    expect(findAnchor('ok\n', anchorOf('ok\n', 0, 2)!)).toEqual({ from: 0, to: 2 });
  });

  it('valida o corpo e mostra o trecho numa linha', () => {
    expect(commentCreateSchema.safeParse({ body: '  ' }).success).toBe(false);
    expect(commentCreateSchema.parse({ body: ' oi ' })).toEqual({ body: 'oi', anchor: null });
    expect(quoteText('Veja ￼\nagora')).toBe('Veja … agora');
  });
});
