import { Server } from '@hocuspocus/server';

const port = Number(process.env.COLLAB_PORT ?? 1234);

const server = new Server({
  port,
  // Até a Fase 1 (auth via server), toda conexão é recusada: nada de documento aberto sem dono.
  async onAuthenticate() {
    throw new Error('Autenticação ainda não implementada');
  },
});

await server.listen();
