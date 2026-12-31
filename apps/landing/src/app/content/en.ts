import type { LandingContent } from './content';

export const EN: LandingContent = {
  lang: 'en',
  path: '/en/',
  meta: {
    title: 'Tramaki: open source collaborative wiki with AI and self-hosting',
    description:
      'Real-time collaborative wiki with reviewed drafts and an official version, AI agent integration via MCP and free self-hosting. Open source (AGPL-3.0).',
    ogLocale: 'en_US',
    ogImageAlt: 'Tramaki: the collaborative wiki with Staging, Production and AI agents',
  },
  nav: {
    label: 'Main navigation',
    skip: 'Skip to content',
    features: 'Features',
    how: 'How it works',
    plans: 'Self-host and cloud',
    faq: 'FAQ',
    switchLang: 'Português',
    menu: 'Open menu',
    closeMenu: 'Close menu',
  },
  theme: { group: 'Theme', light: 'Light', system: 'System', dark: 'Dark' },
  hero: {
    eyebrow: 'Open source · AGPL-3.0',
    title: "Your team's wiki,",
    highlight: 'reviewed before it goes official.',
    text: 'Write together in real time, review the draft and publish only what was approved. AI agents help you write, but never publish on their own.',
    cta: 'Install on your server',
    ctaUrl: 'https://github.com/shyland-dev/tramaki/blob/HEAD/docs/self-host.en.md',
    ctaHint: 'Free, with Docker. The cloud version is coming soon.',
    secondary: 'See how it works',
  },
  how: {
    title: 'From draft to official version',
    text: 'Every page has two layers. Your team writes in Staging; Production only changes after review.',
    steps: [
      {
        title: 'Write together',
        text: 'Open a collaborative session on a Staging page and edit live with your team, with cursors and presence.',
      },
      {
        title: 'Request publishing',
        text: 'The draft saves itself. When you request publishing, it becomes an immutable revision: nothing is lost and the full history is kept.',
      },
      {
        title: 'Review and promote',
        text: 'A reviewer checks the diff and approves. Only then does the revision become the official version in Production.',
      },
    ],
  },
  features: {
    title: 'Built for teams that really document',
    text: 'The best of Notion and Obsidian, with a review workflow and AI under control.',
    items: [
      {
        icon: 'people',
        title: 'Real-time editing',
        text: 'Collaborative sessions with presence and cursors, on a fast rich-text editor.',
      },
      {
        icon: 'layers',
        title: 'Staging and Production',
        text: 'Drafts and the official version kept apart. Production is never edited live.',
      },
      {
        icon: 'robot',
        title: 'AI agents via MCP',
        text: 'Claude Code, ChatGPT, Cursor and Kiro read the wiki and write drafts. Approval always takes a human.',
      },
      {
        icon: 'clock-history',
        title: 'Full history',
        text: 'Immutable revisions with author and origin: session, manual edit, AI or import.',
      },
      {
        icon: 'search',
        title: 'Full-text search',
        text: 'Find any page in your workspace in seconds.',
      },
      {
        icon: 'wifi-off',
        title: 'Offline reading',
        text: 'Installable app (PWA) with the official docs available even without a connection.',
      },
    ],
  },
  plans: {
    title: 'Self-host or cloud: your choice',
    text: 'The same code in both options. Your data, your rules.',
    items: [
      {
        name: 'Self-host',
        badge: 'Free',
        text: 'Run it on your own server with a single docker compose up.',
        items: [
          'Open source (AGPL-3.0)',
          'Images for amd64 and arm64',
          'Works without external services',
          'Sign in with email and password, GitHub, Google or Microsoft',
        ],
      },
      {
        name: 'Cloud',
        badge: 'Coming soon',
        text: 'Hosted by SHYLAND DEV, no servers to worry about.',
        items: [
          'Ready to use',
          'Automatic updates and backups',
          'Isolated workspaces per customer',
          'Support from the Tramaki team',
        ],
      },
    ],
  },
  openSource: {
    title: 'Truly open source',
    text: 'Tramaki is released under the AGPL-3.0. You can study, modify and host the code; anyone offering a modified version as a service must publish their changes.',
    badge: 'AGPL-3.0',
  },
  faq: {
    title: 'Frequently asked questions',
    items: [
      {
        question: 'What is Tramaki?',
        answer:
          'An open source collaborative wiki. Your team edits together in real time, reviews drafts and publishes only what was approved. AI agents can read and write drafts via MCP.',
      },
      {
        question: 'What is the difference between Staging and Production?',
        answer:
          'Staging is the draft, where your team and agents write. Production is the official version: it only changes when a Staging revision is promoted and approved by a reviewer.',
      },
      {
        question: 'Can AI agents publish on their own?',
        answer:
          'No. Agents connected via MCP read Staging and Production and write only to Staging. They can request a promotion, but approval always comes from a human.',
      },
      {
        question: 'Can I host it on my own server?',
        answer:
          'Yes. Self-hosting is free and runs with Docker Compose (web, server, collab and PostgreSQL), with no external services required.',
      },
      {
        question: 'Is Tramaki available yet?',
        answer:
          'Yes, you can self-host it today: follow the installation guide and run it on your own server. The cloud, hosted by SHYLAND DEV, is still under development and will be announced on this page.',
      },
    ],
  },
  footer: {
    tagline: 'Open source collaborative wiki.',
    license: 'AGPL-3.0 license',
    rights: 'SHYLAND DEV LTDA',
  },
};
