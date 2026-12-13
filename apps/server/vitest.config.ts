import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts'],
    globalSetup: ['src/testing/global-setup.ts'],
    // Os testes de integração sobem o app e cadastram várias pessoas (o hash de senha é caro). Com a
    // máquina carregada (outros pacotes testando em paralelo), 10 s não bastam.
    hookTimeout: 30_000,
    testTimeout: 20_000,
  },
});
