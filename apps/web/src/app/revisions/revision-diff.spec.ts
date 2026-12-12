import { TestBed } from '@angular/core/testing';
import { RevisionDiffView } from './revision-diff';

describe('RevisionDiffView', () => {
  it('conta linhas e marca adicionadas e removidas com sinal e texto para leitor de tela', async () => {
    const fixture = TestBed.createComponent(RevisionDiffView);
    fixture.componentRef.setInput('lines', [
      { type: 'same', text: '# Título' },
      { type: 'removed', text: 'velho' },
      { type: 'added', text: 'novo' },
    ]);
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.summary')?.textContent).toContain('+1 linha');
    expect(host.querySelector('li.removed')?.textContent).toContain('Removido: velho');
    expect(host.querySelector('li.added')?.textContent).toContain('+');
  });

  it('sem mudanças, diz que não há diferença', async () => {
    const fixture = TestBed.createComponent(RevisionDiffView);
    fixture.componentRef.setInput('lines', [{ type: 'same', text: 'igual' }]);
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Nenhuma diferença');
  });
});
