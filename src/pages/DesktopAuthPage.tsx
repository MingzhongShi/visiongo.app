import React, { useEffect, useState } from 'react';
import { api, loadAuthConfig } from '../lib/api';
import { CheckCircle2, ArrowRight, Building2, Laptop, RotateCcw, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import { desktopAuthPageText } from '../i18n/text/DesktopAuthPage';
import { apiErrorText, settle } from '../i18n/text/apiErrors';

import { AuthCard } from '../components/AuthCard';
import { SeoHead } from '../components/SeoHead';

interface DesktopTenant {
  tenant_id: string;
  name: string;
  type: 'personal' | 'enterprise';
  role: 'member' | 'org_admin';
}

interface AuthParams {
  redirectUri: string;
  state: string;
  codeChallenge: string;
  codeChallengeMethod?: string;
  // A configured web page (VisionCloud panel) rather than the VisionStudio loopback callback.
  portal: boolean;
  // prompt=login: the client asks for a fresh sign-in, not the browser's existing session.
  reauth: boolean;
}

export const DesktopAuthPage: React.FC = () => {
  const { user, loading } = useAuth();
  const { locale } = useLanguage();
  const text = desktopAuthPageText(locale);
  const [params, setParams] = useState<AuthParams | null>(null);
  const [redirected, setRedirected] = useState(false);
  // The session is older than prompt=login allows: the user must sign in again here.
  const [needsSignIn, setNeedsSignIn] = useState(false);
  // A problem with the link itself: retrying cannot help, the client must start again.
  const [linkError, setLinkError] = useState('');
  // A failure that may pass (network, server): shown with a Retry button.
  const [errorMsg, setErrorMsg] = useState('');
  const [attempt, setAttempt] = useState(0);
  // Organizations the desktop session may act in, for the account they were loaded for.
  const [orgs, setOrgs] = useState<{ userId: string; tenants: DesktopTenant[] } | null>(null);
  const [tenantId, setTenantId] = useState('');
  // Another account signing in here (prompt=login) must never reuse the previous account's organizations.
  const tenants = user && orgs?.userId === user.id ? orgs.tenants : null;
  const choosesTenant = (tenants?.length ?? 0) > 1;

  useEffect(() => {
    setOrgs(null);
    setTenantId('');
    if (!user) return;
    let active = true;
    void settle(api<{ tenants?: DesktopTenant[]; current_tenant_id?: string | null }>('/api/orgs')).then(result => {
      if (!active) return;
      if (!result.ok) { setErrorMsg(apiErrorText(locale, result, desktopAuthPageText(locale).orgsFailed)); return; }
      const list = result.data.tenants || [];
      setOrgs({ userId: user.id, tenants: list });
      setTenantId(result.data.current_tenant_id || list[0]?.tenant_id || '');
    });
    return () => { active = false; };
  }, [user?.id, attempt]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const urlParams = new URLSearchParams(window.location.search);
    const redirectUri = urlParams.get('redirect_uri') || '';
    const state = urlParams.get('state') || '';
    const codeChallenge = urlParams.get('code_challenge') || '';
    const codeChallengeMethod = urlParams.get('code_challenge_method') || undefined;
    const reauth = urlParams.get('prompt') === 'login';
    const t = desktopAuthPageText(locale);

    if (!redirectUri) { setLinkError(t.missingRedirect); return; }
    const loopback = /^http:\/\/(127\.0\.0\.1|localhost):\d{4,5}\/visionxr\/login$/.test(redirectUri);
    if (loopback) {
      // Every client uses PKCE; the former token-in-URL flow was removed.
      if (!codeChallenge) { setLinkError(t.clientNeedsPkce); return; }
      setParams({ redirectUri, state, codeChallenge, codeChallengeMethod, portal: false, reauth });
      return;
    }
    // Web pages receive only an authorization code, so they must use PKCE (S256)
    // and be listed exactly in the server's PORTAL_REDIRECT_URIS.
    let active = true;
    void loadAuthConfig().then(config => {
      if (!active) return;
      if (!config) setErrorMsg(t.configFailed);
      else if (!(config.portalRedirectUris || []).includes(redirectUri)) setLinkError(t.invalidRedirect);
      else if (!codeChallenge || codeChallengeMethod !== 'S256' || !state) setLinkError(t.portalNeedsPkce);
      else setParams({ redirectUri, state, codeChallenge, codeChallengeMethod, portal: true, reauth });
    });
    return () => { active = false; };
  }, [attempt]);

  const retry = () => { setErrorMsg(''); setAttempt(n => n + 1); };

  const handleAuthorize = async () => {
    if (!user || !params || !tenants) return;
    setErrorMsg('');
    const callbackUrl = new URL(params.redirectUri);
    callbackUrl.searchParams.set('state', params.state);
    // Fetch a short-lived authorization code instead of putting a token in the URL.
    const response = await settle(api<{ code?: string; error?: string }>('/api/auth/desktop-code', {
      code_challenge: params.codeChallenge,
      code_challenge_method: params.codeChallengeMethod || 'S256',
      // The server checks the return address and binds it into the code.
      redirect_uri: params.redirectUri,
      ...(tenantId ? { tenant_id: tenantId } : {}),
      // Five minutes, the lifetime of the code itself.
      ...(params.reauth ? { max_age: 300 } : {}),
    }));
    if (response.status === 401 && response.data.error === 'login_required') {
      setNeedsSignIn(true);
      return;
    }
    if (!response.ok || !response.data.code) {
      setErrorMsg(apiErrorText(locale, response, text.authorizeFailed));
      return;
    }
    callbackUrl.searchParams.set('code', response.data.code);
    setRedirected(true);
    window.location.href = callbackUrl.toString();
  };

  useEffect(() => {
    // Auto redirect only when there is no organization to choose.
    if (user && params && tenants && !choosesTenant && !redirected && !errorMsg && !linkError && !needsSignIn) {
      const timer = setTimeout(() => {
        void handleAuthorize();
      }, 800);
      return () => clearTimeout(timer);
    }
  }, [user, params, tenants, choosesTenant, redirected, errorMsg, linkError, needsSignIn]);

  const portal = params?.portal ?? false;
  const portalHost = (() => { try { return params ? new URL(params.redirectUri).host : ''; } catch { return ''; } })();

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100 font-sans pt-32 pb-24 flex items-center justify-center px-4">
      <SeoHead
        noindex
        title={portal ? text.seoTitlePortal : text.seoTitle}
        description={text.seoDescription}
        canonicalPath="/auth/desktop"
      />

      <div className="max-w-md w-full p-8 rounded-3xl bg-white border border-zinc-200 shadow-xl dark:bg-zinc-900/80 dark:border-zinc-800 dark:shadow-2xl text-center space-y-6 tech-grid">
        <div className="w-16 h-16 rounded-2xl bg-zinc-100 border border-zinc-200 text-emerald-700 dark:bg-zinc-950 dark:border-zinc-800 dark:text-emerald-400 flex items-center justify-center mx-auto shadow-inner">
          <Laptop className="w-8 h-8" aria-hidden="true" />
        </div>

        <div>
          <h1 className="text-2xl font-bold text-zinc-950 dark:text-white tracking-tight">
            {portal ? text.titlePortal : text.title}
          </h1>
          <p className="text-zinc-600 dark:text-zinc-400 text-xs mt-2">
            {portal ? text.leadPortal(portalHost) : text.lead}
          </p>
        </div>

        {linkError || errorMsg ? (
          <div className="space-y-4">
            <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-300 text-red-700 dark:bg-red-950/40 dark:border-red-800 dark:text-red-300 text-sm">
              {linkError || errorMsg}
            </div>
            {!linkError && (
              <button type="button" onClick={retry} className="btn-secondary w-full">
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>{text.retry}</span>
              </button>
            )}
          </div>
        ) : loading ? (
          <div className="py-8 flex justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-emerald-500" />
          </div>
        ) : !user || needsSignIn ? (
          <div className="space-y-4">
            <p className="text-zinc-700 dark:text-zinc-300 text-sm">
              {needsSignIn ? text.signInAgain : text.signInFirst}
            </p>
            <div>
              <AuthCard onSuccess={() => setNeedsSignIn(false)} />
            </div>
            <p className="text-xs text-zinc-500">
              {portal ? text.returnPortal : text.returnStudio}
            </p>
          </div>
        ) : redirected ? (
          <div className="space-y-4 py-4">
            <CheckCircle2 className="w-12 h-12 text-emerald-600 dark:text-emerald-400 mx-auto animate-bounce" aria-hidden="true" />
            <p role="status" className="text-emerald-700 dark:text-emerald-300 font-medium">
              {portal ? text.donePortal : text.doneStudio}
            </p>
            {!portal && <p className="text-xs text-zinc-500">{text.closeTab}</p>}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-200 dark:bg-zinc-950/60 dark:border-zinc-800 text-left flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 flex items-center justify-center font-bold">
                {user.displayName ? user.displayName[0].toUpperCase() : <User className="w-5 h-5" />}
              </div>
              <div className="overflow-hidden">
                <div className="font-semibold text-zinc-950 dark:text-white truncate text-sm">{user.displayName || user.email}</div>
                <div className="text-xs text-zinc-600 dark:text-zinc-400 truncate">{user.email}</div>
              </div>
            </div>

            {choosesTenant && tenants && (
              <fieldset className="space-y-2 text-left">
                <legend className="text-xs text-zinc-600 dark:text-zinc-400 mb-2">{text.chooseOrg}</legend>
                {tenants.map(tenant => (
                  <label
                    key={tenant.tenant_id}
                    className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer text-sm ${
                      tenantId === tenant.tenant_id ? 'border-emerald-600/40 bg-emerald-500/10 dark:border-emerald-500/50 dark:bg-emerald-500/5' : 'border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950/60'
                    }`}
                  >
                    <input
                      type="radio"
                      name="tenant"
                      value={tenant.tenant_id}
                      checked={tenantId === tenant.tenant_id}
                      onChange={() => setTenantId(tenant.tenant_id)}
                      className="accent-emerald-600 dark:accent-emerald-500"
                    />
                    <Building2 className="w-4 h-4 text-zinc-500 shrink-0" />
                    <span className="flex-1 truncate text-zinc-800 dark:text-zinc-200">{tenant.name}</span>
                    <span className="text-[10px] text-zinc-500">
                      {tenant.type === 'personal' ? text.personal : tenant.role === 'org_admin' ? text.admin : text.member}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}

            {!tenants && <p role="status" className="text-xs text-zinc-500">{text.loadingOrgs}</p>}
            <button
              type="button"
              disabled={!tenants || !params}
              onClick={() => void handleAuthorize()}
              className="btn-primary w-full"
            >
              <span>{text.authorize}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
