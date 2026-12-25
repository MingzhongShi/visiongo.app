import { useEffect, useRef, useState } from 'react';
import { api } from './ui';
import type { ApiResult } from '../../lib/api';
import { apiErrorText, commonText, settle } from '../../i18n/text/apiErrors';

/** The text for a failed read that VisionCloud answers through the website (stations, reports, credits…). */
export const orgReadError = (zh: boolean, result: { status: number; data: any }, couldNotLoad: string) => (
  result.status === 502 || result.data?.error === 'cloud_unavailable'
    ? commonText(zh).cloudUnavailable
    : apiErrorText(zh, result, couldNotLoad));

/**
 * GET `path` (nothing while null) each time it changes. An answer that arrives after the path changed is
 * dropped, so switching the month or the period quickly never shows an older answer.
 */
export function useOrgResource<T>(path: string | null, zh: boolean, couldNotLoad: string, pick: (data: any) => T) {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const pickRef = useRef(pick);
  pickRef.current = pick;

  useEffect(() => {
    setValue(null);
    setError('');
    if (!path) return;
    const controller = new AbortController();
    void settle(api(path, undefined, { signal: controller.signal })).then(result => {
      if (controller.signal.aborted) return;
      if (result.ok) setValue(pickRef.current(result.data));
      else setError(orgReadError(zh, result, couldNotLoad));
    });
    return () => controller.abort();
  }, [path, attempt, zh, couldNotLoad]);

  return { value, setValue, error, setError, loading: !!path && value === null && !error, reload: () => setAttempt(n => n + 1) };
}

/**
 * The "do it, show what went wrong, then refresh" flow of the admin panels: busy while it runs, the error
 * in the UI language (network failures included), a success notice set by `succeeded`.
 */
export function useAction(zh: boolean, failed: string, refresh: () => Promise<unknown> | void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const run = async (action: () => Promise<ApiResult>, succeeded?: (data: any) => void): Promise<boolean> => {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await settle(action());
      if (result.ok) succeeded?.(result.data);
      else setError(apiErrorText(zh, result, failed));
      try { await refresh(); } catch { /* the refresh shows its own error */ }
      return result.ok;
    } finally {
      setBusy(false);
    }
  };

  return { busy, error, setError, notice, setNotice, run };
}
