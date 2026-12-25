import React, { useState, useEffect } from 'react';
import { loadAuthConfig } from '../lib/api';
import { useLanguage } from '../i18n/LanguageContext';
import { gitHubSignInButtonText } from '../i18n/text/GitHubSignInButton';

interface GitHubSignInButtonProps {
  className?: string;
}

export const GitHubSignInButton: React.FC<GitHubSignInButtonProps> = ({ className = '' }) => {
  const { locale } = useLanguage();
  const [loading, setLoading] = useState(false);
  // undefined while the sign-in configuration is still loading.
  const [githubClientId, setGithubClientId] = useState<string | null | undefined>(() => import.meta.env.VITE_GITHUB_CLIENT_ID || undefined);

  useEffect(() => {
    if (githubClientId !== undefined) return;
    void loadAuthConfig().then(config => {
      const id = config?.githubClientId;
      setGithubClientId(id && !id.includes('your_github_client_id') ? id : null);
    });
  }, [githubClientId]);

  // Coming back with the browser's Back button restores this page from the back/forward cache with
  // "connecting" still showing: clear it.
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => { if (event.persisted) setLoading(false); };
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  const handleSignIn = () => {
    if (!githubClientId) return;
    setLoading(true);
    // Keep the query: the desktop sign-in page carries the PKCE handshake in it.
    const returnUrl = encodeURIComponent(`${window.location.pathname}${window.location.search}`);
    window.location.href = `/api/auth/github?returnUrl=${returnUrl}`;
  };

  const isConfigured = Boolean(githubClientId);

  return (
    <div className={`flex flex-col items-center gap-1.5 w-full ${className}`}>
      <button
        type="button"
        onClick={handleSignIn}
        disabled={loading || !isConfigured}
        className="w-full max-w-[280px] py-2.5 px-4 rounded-full bg-white hover:bg-zinc-100 border border-zinc-300 text-xs text-zinc-800 hover:text-zinc-950 dark:bg-zinc-900 dark:hover:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-300 dark:hover:text-white flex items-center justify-center gap-2.5 transition-colors cursor-pointer shadow-sm"
      >
        <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
          />
        </svg>
        <span>
          {loading
            ? gitHubSignInButtonText(locale).connectingToGithub
            : gitHubSignInButtonText(locale).continueWithGithub}
        </span>
      </button>

      {githubClientId === null && (
        <p className="text-[11px] text-amber-700 dark:text-amber-300 text-center max-w-[280px]">
          {gitHubSignInButtonText(locale).githubSignIn}
        </p>
      )}
    </div>
  );
};
