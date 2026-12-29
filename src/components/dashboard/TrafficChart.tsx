'use client';

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useI18n } from '@/components/i18n/I18nProvider';
import { isTvMode } from '@/components/tv/tv-mode';
import { formatBps, formatBpsShort } from '@/lib/format';
import type { TrafficPoint } from '@/lib/views';

// CSS variables so the colours follow light/dark mode
const DOWN = 'rgb(var(--c-down))';
const UP = 'rgb(var(--c-up))';
const GRID = 'rgb(var(--c-grid))';
const AXIS = 'rgb(var(--c-axis))';

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { dataKey: string; value: number }[]; label?: number }) {
  const { tag } = useI18n();
  if (!active || !payload?.length) return null;
  const down = payload.find((p) => p.dataKey === 'down')?.value ?? 0;
  const up = payload.find((p) => p.dataKey === 'up')?.value ?? 0;
  return (
    <div className="rounded-lg border border-noc-line bg-noc-bg/95 px-3 py-2 text-xs shadow-xl">
      <div className="mb-1 text-noc-muted">{label ? new Date(label).toLocaleTimeString(tag) : ''}</div>
      <div className="flex items-center gap-2 font-mono tabular-nums" style={{ color: DOWN }}>
        ↓ {formatBps(down)}
      </div>
      <div className="flex items-center gap-2 font-mono tabular-nums" style={{ color: UP }}>
        ↑ {formatBps(up)}
      </div>
    </div>
  );
}

/** Round scale maximum and step so that about four lines fit */
function scale(max: number) {
  const raw = (max || 1) / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * pow).find((s) => s >= raw) ?? raw;
  return { step, top: step * Math.max(1, Math.ceil(max / step)) };
}

/** LG TVs: plain SVG without tooltip. Recharts takes several times as long per refresh, which their processors cannot keep up with. */
function LiteChart({ data, axes, gid, tag }: { data: TrafficPoint[]; axes: boolean; gid: string; tag: string }) {
  const from = data[0].t;
  const span = data[data.length - 1].t - from || 1;
  const { step, top } = scale(data.reduce((m, p) => Math.max(m, p.down, p.up), 0));
  const line = (key: 'down' | 'up') => data.map((p) => `${(((p.t - from) / span) * 100).toFixed(2)},${(100 - (p[key] / top) * 100).toFixed(2)}`).join('L');
  const steps = axes ? Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) : [];
  return (
    <div className="relative h-full w-full text-[10px] leading-none" style={{ color: AXIS }}>
      {steps.map((v) => (
        <span key={v} className="absolute left-0 w-[42px] text-right" style={{ bottom: `calc((100% - 28px) * ${v / top} + 19px)` }}>
          {formatBpsShort(v)}
        </span>
      ))}
      <svg
        className="absolute"
        style={axes ? { left: 46, top: 4, width: 'calc(100% - 50px)', height: 'calc(100% - 28px)' } : { left: 0, top: 4, width: '100%', height: 'calc(100% - 4px)' }}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden
      >
        <defs>
          {(['down', 'up'] as const).map((key) => (
            <linearGradient key={key} id={`${gid}-${key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={key === 'down' ? DOWN : UP} stopOpacity={0.3} />
              <stop offset="100%" stopColor={key === 'down' ? DOWN : UP} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        {steps.map((v) => (
          <line key={v} x1="0" x2="100" y1={100 - (v / top) * 100} y2={100 - (v / top) * 100} stroke={GRID} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
        ))}
        {(['down', 'up'] as const).map((key) => (
          <g key={key}>
            <path d={`M0,100L${line(key)}L100,100Z`} fill={`url(#${gid}-${key})`} />
            <path d={`M${line(key)}`} fill="none" stroke={key === 'down' ? DOWN : UP} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </svg>
      {axes &&
        [0, 1, 2, 3].map((i) => (
          <span key={i} className="absolute bottom-0" style={i === 3 ? { right: 4 } : { left: `calc(46px + (100% - 50px) * ${i / 3})`, transform: i ? 'translateX(-50%)' : undefined }}>
            {new Date(from + (span * i) / 3).toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit' })}
          </span>
        ))}
    </div>
  );
}

export function TrafficChart({
  data,
  height = 120,
  axes = true,
  id,
  fill = false,
}: {
  data: TrafficPoint[];
  height?: number;
  axes?: boolean;
  id: string;
  /** Fills the (relatively positioned) parent instead of a fixed height – for resizable tiles. */
  fill?: boolean;
}) {
  const { t, tag } = useI18n();
  const gid = `g-${id.replace(/[^a-zA-Z0-9-]/g, '')}`;
  if (data.length < 2) {
    return (
      <div className={fill ? 'absolute inset-0 flex items-center justify-center text-xs text-noc-muted' : 'flex items-center justify-center text-xs text-noc-muted'} style={fill ? undefined : { height }}>
        {t('chart.collecting')}
      </div>
    );
  }
  // Charts appear only after the data has been loaded in the browser, so the server never renders this
  if (isTvMode()) {
    return (
      <div style={fill ? undefined : { height }} className={fill ? 'absolute inset-0' : 'w-full'}>
        <LiteChart data={data} axes={axes} gid={gid} tag={tag} />
      </div>
    );
  }
  return (
    <div style={fill ? undefined : { height }} className={fill ? 'absolute inset-0' : 'w-full'}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: axes ? 0 : 4 }}>
          <defs>
            <linearGradient id={`${gid}-d`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={DOWN} stopOpacity={0.35} />
              <stop offset="100%" stopColor={DOWN} stopOpacity={0} />
            </linearGradient>
            <linearGradient id={`${gid}-u`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={UP} stopOpacity={0.3} />
              <stop offset="100%" stopColor={UP} stopOpacity={0} />
            </linearGradient>
          </defs>
          {axes && <CartesianGrid stroke={GRID} strokeDasharray="3 3" vertical={false} />}
          <XAxis
            dataKey="t"
            type="number"
            domain={['dataMin', 'dataMax']}
            hide={!axes}
            tickFormatter={(t: number) => new Date(t).toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit' })}
            stroke={AXIS}
            fontSize={10}
            tickLine={false}
            axisLine={false}
            minTickGap={40}
          />
          <YAxis hide={!axes} tickFormatter={formatBpsShort} stroke={AXIS} fontSize={10} tickLine={false} axisLine={false} width={46} />
          <Tooltip content={<ChartTooltip />} cursor={{ stroke: AXIS, strokeOpacity: 0.5 }} />
          <Area type="monotone" dataKey="down" stroke={DOWN} strokeWidth={1.5} fill={`url(#${gid}-d)`} isAnimationActive={false} />
          <Area type="monotone" dataKey="up" stroke={UP} strokeWidth={1.5} fill={`url(#${gid}-u)`} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
