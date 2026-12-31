import type { LandingContent } from './content';

export const PT_BR: LandingContent = {
  lang: 'pt-BR',
  path: '/',
  meta: {
    title: 'Tramaki: wiki colaborativa open source com IA e self-host',
    description:
      'Wiki colaborativa em tempo real, com rascunho e versão oficial revisada, integração com agentes de IA via MCP e self-host grátis. Open source (AGPL-3.0).',
    ogLocale: 'pt_BR',
    ogImageAlt: 'Tramaki: a wiki colaborativa com Staging, Produção e agentes de IA',
  },
  nav: {
    label: 'Navegação principal',
    skip: 'Pular para o conteúdo',
    features: 'Recursos',
    how: 'Como funciona',
    plans: 'Self-host e cloud',
    faq: 'Perguntas',
    switchLang: 'English',
    menu: 'Abrir menu',
    closeMenu: 'Fechar menu',
  },
  theme: { group: 'Tema', light: 'Claro', system: 'Sistema', dark: 'Escuro' },
  hero: {
    eyebrow: 'Open source · AGPL-3.0',
    title: 'A wiki do seu time,',
    highlight: 'revisada antes de virar oficial.',
    text: 'Escreva junto em tempo real, revise o rascunho e publique só o que foi aprovado. Agentes de IA ajudam a escrever, mas nunca publicam sozinhos.',
    cta: 'Instalar no seu servidor',
    ctaUrl: 'https://github.com/shyland-dev/tramaki/blob/HEAD/docs/self-host.md',
    ctaHint: 'Grátis, com Docker. A versão cloud chega em breve.',
    secondary: 'Ver como funciona',
  },
  how: {
    title: 'Do rascunho à versão oficial',
    text: 'Cada página tem duas camadas. A equipe escreve no Staging; a Produção só muda depois de revisada.',
    steps: [
      {
        title: 'Escreva junto',
        text: 'Abra uma sessão colaborativa numa página de Staging e edite com o time ao vivo, com cursores e presença.',
      },
      {
        title: 'Peça a publicação',
        text: 'O rascunho fica salvo sozinho. Ao pedir a publicação, ele vira uma revisão imutável: nada se perde e todo o histórico fica disponível.',
      },
      {
        title: 'Revise e promova',
        text: 'Alguém com papel de revisor vê o diff e aprova. Só então a revisão vira a versão oficial, em Produção.',
      },
    ],
  },
  features: {
    title: 'Feito para equipes que documentam de verdade',
    text: 'O melhor do Notion e do Obsidian, com fluxo de revisão e IA sob controle.',
    items: [
      {
        icon: 'people',
        title: 'Edição em tempo real',
        text: 'Sessões colaborativas com presença e cursores, sobre um editor rico e rápido.',
      },
      {
        icon: 'layers',
        title: 'Staging e Produção',
        text: 'Rascunho e versão oficial separados. A Produção nunca é editada ao vivo.',
      },
      {
        icon: 'robot',
        title: 'Agentes de IA via MCP',
        text: 'Claude Code, ChatGPT, Cursor e Kiro leem a wiki e escrevem rascunhos. Aprovar é sempre com um humano.',
      },
      {
        icon: 'clock-history',
        title: 'Histórico completo',
        text: 'Revisões imutáveis, com autor e origem: sessão, edição manual, IA ou importação.',
      },
      {
        icon: 'search',
        title: 'Busca full-text',
        text: 'Encontre qualquer página do workspace em segundos.',
      },
      {
        icon: 'wifi-off',
        title: 'Leitura offline',
        text: 'App instalável (PWA) com a documentação oficial disponível mesmo sem conexão.',
      },
    ],
  },
  plans: {
    title: 'Self-host ou cloud: você escolhe',
    text: 'O mesmo código nas duas opções. Seus dados, suas regras.',
    items: [
      {
        name: 'Self-host',
        badge: 'Grátis',
        text: 'Rode no seu servidor com um único docker compose up.',
        items: [
          'Código aberto (AGPL-3.0)',
          'Imagens para amd64 e arm64',
          'Funciona sem serviços externos',
          'Login por e-mail e senha, GitHub, Google ou Microsoft',
        ],
      },
      {
        name: 'Cloud',
        badge: 'Em breve',
        text: 'Hospedado pela SHYLAND DEV, sem se preocupar com servidor.',
        items: [
          'Pronto para usar',
          'Atualizações e backups automáticos',
          'Workspaces isolados por cliente',
          'Suporte da equipe do Tramaki',
        ],
      },
    ],
  },
  openSource: {
    title: 'Open source de verdade',
    text: 'O Tramaki é distribuído sob a AGPL-3.0. Você pode estudar, modificar e hospedar o código; quem oferecer uma versão modificada como serviço precisa publicar as mudanças.',
    badge: 'AGPL-3.0',
  },
  faq: {
    title: 'Perguntas frequentes',
    items: [
      {
        question: 'O que é o Tramaki?',
        answer:
          'Uma wiki colaborativa open source. A equipe edita junto em tempo real, revisa os rascunhos e publica só o que foi aprovado. Agentes de IA podem ler e escrever rascunhos via MCP.',
      },
      {
        question: 'Qual a diferença entre Staging e Produção?',
        answer:
          'Staging é o rascunho, onde a equipe e os agentes escrevem. Produção é a versão oficial: ela só muda quando uma revisão de Staging é promovida e aprovada por um revisor.',
      },
      {
        question: 'Agentes de IA podem publicar sozinhos?',
        answer:
          'Não. Agentes conectados via MCP leem Staging e Produção e escrevem só em Staging. Eles podem pedir uma promoção, mas a aprovação é sempre de um humano.',
      },
      {
        question: 'Posso hospedar no meu próprio servidor?',
        answer:
          'Sim. O self-host é grátis e roda com Docker Compose (web, server, collab e PostgreSQL), sem depender de serviços externos.',
      },
      {
        question: 'O Tramaki já está disponível?',
        answer:
          'Sim, na versão self-host: siga o guia de instalação e rode no seu servidor. A cloud, hospedada pela SHYLAND DEV, ainda está em desenvolvimento e será anunciada nesta página.',
      },
    ],
  },
  footer: {
    tagline: 'Wiki colaborativa open source.',
    license: 'Licença AGPL-3.0',
    rights: 'SHYLAND DEV LTDA',
  },
};
