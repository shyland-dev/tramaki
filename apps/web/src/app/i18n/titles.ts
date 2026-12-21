import type { Locale } from './locale';

/**
 * Título da aba do navegador em cada rota (a chave fica na rota, em app.lazy-routes.ts). Fora dos
 * dicionários de propósito: a strategy dos títulos carrega na abertura do app, e os dicionários
 * inteiros (mais de 100 kB) só vêm com as telas.
 */
const ptBr = {
  home: 'Tramaki',
  login: 'Entrar · Tramaki',
  signup: 'Criar conta · Tramaki',
  consent: 'Conectar agente · Tramaki',
  invite: 'Convite · Tramaki',
  shared: 'Página compartilhada · Tramaki',
  offline: 'Sem conexão · Tramaki',
  settings: 'Configurações · Tramaki',
  admin: 'Administração · Tramaki',
  pages: 'Páginas · Tramaki',
  trash: 'Lixeira · Tramaki',
  page: 'Página · Tramaki',
  published: 'Publicado · Tramaki',
  history: 'Histórico · Tramaki',
  search: 'Busca · Tramaki',
  map: 'Mapa · Tramaki',
  activity: 'Atividade · Tramaki',
  approvals: 'Aprovações · Tramaki',
  approval: 'Pedido de aprovação · Tramaki',
  integrations: 'Integrações · Tramaki',
  members: 'Membros · Tramaki',
};

export type TitleKey = keyof typeof ptBr;

const en: Record<TitleKey, string> = {
  home: 'Tramaki',
  login: 'Sign in · Tramaki',
  signup: 'Create account · Tramaki',
  consent: 'Connect agent · Tramaki',
  invite: 'Invitation · Tramaki',
  shared: 'Shared page · Tramaki',
  offline: 'Offline · Tramaki',
  settings: 'Settings · Tramaki',
  admin: 'Administration · Tramaki',
  pages: 'Pages · Tramaki',
  trash: 'Trash · Tramaki',
  page: 'Page · Tramaki',
  published: 'Published · Tramaki',
  history: 'History · Tramaki',
  search: 'Search · Tramaki',
  map: 'Map · Tramaki',
  activity: 'Activity · Tramaki',
  approvals: 'Approvals · Tramaki',
  approval: 'Approval request · Tramaki',
  integrations: 'Integrations · Tramaki',
  members: 'Members · Tramaki',
};

export const TITLES: Record<Locale, Record<TitleKey, string>> = { 'pt-BR': ptBr, en };
