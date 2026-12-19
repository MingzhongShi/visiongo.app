import React, { useEffect, useState } from 'react';
import { Cpu } from 'lucide-react';
import { Alert, Panel, api, ui } from './ui';
import type { OrgChoice } from './useOrganizations';
import { stationsPanelText } from '../../i18n/text/StationsPanel';

// The organization's stations as VisionCloud last saw them (read through /api/orgs/{id}/stations,
// SDK credits 4). Open to every member.

interface Station {
  site_id: string;
  project_name?: string;
  stage?: string;
  client_version?: string;
  first_seen_at: number;
  last_seen_at: number;
  online: boolean;
}

export const StationsPanel: React.FC<{ zh: boolean; organization: OrgChoice }> = ({ zh, organization }) => {
  const text = stationsPanelText(zh);
  const [stations, setStations] = useState<Station[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setStations(null);
    setError('');
    void api(`/api/orgs/${encodeURIComponent(organization.id)}/stations`).then(({ ok, status, data }) => {
      if (ok) setStations(data.stations ?? []);
      else setError(status === 502 || data?.error === 'cloud_unavailable' ? text.theCloudService : text.couldNotLoad);
    });
  }, [organization.id]);

  return (
    <Panel icon={<Cpu className="h-4 w-4 text-zinc-400" />} title={text.title} description={text.description}>
      {error ? <Alert tone="error">{error}</Alert> : !stations ? <p className={ui.muted}>{text.loading}</p>
        : stations.length === 0 ? <p className={ui.muted}>{text.none}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm">
              <thead className="text-xs text-zinc-500">
                <tr><th className={ui.cell}>{text.station}</th><th className={ui.cell}>{text.project}</th>
                  <th className={ui.cell}>{text.version}</th><th className={ui.cell}>{text.lastSeen}</th></tr>
              </thead>
              <tbody>
                {stations.map(station => (
                  <tr key={station.site_id} className="border-t border-zinc-100 dark:border-zinc-800">
                    <td className={ui.cell}>
                      <span className="inline-flex items-center gap-2">
                        <span aria-hidden className={`h-2 w-2 rounded-full ${station.online ? 'bg-emerald-500' : 'bg-zinc-300 dark:bg-zinc-600'}`} />
                        <span className="sr-only">{station.online ? text.online : text.offline}</span>
                        <span className="font-mono text-xs text-zinc-700 dark:text-zinc-300">{station.site_id}</span>
                      </span>
                    </td>
                    <td className={ui.cell}>
                      {station.project_name || '—'}
                      {station.stage && <span className="ml-2 text-xs text-zinc-500">{text.stage(station.stage)}</span>}
                    </td>
                    <td className={`${ui.cell} tabular-nums`}>{station.client_version || '—'}</td>
                    <td className={`${ui.cell} whitespace-nowrap`}>
                      {station.online ? text.online : new Date(station.last_seen_at).toLocaleString(zh ? 'zh-CN' : 'en-US')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </Panel>
  );
};
