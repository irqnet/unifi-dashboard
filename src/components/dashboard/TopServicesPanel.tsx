'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, EyeOff, HelpCircle, Sparkles } from 'lucide-react';
import { useI18n } from '@/components/i18n/I18nProvider';
import { formatBytes } from '@/lib/format';
import type { MessageKey } from '@/lib/i18n/translate';
import type { GroupServices, GroupView, ServiceDir, ServiceItem, ServiceRange, TopServicesView } from '@/lib/views';
import { readLocal, Segmented, writeLocal } from './Segmented';

const RANGES = ['24', '168', '720'] as const;
const DIRS = ['sum', 'down', 'up'] as const;
const REST_CLASS = 'bg-noc-muted/40';
/** Unrecognised traffic: hatched grey */
const UNKNOWN_STYLE = { backgroundImage: 'repeating-linear-gradient(135deg, rgba(var(--noc-muted), 0.55) 0, rgba(var(--noc-muted), 0.55) 3px, rgba(var(--noc-muted), 0.2) 3px, rgba(var(--noc-muted), 0.2) 6px)' };

/** Familiar colours for frequent services (compound DPI id cat<<16 + app). */
const KNOWN: Record<number, string> = {
  262256: '#ef4444', // YouTube
  262276: '#f97316', // Netflix
  262417: '#3b82f6', // Disney+
  262337: '#06b6d4', // Amazon Video
  262163: '#a855f7', // Twitch
  262274: '#22c55e', // Spotify
  262392: '#14b8a6', // TikTok
  1573022: '#ec4899', // Instagram
  1572867: '#2563eb', // Facebook
  41: '#84cc16', // WhatsApp
  524399: '#6366f1', // Steam
  524430: '#0ea5e9', // PlayStation
  524350: '#10b981', // Xbox
  196758: '#94a3b8', // iCloud
  917513: '#60a5fa', // Windows Update
  393253: '#818cf8', // Microsoft Teams
  1114174: '#1d4ed8', // Zoom
};
const CAT_COLORS: Record<number, string> = {
  0: '#84cc16',
  3: '#94a3b8',
  4: '#f97316',
  5: '#eab308',
  6: '#818cf8',
  8: '#6366f1',
  13: '#a3a3a3',
  14: '#60a5fa',
  17: '#2dd4bf',
  24: '#ec4899',
};
const PALETTE = ['#f43f5e', '#f59e0b', '#10b981', '#8b5cf6', '#0ea5e9', '#d946ef', '#65a30d', '#fb7185', '#38bdf8', '#c084fc'];

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export function serviceColor(item: ServiceItem): string {
  if (item.kind === 'cat') return CAT_COLORS[item.cat] ?? PALETTE[hash(item.id) % PALETTE.length];
  const [, cat, app] = item.id.split(':').map(Number);
  return KNOWN[cat * 65536 + app] ?? PALETTE[hash(item.id) % PALETTE.length];
}

const value = (i: ServiceItem, dir: ServiceDir) => (dir === 'down' ? i.down : dir === 'up' ? i.up : i.down + i.up);
const pairOf = (p: [number, number] | undefined, dir: ServiceDir) => (!p ? 0 : dir === 'down' ? p[0] : dir === 'up' ? p[1] : p[0] + p[1]);
const totalOf = (g: GroupServices, dir: ServiceDir) => pairOf(g.total, dir);
const unknownOf = (g: GroupServices, dir: ServiceDir) => pairOf(g.unknown, dir);
/** Recognised services outside the top 5 */
const restOf = (g: GroupServices, dir: ServiceDir) => Math.max(0, totalOf(g, dir) - unknownOf(g, dir) - g.top[dir].reduce((s, i) => s + value(i, dir), 0));

function useLabels() {
  const { t } = useI18n();
  const catLabel = (cat: number, fallback: string) => {
    const key = `services.cat.${cat}` as MessageKey;
    const s = t(key);
    return s === key ? fallback : s;
  };
  const label = (i: ServiceItem) => (i.kind === 'cat' ? catLabel(i.cat, i.name) : i.name);
  const rangeLabel = (r: ServiceRange) => (r === '24' ? t('history.hours', { n: 24 }) : t('history.days', { n: Number(r) / 24 }));
  return { catLabel, label, rangeLabel };
}

