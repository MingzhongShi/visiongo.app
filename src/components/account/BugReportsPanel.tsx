import React, { useEffect, useState } from 'react';
import { Bug } from 'lucide-react';
import { Alert, Panel, api, ui } from './ui';
import type { OrgChoice } from './useOrganizations';
import { bugReportsPanelText } from '../../i18n/text/BugReportsPanel';

// The organization's bug reports and their progress (read through /api/orgs/{id}/bug-reports, SDK credits 6).
// Open to every member; VisionCloud leaves out the symptom text, evidence and attachments.

interface Report {
  report_id: string;
  title: string;
  severity: string;
  status: string;
  site_id: string;
  submitted_by?: string;
  note?: string;
  fixed_version?: string;
  created_at: number;
  updated_at: number;
}

const tone: Record<string, string> = {
  needs_info: 'text-amber-700 dark:text-amber-300',
  released: 'text-emerald-700 dark:text-emerald-300',
  fixed: 'text-emerald-700 dark:text-emerald-300',
  closed: 'text-zinc-500',
};

export const BugReportsPanel: React.FC<{ zh: boolean; organization: OrgChoice }> = ({ zh, organization }) => {
  const text = bugReportsPanelText(zh);
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setReports(null);
    setError('');
    void api(`/api/orgs/${encodeURIComponent(organization.id)}/bug-reports`).then(({ ok, status, data }) => {
      if (ok) setReports(data.reports ?? []);
      else setError(status === 502 || data?.error === 'cloud_unavailable' ? text.theCloudService : text.couldNotLoad);
    });
  }, [organization.id]);

  return (
    <Panel icon={<Bug className="h-4 w-4 text-zinc-400" />} title={text.title} description={text.description}>
      {error ? <Alert tone="error">{error}</Alert> : !reports ? <p className={ui.muted}>{text.loading}</p>
        : reports.length === 0 ? <p className={ui.muted}>{text.none}</p> : (
          <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
            {reports.map(report => (
              <li key={report.report_id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:gap-4">
                <div className="min-w-0 flex-1">
                  <div className="break-words text-zinc-900 dark:text-zinc-100">{report.title}</div>
                  <div className="mt-0.5 text-xs text-zinc-500">
                    {report.site_id}{report.submitted_by ? ` · ${text.by(report.submitted_by)}` : ''}
                    {' · '}{new Date(report.created_at).toLocaleDateString(zh ? 'zh-CN' : 'en-US')}
                  </div>
                  {report.note && report.status === 'needs_info' && (
                    <div className="mt-1 whitespace-pre-wrap text-xs text-amber-700 dark:text-amber-300">{report.note}</div>
                  )}
                </div>
                <div className="shrink-0 text-left sm:text-right">
                  <div className={`font-medium ${tone[report.status] || 'text-zinc-700 dark:text-zinc-300'}`}>{text.status_(report.status)}</div>
                  <div className="text-xs text-zinc-500">
                    {report.fixed_version ? text.fixedIn(report.fixed_version) : new Date(report.updated_at).toLocaleDateString(zh ? 'zh-CN' : 'en-US')}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
    </Panel>
  );
};
