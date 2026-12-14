import { TestBed } from '@angular/core/testing';
import { PageExport } from './page-export';

describe('PageExport', () => {
  function render() {
    TestBed.configureTestingModule({ imports: [PageExport] });
    const fixture = TestBed.createComponent(PageExport);
    fixture.componentRef.setInput('title', 'Instalação');
    fixture.componentRef.setInput('fileName', 'instalacao');
    fixture.componentRef.setInput('markdown', () => 'Rode `pnpm i`.\n');
    fixture.detectChanges();
    return fixture.componentInstance as unknown as { downloadMarkdown(): void; print(): void };
  }

  afterEach(() => vi.restoreAllMocks());

  it('baixa o .md com o título como # e o nome do slug', async () => {
    let blob: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => {
      blob = value as Blob;
      return 'blob:x';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe('instalacao.md');
    });

    render().downloadMarkdown();

    expect(click).toHaveBeenCalledOnce();
    expect(await blob!.text()).toBe('# Instalação\n\nRode `pnpm i`.\n');
  });

  it('imprime no tema claro e volta ao tema e ao título de antes', () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.title = 'Tramaki';
    let during: string | null = null;
    vi.spyOn(window, 'print').mockImplementation(() => {
      during = `${document.documentElement.getAttribute('data-theme')}|${document.title}`;
      window.dispatchEvent(new Event('afterprint'));
    });

    render().print();

    expect(during).toBe('light|Instalação');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.title).toBe('Tramaki');
  });
});
