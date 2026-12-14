// Idiomas da interface (ADR 0020). O shared tem os rótulos e frases nos dois; o web escolhe.
// Server e MCP continuam em pt-BR nesta fase.

export const LOCALES = ['pt-BR', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
