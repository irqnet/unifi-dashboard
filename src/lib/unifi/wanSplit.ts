/**
 * "WAN usage by network": per-group rates and a breakdown of everything outside the shown groups.
 * Kept free of database and poller access so it can be tested on its own.
 */
import type { WanOtherBucket, WanOtherKind, WanSplitView } from '../views';
import type { RawNetwork } from './types';

/** Purposes of VPN networks (they have no LAN interface on the gateway). */
export const VPN_PURPOSES = new Set(['remote-user-vpn', 'site-vpn', 'vpn-client', 'vpn-server']);
export const UNASSIGNED = 'unassigned';

const BUCKET_ORDER: WanOtherKind[] = ['ungrouped', 'hidden', 'outside', 'vpn', 'unassigned'];

export interface WanSplitInput {
  networks: RawNetwork[];
  /** Client rates per network ID (incl. "unassigned"), [down, up] */
  clientRates: Record<string, readonly [number, number] | readonly number[]>;
  /** Rates per network ID from the gateway counters (empty if unavailable) */
  gatewayRates: Record<string, [number, number]>;
  /** Use the gateway counters when available */
  preferGateway: boolean;
  /** Shown groups with their (visible) network IDs */
  groups: { id: string; networkIds: string[] }[];
  /** Network IDs that are hidden (network setting or hidden group) */
  hiddenNets: Set<string>;
  /** Network IDs that belong to any group */
  groupedNets: Set<string>;
  /** Restricted to a status page: everything else is "outside" */
  scoped: boolean;
  /** Include network names (admins only) */
  withNames: boolean;
  showOther: boolean;
}

export function computeWanSplit(input: WanSplitInput): WanSplitView {
  const { networks, clientRates, gatewayRates } = input;
  const useGateway = input.preferGateway && Object.keys(gatewayRates).length > 0;
  const client = (id: string): [number, number] => {
    const r = clientRates[id];
    return r ? [r[0] ?? 0, r[1] ?? 0] : [0, 0];
  };
  // Gateway counters where present, the client rates otherwise (e.g. networks missing from network_table)
  const rate = (id: string): [number, number] => (useGateway ? (gatewayRates[id] ?? client(id)) : client(id));

  const groups: Record<string, [number, number]> = {};
  const inShownGroup = new Set<string>();
  for (const g of input.groups) {
    let d = 0;
    let u = 0;
    for (const id of g.networkIds) {
      inShownGroup.add(id);
      const [rd, ru] = rate(id);
      d += rd;
      u += ru;
    }
    groups[g.id] = [d, u];
  }

  const acc = new Map<WanOtherKind, { down: number; up: number; names: { name: string; v: number }[] }>();
  const add = (kind: WanOtherKind, name: string | null, [d, u]: [number, number]) => {
    const b = acc.get(kind) ?? { down: 0, up: 0, names: [] };
    b.down += d;
    b.up += u;
    if (name && d + u > 0) b.names.push({ name, v: d + u });
    acc.set(kind, b);
  };

  for (const n of networks) {
    if (n.enabled === false || n.purpose === 'wan' || inShownGroup.has(n._id)) continue;
    if (VPN_PURPOSES.has(n.purpose ?? '')) {
      add('vpn', n.name, client(n._id));
      continue;
    }
    const kind: WanOtherKind = input.scoped
      ? 'outside'
      : input.hiddenNets.has(n._id) || input.groupedNets.has(n._id)
        ? 'hidden'
        : 'ungrouped';
    add(kind, n.name, rate(n._id));
  }
  add('unassigned', null, client(UNASSIGNED));

  const buckets: WanOtherBucket[] = BUCKET_ORDER.filter((k) => acc.has(k)).map((kind) => {
    const b = acc.get(kind)!;
    return {
      kind,
      down: b.down,
      up: b.up,
      names: input.withNames && !input.scoped ? b.names.sort((x, y) => y.v - x.v).map((x) => x.name) : [],
    };
  });

  return { source: useGateway ? 'gateway' : 'clients', groups, buckets, showOther: input.showOther };
}

export interface SplitRow {
  id: string;
  down: number;
  up: number;
}

export interface SplitResult<T extends SplitRow> {
  groups: T[];
  buckets: (WanOtherBucket & { scaledDown: number; scaledUp: number })[];
  /** WAN traffic nobody accounts for (gateway itself, timing differences …) */
  rest: { down: number; up: number };
  /** Sum of buckets + rest = the "Other / gateway" row */
  other: { down: number; up: number };
  /** True if the attributed traffic exceeded the WAN total and was scaled down */
  scaled: boolean;
}

/**
 * Fits groups and buckets to the WAN total. Network rates also contain LAN-internal traffic, so
 * everything is scaled down proportionally when it exceeds the WAN total; what is left over is the rest.
 */
export function fitToWan<T extends SplitRow>(total: { down: number; up: number }, groups: T[], buckets: WanOtherBucket[]): SplitResult<T> {
  const sum = (k: 'down' | 'up') => groups.reduce((s, g) => s + g[k], 0) + buckets.reduce((s, b) => s + b[k], 0);
  const sD = sum('down');
  const sU = sum('up');
  const fD = sD > total.down && sD > 0 ? total.down / sD : 1;
  const fU = sU > total.up && sU > 0 ? total.up / sU : 1;
  const scaledBuckets = buckets.map((b) => ({ ...b, scaledDown: b.down * fD, scaledUp: b.up * fU }));
  const rest = { down: Math.max(0, total.down - sD * fD), up: Math.max(0, total.up - sU * fU) };
  return {
    groups: groups.map((g) => ({ ...g, down: g.down * fD, up: g.up * fU })),
    buckets: scaledBuckets,
    rest,
    other: {
      down: scaledBuckets.reduce((s, b) => s + b.scaledDown, 0) + rest.down,
      up: scaledBuckets.reduce((s, b) => s + b.scaledUp, 0) + rest.up,
    },
    scaled: fD < 1 || fU < 1,
  };
}
