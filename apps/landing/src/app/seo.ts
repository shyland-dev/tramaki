import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import type { LandingContent } from './content/content';
import { PAGES } from './content/pages';
import { absoluteUrl } from './site';

const GITHUB_ORG = 'https://github.com/shyland-dev';
const LICENSE_URL = 'https://www.gnu.org/licenses/agpl-3.0.html';

/**
 * Meta tags, URL canônica, hreflang e dados estruturados (JSON-LD) de cada página.
 * Roda no pré-render (o HTML já sai com tudo) e de novo no navegador ao trocar de idioma.
 */
@Injectable({ providedIn: 'root' })
export class Seo {
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly document = inject(DOCUMENT);

  apply(content: LandingContent): void {
    const url = absoluteUrl(content.path);
    const image = absoluteUrl('/og-image.png');
    const { title, description, ogLocale, ogImageAlt } = content.meta;

    this.document.documentElement.lang = content.lang;
    this.title.setTitle(title);

    const tags: Record<string, string> = {
      description,
      robots: 'index, follow',
      'og:type': 'website',
      'og:site_name': 'Tramaki',
      'og:title': title,
      'og:description': description,
      'og:url': url,
      'og:locale': ogLocale,
      'og:image': image,
      'og:image:width': '1200',
      'og:image:height': '630',
      'og:image:alt': ogImageAlt,
      'twitter:card': 'summary_large_image',
      'twitter:title': title,
      'twitter:description': description,
      'twitter:image': image,
      'twitter:image:alt': ogImageAlt,
    };
    for (const [key, value] of Object.entries(tags)) {
      const attr = key.startsWith('og:') ? 'property' : 'name';
      this.meta.updateTag({ [attr]: key, content: value }, `${attr}="${key}"`);
    }
    this.meta.removeTag('property="og:locale:alternate"');
    for (const page of PAGES.filter((p) => p.lang !== content.lang)) {
      this.meta.addTag({ property: 'og:locale:alternate', content: page.meta.ogLocale });
    }

    this.setLinks(content);
    this.setJsonLd(content, url);
  }

  private setLinks(content: LandingContent): void {
    const head = this.document.head;
    head
      .querySelectorAll('link[rel="canonical"], link[rel="alternate"][hreflang]')
      .forEach((el) => el.remove());

    this.addLink({ rel: 'canonical', href: absoluteUrl(content.path) });
    for (const page of PAGES) {
      this.addLink({ rel: 'alternate', hreflang: page.lang, href: absoluteUrl(page.path) });
    }
    this.addLink({ rel: 'alternate', hreflang: 'x-default', href: absoluteUrl('/') });
  }

  private addLink(attrs: Record<string, string>): void {
    const link = this.document.createElement('link');
    for (const [key, value] of Object.entries(attrs)) link.setAttribute(key, value);
    this.document.head.appendChild(link);
  }

  private setJsonLd(content: LandingContent, url: string): void {
    const data = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Organization',
          '@id': `${absoluteUrl('/')}#organization`,
          name: 'SHYLAND DEV',
          legalName: 'SHYLAND DEV LTDA',
          sameAs: [GITHUB_ORG],
        },
        {
          '@type': 'WebSite',
          '@id': `${absoluteUrl('/')}#website`,
          name: 'Tramaki',
          url: absoluteUrl('/'),
          inLanguage: PAGES.map((p) => p.lang),
          publisher: { '@id': `${absoluteUrl('/')}#organization` },
        },
        {
          '@type': 'SoftwareApplication',
          name: 'Tramaki',
          url,
          description: content.meta.description,
          inLanguage: content.lang,
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Web, Linux (Docker)',
          license: LICENSE_URL,
          isAccessibleForFree: true,
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'BRL' },
          publisher: { '@id': `${absoluteUrl('/')}#organization` },
        },
        {
          '@type': 'FAQPage',
          inLanguage: content.lang,
          mainEntity: content.faq.items.map((item) => ({
            '@type': 'Question',
            name: item.question,
            acceptedAnswer: { '@type': 'Answer', text: item.answer },
          })),
        },
      ],
    };

    this.document.getElementById('ld-json')?.remove();
    const script = this.document.createElement('script');
    script.id = 'ld-json';
    script.type = 'application/ld+json';
    // `<` escapado: o JSON nunca fecha a tag <script> antes da hora.
    script.textContent = JSON.stringify(data).replace(/</g, '\\u003c');
    this.document.head.appendChild(script);
  }
}
