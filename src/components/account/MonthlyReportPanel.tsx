import React, { useMemo, useState } from 'react';
import { FileBarChart, Printer } from 'lucide-react';
import { Alert, Panel, ui } from './ui';
import { useOrgResource } from './useOrgResource';
import { commonText } from '../../i18n/text/apiErrors';
import type { OrgChoice } from './useOrganizations';
import { monthlyReportPanelText } from '../../i18n/text/MonthlyReportPanel';

// How each station of the organization ran in one month (read through /api/orgs/{id}/report, SDK credits 8).

interface StationReport {
  site_id: string;
  project_name?: string;
  production: { total: number; ok: number; ng: number; execution_errors: number; hours: number; ng_rate?: number };
  alerts: unknown[];
  changes: number;
  rollbacks: number;
  problems_opened: number;
  problems_closed: number;
  bug_reports: number;
}

const months = (count: number) => {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
};
const pct = (value?: number) => (value === undefined ? '—' : `${(value * 100).toFixed(2)}%`);

export const MonthlyReportPanel: React.FC<{ zh: boolean; organization: OrgChoice }> = ({ zh, organization }) => {
  const text = monthlyReportPanelText(zh);
  const choices = useMemo(() => months(12), []);
  const [month, setMonth] = useState(choices[0]);
  const { value: stations, error } = useOrgResource<StationReport[]>(
    `/api/orgs/${encodeURIComponent(organization.id)}/report?month=${month}`, zh, text.couldNotLoad, data => data.stations ?? []);

  const totals = (stations || []).reduce((sum, s) => ({
    total: sum.total + s.production.total, ok: sum.ok + s.production.ok, ng: sum.ng + s.production.ng,
    errors: sum.errors + s.production.execution_errors, alerts: sum.alerts + s.alerts.length,
    changes: sum.changes + s.changes, rollbacks: sum.rollbacks + s.rollbacks,
    problems: sum.problems + s.problems_opened,
  }), { total: 0, ok: 0, ng: 0, errors: 0, alerts: 0, changes: 0, rollbacks: 0, problems: 0 });
  const num = (value: number) => value.toLocaleString(zh ? 'zh-CN' : 'en-US');

  return (
    // print-report: printing shows only this report (see @media print in index.css).
    <div className="print-report">
    <Panel icon={<FileBarChart className="h-4 w-4 text-zinc-400" />} title={text.title} description={text.description}
           actions={<div className="no-print flex items-center gap-2">
             <select value={month} onChange={event => setMonth(event.target.value)} className={ui.input} aria-label={text.month}>
               {choices.map(value => <option key={value} value={value}>{value}</option>)}
             </select>
             <button type="button" className={ui.secondary} onClick={() => window.print()} disabled={!stations?.length}>
               <Printer className="h-4 w-4" />{text.print}
             </button>
           </div>}>
      {error ? <Alert tone="error">{error}</Alert> : !stations ? <p className={ui.muted}>{commonText(zh).loading}</p>
        : stations.every(s => s.production.total === 0) && stations.every(s => s.changes === 0) ? <p className={ui.muted}>{text.none}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm tabular-nums">
              <thead className="text-xs text-zinc-500">
                <tr><th className={ui.cell}>{text.station}</th><th className={ui.cell}>{text.total}</th><th className={ui.cell}>{text.ngRate}</th>
                  <th className={ui.cell}>{text.errors}</th><th className={ui.cell}>{text.alerts}</th><th className={ui.cell}>{text.changes}</th>
                  <th className={ui.cell}>{text.problems}</th></tr>
              </thead>
              <tbody>
                {stations.map(s => (
                  <tr key={s.site_id} className="border-t border-zinc-100 dark:border-zinc-800">
                    <td className={ui.cell}>
                      <div className="text-zinc-900 dark:text-zinc-100">{s.project_name || s.site_id}</div>
                      {s.project_name && <div className="font-mono text-xs text-zinc-500">{s.site_id}</div>}
                    </td>
                    <td className={ui.cell}>{s.production.total ? num(s.production.total) : <span className="text-zinc-400">{text.noProduction}</span>}</td>
                    <td className={ui.cell}>{pct(s.production.ng_rate)}</td>
                    <td className={ui.cell}>{num(s.production.execution_errors)}</td>
                    <td className={`${ui.cell} ${s.alerts.length ? 'text-amber-700 dark:text-amber-300' : ''}`}>{s.alerts.length}</td>
                    <td className={ui.cell}>{s.changes} / {s.rollbacks}</td>
                    <td className={ui.cell}>{s.problems_opened}</td>
                  </tr>
                ))}
                {stations.length > 1 && (
                  <tr className="border-t-2 border-zinc-200 font-medium dark:border-zinc-700">
                    <td className={ui.cell}>{text.allStations}</td><td className={ui.cell}>{num(totals.total)}</td>
                    <td className={ui.cell}>{pct(totals.ok + totals.ng ? totals.ng / (totals.ok + totals.ng) : undefined)}</td>
                    <td className={ui.cell}>{num(totals.errors)}</td><td className={ui.cell}>{totals.alerts}</td>
                    <td className={ui.cell}>{totals.changes} / {totals.rollbacks}</td><td className={ui.cell}>{totals.problems}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      <p className="hidden print:block text-xs text-zinc-500">{organization.name} · {month}</p>
    </Panel>
    </div>
  );
};
