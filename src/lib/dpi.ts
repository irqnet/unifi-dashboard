/**
 * "Top services per household": data volume per network and DPI application.
 *
 * Every DPI_INTERVAL the poller asks UniFi for the data volume per client and application:
 * 1. v2 traffic API (UniFi Network 9+): totals for the windows 24 h, 7 days and 30 days, kept in
 *    memory. UniFi buckets this data coarsely, so the windows are queried as a whole instead of
 *    being added up from short ones.
 * 2. Fallback stat/stadpi (older controllers): cumulative counters per client; the growth since the
 *    last reading is stored per network and hour in SQLite (dpi_usage, 31 days).
 * Clients are mapped to networks by MAC (last known network kept in client_networks), groups are
 * summed up at query time. Needs "Traffic Identification" to be enabled in UniFi.
 */
import 'server-only';
import { getDb } from './db';
import apps from './unifi/dpi-apps.json';
import { mockDpiBackfill } from './unifi/mock';
import type { RawStaDpi, RawTrafficResponse, RawTrafficUsage, SiteRawData } from './unifi/types';
import type { GroupServices, ServiceDir, ServiceItem, ServiceRange, TopServicesView, UnknownDevice } from './views';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** How often the DPI counters are read */
export const DPI_INTERVAL = 10 * MIN;
const KEEP = 31 * DAY;
const CACHE_MS = 2 * MIN;
const TOP_N = 5;
export const SERVICE_RANGES: Record<ServiceRange, number> = { '24': DAY, '168': 7 * DAY, '720': 30 * DAY };
const DIRS: ServiceDir[] = ['sum', 'down', 'up'];

const APP_NAMES = apps.applications as Record<string, string>;
const CAT_NAMES = apps.categories as Record<string, string>;

export type DpiSource = 'traffic' | 'stadpi';

export interface DpiStatus {
  /** Time of the last successful reading */
  lastAt: number | null;
  lastError: string | null;
  /** Endpoint that delivered the last reading */
  source: DpiSource | null;
  /** Why the v2 traffic API was not used (error or empty answer) */
  trafficError: string | null;
  /** Clients and application counters in the last reading */
  clients: number;
  entries: number;
  /** Any stored data for this site */
  hasData: boolean;
}

interface SiteRec {
  lastRun: number;
  running: boolean;
  /** Last counters per "mac|cat|app": [rx, tx] */
  counters: Map<string, [number, number]> | null;
  /** Last known network per client MAC (clients may go offline between readings) */
  macNet: Map<string, string>;
  /** Last known name and IP per client MAC */
  macName: Map<string, string>;
  macIp: Map<string, string>;
  macLoaded: boolean;
  /** Last answer of the v2 traffic API per time range: MAC → usage */
  traffic: Record<ServiceRange, Map<string, RawTrafficUsage[]>> | null;
  lastCleanup: number;
  status: Omit<DpiStatus, 'hasData'>;
  cache: { at: number; key: string; view: TopServicesView } | null;
}

const g = globalThis as unknown as { __udDpi?: Map<string, SiteRec> };
const recs = (g.__udDpi ??= new Map());