function StackBar({ data, dir, thin }: { data: GroupServices; dir: ServiceDir; thin?: boolean }) {
  const total = totalOf(data, dir);
  const top = data.top[dir];
  const rest = restOf(data, dir);
  const unknown = unknownOf(data, dir);
  if (!total) return <div className={`${thin ? 'h-1.5' : 'h-2'} w-full rounded-full bg-noc-line`} />;
  return (
    <div className={`flex ${thin ? 'h-1.5' : 'h-2'} w-full gap-px overflow-hidden rounded-full bg-noc-line`}>
      {top.map((i) => (
        <div key={i.id} style={{ width: `${(value(i, dir) / total) * 100}%`, background: serviceColor(i) }} />
      ))}
      {rest > 0 && <div style={{ width: `${(rest / total) * 100}%` }} className={REST_CLASS} />}
      {unknown > 0 && <div style={{ width: `${(unknown / total) * 100}%`, ...UNKNOWN_STYLE }} />}
    </div>
  );
}

/** Ranked list of the top 5 with bars (WAN tile and detail drawer). */
export function ServiceList({ data, dir }: { data: GroupServices | undefined; dir: ServiceDir }) {
  const { t, tag } = useI18n();
  const { label, catLabel } = useLabels();
  const total = data ? totalOf(data, dir) : 0;
  if (!data || !total) return <p className="text-sm text-noc-muted">{t('services.noData')}</p>;
  const top = data.top[dir];
  const max = Math.max(1, ...top.map((i) => value(i, dir)));
  const rest = restOf(data, dir);
  const unknown = unknownOf(data, dir);
  const pct = (v: number) => `${Math.round((v / total) * 100)} %`;
  return (
    <ol className="space-y-2">
      {top.map((i, n) => {
        const name = label(i);
        const color = serviceColor(i);
        return (
          <li key={i.id} className="flex items-center gap-2.5">
            <span className="w-3 text-right font-mono text-[11px] text-noc-muted">{n + 1}</span>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold text-white" style={{ background: color }} aria-hidden>
              {name.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate text-sm text-noc-text">
                  {name}
                  {i.kind === 'app' && <span className="ml-1.5 text-[11px] text-noc-muted">{catLabel(i.cat, '')}</span>}
                </span>
                <span className="shrink-0 whitespace-nowrap font-mono text-xs tabular-nums text-noc-text">
                  {formatBytes(value(i, dir), tag)}
                  <span className="ml-2 inline-block w-10 text-right text-noc-muted">{pct(value(i, dir))}</span>
                </span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-noc-line">
                <div className="h-full rounded-full" style={{ width: `${(value(i, dir) / max) * 100}%`, background: color }} />
              </div>
            </div>
          </li>
        );
      })}
      {rest > 0 && (
        <li className="flex items-center justify-between pl-[2.6rem] text-xs text-noc-muted">
          <span>{t('services.other')}</span>
          <span className="font-mono tabular-nums">
            {formatBytes(rest, tag)}
            <span className="ml-2 inline-block w-10 text-right">{pct(rest)}</span>
          </span>
        </li>
      )}
      {unknown > 0 && <UnknownRow data={data} dir={dir} total={total} />}
    </ol>
  );
}

/** "Not recognised" at the end of the list, expandable to the devices behind it. */
function UnknownRow({ data, dir, total }: { data: GroupServices; dir: ServiceDir; total: number }) {
  const { t, tag } = useI18n();
  const [open, setOpen] = useState(false);
  const unknown = unknownOf(data, dir);
  const devices = (data.unknownDevices ?? [])
    .map((d, i) => ({ ...d, n: i + 1, v: dir === 'down' ? d.down : dir === 'up' ? d.up : d.down + d.up }))
    .filter((d) => d.v > 0)
    .sort((a, b) => b.v - a.v)
    .slice(0, 5);
  const pct = (v: number) => `${Math.round((v / total) * 100)} %`;
  return (
    <li className="text-xs text-noc-muted">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title={t('services.unknownHint')}
        className="flex w-full items-center justify-between gap-2 rounded pl-[2.6rem] text-left hover:text-noc-text focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
      >
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={UNKNOWN_STYLE} />
          {t('services.unknown')}
          <ChevronDown className={`h-3.5 w-3.5 transition ${open ? 'rotate-180' : ''}`} />
        </span>
        <span className="font-mono tabular-nums">
          {formatBytes(unknown, tag)}
          <span className="ml-2 inline-block w-10 text-right">{pct(unknown)}</span>
        </span>
      </button>
      {open && (
        <div className="ml-[2.6rem] mt-2 rounded-lg border border-noc-line/70 bg-noc-bg/40 px-3 py-2">
          <p className="mb-2 flex items-start gap-1.5 text-[11px] leading-snug">
            <HelpCircle className="mt-px h-3 w-3 shrink-0" /> {t('services.unknownHint')}
          </p>
          {devices.length ? (
            <ul className="space-y-1.5" aria-label={t('services.unknownDevices')}>
              {devices.map((d) => (
                <li key={d.n}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate">
                      <span className="text-noc-text">{d.name ?? d.ip ?? d.mac ?? t('services.device', { n: d.n })}</span>
                      {(d.name ? d.ip : d.ip && d.mac) && <span className="ml-2 font-mono text-[11px]">{d.name ? d.ip : d.mac}</span>}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums">{formatBytes(d.v, tag)}</span>
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-noc-line">
                    <div className="h-full rounded-full" style={{ width: `${(d.v / devices[0].v) * 100}%`, ...UNKNOWN_STYLE }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px]">{t('services.noDevices')}</p>
          )}
        </div>
      )}
    </li>
  );
}

function RangeSwitch({ value: v, onChange }: { value: ServiceRange; onChange: (r: ServiceRange) => void }) {
  const { t } = useI18n();
  const { rangeLabel } = useLabels();
  return <Segmented label={t('services.range')} value={v} onChange={onChange} options={RANGES.map((r) => ({ value: r, label: rangeLabel(r) }))} />;
}

/** WAN area tile: one collapsible row per household (VLAN group). */
export function TopServicesPanel({ groups, services }: { groups: GroupView[]; services: TopServicesView }) {
  const { t, tag } = useI18n();
  const { label } = useLabels();
  const [range, setRange] = useState<ServiceRange>('24');
  const [dir, setDir] = useState<ServiceDir>('sum');
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    setRange(readLocal('ud.services.range', RANGES, '24'));
    setDir(readLocal('ud.services.dir', DIRS, 'sum'));
    try {
      const saved = JSON.parse(window.localStorage.getItem('ud.services.open') ?? '[]') as unknown;
      if (Array.isArray(saved)) setOpen(new Set(saved.filter((x): x is string => typeof x === 'string')));
    } catch {
      /* ignore */
    }
  }, []);

  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      writeLocal('ud.services.open', JSON.stringify([...n]));
      return n;
    });

  const byGroup = services.ranges[range] ?? {};
  const anyData = Object.values(services.ranges).some((r) => Object.keys(r).length > 0);
  const catsOnly = new Set(services.categoriesOnly);

  return (
    <section className="tile-shadow flex h-full flex-col rounded-xl border border-noc-line bg-noc-panel p-3 @3xl:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-noc-text">
          <Sparkles className="h-4 w-4 shrink-0 text-noc-muted" /> {t('services.title')}
          <span className="font-normal text-noc-muted">· {t('services.volume')}</span>
        </h2>
        <div className="flex flex-wrap gap-2">
          <Segmented
            label={t('services.direction')}
            value={dir}
            onChange={(v) => {
              setDir(v);
              writeLocal('ud.services.dir', v);
            }}
            options={[
              { value: 'sum', label: t('services.total') },
              { value: 'down', label: '↓', title: 'Download' },
              { value: 'up', label: '↑', title: 'Upload' },
            ]}
          />
          <RangeSwitch
            value={range}
            onChange={(v) => {
              setRange(v);
              writeLocal('ud.services.range', v);
            }}
          />
        </div>
      </div>
      {!anyData ? (
        <p className="text-sm text-noc-muted">{t('services.empty')}</p>
      ) : (
        <div className="grid items-start gap-x-6 gap-y-2 overflow-y-auto @4xl:grid-cols-2">
          {groups.map((g) => {
            const d = byGroup[g.id];
            const isOpen = open.has(g.id);
            const names = d ? d.top[dir].slice(0, 3).map(label) : [];
            return (
              <div key={g.id} className="rounded-lg border border-noc-line/70 bg-noc-bg/40">
                <button
                  type="button"
                  onClick={() => toggle(g.id)}
                  aria-expanded={isOpen}
                  aria-label={t('services.expand', { name: g.name })}
                  className="w-full rounded-lg px-3 py-2.5 text-left hover:bg-fg/[0.03] focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: g.color }} />
                    <span className="truncate text-sm font-medium text-noc-text">{g.name}</span>
                    {catsOnly.has(g.id) && <EyeOff className="h-3.5 w-3.5 shrink-0 text-noc-muted" aria-label={t('services.categoriesOnly')} />}
                    <span className="ml-auto whitespace-nowrap font-mono text-xs tabular-nums text-noc-text">{d ? formatBytes(totalOf(d, dir), tag) : '–'}</span>
                    <ChevronDown className={`h-4 w-4 shrink-0 text-noc-muted transition ${isOpen ? 'rotate-180' : ''}`} />
                  </div>
                  <div className="mt-2">{d ? <StackBar data={d} dir={dir} /> : <div className="h-2 rounded-full bg-noc-line" />}</div>
                  {!isOpen && <div className="mt-1.5 truncate text-[11px] text-noc-muted">{names.length ? names.join(' · ') : t('services.noData')}</div>}
                </button>
                {isOpen && (
                  <div className="border-t border-noc-line/70 px-3 py-3">
                    {catsOnly.has(g.id) && (
                      <p className="mb-2 flex items-center gap-1.5 text-[11px] text-noc-muted">
                        <EyeOff className="h-3 w-3" /> {t('services.categoriesOnly')}
                      </p>
                    )}
                    <ServiceList data={d} dir={dir} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-auto pt-3 text-[11px] leading-snug text-noc-muted">
        {t('services.legend')}{' '}
        {services.lastAt ? t('services.updated', { time: new Date(services.lastAt).toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit' }) }) : ''}
      </p>
    </section>
  );
}

/** Compact strip at the bottom of a group tile: top 3 of the last 24 h. */
export function ServiceStrip({ data }: { data: GroupServices | undefined }) {
  const { label } = useLabels();
  if (!data) return null;
  const total = totalOf(data, 'sum');
  if (!total) return null;
  return (
    <div className="mt-3 hidden @[15rem]:block">
      <StackBar data={data} dir="sum" thin />
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-noc-muted">
        {data.top.sum.slice(0, 3).map((i) => (
          <span key={i.id} className="inline-flex min-w-0 items-center gap-1">
            <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: serviceColor(i) }} />
            <span className="truncate">{label(i)}</span>
            <span className="font-mono opacity-70">{Math.round((value(i, 'sum') / total) * 100)}%</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Section in the group detail drawer with its own time range. */
export function ServicesSection({ groupId, services }: { groupId: string; services: TopServicesView }) {
  const { t } = useI18n();
  const [range, setRange] = useState<ServiceRange>('24');
  const catsOnly = services.categoriesOnly.includes(groupId);
  return (
    <div className="mb-6">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-noc-muted">{t('services.top')}</h3>
        <RangeSwitch value={range} onChange={setRange} />
      </div>
      <div className="rounded-xl border border-noc-line bg-noc-panel p-4">
        {catsOnly && (
          <p className="mb-2 flex items-center gap-1.5 text-[11px] text-noc-muted">
            <EyeOff className="h-3 w-3" /> {t('services.categoriesOnly')}
          </p>
        )}
        <ServiceList data={services.ranges[range]?.[groupId]} dir="sum" />
      </div>
    </div>
  );
}
