import React, { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Mail, PackageCheck, RefreshCw, Search, Upload, UserPlus, Users } from 'lucide-react';
import { Alert, Panel, api, ui } from './ui';
import { useAction } from './useOrgResource';
import { localizedPath } from '../../../shared/routing';
import { apiErrorText, commonText, settle } from '../../i18n/text/apiErrors';
import { platformAdminPanelText } from '../../i18n/text/PlatformAdminPanel';

interface AdminInquiry {
  id: string;
  name: string;
  email: string;
  company: string;
  country: string;
  product: string;
  message: string;
  locale: string;
  source: string;
  created_at: string;
  notification_status: string;
}

interface AdminUser {
  id: string;
  email: string;
  display_name: string | null;
  role: string;
  auth_provider: string | null;
  has_password: number;
  created_at: string;
  last_login_at: string | null;
}

interface ReleaseRow {
  product: string;
  platform: string;
  channel: string;
  latest: string;
  min_supported: string;
  url: string | null;
  sha256: string | null;
  notes_url: string | null;
  published_at: string | null;
  updated_at?: string;
}

/** What to hand over: a temporary password or a code, shown once. */
interface Handover {
  title: string;
  message: string;
}

const input = `${ui.input} flex-1 basis-48`;
const button = ui.primary;
const smallButton = ui.small;
const badge = ui.badge;

