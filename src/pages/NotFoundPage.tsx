import { SiteLink } from '../components/SiteLink';
import { SeoHead } from '../components/SeoHead';
import { useLanguage } from '../i18n/LanguageContext';
import { notFoundPageText } from '../i18n/text/NotFoundPage';

export function NotFoundPage() {
  const { locale } = useLanguage();
  const zh = locale === 'zh';
  const tx = notFoundPageText(zh);
  return <div className="page-shell py-40 text-center"><SeoHead title={`404 — ${tx.pageNotFound}`} description={tx.thisPageDoes} noindex /><p className="text-sm text-zinc-500 dark:text-zinc-400">404</p><h1 className="my-6 text-4xl font-semibold text-zinc-950 dark:text-white">{tx.pageNotFound}</h1><SiteLink href="/" className="btn-primary">{tx.backToHome}</SiteLink></div>;
}
