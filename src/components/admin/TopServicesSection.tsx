'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '@/components/i18n/I18nProvider';
import { Group, Pill, Row, Segmented, SwitchRow, type Api } from './ui';

type Mode = 'off' | 'main' | 'all';

interface DpiStatus {
  lastAt: number | null;
  lastError: string | null;
  source: 'traffic' | 'stadpi' | null;
  trafficError: string | null;
  clients: number;
  entries: number;
  hasData: boolean;
}

/** Settings and DPI status for "Top services per household". */
export function TopServicesSection({ site, api, reloadSignal, onError }: { site: string; api: Api; reloadSignal: number; onError: (e: string | null) => void }) {
  const { t, tag } = useI18n();
  const [mode, setMode] = useState<Mode>('main');
  const [catsOnly, setCatsOnly] = useState(true);
  const [status, setStatus] = useState<DpiStatus | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await api<{ settings: { topServices: Mode; topServicesCategoriesOnly: boolean } }>('/api/admin/settings');
      if (res.data) {
        setMode(res.data.settings.topServices);
        setCatsOnly(res.data.settings.topServicesCategoriesOnly);
      }
    })();
  }, [api, reloadSignal]);

  useEffect(() => {
    void (async () => {
      const res = await api<DpiStatus>(`/api/admin/top-services?site=${encodeURIComponent(site)}`);
      if (res.data) setStatus(res.data);
    })();
  }, [api, site, reloadSignal]);

  const save = async (patch: { topServices?: Mode; topServicesCategoriesOnly?: boolean }, undo: () => void) => {
    const res = await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(patch) });
    if (res.error) {
      onError(res.error);
      undo();
    }
  };

  const time = (ts: number) => new Date(ts).toLocaleString(tag, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const pill =
    mode === 'off' ? (
      <Pill>{t('services.statusOff')}</Pill>
    ) : !status ? null : status.lastError ? (
      <Pill tone="danger">{t('services.statusError', { error: status.lastError })}</Pill>
    ) : status.lastAt && !status.entries ? (
      <Pill tone="warn">{t('services.statusEmpty')}</Pill>
    ) : status.lastAt ? (
      <Pill tone="ok">
        {t('services.statusOk', { time: time(status.lastAt), source: t(status.source === 'traffic' ? 'services.source.traffic' : 'services.source.stadpi'), clients: status.clients })}
      </Pill>
    ) : (
      <Pill>{t('services.statusWaiting')}</Pill>
    );

  return (
    <Group title={t('services.adminTitle')} footer={t('services.adminFooter')}>
      <Row
        title={t('services.show')}
        subtitle={t('services.showHint')}
        chevron={false}
        detail={
          <Segmented<Mode>
            value={mode}
            options={[
              ['off', t('services.mode.off')],
              ['main', t('services.mode.main')],
              ['all', t('services.mode.all')],
            ]}
            onChange={(v) => {
              const prev = mode;
              setMode(v);
              void save({ topServices: v }, () => setMode(prev));
            }}
          />
        }
      />
      <SwitchRow
        title={t('services.catsOnly')}
        subtitle={t('services.catsOnlyHint')}
        checked={catsOnly}
        disabled={mode === 'off'}
        onChange={(v) => {
          setCatsOnly(v);
          void save({ topServicesCategoriesOnly: v }, () => setCatsOnly(!v));
        }}
      />
      <Row
        title={t('services.status')}
        subtitle={
          mode !== 'off' && status?.trafficError
            ? t('services.trafficFallback', { reason: status.trafficError === 'empty' ? t('services.trafficEmpty') : status.trafficError })
            : undefined
        }
        chevron={false}
        detail={pill}
      />
    </Group>
  );
}
