import { SiteLink } from './SiteLink';
import { useEffect, useState } from 'react';
import { Check, Copy, Download, FileText } from 'lucide-react';
import type { ProductRelease, ReleaseAsset } from '../types/downloads';
import { useLanguage } from '../i18n/LanguageContext';
import { releaseCardText } from '../i18n/text/ReleaseCard';

type Os = 'windows' | 'linux';
const OS_LIST: Os[] = ['windows', 'linux'];

interface ReleaseCardProps {
  productName: string;
  tagline: string;
  releases: ProductRelease[];
  /** Version to preselect (a /downloads/:product/:version link). */
  preferredVersion?: string;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  onOpenReleaseNotes: (release: ProductRelease) => void;
}

/** The visitor's operating system; only preselects Windows or Linux, never a CPU/GPU package. */
function detectOs(): Os | null {
  if (typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent.toLowerCase();
  const platform = ((navigator as unknown as { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || '').toLowerCase();
  if (/win/.test(platform) || /windows/.test(ua)) return 'windows';
  if (/android/.test(ua)) return null;
  if (/linux/.test(platform) || /linux|x11/.test(ua)) return 'linux';
  return null;
}

const sizeMb = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;
const choiceKey = (asset: ReleaseAsset) => asset.variant || asset.id;

export function ReleaseCard({ productName, tagline, releases, preferredVersion, loading, error, onRetry, onOpenReleaseNotes }: ReleaseCardProps) {
  const { locale } = useLanguage();
  const zh = locale === 'zh';
  const text = releaseCardText(zh);
  const [version, setVersion] = useState('');
  const [os, setOs] = useState<Os | null>(null);
  // 'cpu' / 'gpu' (kept when the version or system changes), or an asset id for unlabelled packages.
  const [choice, setChoice] = useState('');
  const [copiedDigest, setCopiedDigest] = useState(false);
  useEffect(() => { setOs(current => current ?? detectOs()); }, []);
  useEffect(() => { setVersion(preferredVersion || ''); setCopiedDigest(false); }, [releases, preferredVersion]);

  const release = releases.find(item => item.version === version) || releases[0];
  const packages = release?.assets.filter(item => item.kind === 'package') || [];
  const systems = OS_LIST.filter(item => packages.some(asset => asset.platform === item));
  const system = os && systems.includes(os) ? os : null;
  const candidates = system ? packages.filter(item => item.platform === system) : [];
  // Several candidates (CPU and GPU): the visitor picks; nothing is chosen for them.
  const asset = candidates.length === 1 ? candidates[0] : candidates.find(item => choiceKey(item) === choice);
  const inference = system ? release?.assets.filter(item => item.kind === 'inference' && item.platform === system) || [] : [];
  const osLabel = (value: Os) => value === 'windows' ? text.windows : text.linux;
  const variantLabel = (item: ReleaseAsset) => item.variant === 'gpu' ? text.gpuEdition : item.variant === 'cpu' ? text.cpuEdition : item.name;

  const copyDigest = async (digest: string) => {
    try {
      await navigator.clipboard.writeText(digest.replace(/^sha256:/, ''));
      setCopiedDigest(true);
      setTimeout(() => setCopiedDigest(false), 2000);
    } catch { setCopiedDigest(false); }
  };
  const optionClass = (selected: boolean) => `min-h-11 rounded-xl border px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${selected
    ? 'border-emerald-600 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400 dark:text-emerald-200'
    : 'border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800'}`;

  return <article className="surface-card flex flex-col gap-5 p-6 sm:p-8">
    <header><h2 className="text-xl font-semibold text-zinc-950 dark:text-white">{productName}</h2><p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{tagline}</p></header>
    {loading ? <p role="status" className="py-8 text-sm text-zinc-500 dark:text-zinc-400">{text.loadingReleases}</p> : error ? <div role="alert" className="space-y-4 py-4"><p className="text-sm text-amber-700 dark:text-amber-300">{text.releaseServiceIs}</p><button className="btn-secondary" onClick={onRetry}>{text.retry}</button></div> : !release ? <div className="space-y-4 py-4"><p className="text-sm text-zinc-600 dark:text-zinc-400">{text.noReleasesAre}</p><SiteLink href="/contact" className="text-link text-sm">{text.askAboutProducts}</SiteLink></div> : <>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="form-label">{text.version}<select className="form-input" value={release.version} onChange={event => { setVersion(event.target.value); setCopiedDigest(false); }}>{releases.map(item => <option key={item.version} value={item.version}>{item.version}{item.prerelease ? text.preview : ''}</option>)}</select></label>
        <p className="text-xs text-zinc-500 dark:text-zinc-400 sm:pb-3">{text.published}{release.publishedAt ? new Date(release.publishedAt).toLocaleDateString(zh ? 'zh-CN' : 'en-US') : text.notProvided}</p>
      </div>
      {!systems.length ? <p className="text-sm text-zinc-600 dark:text-zinc-400">{text.thisReleaseHas}</p> : <>
        <fieldset className="space-y-2"><legend className="form-label">{text.operatingSystem}</legend>
          <div className="flex flex-wrap gap-2">{systems.map(item => <button key={item} type="button" aria-pressed={system === item} className={optionClass(system === item)} onClick={() => { setOs(item); setCopiedDigest(false); }}>{osLabel(item)}</button>)}</div>
        </fieldset>
        {candidates.length > 1 && <fieldset className="space-y-2"><legend className="form-label">{text.edition}</legend>
          <div className="flex flex-wrap gap-2">{candidates.map(item => <button key={item.id} type="button" aria-pressed={asset?.id === item.id} className={optionClass(asset?.id === item.id)} onClick={() => { setChoice(choiceKey(item)); setCopiedDigest(false); }}>{variantLabel(item)}</button>)}</div>
          <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">{text.editionHint}</p>
        </fieldset>}
        {!system && <p className="text-sm text-zinc-600 dark:text-zinc-400">{text.chooseSystem}</p>}
      </>}
      {asset && <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
        <p className="break-all font-medium text-zinc-900 dark:text-zinc-200">{asset.name}</p>
        <p>{osLabel(asset.platform === 'windows' ? 'windows' : 'linux')} · {asset.arch === 'unknown' ? '' : `${asset.arch} · `}{sizeMb(asset.size)}</p>
        {asset.digest && <div className="flex items-start justify-between gap-2 pt-1">
          <p className="break-all font-mono text-[11px] text-zinc-500 dark:text-zinc-400"><span className="sr-only">SHA-256 </span>{asset.digest.replace(/^sha256:/, '')}</p>
          <button type="button" onClick={() => void copyDigest(asset.digest!)} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-300 px-2 py-1 text-[11px] text-zinc-700 hover:bg-zinc-200/70 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 cursor-pointer">
            {copiedDigest ? <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-3 w-3" />}
            <span>{copiedDigest ? text.copiedSha256 : text.copySha256}</span>
          </button>
        </div>}
        {asset.checksumUrl && <a href={asset.checksumUrl} className="text-link inline-block">{text.checksumFile}</a>}
      </div>}
      {inference.length > 0 && asset?.variant !== 'cpu' && <div className="space-y-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
        <p>{text.inferenceHint}</p>
        <ul className="space-y-1">{inference.map(item => <li key={item.id}><a href={item.downloadUrl} className="text-link break-all">{item.name}</a> · {sizeMb(item.size)}</li>)}</ul>
      </div>}
      <div className="mt-auto space-y-3 pt-2">{asset ? <a className="btn-primary w-full" href={asset.downloadUrl}><Download className="h-4 w-4" />{text.downloadSelectedPackage}</a> : <button className="btn-primary w-full" disabled>{system ? text.selectAPackage : text.chooseSystem}</button>}<button className="btn-secondary w-full" onClick={() => onOpenReleaseNotes(release)}><FileText className="h-4 w-4" />{text.releaseNotes}</button><SiteLink href="/developers#quickstart" className="block text-center text-sm text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white">{text.quickstartAndInstallation}</SiteLink></div>
    </>}
  </article>;
}
