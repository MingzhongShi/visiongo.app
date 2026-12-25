import React, { useMemo, useState } from 'react';
import { Coins, ExternalLink, ReceiptText, BarChart3 } from 'lucide-react';
import { Alert, Panel, api, ui } from './ui';
import { orgReadError, useOrgResource } from './useOrgResource';
import { commonText, settle } from '../../i18n/text/apiErrors';
import type { OrgChoice } from './useOrganizations';
import { creditsPanelText } from '../../i18n/text/CreditsPanel';

// Organization credits, ledger and usage kept by VisionCloud (read through /api/orgs/{id}/credits*,
// SDK credits contract). Administrators see the account; members see their own usage only.

interface Notice { id: number; title: string; content: string; created_at_unix_ms: number }
interface Account {
  opened: boolean;
  status?: 'active' | 'suspended';
  balance_micros: number;
  used_micros: number;
  input_price_micros_per_1m: number;
  output_price_micros_per_1m: number;
  notices: Notice[];
}
interface Transaction {
  id: number;
  type: 'recharge' | 'consumption' | 'adjustment';
  amount_micros: number;
  balance_after_micros: number;
  description: string;
  operator: string;
  created_at_unix_ms: number;
}
interface UsageRow { requests: number; prompt_tokens?: number; completion_tokens?: number; cost_micros: number }
interface Usage {
  totals: UsageRow;
  by_user: (UsageRow & { user_id: string })[];
  by_endpoint: (UsageRow & { endpoint: string })[];
  users?: Record<string, { name: string; email: string }>;
}

const DAY = 86_400_000;

const credits = (micros: number, digits = 2) => (micros / 1_000_000).toFixed(digits);
const endpointName = (endpoint: string, zh: boolean) => {
  const names: Record<string, [string, string]> = {
    'planning/workflow-changes': ['方案修改规划', 'Workflow changes'],
    'knowledge/search': ['专家问答', 'Expert answers'],
    'planning/blueprints': ['模块选型', 'Blueprints'],
  };
  const key = Object.keys(names).find(name => endpoint.endsWith(name));
  return key ? names[key][zh ? 0 : 1] : endpoint;
};



