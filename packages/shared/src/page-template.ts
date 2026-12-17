import { z } from 'zod';
import type { Locale } from './locale.ts';

/** Modelos que vêm com o app (ADR 0038). O id leva o idioma (`meeting.pt-BR`), porque o texto é dele. */
const BUILTIN = ['meeting', 'adr', 'runbook'] as const;
type BuiltinTemplate = (typeof BUILTIN)[number];

const TEXTS: Record<Locale, Record<BuiltinTemplate, { name: string; markdown: string }>> = {
  'pt-BR': {
    meeting: {
      name: 'Ata de reunião',
      markdown: `- **Data:** 
- **Participantes:** 

## Pauta

1. Assunto

## Decisões

- O que ficou decidido e por quê

## Tarefas

- [ ] O que fazer, com @ no responsável e o prazo
`,
    },
    adr: {
      name: 'Decisão de arquitetura (ADR)',
      markdown: `- **Status:** proposta
- **Data:** 
- **Quem decide:** 

## Contexto

Qual é o problema e o que limita a escolha?

## Decisão

O que vamos fazer?

## Alternativas

- Opção que ficou de fora e o motivo

## Consequências

- O que melhora
- O que piora ou passa a exigir cuidado
`,
    },
    runbook: {
      name: 'Runbook',
      markdown: `## Quando usar

Sintoma ou alerta que leva a esta página.

## Antes de começar

- [ ] Acesso necessário
- [ ] Quem avisar

## Passos

1. Primeiro passo

\`\`\`bash
comando
\`\`\`

## Como conferir

O que mostra que deu certo.

## Como desfazer

1. Passo para voltar ao estado anterior

## Quem chamar

Contato, se nada disso resolver.
`,
    },
  },
  en: {
    meeting: {
      name: 'Meeting notes',
      markdown: `- **Date:** 
- **Attendees:** 

## Agenda

1. Topic

## Decisions

- What was decided and why

## Tasks

- [ ] What to do, with @ for the person in charge and the due date
`,
    },
    adr: {
      name: 'Architecture decision (ADR)',
      markdown: `- **Status:** proposed
- **Date:** 
- **Deciders:** 

## Context

What is the problem and what limits the choice?

## Decision

What are we going to do?

## Alternatives

- Option that was left out and the reason

## Consequences

- What gets better
- What gets worse or needs care
`,
    },
    runbook: {
      name: 'Runbook',
      markdown: `## When to use

Symptom or alert that leads to this page.

## Before you start

- [ ] Access you need
- [ ] Who to tell

## Steps

1. First step

\`\`\`bash
command
\`\`\`

## How to check

What shows that it worked.

## How to undo

1. Step to go back to the previous state

## Who to call

Contact, if none of this works.
`,
    },
  },
};

export function builtinTemplates(locale: Locale): { id: string; name: string }[] {
  return BUILTIN.map((key) => ({ id: `${key}.${locale}`, name: TEXTS[locale][key].name }));
}

/** Markdown de um modelo do app, ou null se o id não é de um deles. */
export function builtinTemplateMarkdown(id: string): string | null {
  for (const locale of Object.keys(TEXTS) as Locale[])
    for (const key of BUILTIN) if (id === `${key}.${locale}`) return TEXTS[locale][key].markdown;
  return null;
}

export const MAX_TEMPLATES = 100;

/** `POST /workspaces/:id/templates`: o server copia o rascunho atual da página. */
export const templateCreateSchema = z.object({
  name: z.string().trim().min(1, 'Informe o nome.').max(80, 'Use no máximo 80 caracteres.'),
  pageId: z.string().min(1).max(64),
});
export type TemplateCreate = z.infer<typeof templateCreateSchema>;

/** Modelo salvo no workspace. */
export interface PageTemplate {
  id: string;
  name: string;
  createdBy: string | null;
  /** Quem criou, ou admin e dono. */
  canDelete: boolean;
}
