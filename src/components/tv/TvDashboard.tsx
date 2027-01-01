'use client';

import clsx from 'clsx';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useI18n } from '@/components/i18n/I18nProvider';
import { formatBps, formatBpsShort } from '@/lib/format';
import { historySeries, type HistoryPoint, type Series } from '@/lib/historySeries';
import type { WanPeriod } from '@/lib/history';
import type { DashboardPayload, WanLinkView } from '@/lib/views';
import { OTHER_ID, wanShares, wanTotals } from '@/lib/wanTotals';

const HISTORY_MS = 60_000;
const DOWN = 'rgb(var(--c-down))';
const UP = 'rgb(var(--c-up))';

/** Polls one after the other, so a slow TV never has two requests open. */
function usePolled<T>(url: string | null, ms: number) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!url) return;
    let timer = 0;
    let stopped = false;
    const load = async () => {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (stopped) return;
        // Access was removed: back to the pairing code
        if (res.status === 401) return window.location.reload();
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as T;
        if (stopped) return;
        setData(body);
        setFailed(false);
      } catch {
        if (stopped) return;
        setFailed(true);
      }
      timer = window.setTimeout(() => void load(), ms);
    };
    void load();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [url, ms]);
  return { data, failed };
}

function Clock() {
  const { tag } = useI18n();
  const [now, setNow] = useState('');
  useEffect(() => {
    const tick = () => setNow(new Date().toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit' }));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [tag]);
  return <div className="text-4xl font-semibold tabular-nums text-noc-text">{now}</div>;
}

const TONES = {
  bad: 'bg-rose-500/15 text-rose-300 ring-rose-500/30',
};

function Chip({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return <span className={clsx('max-w-[240px] truncate rounded-full px-3 py-1 text-sm font-medium ring-1 ring-inset', TONES[tone])}>{children}</span>;
}

/** Time of day, with the date unless it is today */
function since(start: number, tag: string) {
  const d = new Date(start);
  const time = d.toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(tag, { day: 'numeric', month: 'numeric' })} ${time}`;
}

/** Large number with a small unit */
function Rate({ bps, size, unit, className }: { bps: number; size: string; unit: string; className?: string }) {
  const { tag } = useI18n();
  const [value, name] = formatBps(bps).split(' ');
  return (
    <span className={clsx('whitespace-nowrap font-semibold tabular-nums', className)}>
      <span className={size}>{value.replace('.', (0.5).toLocaleString(tag).charAt(1))}</span>
      <span className={clsx('ml-1', unit)}>{name}</span>
    </span>
  );
}

/** Area charts are stretched to their box; lines keep their width. */
function Svg({ children }: { children: ReactNode }) {
  return (
    <svg className="absolute left-0 top-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      {children}
    </svg>
  );
}

function Area({ values, max, color, fill = 0.2 }: { values: number[]; max: number; color: string; fill?: number }) {
  if (values.length < 2) return null;
  const line = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${(98 - (v / (max || 1)) * 96).toFixed(2)}`).join('L');
  return (
    <g>
      <path d={`M0,100L${line}L100,100Z`} fill={color} fillOpacity={fill} />
      <path d={`M${line}`} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </g>
  );
}

/** Round step so that three to five grid lines fit */
function gridStep(max: number) {
  const raw = (max || 1) / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((f) => f * pow).find((s) => s >= raw) ?? raw;
}

function DayChart({ groups, site }: { groups: Series[]; site: string }) {
  const { t, tag } = useI18n();
  const { data } = usePolled<{ points: HistoryPoint[] }>(`/api/unifi/history?range=24&site=${encodeURIComponent(site)}`, HISTORY_MS);
  // New group objects arrive with every refresh; the chart only needs these fields
  const groupKey = JSON.stringify(groups.map(({ id, name, color }) => ({ id, name, color })));
  return useMemo(() => {
    const { rows, series } = historySeries(data?.points ?? [], JSON.parse(groupKey) as Series[], 'down', '');
    if (rows.length < 2) return <div className="flex flex-1 items-center justify-center text-base text-noc-muted">{t('chart.collecting')}</div>;
    const from = rows[0].t;
    const span = rows[rows.length - 1].t - from || 1;
    const sums = rows.map((r) => series.reduce((s, g) => s + r[g.id], 0));
    const step = gridStep(Math.max(...sums));
    const top = step * Math.max(1, Math.ceil(Math.max(...sums) / step));
    const lines = Array.from({ length: Math.round(top / step) }, (_, i) => (i + 1) * step);
    let base = rows.map(() => 0);
    const at = (v: number, i: number) => `${(((rows[i].t - from) / span) * 100).toFixed(2)},${(100 - (v / top) * 100).toFixed(2)}`;
    // From the bottom up, the remainder first
    const layers = [...series].reverse().map((g) => {
      const next = base.map((b, i) => b + rows[i][g.id]);
      const d = `M${next.map(at).join('L')}L${base.map(at).reverse().join('L')}Z`;
      base = next;
      return <path key={g.id} d={d} fill={g.color} fillOpacity={g.id === OTHER_ID ? 0.3 : 0.65} />;
    });
    return (
      <>
        <div className="relative mt-3 flex-1">
          <div className="absolute bottom-0 left-10 right-0 top-0">
            <Svg>
              {layers}
              {lines.map((v) => (
                <line key={v} x1="0" x2="100" y1={100 - (v / top) * 100} y2={100 - (v / top) * 100} stroke="rgb(var(--c-axis))" strokeOpacity={0.35} strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />
              ))}
            </Svg>
          </div>
          {lines.map((v) => (
            <span key={v} className="absolute left-0 text-xs leading-none text-noc-muted" style={{ top: `calc(${100 - (v / top) * 100}% - 6px)` }}>
              {formatBpsShort(v)}
            </span>
          ))}
        </div>
        <div className="ml-10 mt-2 flex justify-between text-sm text-noc-muted">
          {[0, 1, 2, 3].map((i) => (
            <span key={i}>{new Date(from + (span * i) / 4).toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit' })}</span>
          ))}
          <span>{t('tv.now')}</span>
        </div>
      </>
    );
  }, [data, groupKey, t, tag]);
}

const LINK_TONES = {
  active: { box: 'border-emerald-500/50 bg-emerald-500/15', text: 'text-emerald-300', fill: 'bg-emerald-300' },
  failover: { box: 'border-amber-500/70 bg-amber-500/20', text: 'text-amber-300', fill: 'bg-amber-300' },
  standby: { box: 'border-noc-line bg-noc-panel', text: 'text-noc-muted', fill: 'bg-noc-muted' },
  offline: { box: 'border-rose-500/30 bg-rose-500/15', text: 'text-rose-300', fill: 'bg-rose-300' },
};

/** One internet connection, numbered like the WAN ports; a dot blinks on the one in use. */
function LinkTile({ link, failover, live }: { link: WanLinkView; failover: boolean; live: boolean }) {
  const { t } = useI18n();
  const state = failover && link.isActive ? 'failover' : link.role;
  const tone = LINK_TONES[state];
  return (
    <div className={clsx('flex h-[58px] min-w-0 flex-1 items-center rounded-xl border px-4', tone.box)} data-testid="tv-link" data-state={state}>
      <span className={clsx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xl font-bold text-noc-bg', tone.fill)}>
        {link.key === 'WAN' ? 1 : link.key.replace('WAN', '')}
      </span>
      <div className="ml-3 min-w-0 flex-1">
        <div className="truncate text-lg font-semibold leading-tight">{link.isp || link.name}</div>
        {link.isp && link.isp !== link.name && <div className="truncate text-sm leading-tight text-noc-muted">{link.name}</div>}
      </div>
      <span className={clsx('ml-3 whitespace-nowrap text-lg font-semibold', tone.text)}>{t(`tv.link.${state}`)}</span>
      {(state === 'active' || state === 'failover') && <span className={clsx('ml-3 h-3.5 w-3.5 shrink-0 rounded-full', tone.fill, live && 'tv-blink')} />}
    </div>
  );
}

const card = 'rounded-xl border border-noc-line bg-noc-panel';

/**
 * View of the LG TV app: everything on one screen, readable from the sofa.
 * Only flex and margins, no grid or gap: webOS 4 (Chromium 53) knows neither.
 */
export function TvDashboard({ refreshMs }: { refreshMs: number }) {
  const { t, tag } = useI18n();
  const { data, failed } = usePolled<DashboardPayload>('/api/unifi/dashboard', refreshMs);

  const links = data?.wans ?? [];
  // Sorted by WAN number, the first one is the primary connection
  const inUse = links.find((l) => l.isActive && l.role === 'active');
  const failover = !!data && data.wan.status !== 'offline' && !!inUse && inUse !== links[0] && inUse.mode !== 'loadbalance';
  const wanLog = usePolled<{ periods: WanPeriod[] }>(failover ? `/api/unifi/wan-history?site=${encodeURIComponent(data.site)}` : null, HISTORY_MS).data;

  if (!data) {
    return <div className="fixed bottom-0 left-0 right-0 top-0 flex items-center justify-center text-xl text-noc-muted">{failed ? t('tv.retrying') : t('tv.connecting')}</div>;
  }

  const totals = wanTotals(data.wan, data.wans ?? []);
  const peak = Math.max(totals.peakDown, totals.peakUp);
  // Without groups, the networks themselves
  const items = data.groups.length
    ? data.groups
    : data.ungrouped
        .map((id) => data.networks[id])
        .filter(Boolean)
        .map((n) => ({ ...n, color: 'rgb(var(--c-down))' }));
  const shares = data.groups.length ? wanShares(totals, data.groups, data.wanSplit, '').rows : [];
  const tiles = items.map((g) => {
    const share = shares.find((s) => s.id === g.id);
    return { id: g.id, name: g.name, color: g.color, clients: g.clients.total, down: share?.down ?? g.down, up: share?.up ?? g.up, history: g.history };
  });
  const perRow = tiles.length > 8 ? Math.ceil(tiles.length / 2) : tiles.length;
  const rows = tiles.length ? Array.from({ length: Math.ceil(tiles.length / perRow) }, (_, i) => tiles.slice(i * perRow, (i + 1) * perRow)) : [];

  const offline = [...data.switches, ...data.aps].filter((d) => !d.online);
  const stale = failed || !!data.error;
  const current = failover ? wanLog?.periods.find((p) => p.open && p.key === inUse?.key) : undefined;
  const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v)} %`);
  const facts: [string, string, boolean?][] = [
    ['Clients', data.totals.total.toLocaleString(tag)],
    [t('kpi.latency'), data.wan.latency === null ? '–' : `${Math.round(data.wan.latency)} ms`],
    ['Gateway CPU', pct(data.gateway.cpu)],
    ['Gateway RAM', pct(data.gateway.mem)],
  ];
  for (const [label, list] of [
    [t('tv.switches'), data.switches],
    [t('tv.aps'), data.aps],
  ] as const) {
    const up = list.filter((d) => d.online).length;
    if (list.length) facts.push([label, up === list.length ? 'online' : `${up}/${list.length}`, up < list.length]);
  }

  return (
    <div className="fixed bottom-0 left-0 right-0 top-0 flex flex-col overflow-hidden bg-noc-bg px-7 py-5 text-noc-text" data-testid="tv-dashboard">
      <div className="flex shrink-0 items-center justify-between">
        <div className="flex min-w-0 items-center">
          <h1 className={clsx('mr-1 whitespace-nowrap text-2xl font-semibold', data.wan.status === 'offline' ? 'text-rose-300' : failover && 'text-amber-300')}>
            {t(failover ? 'tv.link.failover' : `tv.${data.wan.status}`)}
          </h1>
          {current && <span className="ml-2 whitespace-nowrap text-base text-noc-muted">{t('tv.since', { time: since(current.start, tag) })}</span>}
          {stale && (
            <span className="ml-2 flex">
              <Chip tone="bad">{t('tv.stale')}</Chip>
            </span>
          )}
          {offline.slice(0, 2).map((d) => (
            <span key={d.id} className="ml-2 flex">
              <Chip tone="bad">{t('tv.linkOffline', { name: d.name })}</Chip>
            </span>
          ))}
          {offline.length > 2 && (
            <span className="ml-2 flex">
              <Chip tone="bad">{t('tv.more', { n: offline.length - 2 })}</Chip>
            </span>
          )}
        </div>
        <div className="ml-6">
          <Clock />
        </div>
      </div>

      {links.length > 1 && (
        <div className="mt-3 flex shrink-0">
          {links.map((l, i) => (
            <div key={l.key} className={clsx('flex min-w-0 flex-1', i > 0 && 'ml-2.5')}>
              <LinkTile link={l} failover={failover} live={!stale} />
            </div>
          ))}
        </div>
      )}

      <div className={clsx('mt-4 flex shrink-0', links.length < 2 ? 'h-[268px]' : rows.length < 2 ? 'h-[244px]' : 'h-[184px]')}>
        <div className={clsx(card, 'flex w-1/2 flex-col px-5 py-4')}>
          <div className="flex items-end">
            <div className="w-1/2">
              <div className="text-base text-noc-muted">Download</div>
              <span style={{ color: DOWN }}>
                <Rate bps={totals.down} size="text-6xl leading-none" unit="text-2xl" />
              </span>
            </div>
            <div className="w-1/2">
              <div className="text-base text-noc-muted">Upload</div>
              <span style={{ color: UP }}>
                <Rate bps={totals.up} size="text-6xl leading-none" unit="text-2xl" />
              </span>
            </div>
          </div>
          <div className="relative mt-4 flex-1">
            <Svg>
              <Area values={totals.history.map((p) => p.down)} max={peak} color={DOWN} />
              <Area values={totals.history.map((p) => p.up)} max={peak} color={UP} fill={0} />
            </Svg>
          </div>
          <div className="mt-2 text-sm text-noc-muted">{t('tv.window', { minutes: totals.minutes, peak: formatBps(peak) })}</div>
        </div>
        <div className={clsx(card, 'ml-3 flex w-1/2 flex-col px-5 py-4')}>
          <div className="text-lg font-semibold">{t('tv.last24h')}</div>
          <DayChart groups={data.groups} site={data.site} />
        </div>
      </div>

      {rows.map((row, r) => (
        <div key={r} className="mt-3 flex min-h-0 flex-1">
          {row.map((g, i) => (
            <div key={g.id} className={clsx(card, 'flex min-w-0 flex-1 flex-col px-3', rows.length < 2 ? 'py-3' : 'py-1.5', i > 0 && 'ml-2.5')} style={{ borderTop: `4px solid ${g.color}` }}>
              <div className="shrink-0 truncate text-2xl font-bold leading-tight">{g.name}</div>
              <div className="text-sm text-noc-muted">{t('tv.clients', { n: g.clients })}</div>
              <div className="mt-auto" style={{ color: DOWN }}>
                ↓ <Rate bps={g.down} size="text-2xl" unit="text-sm" />
              </div>
              <div style={{ color: UP }}>
                ↑ <Rate bps={g.up} size="text-lg" unit="text-sm" />
              </div>
              {rows.length === 1 && (
                <div className="relative mt-2 h-14 shrink-0">
                  <Svg>
                    <Area values={g.history.map((p) => p.down)} max={Math.max(...g.history.map((p) => p.down), 1)} color={g.color} />
                  </Svg>
                </div>
              )}
            </div>
          ))}
        </div>
      ))}

      <div className={clsx(card, 'mt-3 flex shrink-0 justify-between px-5 py-2.5 text-lg')}>
        {facts.map(([label, value, bad]) => (
          <span key={label} className="whitespace-nowrap">
            <span className="text-noc-muted">{label}</span> <b className={clsx('font-semibold', bad && 'text-rose-300')}>{value}</b>
          </span>
        ))}
      </div>
    </div>
  );
}
