import React, { useEffect, useRef, useState } from 'react';
import { loadAuthConfig } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useLanguage } from '../i18n/LanguageContext';
import { googleSignInButtonText } from '../i18n/text/GoogleSignInButton';

interface GoogleSignInButtonProps {
  onSuccess?: () => void;
  className?: string;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential: string }) => void;
            auto_select?: boolean;
            cancel_on_tap_outside?: boolean;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: {
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with';
              shape?: 'rectangular' | 'pill' | 'circle';
              width?: number;
              locale?: string;
            }
          ) => void;
          prompt?: () => void;
        };
      };
    };
  }
}

type GisState = 'loading' | 'ready' | 'unavailable';

const SCRIPT_ID = 'google-jssdk';
const isPlaceholder = (id: string) => id.includes('your_google_client_id') || id.includes('visiongo.apps.googleusercontent.com');

/** Loads Google Identity Services once per page; resolves false when the script cannot load (blocked, offline). */
let gisRequest: Promise<boolean> | null = null;
const loadGis = (): Promise<boolean> => {
  if (window.google?.accounts?.id) return Promise.resolve(true);
  gisRequest ??= new Promise<boolean>(resolve => {
    document.getElementById(SCRIPT_ID)?.remove();
    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(!!window.google?.accounts?.id);
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  }).then(ok => { if (!ok) gisRequest = null; return ok; });
  return gisRequest;
};

export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({ onSuccess, className = '' }) => {
  const { loginWithGoogle } = useAuth();
  const { theme } = useTheme();
  const { locale } = useLanguage();
  const text = googleSignInButtonText(locale);
  const buttonRef = useRef<HTMLDivElement>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const [gis, setGis] = useState<GisState>('loading');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The latest callbacks, so a parent passing a new inline onSuccess does not re-initialize Google's library.
  const latest = useRef({ onSuccess, loginWithGoogle, locale });
  latest.current = { onSuccess, loginWithGoogle, locale };

  // The client ID: the build's, else the server's sign-in configuration.
  useEffect(() => {
    let active = true;
    const built = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';
    if (built && !isPlaceholder(built)) { setClientId(built); return; }
    void loadAuthConfig().then(config => {
      if (!active) return;
      const id = config?.googleClientId;
      if (id && !isPlaceholder(id)) setClientId(id);
      else setGis('unavailable');
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!clientId) return;
    let active = true;
    void loadGis().then(ok => {
      if (!active) return;
      if (!ok) { setGis('unavailable'); return; }
      try {
        window.google!.accounts.id.initialize({
          client_id: clientId,
          callback: async response => {
            if (!response.credential) return;
            setLoading(true);
            setError(null);
            const signedIn = await latest.current.loginWithGoogle(response.credential);
            setLoading(false);
            if (signedIn) latest.current.onSuccess?.();
            else setError(googleSignInButtonText(latest.current.locale).authenticationVerificationFailed);
          },
        });
        setGis('ready');
      } catch (err) {
        console.warn('[GIS] Could not initialize Google sign-in:', err);
        setGis('unavailable');
      }
    });
    return () => { active = false; };
  }, [clientId]);

  // Draw (and redraw on theme or language change) Google's own button.
  useEffect(() => {
    if (gis !== 'ready' || !buttonRef.current || !window.google?.accounts?.id) return;
    try {
      buttonRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(buttonRef.current, {
        theme: theme === 'dark' ? 'filled_black' : 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'pill',
        width: 280,
        locale: locale === 'zh' ? 'zh_CN' : 'en',
      });
    } catch (err) {
      console.warn('[GIS] Error rendering Google button:', err);
      setGis('unavailable');
    }
  }, [gis, theme, locale]);

  return (
    <div className={`flex flex-col items-center gap-3 ${className}`}>
      {/* Google's own button */}
      <div ref={buttonRef} className={gis === 'unavailable' ? 'hidden' : 'min-h-[44px] flex items-center justify-center'} aria-busy={gis === 'loading' || loading} />

      {gis === 'unavailable' && (
        <p className="text-[11px] text-amber-700 dark:text-amber-300 text-center max-w-[280px]">
          {text.unavailable}
        </p>
      )}
      {loading && <p role="status" className="text-[11px] text-zinc-500">{text.connecting}</p>}
      {error && <p role="alert" className="text-[11px] text-red-700 dark:text-red-300">{error}</p>}
    </div>
  );
};