/** Credits, usage and ledger of one organization (credits section). */
export const CreditsPanel: React.FC<{ zh: boolean; organization: OrgChoice; cloudAdminUrl?: string | null }> = ({ zh, organization, cloudAdminUrl }) => {
  const text = creditsPanelText(zh);
  const [days, setDays] = useState(30);
  const [type, setType] = useState('');
  const base = `/api/orgs/${encodeURIComponent(organization.id)}/credits`;

  // The usage window is fixed when the period is chosen, so the path stays the same between renders.
  const usagePath = useMemo(() => { const to = Date.now(); return `${base}/usage?from=${to - days * DAY}&to=${to}`; }, [base, days]);
  const usageState = useOrgResource<Usage>(usagePath, zh, text.couldNotLoad, data => data);
  const accountState = useOrgResource<Account>(organization.admin ? base : null, zh, text.couldNotLoad, data => data);
  const ledgerPage = (data: any) => ({ items: (data.items ?? []) as Transaction[], cursor: (data.next_cursor ?? null) as string | null });
  const ledgerQuery = new URLSearchParams({ limit: '50', ...(type ? { type } : {}) });
  const ledgerState = useOrgResource(organization.admin ? `${base}/transactions?${ledgerQuery}` : null, zh, text.couldNotLoad, ledgerPage);
  const usage = usageState.value;
  const account = accountState.value;
  const transactions = ledgerState.value?.items ?? null;
  const cursor = ledgerState.value?.cursor ?? null;
  const [loadingMore, setLoadingMore] = useState(false);

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    ledgerQuery.set('cursor', cursor);
    const result = await settle(api(`${base}/transactions?${ledgerQuery}`));
    setLoadingMore(false);
    if (!result.ok) { ledgerState.setError(orgReadError(zh, result, text.couldNotLoad)); return; }
    const next = ledgerPage(result.data);
    ledgerState.setValue(previous => ({ items: [...(previous?.items ?? []), ...next.items], cursor: next.cursor }));
  };
  const dateLocale = zh ? 'zh-CN' : 'en-US';

  const users = usage?.users || {};
  const typeLabel = (value: string) => ({
    recharge: text.recharge, consumption: text.consumption, adjustment: text.adjustment,
  } as Record<string, string>)[value] || value;
  const empty = organization.admin && account && organization.type === 'enterprise' && (!account.opened || account.balance_micros <= 0);
  const stat = (label: string, value: string, tone = 'text-zinc-950 dark:text-white') => (
    <div key={label} className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`mt-1 break-words font-mono text-lg font-semibold sm:text-xl ${tone}`}>{value}</div>
    </div>
  );

  return (
    <div className="space-y-6">
      {organization.admin && (
        <Panel icon={<Coins className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />} title={text.creditAccount}
               description={text.membersUseOf}>
          {accountState.error ? <Alert tone="error">{accountState.error}</Alert>
            : !account ? <p className={ui.muted}>{commonText(zh).loading}</p> : account.opened ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {stat(text.balanceCredits, credits(account.balance_micros), account.balance_micros <= 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300')}
                {stat(text.usedInTotal, credits(account.used_micros))}
                {stat(text.inputOutputPrice, `${credits(account.input_price_micros_per_1m)} / ${credits(account.output_price_micros_per_1m)}`)}
                {stat(text.status, account.status === 'suspended' ? (text.suspended) : (text.active),
                      account.status === 'suspended' ? 'text-red-700 dark:text-red-300' : 'text-zinc-950 dark:text-white')}
              </div>
              <p className={ui.muted}>{text.pricesInCredits}</p>
            </>
          ) : (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {organization.type === 'personal'
                ? (text.thisOrganizationHas)
                : (text.thisEnterpriseOrganization)}
            </p>
          )}
          {empty && (
            <Alert tone="warning">
              <p>{text.thisEnterpriseOrganizationHas}</p>
              <p className="text-amber-700 dark:text-amber-300/80">
                {cloudAdminUrl
                  ? <>{text.platformAdministratorsOpen}
                      <a href={cloudAdminUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">{text.visioncloudAdmin}<ExternalLink className="h-3 w-3" /></a>
                      {text.tickOpenAccount}
                      <span className="font-mono">{organization.id}</span></>
                  : (text.contactVisiongoTo)}
              </p>
            </Alert>
          )}
          {account?.notices?.length ? (
            <div className="space-y-2">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">{text.notices}</div>
              {account.notices.map(notice => (
                <div key={notice.id} className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-950">
                  <div className="flex justify-between gap-2 text-zinc-900 dark:text-zinc-200"><span>{notice.title}</span>
                    <span className="shrink-0 font-mono text-xs text-zinc-500">{new Date(notice.created_at_unix_ms).toLocaleDateString(dateLocale)}</span></div>
                  <div className="mt-1 whitespace-pre-wrap text-zinc-600 dark:text-zinc-400">{notice.content}</div>
                </div>
              ))}
            </div>
          ) : null}
        </Panel>
      )}

      <Panel icon={<BarChart3 className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />}
             title={organization.admin ? (text.usageTab) : (text.myUsage)}
             description={organization.admin ? (text.byMemberAnd)
                                              : (text.yourAiUsage)}
             actions={
               <select value={days} onChange={event => setDays(Number(event.target.value))} className={ui.input} aria-label={text.period}>
                 {[7, 30, 90, 365].map(value => <option key={value} value={value}>{text.lastDays(value)}</option>)}
               </select>}>
        {usageState.error ? <Alert tone="error">{usageState.error}</Alert> : !usage ? <p className={ui.muted}>{commonText(zh).loading}</p> : (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3">
              {stat(text.requests, String(usage.totals.requests))}
              {stat(text.creditsUsed, credits(usage.totals.cost_micros, 4))}
            </div>
            {organization.admin && usage.by_user.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[420px]">
                  <thead className="text-xs text-zinc-500"><tr><th className={ui.cell}>{text.member}</th><th className={ui.cell}>{text.requestsColumn}</th>
                    <th className={ui.cell}>{text.tokensColumn}</th><th className={ui.cell}>{text.creditsColumn}</th></tr></thead>
                  <tbody>{usage.by_user.map(row => (
                    <tr key={row.user_id} className="border-t border-zinc-200 text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">
                      <td className={ui.cell} title={users[row.user_id]?.email}>{users[row.user_id]?.name || row.user_id}</td>
                      <td className={`${ui.cell} font-mono`}>{row.requests}</td>
                      <td className={`${ui.cell} font-mono`}>{(row.prompt_tokens || 0) + (row.completion_tokens || 0)}</td>
                      <td className={`${ui.cell} font-mono`}>{credits(row.cost_micros, 4)}</td>
                    </tr>))}</tbody>
                </table>
              </div>
            )}
            {usage.by_endpoint.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[320px]">
                  <thead className="text-xs text-zinc-500"><tr><th className={ui.cell}>{text.feature}</th><th className={ui.cell}>{text.requestsColumn}</th>
                    <th className={ui.cell}>{text.creditsColumn}</th></tr></thead>
                  <tbody>{usage.by_endpoint.map(row => (
                    <tr key={row.endpoint} className="border-t border-zinc-200 text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">
                      <td className={ui.cell}>{endpointName(row.endpoint, zh)}</td>
                      <td className={`${ui.cell} font-mono`}>{row.requests}</td>
                      <td className={`${ui.cell} font-mono`}>{credits(row.cost_micros, 4)}</td>
                    </tr>))}</tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Panel>

      {organization.admin && (
        <Panel icon={<ReceiptText className="h-4 w-4 text-zinc-500 dark:text-zinc-400" />} title={text.ledger}
               actions={
                 <select value={type} onChange={event => setType(event.target.value)} className={ui.input} aria-label={text.transactionType}>
                   <option value="">{text.allTypes}</option>
                   {['recharge', 'consumption', 'adjustment'].map(value => <option key={value} value={value}>{typeLabel(value)}</option>)}
                 </select>}>
          {ledgerState.error ? <Alert tone="error">{ledgerState.error}</Alert>
            : !transactions ? <p className={ui.muted}>{commonText(zh).loading}</p>
            : transactions.length === 0 ? <p className={ui.muted}>{text.noEntries}</p> : (
            <div className="overflow-x-auto text-sm">
              <table className="w-full min-w-[560px]">
                <thead className="text-xs text-zinc-500"><tr><th className={ui.cell}>{text.time}</th><th className={ui.cell}>{text.typeColumn}</th>
                  <th className={ui.cell}>{text.amount}</th><th className={ui.cell}>{text.balance}</th><th className={ui.cell}>{text.description}</th></tr></thead>
                <tbody>{transactions.map(item => (
                  <tr key={item.id} className="border-t border-zinc-200 text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">
                    <td className={`${ui.cell} whitespace-nowrap font-mono text-xs`}>{new Date(item.created_at_unix_ms).toLocaleString(dateLocale)}</td>
                    <td className={ui.cell}>{typeLabel(item.type)}</td>
                    <td className={`${ui.cell} font-mono ${item.amount_micros < 0 ? 'text-red-700 dark:text-red-300' : 'text-emerald-700 dark:text-emerald-300'}`}>{credits(item.amount_micros, 4)}</td>
                    <td className={`${ui.cell} font-mono`}>{credits(item.balance_after_micros, 4)}</td>
                    <td className={`${ui.cell} text-zinc-500 dark:text-zinc-400`}>{item.description}</td>
                  </tr>))}</tbody>
              </table>
            </div>
          )}
          {cursor && !ledgerState.error && (
            <button type="button" disabled={loadingMore} onClick={() => void loadMore()} className={ui.secondary}>
              {loadingMore ? commonText(zh).loading : text.loadMore}
            </button>
          )}
        </Panel>
      )}
    </div>
  );
};
