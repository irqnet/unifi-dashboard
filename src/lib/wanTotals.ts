import { fitToWan } from '@/lib/unifi/wanSplit';
import type { GroupView, WanLinkView, WanSplitView, WanView } from '@/lib/views';

export interface Share {
  id: string;
  name: string;
  color: string;
  down: number;
  up: number;
}

export interface Totals {
  down: number;
  up: number;
  peakDown: number;
  peakUp: number;
  capacityDown: number | null;
  capacityUp: number | null;
  minutes: number;
  /** Added up over all connections */
  history: { t: number; down: number; up: number }[];
}

export const OTHER_ID = '__other';
export const OTHER_COLOR = 'rgb(var(--noc-muted))';
const peakOf = (h: { down: number; up: number }[], k: 'down' | 'up') => h.reduce((m, p) => Math.max(m, p[k]), 0);

/**
 * Overall WAN totals. With several connections throughput and history are summed up; the capacity
 * is the sum of all active links under load balancing, otherwise that of the active link.
 */
export function wanTotals(wan: WanView, links: WanLinkView[]): Totals {
  const minutesOf = (h: { t: number }[]) => (h.length > 1 ? Math.max(1, Math.round((h[h.length - 1].t - h[0].t) / 60000)) : 1);
  if (links.length <= 1) {
    return {
      down: wan.down,
      up: wan.up,
      peakDown: peakOf(wan.history, 'down'),
      peakUp: peakOf(wan.history, 'up'),
      capacityDown: wan.capacityDown,
      capacityUp: wan.capacityUp,
      minutes: minutesOf(wan.history),
      history: wan.history,
    };
  }
  const len = Math.min(...links.map((l) => l.history.length));
  const history = Array.from({ length: len }, (_, i) => {
    const pts = links.map((l) => l.history[l.history.length - len + i]);
    return { t: pts[0].t, down: pts.reduce((s, p) => s + p.down, 0), up: pts.reduce((s, p) => s + p.up, 0) };
  });
  const active = links.filter((l) => l.role === 'active');
  const sumCap = (k: 'capacityDown' | 'capacityUp') =>
    active.length && active.every((l) => l[k]) ? active.reduce((s, l) => s + (l[k] ?? 0), 0) : null;
  const lb = links[0].mode === 'loadbalance';
  const primary = links.find((l) => l.isActive) ?? active[0];
  return {
    down: links.reduce((s, l) => s + l.down, 0),
    up: links.reduce((s, l) => s + l.up, 0),
    peakDown: peakOf(history, 'down'),
    peakUp: peakOf(history, 'up'),
    capacityDown: lb ? sumCap('capacityDown') : (primary?.capacityDown ?? wan.capacityDown),
    capacityUp: lb ? sumCap('capacityUp') : (primary?.capacityUp ?? wan.capacityUp),
    minutes: minutesOf(history),
    history,
  };
}

/**
 * Splits the WAN total across the VLAN groups. Everything outside the groups (networks without a
 * group, hidden networks, VPN, unassigned clients, the gateway itself) becomes the "other" row.
 */
export function wanShares(totals: Totals, groups: GroupView[], split: WanSplitView | undefined, otherName: string) {
  const base = groups.map((g) => {
    const r = split?.groups[g.id];
    return { id: g.id, name: g.name, color: g.color, down: r ? r[0] : g.down, up: r ? r[1] : g.up };
  });
  const fit = fitToWan(totals, base, split?.buckets ?? []);
  const rows: Share[] = [...fit.groups];
  if (fit.other.down + fit.other.up > 0) rows.push({ id: OTHER_ID, name: otherName, color: OTHER_COLOR, ...fit.other });
  return { rows, fit };
}
