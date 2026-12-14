// Testes unitários em pt-BR (ADR 0020): o jsdom diz que o navegador é en-US.
Object.defineProperty(navigator, 'languages', { value: ['pt-BR'], configurable: true });
Object.defineProperty(navigator, 'language', { value: 'pt-BR', configurable: true });
