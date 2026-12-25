import React from 'react';
import { Mail, Shield, Terminal, ArrowRight } from 'lucide-react';
import { SectionHeader } from '../components/SectionHeader';
import { SeoHead } from '../components/SeoHead';
import { useLanguage } from '../i18n/LanguageContext';
import { aboutPageText } from '../i18n/text/AboutPage';

interface AboutPageProps {
  onOpenContact: () => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({ onOpenContact }) => {
  const { locale } = useLanguage();

  return (
    <div className="page-shell">
      <SeoHead
        title={aboutPageText(locale).title}
        description={aboutPageText(locale).description}
        canonicalPath="/about"
      />

      <div>
        <SectionHeader
          as="h1"
          badge={aboutPageText(locale).badge}
          title={aboutPageText(locale).title}
          description={aboutPageText(locale).description}
        />

        {/* Core Mission Statement Box */}
        <div className="surface-card tech-grid mb-16 space-y-5 p-8 sm:p-12">
          <div className="eyebrow">
            {aboutPageText(locale).brandBadge}
          </div>
          <h2 className="section-title max-w-3xl">
            {aboutPageText(locale).brandHeadline}
          </h2>
          <p className="lead max-w-3xl">
            {aboutPageText(locale).brandParagraph}
          </p>
        </div>

        {/* Engineering Principles */}
        <div className="mb-20">
          <h2 className="section-title mb-8">
            {aboutPageText(locale).principlesHeader}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="surface-card space-y-3 p-7">
              <div className="icon-tile">
                <Shield className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-zinc-950 dark:text-white">{aboutPageText(locale).principle1Title}</h3>
              <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                {aboutPageText(locale).principle1Desc}
              </p>
            </div>

            <div className="surface-card space-y-3 p-7">
              <div className="w-10 h-10 rounded-lg bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 flex items-center justify-center border border-cyan-600/20 dark:border-cyan-500/20">
                <Terminal className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-zinc-950 dark:text-white">{aboutPageText(locale).principle2Title}</h3>
              <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                {aboutPageText(locale).principle2Desc}
              </p>
            </div>

            <div className="surface-card space-y-3 p-7">
              <div className="w-10 h-10 rounded-lg bg-violet-500/10 text-violet-700 dark:text-violet-400 flex items-center justify-center border border-violet-600/20 dark:border-violet-500/20">
                <Shield className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-zinc-950 dark:text-white">{aboutPageText(locale).principle3Title}</h3>
              <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                {aboutPageText(locale).principle3Desc}
              </p>
            </div>
          </div>
        </div>

        {/* Security, Data Sovereignty & Licensing */}
        <section id="security" className="mb-20">
          <div className="mb-8 max-w-2xl">
            <h2 className="section-title">{aboutPageText(locale).securityHeader}</h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{aboutPageText(locale).securitySub}</p>
          </div>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {aboutPageText(locale).securityItems.map(item => (
              <div key={item.title} className="surface-card space-y-2 p-7">
                <h3 className="text-base font-semibold text-zinc-950 dark:text-white">{item.title}</h3>
                <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Global Contacts & Enterprise Pilot */}
        <div className="surface-card flex flex-col justify-between gap-8 p-8 sm:p-10 md:flex-row md:items-center">
          <div className="space-y-3">
            <h2 className="text-2xl font-bold text-zinc-950 dark:text-white">{aboutPageText(locale).contactTitle}</h2>
            <p className="text-xs text-zinc-600 dark:text-zinc-400 max-w-md leading-relaxed">
              {aboutPageText(locale).contactDesc}
            </p>
            <div className="pt-2 flex flex-col gap-1 text-xs text-zinc-600 dark:text-zinc-400">
              <span className="text-zinc-800 dark:text-zinc-300">{aboutPageText(locale).labelWebsites}: https://visiongo.app · https://visiongo.com.cn</span>
              {([
                [aboutPageText(locale).labelGeneral, 'contact@visiongo.app'],
                [aboutPageText(locale).labelSales, 'sales@visiongo.app'],
                [aboutPageText(locale).labelSupport, 'support@visiongo.app'],
              ] as const).map(([label, email]) => (
                <span key={email}>{label}: <a href={`mailto:${email}`} className="text-emerald-700 hover:underline dark:text-emerald-400">{email}</a></span>
              ))}
            </div>
          </div>

          <div className="shrink-0 flex flex-col gap-3 w-full sm:w-auto">
            <button
              onClick={onOpenContact}
              className="btn-primary"
            >
              <span>{aboutPageText(locale).scheduleCall}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <a
              href="mailto:contact@visiongo.app"
              className="btn-secondary"
            >
              <Mail className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
              <span>{aboutPageText(locale).emailEngineering}</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
