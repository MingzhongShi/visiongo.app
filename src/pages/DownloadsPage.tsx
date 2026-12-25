import { SiteLink } from '../components/SiteLink';
import { api } from '../lib/api';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ReleaseCard } from '../components/ReleaseCard';
import { ReleaseNotesModal } from '../components/ReleaseNotesModal';
import { SeoHead } from '../components/SeoHead';
import { SectionHeader } from '../components/SectionHeader';
import type { ProductRelease, DownloadableProduct } from '../types/downloads';
import { useLanguage } from '../i18n/LanguageContext';
import { navbarText } from '../i18n/text/Navbar';
import { downloadsPageText } from '../i18n/text/DownloadsPage';

/**
 * One VisionAgent package card (Studio, Runtime and Edge ship together since 6.2).
 * /downloads/:product/:version preselects that version; the earlier product slugs
 * (visionstudio, visionruntime, visionedge) open the same card.
 */
export function DownloadsPage({ initialProduct, initialVersion }: { initialProduct?: DownloadableProduct; initialVersion?: string; onNavigate: (path: string) => void; onOpenContact: () => void }) {
  const { locale } = useLanguage();
  const zh = locale === 'zh';
  const text = downloadsPageText(zh);
  // Prereleases are always fetched and filtered here, so a linked preview version is found
  // and the preview toggle needs no second request.
  const [allReleases, setAllReleases] = useState<ProductRelease[]>([]);
  const [failed, setFailed] = useState(false);
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [includePrereleases, setIncludePrereleases] = useState(false);
  const [notes, setNotes] = useState<ProductRelease | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    setNotes(null);
    void (async () => {
      try {
        const { ok, data } = await api('/api/releases?includePrereleases=true', undefined, { signal: controller.signal });
        if (!ok || !Array.isArray(data.releases)) throw new Error('Release service unavailable');
        if (controller.signal.aborted) return;
        setAllReleases(data.releases);
        setStale(!!data.stale);
      } catch {
        if (controller.signal.aborted) return;
        setAllReleases([]);
        setStale(false);
        setFailed(true);
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [attempt]);
  const linked = initialVersion ? allReleases.find(item => item.version.toLowerCase() === initialVersion.toLowerCase()) : undefined;
  // Derived, so the warning disappears as soon as the link no longer names a version.
  const missingVersion = !loading && !failed && !!initialVersion && !linked;
  useEffect(() => { if (linked?.prerelease) setIncludePrereleases(true); }, [linked]);
  const releases = useMemo(() => includePrereleases ? allReleases : allReleases.filter(item => !item.prerelease), [allReleases, includePrereleases]);
  const closeNotes = useCallback(() => setNotes(null), []);
  const legacyProduct = !!initialProduct && initialProduct !== 'visionagent';
  return <div className="page-shell">
    <SeoHead title={text.downloadsSoftwareReleases} description={text.choosePublishedVisiongo} canonicalPath="/downloads" />
    <SectionHeader as="h1" badge={navbarText(zh).downloads} title={text.downloadAndStart} description={text.noSignIn} />
    <div className="mb-8 flex flex-wrap items-center justify-between gap-4"><label className="flex min-h-11 items-center gap-3 text-sm text-zinc-700 dark:text-zinc-300"><input type="checkbox" className="accent-emerald-600 dark:accent-emerald-400" checked={includePrereleases} onChange={event => setIncludePrereleases(event.target.checked)} />{text.includePreviewReleases}</label><SiteLink href="/developers#quickstart" className="text-link">{text.firstTimeRead}</SiteLink></div>
    {legacyProduct && !initialVersion && <p role="status" className="mb-6 text-sm text-zinc-600 dark:text-zinc-400">{text.combinedPackage}</p>}
    {missingVersion && <p role="alert" className="mb-6 rounded-xl border border-amber-500/40 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/5 dark:text-amber-300">{text.theLinkedVersion}</p>}
    {stale && !loading && <p role="status" className="mb-6 text-sm text-zinc-600 dark:text-zinc-400">{text.staleList}</p>}
    <div className="mx-auto max-w-3xl">
      <ReleaseCard productName="VisionAgent" tagline={text.packageTagline} releases={releases} preferredVersion={linked?.version} loading={loading} error={failed} onRetry={() => setAttempt(value => value + 1)} onOpenReleaseNotes={setNotes} />
    </div>
    <section id="requirements" className="surface-card mt-10 space-y-4 p-6 sm:p-8"><h2 className="text-xl font-semibold text-zinc-950 dark:text-white">{text.installationAndCompatibility}</h2><p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{text.supportedOperatingSystems}</p><p className="text-sm text-zinc-600 dark:text-zinc-400">{text.connectivityRequirementsDepend}</p><div className="flex flex-wrap gap-5 text-sm"><SiteLink href="/developers#quickstart" className="text-link">{text.installationAndFirst}</SiteLink><SiteLink href="/contact" className="text-link">{text.askAboutVersion}</SiteLink></div></section>
    <section id="faq" className="mt-10 space-y-5">
      <h2 className="text-xl font-semibold text-zinc-950 dark:text-white">{text.faqTitle}</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {text.faqs.map(item => (
          <div key={item.q} className="surface-card space-y-2 p-6">
            <h3 className="text-base font-medium text-zinc-950 dark:text-white">{item.q}</h3>
            <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">{item.a}</p>
          </div>
        ))}
      </div>
    </section>
    <ReleaseNotesModal isOpen={!!notes} onClose={closeNotes} productName="VisionAgent" release={notes} allReleases={releases} onSelectRelease={setNotes} />
  </div>;
}
