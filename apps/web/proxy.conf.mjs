// Dev: o ng serve repassa /api para o server, para web e API ficarem no mesmo domínio (cookies de sessão).
const target = `http://localhost:${process.env.SERVER_PORT ?? 3000}`;
const collab = `ws://localhost:${process.env.COLLAB_PORT ?? 1234}`;

export default {
  '/api': { target, secure: false },
  // Sessões colaborativas (WebSocket do Hocuspocus).
  '/collab': { target: collab, ws: true, secure: false },
};
