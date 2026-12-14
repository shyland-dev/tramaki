/**
 * Textos do app em pt-BR: a fonte dos dicionários (ADR 0020). Agrupados por tela. Textos com
 * número ou nome são funções, para plural e ordem das palavras ficarem certos em cada idioma.
 * O `en.ts` tem o tipo `Messages` derivado daqui: chave faltando ou sobrando não compila.
 */
export const ptBr = {
  settings: {
    title: 'Configurações',
    intro: 'Valem para você, em todos os workspaces.',
    appearance: 'Aparência',
    theme: 'Tema',
    fontSize: 'Tamanho da fonte',
    fontScales: { sm: 'Pequena', md: 'Padrão', lg: 'Grande', xl: 'Muito grande' },
    language: 'Idioma',
    deviceNote: 'Tema, fonte e idioma ficam salvos neste aparelho.',
    account: 'Conta',
    changePassword: 'Trocar a senha',
    currentPassword: 'Senha atual',
    newPassword: (min: number) => `Nova senha (mínimo ${min} caracteres)`,
    confirmPassword: 'Repita a nova senha',
    submitPassword: 'Trocar senha',
    passwordNote:
      'Ao trocar, as outras sessões (outros aparelhos e navegadores) saem e precisam entrar de novo.',
    noPassword:
      'Você entra com GitHub, Google ou Microsoft, então esta conta não tem senha no Tramaki.',
    fillPasswords: 'Preencha a senha atual e a nova.',
    shortPassword: (min: number) => `A nova senha precisa de pelo menos ${min} caracteres.`,
    mismatch: 'A confirmação não bate com a nova senha.',
    passwordChanged: 'Senha alterada. Os outros aparelhos precisam entrar de novo.',
    agents: 'Agentes de IA',
    agentsIntro:
      'Apps que você autorizou a usar o Tramaki pelo MCP. Para conectar um novo, abra a aba Integrações de um workspace.',
    connectedAt: (date: string) => `Conectado em ${date}`,
    disconnect: 'Desconectar',
    disconnectApp: (name: string) => `Desconectar ${name}`,
    noApps: 'Nenhum app conectado',
    noAppsHint: 'Quando você autorizar um agente, ele aparece aqui.',
  },
};

export type Messages = typeof ptBr;