/** A server time (ISO, or SQLite "YYYY-MM-DD HH:MM:SS" in UTC) in the viewer's local time. */
const localTime = (value: string, zh: boolean, dateOnly = false) => {
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(' ', 'T')}Z`;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return value;
  const locale = zh ? 'zh-CN' : 'en-US';
  return dateOnly ? date.toLocaleDateString(locale) : date.toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' });
};

/** Platform administrators: accounts without email delivery, release manifests, and inquiries. */
export const PlatformAdminPanel: React.FC<{ zh: boolean; section: 'accounts' | 'releases' | 'inquiries' }> = ({ zh, section }) => {
  const text = platformAdminPanelText(zh);
  const signInUrl = typeof window !== 'undefined' ? `${window.location.origin}${localizedPath('/my', zh ? 'zh' : 'en')}` : '';
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [emailSignIn, setEmailSignIn] = useState(true);
  const [emailDelivery, setEmailDelivery] = useState(true);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [handover, setHandover] = useState<Handover | null>(null);
  const [copied, setCopied] = useState(false);

  const [releases, setReleases] = useState<ReleaseRow[] | null>(null);
  const [release, setRelease] = useState({ product: 'studio', platform: 'windows-x64', channel: 'stable', latest: '',
                                           min_supported: '', url: '', sha256: '', notes_url: '' });
  const [releaseNotice, setReleaseNotice] = useState('');
  const [inquiries, setInquiries] = useState<AdminInquiry[] | null>(null);
  const [loadError, setLoadError] = useState('');

  const search = useCallback(async (q: string) => {
    const result = await settle(api(`/api/admin/users?q=${encodeURIComponent(q)}`));
    if (!result.ok) { setLoadError(apiErrorText(zh, result, text.couldNotLoad)); return; }
    setLoadError('');
    setUsers(result.data.users || []);
    setEmailSignIn(result.data.email_sign_in !== false);
    setEmailDelivery(!!result.data.email_delivery);
  }, [zh]);

  const loadReleases = useCallback(async () => {
    const result = await settle(api('/api/admin/releases'));
    if (!result.ok) { setLoadError(apiErrorText(zh, result, text.couldNotLoadReleases)); return; }
    setLoadError('');
    setReleases(result.data.releases || []);
  }, [zh]);

  const loadInquiries = useCallback(async () => {
    const result = await settle(api('/api/admin/inquiries'));
    if (!result.ok) { setLoadError(apiErrorText(zh, result, text.couldNotLoadInquiries)); return; }
    setLoadError('');
    setInquiries(result.data.inquiries || []);
  }, [zh]);

  useEffect(() => {
    if (section === 'accounts') void search('');
    else if (section === 'releases') void loadReleases();
    else void loadInquiries();
  }, [section, search, loadReleases, loadInquiries]);

  const { busy, error, setError, run } = useAction(zh, text.operationFailed, () => search(query));
  const act: typeof run = (action, done) => { setCopied(false); return run(action, done); };

  const passwordHandover = (email: string, password: string, created: boolean) => setHandover({
    title: created ? (text.accountCreated) : (text.passwordReset),
    message: text.visiongoAccount(email, password, signInUrl),
  });

  const codeHandover = (email: string, code: string, purpose: string) => setHandover({
    title: purpose === 'reset' ? (text.passwordResetCode) : (text.signUpCode),
    message: text.codeHandover(email, code, signInUrl, purpose === 'reset'),
  });

  const copy = async () => {
    if (!handover) return;
    try { await navigator.clipboard.writeText(handover.message); setCopied(true); } catch { setCopied(false); }
  };

  const [publishing, setPublishing] = useState(false);
  const publish = async (event: React.FormEvent) => {
    event.preventDefault();
    setReleaseNotice('');
    setPublishing(true);
    try {
      const body = { ...release, min_supported: release.min_supported || release.latest };
      const result = await settle(api('/api/admin/releases', body));
      if (!result.ok) { setReleaseNotice(apiErrorText(zh, result, text.couldNotPublish)); return; }
      setReleaseNotice(text.published(body.product, body.latest, body.platform, body.channel));
      await loadReleases();
    } finally {
      setPublishing(false);
    }
  };

  const field = (key: keyof typeof release, placeholder: string, extra: Partial<React.InputHTMLAttributes<HTMLInputElement>> = {}) => (
    <input value={release[key]} onChange={event => setRelease({ ...release, [key]: event.target.value })}
           placeholder={placeholder} aria-label={placeholder} className={input} {...extra} />
  );

  return (
    <div className="space-y-6">
      {(error || loadError) && <Alert tone="error">{error || loadError}</Alert>}

      {section === 'accounts' && (
      <Panel icon={<Users className="h-4 w-4 text-zinc-400" />} title={text.accounts}
             description={text.findAccountsCreate}>
        {!emailDelivery && emailSignIn && (
          <p className="p-3 rounded-xl border border-amber-500/40 bg-amber-50 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/5 dark:text-amber-200">
            {text.thisSiteCannot}
          </p>
        )}
        {!emailSignIn && (
          <p className="text-sm text-zinc-500">
            {text.thisSiteSigns}
          </p>
        )}

        {emailSignIn && (
          <form className="flex flex-wrap gap-2" onSubmit={event => {
            event.preventDefault();
            const email = newEmail.trim().toLowerCase();
            void act(() => api('/api/admin/users', { email, display_name: newName }),
                     data => { passwordHandover(email, data.temporary_password, true); setNewEmail(''); setNewName(''); });
          }}>
            <input type="email" required value={newEmail} onChange={event => setNewEmail(event.target.value)}
                   placeholder={text.emailOfThe} className={input} />
            <input value={newName} onChange={event => setNewName(event.target.value)}
                   placeholder={text.nameOptional} className={input} />
            <button type="submit" disabled={busy} className={button}>
              <UserPlus className="w-3.5 h-3.5" />
              <span>{text.createAccount}</span>
            </button>
            <button type="button" disabled={busy} className={button} onClick={() => {
              const email = newEmail.trim().toLowerCase();
              if (!email) { setError(text.enterAnEmail); return; }
              void act(() => api('/api/admin/users/code', { email, purpose: 'register' }),
                       data => codeHandover(email, data.code, 'register'));
            }}>
              <KeyRound className="w-3.5 h-3.5" />
              <span>{text.issueSignUp}</span>
            </button>
          </form>
        )}

        {handover && (
          <div className="p-3 rounded-xl border border-emerald-600/30 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-emerald-800 dark:text-emerald-300">{handover.title}</span>
              <button type="button" onClick={() => void copy()} className={smallButton}>
                <span className="inline-flex items-center gap-1 text-sm"><Copy className="w-3 h-3" />{copied ? (text.copied) : (text.copy)}</span>
              </button>
            </div>
            <pre className="whitespace-pre-wrap break-all text-sm text-zinc-900 dark:text-zinc-200 font-mono">{handover.message}</pre>
            <p className="text-[11px] text-zinc-500">
              {text.shownOnlyThis}
            </p>
          </div>
        )}

        <form className="flex gap-2" onSubmit={event => { event.preventDefault(); void search(query); }}>
          <input value={query} onChange={event => setQuery(event.target.value)}
                 placeholder={text.searchByEmail} className={input} />
          <button type="submit" className={button}><Search className="w-3.5 h-3.5" /><span>{text.search}</span></button>
        </form>
        <div className="space-y-2">
          {users.length === 0 && <p className="text-sm text-zinc-500">{text.noAccountsFound}</p>}
          {users.map(account => (
            <div key={account.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-zinc-50 border border-zinc-200 dark:bg-zinc-950 dark:border-zinc-800 text-sm">
              <div className="min-w-0">
                <div className="text-zinc-900 dark:text-zinc-200 truncate">
                  {account.display_name || account.email}
                  {account.role === 'super_admin' && <span className={`${badge} ml-2 border-emerald-600/30 text-emerald-700 dark:border-emerald-500/30 dark:text-emerald-400`}>{text.platformAdmin}</span>}
                </div>
                <div className="text-zinc-500 font-mono truncate">
                  {account.email} · {account.last_login_at
                    ? `${text.lastSignIn} ${localTime(account.last_login_at, zh, true)}`
                    : text.neverSignedIn(localTime(account.created_at, zh, true))}
                </div>
              </div>
              {emailSignIn && (
                <div className="flex items-center gap-2">
                  <button type="button" disabled={busy} className={smallButton} onClick={() => {
                    if (!window.confirm(text.resetThe(account.email))) return;
                    void act(() => api('/api/admin/users/reset-password', { email: account.email }),
                             data => passwordHandover(account.email, data.temporary_password, false));
                  }}>{text.resetPassword}</button>
                  <button type="button" disabled={busy} className={smallButton} onClick={() => void act(
                    () => api('/api/admin/users/code', { email: account.email, purpose: 'reset' }),
                    data => codeHandover(account.email, data.code, 'reset'))}>
                    {text.resetCode}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </Panel>
      )}

      {section === 'releases' && (
      <Panel icon={<PackageCheck className="h-4 w-4 text-zinc-400" />} title={text.softwareReleases}
             description={text.visionstudioAndVisionedge}>
        <div className="space-y-2">
          {releases === null ? (!loadError && <p className={ui.muted}>{commonText(zh).loading}</p>)
            : releases.length === 0 && <p className="text-sm text-amber-700 dark:text-amber-300">{text.nothingPublishedYet}</p>}
          {(releases ?? []).map(row => (
            <button type="button" key={`${row.product}-${row.platform}-${row.channel}`}
                    onClick={() => setRelease({ product: row.product, platform: row.platform, channel: row.channel, latest: row.latest,
                                                min_supported: row.min_supported, url: row.url || '', sha256: row.sha256 || '', notes_url: row.notes_url || '' })}
                    className="w-full text-left p-3 rounded-xl bg-zinc-50 border border-zinc-200 hover:border-zinc-300 dark:bg-zinc-950 dark:border-zinc-800 dark:hover:border-zinc-700 text-sm cursor-pointer">
              <div className="text-zinc-900 dark:text-zinc-200 font-mono">{row.product} · {row.platform} · {row.channel}</div>
              <div className="text-zinc-500 font-mono break-all">
                {text.latest} {row.latest} · {text.min} {row.min_supported}{row.url ? ` · ${row.url}` : ''}
              </div>
            </button>
          ))}
        </div>
        <form className="space-y-2" onSubmit={publish}>
          <div className="flex flex-wrap gap-2">
            <select value={release.product} onChange={event => setRelease({ ...release, product: event.target.value })} className={input} aria-label={text.product}>
              <option value="studio">studio</option>
              <option value="edge">edge</option>
              <option value="runtime">runtime</option>
            </select>
            {field('platform', text.platformEG, { required: true, list: 'release-platforms' })}
            <datalist id="release-platforms"><option value="windows-x64" /><option value="linux-x64" /></datalist>
            {field('channel', text.channelEG, { required: true })}
          </div>
          <div className="flex flex-wrap gap-2">
            {field('latest', text.latestEG, { required: true })}
            {field('min_supported', text.minimumSupportedEmpty)}
          </div>
          <div className="flex flex-wrap gap-2">
            {field('url', text.installerUrlHttps)}
            {field('sha256', text.installerSha256)}
            {field('notes_url', text.releaseNotesUrl)}
          </div>
          {releaseNotice && <p className="text-sm text-zinc-700 dark:text-zinc-300">{releaseNotice}</p>}
          <button type="submit" disabled={publishing} className={button}>
            <Upload className="w-3.5 h-3.5" />
            <span>{text.publish}</span>
          </button>
        </form>
      </Panel>
      )}

      {section === 'inquiries' && (
      <Panel icon={<Mail className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />} title={text.inquiriesTitle}
             description={text.inquiriesDesc}
             actions={<button type="button" onClick={() => void loadInquiries()} className={ui.secondary}><RefreshCw className="h-3.5 w-3.5" />{text.refresh}</button>}>
        <div className="space-y-3">
          {inquiries === null ? (!loadError && <p className={ui.muted}>{commonText(zh).loading}</p>)
            : inquiries.length === 0 && <p className="text-sm text-zinc-500">{text.noInquiriesYet}</p>}
          {(inquiries ?? []).map(item => (
            <div key={item.id} className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-zinc-950 dark:text-white">{item.name}</span>
                  {item.company && <span className="text-xs text-zinc-500 dark:text-zinc-400">· {item.company}</span>}
                  <a href={`mailto:${item.email}`} className="font-mono text-xs text-emerald-700 dark:text-emerald-400 hover:underline">{item.email}</a>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className={`${badge} ${item.notification_status === 'sent' ? 'border-emerald-600/30 text-emerald-700 dark:border-emerald-500/30 dark:text-emerald-400' : item.notification_status === 'failed' ? 'border-amber-600/35 text-amber-700 dark:border-amber-500/30 dark:text-amber-300' : 'border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400'}`}>
                    {item.notification_status === 'sent' ? text.inquiryStatusSent : item.notification_status === 'failed' ? text.inquiryStatusFailed : text.inquiryStatusPending}
                  </span>
                  <time dateTime={item.created_at} className="tabular-nums text-zinc-500">{localTime(item.created_at, zh)}</time>
                </div>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">{item.message}</p>
              <div className="flex flex-wrap gap-3 font-mono text-[11px] text-zinc-500">
                <span>{item.product}</span>
                {item.source && <span>{item.source}</span>}
                <span>{item.id}</span>
              </div>
            </div>
          ))}
        </div>
      </Panel>
      )}
    </div>
  );
};
