'use client';

import clsx from 'clsx';
import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { formatBps } from '@/lib/format';
import type { MessageKey } from '@/lib/i18n/translate';
import type { AdminWanDiagnosis } from '@/lib/views';
import { Group, LoadingRow, Pill, Row, SwitchRow, type Api } from './ui';

type Source = 'auto' | 'clients';

const KIND: Record<AdminWanDiagnosis['networks'][number]['kind'], MessageKey> = {
  group: 'wanOther.kind.group',
  ungrouped: 'wanOther.kind.ungrouped',
  hidden: 'wanOther.kind.hidden',
  vpn: 'wanOther.kind.vpn',
};

const pair = (d: number, u: number) => (
  <span className="whitespace-nowrap font-mono text-[12px] tabular-nums">
    ↓ {formatBps(d)} · ↑ {formatBps(u)}
  </span>
);

/**
 * Settings and live diagnosis for the "Other / gateway" row of the "WAN usage by network" tile:
 * show or hide the row, choose the data source and see which networks and clients fill it.
 */
export function WanOtherSection({ site, api, reloadSignal, onError }: { site: string; api: Api; reloadSignal: number; onError: (e: string | null) => void }) {
  const t = useT();
  const [showOther, setShowOther] = useState(true);
  const [source, setSource] = useState<Source>('auto');
  const [diag, setDiag] = useState<AdminWanDiagnosis | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    void (async () => {
      const res = await api<{ settings: { showWanOther: boolean; wanSplitSource: Source } }>('/api/admin/settings');
      if (res.data) {
        setShowOther(res.data.settings.showWanOther);
        setSource(res.data.settings.wanSplitSource);
      }
    })();
  }, [api, reloadSignal]);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await api<AdminWanDiagnosis>(`/api/admin/wan-diagnosis?site=${encodeURIComponent(site)}`);
    setLoading(false);
    if (res.data) setDiag(res.data);
    else if (res.error) onError(res.error);
  }, [api, site, onError]);

  useEffect(() => {
    void load();
  }, [load, reloadSignal]);

  const save = async (patch: { showWanOther?: boolean; wanSplitSource?: Source }, undo: () => void) => {
    const res = await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(patch) });
    if (res.error) {
      onError(res.error);
      undo();
    } else if (patch.wanSplitSource) void load();
  };

  const gwDown = diag?.source === 'gateway';
  const rest = diag
    ? {
        down: Math.max(0, diag.wan.down - diag.groups.down),
        up: Math.max(0, diag.wan.up - diag.groups.up),
      }
    : null;

  return (
    <>
      <Group title={t('wanOther.title')} footer={t('wanOther.footer')}>
        <SwitchRow
          title={t('wanOther.show')}
          subtitle={t('wanOther.showHint')}
          checked={showOther}
          onChange={(v) => {
            setShowOther(v);
            void save({ showWanOther: v }, () => setShowOther(!v));
          }}
        />
        <Row
          title={t('wanOther.source')}
          subtitle={
            diag ? (diag.gatewayCounters ? t('wanOther.countersAvailable') : t('wanOther.countersMissing')) : '…'
          }
          chevron={false}
          detail={
            <select
              value={source}
              aria-label={t('wanOther.source')}
              onChange={(e) => {
                const v = e.target.value as Source;
                const prev = source;
                setSource(v);
                void save({ wanSplitSource: v }, () => setSource(prev));
              }}
              className="!py-1 text-[13px]"
            >
              <option value="auto">{t('wanOther.sourceAuto')}</option>
              <option value="clients">{t('wanOther.sourceClients')}</option>
            </select>
          }
        />
      </Group>

      <Group
        title={t('wanOther.diagTitle')}
        aside={
          <button type="button" onClick={() => void load()} className="flex items-center gap-1 text-sky-400 hover:text-sky-300">
            <RefreshCw className={clsx('h-3.5 w-3.5', loading && 'animate-spin')} /> {t('wanOther.refresh')}
          </button>
        }
        footer={t('wanOther.diagFooter')}
      >
        {!diag && <LoadingRow />}
        {diag && rest && (
          <>
            <Row title={t('wanOther.wanTotal')} chevron={false} detail={pair(diag.wan.down, diag.wan.up)} />
            <Row title={t('wanOther.inGroups')} chevron={false} detail={pair(diag.groups.down, diag.groups.up)} />
            <Row
              title={t('wanOther.otherRow')}
              subtitle={gwDown ? t('wanOther.viaGateway') : t('wanOther.viaClients')}
              chevron={false}
              detail={<span className="text-noc-text">{pair(rest.down, rest.up)}</span>}
            />
          </>
        )}
      </Group>

      {diag && (
        <Group title={t('wanOther.netsTitle')} footer={diag.gatewayCounters ? t('wanOther.netsFooter') : undefined}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-fg/[0.06] text-left text-[12px] text-noc-muted">
                  <th className="px-3.5 py-2 font-medium">{t('common.name')}</th>
                  <th className="px-3 py-2 font-medium">{t('wanOther.status')}</th>
                  <th className="px-3 py-2 text-right font-medium">{t('wanOther.byClients')}</th>
                  {diag.gatewayCounters && <th className="px-3.5 py-2 text-right font-medium">{t('wanOther.byGateway')}</th>}
                </tr>
              </thead>
              <tbody className="[&>tr+tr]:border-t [&>tr+tr]:border-fg/[0.06]">
                {diag.networks.map((n) => (
                  <tr key={n.id} className={n.kind === 'group' ? 'opacity-60' : undefined}>
                    <td className="px-3.5 py-2">
                      <div className="font-medium text-noc-text">{n.name}</div>
                      <div className="text-[12px] text-noc-muted">
                        {n.vlan ? `VLAN ${n.vlan}` : 'untagged'} · {t('wanOther.clientCount', { n: n.clients })}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-[12.5px]">
                      <Pill tone={n.kind === 'group' ? 'neutral' : 'info'}>{n.group && n.kind !== 'vpn' ? `${t(KIND[n.kind])}: ${n.group}` : t(KIND[n.kind])}</Pill>
                    </td>
                    <td className="px-3 py-2 text-right text-noc-text">{pair(n.clientDown, n.clientUp)}</td>
                    {diag.gatewayCounters && (
                      <td className="px-3.5 py-2 text-right text-noc-text">{n.gatewayDown === null ? '–' : pair(n.gatewayDown, n.gatewayUp ?? 0)}</td>
                    )}
                  </tr>
                ))}
                <tr>
                  <td className="px-3.5 py-2">
                    <div className="font-medium text-noc-text">{t('wanOther.unassigned')}</div>
                    <div className="text-[12px] text-noc-muted">{t('wanOther.clientCount', { n: diag.unassigned.clients })}</div>
                  </td>
                  <td className="px-3 py-2" />
                  <td className="px-3 py-2 text-right text-noc-text">{pair(diag.unassigned.down, diag.unassigned.up)}</td>
                  {diag.gatewayCounters && <td className="px-3.5 py-2 text-right text-noc-muted">–</td>}
                </tr>
              </tbody>
            </table>
          </div>
        </Group>
      )}

      {diag && (
        <Group title={t('wanOther.clientsTitle')} footer={t('wanOther.clientsFooter')}>
          {diag.clients.length === 0 && <div className="px-3.5 py-3 text-[13px] text-noc-muted">{t('wanOther.noClients')}</div>}
          {diag.clients.map((c) => (
            <Row
              key={c.mac}
              title={c.name}
              subtitle={[c.network ?? t('wanOther.unassigned'), c.ip, c.mac, c.wired ? t('wanOther.wired') : t('wanOther.wireless')].filter(Boolean).join(' · ')}
              chevron={false}
              detail={<span className="text-noc-text">{pair(c.down, c.up)}</span>}
            />
          ))}
        </Group>
      )}
    </>
  );
}