function rec(site: string): SiteRec {
  let r = recs.get(site);
  if (!r) {
    r = {
      lastRun: 0,
      running: false,
      counters: null,
      macNet: new Map(),
      macName: new Map(),
      macIp: new Map(),
      macLoaded: false,
      traffic: null,
      lastCleanup: 0,
      status: { lastAt: null, lastError: null, source: null, trafficError: null, clients: 0, entries: 0 },
      cache: null,
    };
    recs.set(site, r);
  }
  return r;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

export interface DpiFetchers {
  traffic: (start: number, end: number) => Promise<RawTrafficResponse>;
  stadpi: () => Promise<RawStaDpi[]>;
}

const errMsg = (err: unknown) => (err as Error)?.message || 'Unknown error';

/** Remembers the network of every client seen online (in memory and SQLite). */
function rememberNetworks(site: string, r: SiteRec, clientNet: Map<string, string>, names: Map<string, string>, ips: Map<string, string>, now: number) {
  const db = getDb();
  if (!r.macLoaded) {
    r.macLoaded = true;
    const rows = db.prepare('SELECT mac, net_id, name, ip FROM client_networks WHERE site = ? AND seen_at >= ?').all(site, now - KEEP) as {
      mac: string;
      net_id: string;
      name: string | null;
      ip: string | null;
    }[];
    for (const row of rows) {
      if (!r.macNet.has(row.mac)) r.macNet.set(row.mac, row.net_id);
      if (row.name && !r.macName.has(row.mac)) r.macName.set(row.mac, row.name);
      if (row.ip && !r.macIp.has(row.mac)) r.macIp.set(row.mac, row.ip);
    }
  }
  const upsert = db.prepare(
    `INSERT INTO client_networks (site, mac, net_id, seen_at, name, ip) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(site, mac) DO UPDATE SET net_id = excluded.net_id, seen_at = excluded.seen_at,
       name = COALESCE(excluded.name, client_networks.name), ip = COALESCE(excluded.ip, client_networks.ip)`,
  );
  db.transaction(() => {
    for (const [mac, net] of clientNet) {
      if (net === 'unassigned') continue;
      const m = mac.toLowerCase();
      const name = names.get(m) ?? null;
      const ip = ips.get(m) ?? null;
      r.macNet.set(m, net);
      if (name) r.macName.set(m, name);
      if (ip) r.macIp.set(m, ip);
      upsert.run(site, m, net, now, name, ip);
    }
  })();
}

/** Asks the v2 traffic API for all time ranges; null (with the reason) if it delivers nothing. */
async function readTraffic(fetchTraffic: DpiFetchers['traffic'], now: number): Promise<{ data: SiteRec['traffic']; error: string | null }> {
  const data = {} as Record<ServiceRange, Map<string, RawTrafficUsage[]>>;
  let any = false;
  try {
    for (const range of Object.keys(SERVICE_RANGES) as ServiceRange[]) {
      const res = await fetchTraffic(now - SERVICE_RANGES[range], now);
      const map = new Map<string, RawTrafficUsage[]>();
      for (const c of res.client_usage_by_app ?? []) {
        const mac = c.client?.mac?.toLowerCase();
        if (!mac || !c.usage_by_app?.length) continue;
        map.set(mac, [...(map.get(mac) ?? []), ...c.usage_by_app]);
        any = true;
      }
      data[range] = map;
    }
  } catch (err) {
    return { data: null, error: errMsg(err) };
  }
  return any ? { data, error: null } : { data: null, error: 'empty' };
}

/**
 * Called after every poll; reads the data volume at most every DPI_INTERVAL. Never throws and
 * never delays the poll.
 */
export function maybeCollectDpi(site: string, clientNet: Map<string, string>, fetchers: DpiFetchers, opts: { mock?: boolean; data?: SiteRawData } = {}) {
  const r = rec(site);
  const now = Date.now();
  if (r.running || now - r.lastRun < DPI_INTERVAL) return;
  r.running = true;
  r.lastRun = now;
  void (async () => {
    try {
      const names = new Map<string, string>();
      const ips = new Map<string, string>();
      for (const c of opts.data?.clients ?? []) {
        const name = c.name || c.hostname;
        if (name) names.set(c.mac.toLowerCase(), name);
        if (c.ip) ips.set(c.mac.toLowerCase(), c.ip);
      }
      rememberNetworks(site, r, clientNet, names, ips, now);
    } catch (err) {
      console.warn(`[dpi] Storing client networks for site "${site}" failed:`, errMsg(err));
    }
    const traffic = await readTraffic(fetchers.traffic, now);
    if (traffic.data) {
      r.traffic = traffic.data;
      const day = traffic.data['24'];
      r.status = {
        lastAt: now,
        lastError: null,
        source: 'traffic',
        trafficError: null,
        clients: day.size,
        entries: [...day.values()].reduce((n, l) => n + l.length, 0),
      };
      r.cache = null;
      r.running = false;
      return;
    }
    r.traffic = null;
    try {
      if (opts.mock && opts.data) backfillMock(site, opts.data, now);
      const rows = await fetchers.stadpi();
      store(site, r, rows, now);
      const entries = rows.reduce((s, x) => s + (x.by_app?.length ?? 0), 0);
      r.status = {
        lastAt: now,
        lastError: null,
        source: entries ? 'stadpi' : null,
        trafficError: traffic.error,
        clients: rows.filter((x) => x.by_app?.length).length,
        entries,
      };
    } catch (err) {
      r.status = { ...r.status, lastError: errMsg(err), trafficError: traffic.error, source: null };
      console.warn(`[dpi] Reading traffic data for site "${site}" failed (v2: ${traffic.error}; stat/stadpi: ${r.status.lastError})`);
    } finally {
      r.cache = null;
      r.running = false;
    }
  })();
}

function store(site: string, r: SiteRec, rows: RawStaDpi[], now: number) {
  const next = new Map<string, [number, number]>();
  const deltas = new Map<string, [number, number]>();
  for (const sta of rows) {
    const mac = sta.mac.toLowerCase();
    const net = r.macNet.get(mac);
    for (const e of sta.by_app ?? []) {
      const key = `${mac}|${e.cat}|${e.app}`;
      // Assumption (not verified on every controller): rx = towards the client (download)
      const cur: [number, number] = [num(e.rx_bytes), num(e.tx_bytes)];
      next.set(key, cur);
      if (!net || !r.counters) continue;
      const prev = r.counters.get(key);
      // A new counter is only the baseline (it may hold old traffic); a counter that went down was
      // reset (client reconnected, controller restart), so its new value is the growth
      if (!prev) continue;
      const d: [number, number] = [cur[0] >= prev[0] ? cur[0] - prev[0] : cur[0], cur[1] >= prev[1] ? cur[1] - prev[1] : cur[1]];
      if (!d[0] && !d[1]) continue;
      const dk = `${net}|${e.cat}|${e.app}`;
      const sum = deltas.get(dk) ?? [0, 0];
      sum[0] += d[0];
      sum[1] += d[1];
      deltas.set(dk, sum);
    }
  }
  // The first reading after a start is only the baseline
  r.counters = next;
  if (!deltas.size) return;
  const db = getDb();
  const hour = Math.floor(now / HOUR) * HOUR;
  const upsert = db.prepare(
    `INSERT INTO dpi_usage (site, hour, net_id, cat, app, rx_bytes, tx_bytes) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(site, hour, net_id, cat, app) DO UPDATE SET rx_bytes = rx_bytes + excluded.rx_bytes, tx_bytes = tx_bytes + excluded.tx_bytes`,
  );
  db.transaction(() => {
    for (const [k, [rx, tx]] of deltas) {
      const [net, cat, app] = k.split('|');
      upsert.run(site, hour, net, Number(cat), Number(app), rx, tx);
    }
  })();
  if (now - r.lastCleanup > DAY) {
    r.lastCleanup = now;
    db.prepare('DELETE FROM dpi_usage WHERE site = ? AND hour < ?').run(site, now - KEEP);
  }
}

/** Demo mode: fill 30 days of history once so that all time ranges show something. */
function backfillMock(site: string, data: SiteRawData, now: number) {
  const db = getDb();
  if (db.prepare('SELECT 1 FROM dpi_usage WHERE site = ? LIMIT 1').get(site)) return;
  const ins = db.prepare('INSERT OR IGNORE INTO dpi_usage (site, hour, net_id, cat, app, rx_bytes, tx_bytes) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const rows = mockDpiBackfill(site, data, 30, now);
  db.transaction(() => {
    for (const [hour, net, cat, app, rx, tx] of rows) ins.run(site, hour, net, cat, app, rx, tx);
  })();
}

export function dpiStatus(site: string): DpiStatus {
  const r = rec(site);
  let hasData = false;
  try {
    hasData = !!getDb().prepare('SELECT 1 FROM dpi_usage WHERE site = ? LIMIT 1').get(site);
  } catch {
    /* ignore */
  }
  return { ...r.status, hasData };
}

export function appName(cat: number, app: number): string {
  return APP_NAMES[String(cat * 65536 + app)] ?? `${CAT_NAMES[String(cat)] ?? 'Unknown'} #${app}`;
}

export function catName(cat: number): string {
  return CAT_NAMES[String(cat)] ?? 'Unknown';
}

export interface ServiceGroupInput {
  id: string;
  networkIds: string[];
  /** Show categories instead of applications */
  categoriesOnly: boolean;
  /** Networks whose device names must not be shown */
  anonymousNetworks: string[];
}

const UNKNOWN_CAT = 255;
/** Traffic UniFi could not assign to a service ("Unknown", category 255) */
export const isUnknown = (cat: number, app: number) => cat === UNKNOWN_CAT || cat < 0 || app < 0;
const MAX_DEVICES = 8;

/**
 * Top services per group for 24 h, 7 days and 30 days. Cached briefly, the data only grows every
 * DPI_INTERVAL.
 */
interface UsageRow {
  net_id: string;
  /** Only with the v2 traffic source */
  mac?: string;
  cat: number;
  app: number;
  rx: number;
  tx: number;
}

/** Rows per network and application from the last v2 traffic answer. */
function trafficRows(r: SiteRec, range: ServiceRange): UsageRow[] {
  const acc = new Map<string, UsageRow>();
  for (const [mac, list] of r.traffic?.[range] ?? []) {
    const net = r.macNet.get(mac);
    if (!net) continue;
    for (const u of list) {
      // Some controllers send the compound id (cat << 16 | app)
      const app = u.application >= 65536 ? u.application & 0xffff : u.application;
      const k = `${mac}|${u.category}|${app}`;
      const row = acc.get(k) ?? { net_id: net, mac, cat: u.category, app, rx: 0, tx: 0 };
      // Assumption: bytes_received = received by the client (download)
      row.rx += num(u.bytes_received);
      row.tx += num(u.bytes_transmitted);
      acc.set(k, row);
    }
  }
  return [...acc.values()];
}

export function topServices(site: string, groups: ServiceGroupInput[], now = Date.now()): TopServicesView {
  const r = rec(site);
  const key = JSON.stringify(groups);
  if (r.cache && r.cache.key === key && now - r.cache.at < CACHE_MS) return r.cache.view;

  const db = getDb();
  const stmt = db.prepare(
    'SELECT net_id, cat, app, SUM(rx_bytes) AS rx, SUM(tx_bytes) AS tx FROM dpi_usage WHERE site = ? AND hour >= ? GROUP BY net_id, cat, app',
  );
  const ranges = {} as TopServicesView['ranges'];
  for (const range of Object.keys(SERVICE_RANGES) as ServiceRange[]) {
    const rows = r.traffic ? trafficRows(r, range) : (stmt.all(site, now - SERVICE_RANGES[range]) as UsageRow[]);
    const byNet = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = byNet.get(row.net_id) ?? [];
      list.push(row);
      byNet.set(row.net_id, list);
    }
    const out: Record<string, GroupServices> = {};
    for (const grp of groups) {
      const items = new Map<string, ServiceItem>();
      const unknown: [number, number] = [0, 0];
      const devices = new Map<string, UnknownDevice>();
      const anon = new Set(grp.anonymousNetworks);
      for (const id of grp.networkIds) {
        for (const row of byNet.get(id) ?? []) {
          if (isUnknown(row.cat, row.app)) {
            unknown[0] += row.rx;
            unknown[1] += row.tx;
            if (row.mac) {
              const hidden = anon.has(id);
              const d = devices.get(row.mac) ?? {
                name: hidden ? null : (r.macName.get(row.mac) ?? null),
                ip: hidden ? null : (r.macIp.get(row.mac) ?? null),
                mac: hidden ? null : row.mac,
                down: 0,
                up: 0,
              };
              d.down += row.rx;
              d.up += row.tx;
              devices.set(row.mac, d);
            }
            continue;
          }
          const k = grp.categoriesOnly ? `c:${row.cat}` : `a:${row.cat}:${row.app}`;
          let it = items.get(k);
          if (!it) {
            it = { id: k, kind: grp.categoriesOnly ? 'cat' : 'app', name: grp.categoriesOnly ? catName(row.cat) : appName(row.cat, row.app), cat: row.cat, down: 0, up: 0 };
            items.set(k, it);
          }
          it.down += row.rx;
          it.up += row.tx;
        }
      }
      const all = [...items.values()];
      const total: [number, number] = [all.reduce((s, i) => s + i.down, 0) + unknown[0], all.reduce((s, i) => s + i.up, 0) + unknown[1]];
      if (!total[0] && !total[1]) continue;
      const top = {} as GroupServices['top'];
      for (const dir of DIRS) {
        const v = (i: ServiceItem) => (dir === 'down' ? i.down : dir === 'up' ? i.up : i.down + i.up);
        top[dir] = all
          .filter((i) => v(i) > 0)
          .sort((a, b) => v(b) - v(a))
          .slice(0, TOP_N);
      }
      const unknownDevices = [...devices.values()]
        .filter((d) => d.down + d.up > 0)
        .sort((a, b) => b.down + b.up - (a.down + a.up))
        .slice(0, MAX_DEVICES);
      out[grp.id] = { total, top, unknown, unknownDevices };
    }
    ranges[range] = out;
  }
  const view: TopServicesView = { ranges, lastAt: r.status.lastAt, categoriesOnly: groups.filter((x) => x.categoriesOnly).map((x) => x.id) };
  r.cache = { at: now, key, view };
  return view;
}
