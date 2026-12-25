import { useEffect } from 'react';
import { localizedPath, PUBLIC_ROUTES, stripLocalePath } from '../../shared/routing';
import { buildPageSchema } from '../../shared/seoSchema';
import { useLanguage } from '../i18n/LanguageContext';

interface SeoHeadProps {
  /** Used only for paths not listed in shared/routes.json (404, account, download versions…). */
  title: string;
  description: string;
  canonicalPath?: string;
  noindex?: boolean;
}

/**
 * Keeps <head> in step with client-side navigation. Public pages take their title and description
 * from shared/routes.json, the same source scripts/generate-routes.js prerenders from, so the
 * head does not change when a prerendered page hydrates.
 */
export function SeoHead({ title, description, canonicalPath = '/', noindex = false }: SeoHeadProps) {
  const { locale } = useLanguage();
  useEffect(() => {
    const plainPath = stripLocalePath(canonicalPath);
    const route = noindex ? undefined : PUBLIC_ROUTES.find(entry => entry.path === plainPath);
    const pageTitle = route ? route.title[locale] : title;
    const pageDescription = route ? route.description[locale] : description;
    const fullTitle = pageTitle.includes('VISIONGO') ? pageTitle : `${pageTitle} | VISIONGO`;
    document.title = fullTitle;
    const meta = (attr: 'name' | 'property', key: string, value: string) => {
      let element = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!element) { element = document.createElement('meta'); element.setAttribute(attr, key); document.head.appendChild(element); }
      element.setAttribute('content', value);
    };
    const url = `${window.location.origin}${localizedPath(canonicalPath, locale)}`;
    meta('name', 'title', fullTitle); meta('name', 'description', pageDescription); meta('name', 'robots', noindex ? 'noindex, follow' : 'index, follow');
    meta('property', 'og:title', fullTitle); meta('property', 'og:description', pageDescription); meta('property', 'og:url', url);
    meta('name', 'twitter:title', fullTitle); meta('name', 'twitter:description', pageDescription); meta('name', 'twitter:url', url);
    meta('property', 'og:locale', locale === 'zh' ? 'zh_CN' : 'en_US');
    meta('property', 'og:locale:alternate', locale === 'zh' ? 'en_US' : 'zh_CN');
    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) { canonical = document.createElement('link'); canonical.setAttribute('rel', 'canonical'); document.head.appendChild(canonical); }
    canonical.setAttribute('href', url);
    document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach(element => element.remove());
    if (!noindex) for (const language of ['en', 'zh', 'x-default'] as const) {
      const link = document.createElement('link'); link.rel = 'alternate'; link.hreflang = language === 'zh' ? 'zh-CN' : language;
      link.href = `${window.location.origin}${localizedPath(canonicalPath, language === 'zh' ? 'zh' : 'en')}`; document.head.appendChild(link);
    }
    document.head.querySelectorAll('script[type="application/ld+json"]').forEach(element => element.remove());
    if (!noindex) {
      const schema = document.createElement('script'); schema.type = 'application/ld+json';
      schema.textContent = JSON.stringify(buildPageSchema({
        plainPath,
        title: fullTitle,
        description: pageDescription,
        url,
        origin: window.location.origin,
        locale,
      }));
      document.head.appendChild(schema);
    }
  }, [title, description, canonicalPath, noindex, locale]);
  return null;
}
