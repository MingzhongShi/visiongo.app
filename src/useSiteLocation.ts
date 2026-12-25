import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { localizedPath, stripLocalePath } from '../shared/routing';
import type { SupportedLocale } from './types/i18n';

const locationPath = () => `${window.location.pathname}${window.location.search}${window.location.hash}`;

/** Moves keyboard and screen-reader focus to `element` without a second scroll jump. */
function focusElement(element: HTMLElement) {
  if (!element.matches('a[href], button, input, select, textarea, [tabindex]')) element.setAttribute('tabindex', '-1');
  element.focus({ preventScroll: true });
}

/**
 * Scrolls to and focuses the element with id `hash` (without '#'), or, with no hash, focuses the
 * page's <h1> (falling back to <main>) so screen readers announce the new page. A lazily loaded
 * page may not have committed yet, so this retries for a short while. Returns a cancel function.
 */
function revealTarget(hash: string, stale?: { heading: Element | null; text: string }): () => void {
  let stopped = false;
  let tries = 0;
  let timer: ReturnType<typeof setTimeout>;
  const attempt = () => {
    if (stopped) return;
    const main = document.getElementById('main-content');
    let target = hash ? document.getElementById(hash) : main?.querySelector<HTMLElement>('h1') ?? null;
    // The previous page stays on screen until a lazily loaded page commits: wait for a new heading.
    if (target && !hash && stale && target === stale.heading && target.textContent === stale.text) target = null;
    if (target) {
      if (hash) target.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      focusElement(target);
    } else if (++tries < 30) timer = setTimeout(attempt, 50);
    else if (!hash && main) focusElement(main);
  };
  attempt();
  return () => { stopped = true; clearTimeout(timer); };
}

/**
 * Client-side navigation: the current location, navigate() with the locale prefix,
 * back/forward, scrolling to #anchors of lazily loaded pages, focus management after
 * navigation, and same-site link clicks.
 */
export function useSiteLocation(locale: SupportedLocale, initialPath?: string) {
  const [location, setLocation] = useState(() => initialPath || (typeof window !== 'undefined' ? locationPath() : '/'));
  const path = stripLocalePath(location.split(/[?#]/)[0]);
  // False until the visitor navigates: the first page load keeps the browser's own focus and scroll.
  const navigated = useRef(false);
  // Bumped to reveal the same #anchor again when its link is clicked twice.
  const [revealCount, setRevealCount] = useState(0);
  // The page heading shown when the visitor navigated away, so focus waits for the new page's heading.
  const staleHeading = useRef<{ heading: Element | null; text: string } | undefined>(undefined);
  const rememberHeading = () => {
    const heading = document.querySelector('#main-content h1');
    staleHeading.current = { heading, text: heading?.textContent ?? '' };
  };

  useEffect(() => {
    const update = () => { navigated.current = true; rememberHeading(); setLocation(locationPath()); };
    window.addEventListener('popstate', update);
    return () => window.removeEventListener('popstate', update);
  }, []);

  const navigate = useCallback((target: string) => {
    const next = localizedPath(target, locale);
    navigated.current = true;
    if (next === locationPath()) {
      if (new URL(next, window.location.origin).hash) setRevealCount(count => count + 1);
      return;
    }
    rememberHeading();
    window.history.pushState({}, '', next);
    setLocation(next);
    if (!new URL(next, window.location.origin).hash) window.scrollTo(0, 0);
  }, [locale]);

  useEffect(() => {
    const raw = new URL(location, window.location.origin).hash.slice(1);
    let hash = raw;
    try { hash = decodeURIComponent(raw); } catch { /* Malformed escape: use the hash as written. */ }
    // On first load the browser has already scrolled to the hash of a prerendered page;
    // a lazily rendered page (no prerender) still needs the scroll.
    if (!navigated.current && (!hash || document.getElementById(hash))) return;
    return revealTarget(hash, staleHeading.current);
  }, [location, revealCount]);

  /** Click handler for the page shell: same-site links navigate without a reload. */
  const followLink = useCallback((event: MouseEvent<HTMLElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as Element).closest('a[href]');
    if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute('download') || anchor.target && anchor.target !== '_self') return;
    const url = new URL(anchor.href);
    if (url.origin !== window.location.origin || url.pathname.startsWith('/api/')) return;
    event.preventDefault();
    navigate(`${url.pathname}${url.search}${url.hash}`);
  }, [navigate]);

  return { path, navigate, followLink };
}
