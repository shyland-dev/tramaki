import { TestBed } from '@angular/core/testing';
import { MentionInput } from './mention-input';
import { MentionText } from './mention-text';

async function setup() {
  const fixture = TestBed.createComponent(MentionInput);
  fixture.componentRef.setInput('inputId', 'comentario');
  fixture.componentRef.setInput('people', [{ id: '1', name: 'Bia [SP]' }]);
  await fixture.whenStable();
  const host = fixture.nativeElement as HTMLElement;
  const field = host.querySelector('textarea')!;
  const type = async (value: string) => {
    field.value = value;
    field.setSelectionRange(value.length, value.length);
    field.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  };
  const press = async (key: string) => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await fixture.whenStable();
  };
  const options = () =>
    [...host.querySelectorAll('[role=option]')].map((o) => o.textContent.trim());
  return { fixture, field, type, press, options };
}

describe('MentionInput', () => {
  it('digitar @ sugere e Enter insere o nome entre colchetes', async () => {
    const { fixture, field, type, press, options } = await setup();
    await type('Oi @bi');
    expect(options()).toHaveLength(1);
    await press('Enter');
    expect(field.value).toBe('Oi @[Bia \\[SP\\]] ');
    expect(fixture.componentInstance.value()).toBe(field.value);
    expect(options()).toHaveLength(0);
  });

  it('não abre no meio de um email, e Esc fecha a lista', async () => {
    const { type, press, options } = await setup();
    await type('bia@b');
    expect(options()).toHaveLength(0);
    await type('@');
    expect(options()).toHaveLength(4);
    await press('Escape');
    expect(options()).toHaveLength(0);
  });
});

describe('MentionText', () => {
  it('destaca a menção e mantém o texto como foi escrito', async () => {
    const fixture = TestBed.createComponent(MentionText);
    fixture.componentRef.setInput('text', 'Oi @[Bia], <b>veja</b>');
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent.trim()).toBe('Oi @Bia, <b>veja</b>');
    expect(host.querySelector('.tramaki-mention')?.textContent).toBe('@Bia');
  });
});
