import React, { useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import { Alert, Panel, api, ui } from './ui';
import { orgReadError, useOrgResource } from './useOrgResource';
import { commonText, settle } from '../../i18n/text/apiErrors';
import type { OrgChoice } from './useOrganizations';
import { changesPanelText } from '../../i18n/text/ChangesPanel';

// The organization's workflow changes (read through /api/orgs/{id}/changes, SDK credits 7). Open to every member.

interface Change {
  commit_id: string;
  site_id: string;
  workflow_id: string;
  committed_at: number;
  source: string;
  approval: string;
  trigger: string;
  operator?: string;
  summary?: string;
  rollback_of?: string;
}

export const ChangesPanel: React.FC<{ zh: boolean; organization: OrgChoice }> = ({ zh, organization }) => {
  const text = changesPanelText(zh);
  const base = `/api/orgs/${encodeURIComponent(organization.id)}/changes`;
  const page = (data: any) => ({ changes: (data.changes ?? []) as Change[], cursor: (data.next_cursor ?? null) as string | null });
  const { value, setValue, error, setError } = useOrgResource(`${base}?limit=30`, zh, text.couldNotLoad, page);
  const changes = value?.changes ?? null;
  const cursor = value?.cursor ?? null;
  const [loadingMore, setLoadingMore] = useState(false);

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    const result = await settle(api(`${base}?${new URLSearchParams({ limit: '30', cursor })}`));
    setLoadingMore(false);
    if (!result.ok) { setError(orgReadError(zh, result, text.couldNotLoad)); return; }
    const next = page(result.data);
    setValue(previous => ({ changes: [...(previous?.changes ?? []), ...next.changes], cursor: next.cursor }));
  };

  const when = (ms: number) => new Date(ms).toLocaleString(zh ? 'zh-CN' : 'en-US');
  return (
    <Panel icon={<History className="h-4 w-4 text-zinc-400" />} title={text.title} description={text.description}>
      {error && <Alert tone="error">{error}</Alert>}
      {!changes ? (!error && <p className={ui.muted}>{commonText(zh).loading}</p>) : changes.length === 0 ? <p className={ui.muted}>{text.none}</p> : (
        <>
          <ol className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
            {changes.map(change => (
              <li key={`${change.site_id}-${change.commit_id}`} className="py-3">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  {change.trigger === 'rollback' && <RotateCcw className="h-3.5 w-3.5 self-center text-amber-600" aria-hidden />}
                  <span className="text-zinc-900 dark:text-zinc-100">{change.summary || text.trigger(change.trigger)}</span>
                </div>
                <div className="mt-0.5 text-xs text-zinc-500">
                  {when(change.committed_at)} · {change.site_id} · {text.trigger(change.trigger)}
                  {change.operator ? ` · ${change.operator}` : ''} · {text.approval(change.approval)}
                  {change.rollback_of ? ` · ${text.rolledBack(change.rollback_of.slice(0, 8))}` : ''}
                  <span className="ml-1 font-mono text-zinc-400">{change.commit_id.slice(0, 8)}</span>
                </div>
              </li>
            ))}
          </ol>
          {cursor && <button type="button" className={ui.secondary} disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? commonText(zh).loading : text.more}</button>}
        </>
      )}
    </Panel>
  );
};
