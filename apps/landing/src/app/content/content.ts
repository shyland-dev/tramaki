import type { ShyThemeToggleLabels } from '@shyland-dev/ui';

export type Lang = 'pt-BR' | 'en';

export interface Feature {
  icon: string;
  title: string;
  text: string;
}

export interface Step {
  title: string;
  text: string;
}

export interface Plan {
  name: string;
  badge: string;
  text: string;
  items: string[];
}

export interface Faq {
  question: string;
  answer: string;
}

/** Todo o texto de uma versão da landing. Cada idioma tem um arquivo com este formato. */
export interface LandingContent {
  lang: Lang;
  /** Caminho público da página (ex.: `/` ou `/en`). */
  path: string;
  meta: {
    title: string;
    description: string;
    ogLocale: string;
    ogImageAlt: string;
  };
  nav: {
    label: string;
    skip: string;
    features: string;
    how: string;
    plans: string;
    faq: string;
    switchLang: string;
    menu: string;
    closeMenu: string;
  };
  theme: ShyThemeToggleLabels;
  hero: {
    eyebrow: string;
    title: string;
    highlight: string;
    text: string;
    cta: string;
    /** Guia de instalação no idioma da página. `HEAD` segue a branch padrão do repositório. */
    ctaUrl: string;
    ctaHint: string;
    secondary: string;
  };
  how: { title: string; text: string; steps: Step[] };
  features: { title: string; text: string; items: Feature[] };
  plans: { title: string; text: string; items: Plan[] };
  openSource: { title: string; text: string; badge: string };
  faq: { title: string; items: Faq[] };
  footer: { tagline: string; license: string; rights: string };
}
