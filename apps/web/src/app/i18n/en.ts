import type { Messages } from './pt-br';

/** Textos do app em inglês (ADR 0020). O tipo vem do pt-BR: nenhuma chave fica para trás. */
export const en: Messages = {
  settings: {
    title: 'Settings',
    intro: 'They apply to you, in every workspace.',
    appearance: 'Appearance',
    theme: 'Theme',
    fontSize: 'Font size',
    fontScales: { sm: 'Small', md: 'Default', lg: 'Large', xl: 'Extra large' },
    language: 'Language',
    deviceNote: 'Theme, font and language are saved on this device.',
    account: 'Account',
    changePassword: 'Change password',
    currentPassword: 'Current password',
    newPassword: (min: number) => `New password (at least ${min} characters)`,
    confirmPassword: 'Repeat the new password',
    submitPassword: 'Change password',
    passwordNote:
      'Changing it signs out your other sessions (other devices and browsers), which need to sign in again.',
    noPassword:
      'You sign in with GitHub, Google or Microsoft, so this account has no password on Tramaki.',
    fillPasswords: 'Fill in the current and the new password.',
    shortPassword: (min: number) => `The new password needs at least ${min} characters.`,
    mismatch: 'The confirmation does not match the new password.',
    passwordChanged: 'Password changed. Your other devices need to sign in again.',
    agents: 'AI agents',
    agentsIntro:
      'Apps you allowed to use Tramaki through MCP. To connect a new one, open the Integrations tab of a workspace.',
    connectedAt: (date: string) => `Connected on ${date}`,
    disconnect: 'Disconnect',
    disconnectApp: (name: string) => `Disconnect ${name}`,
    noApps: 'No connected apps',
    noAppsHint: 'When you authorize an agent, it shows up here.',
  },
};
