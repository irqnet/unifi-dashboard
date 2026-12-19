/**
 * "Top services per household": data volume per network and DPI application.
 *
 * The poller reads the cumulative DPI counters per client (stat/stadpi by_app) every few minutes,
 * stores the growth since the last reading per network and hour in SQLite (dpi_usage) and keeps
 * 31 days. Groups are summed up at query time, so changing a group's networks applies to the past
 * as well. Needs "Traffic Identification" to be enabled in UniFi.
 */
import 'server-only';
import { getDb } from './db';
import apps from './unifi/dpi-apps.json';
import { mockDpiBackfill } from './unifi/mock';
import type { RawStaDpi, SiteRawData } from './unifi/types';
import type { GroupServices, ServiceDir, ServiceItem, ServiceRange, TopServicesView } from './views';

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

export interface DpiStatus {
  /** Time of the last successful reading */
  lastAt: number | null;
  lastError: string | null;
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
  lastCleanup: number;
  status: Omit<DpiStatus, 'hasData'>;
  cache: { at: number; key: string; view: TopServicesView } | null;
}

const g = globalThis as unknown as { __udDpi?: Map<string, SiteRec> };
const recs = (g.__udDpi ??= new Map());

function rec(site: string): SiteRec {
  let r = recs.get(site);
  if (!r) {
    r = { lastRun: 0, running: false, counters: null, macNet: new Map(), lastCleanup: 0, status: { lastAt: null, lastError: null, clients: 0, entries: 0 }, cache: null };
    recs.set(site, r);
  }
  return r;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * Called after every poll; reads the DPI counters at most every DPI_INTERVAL. Never throws and
 * never delays the poll.
 */
export function maybeCollectDpi(
  site: string,
  data: SiteRawData,
  clientNet: Map<string, string>,
  fetch: () => Promise<RawStaDpi[]>,
  opts: { mock?: boolean } = {},
) {
  const r = rec(site);
  const now = Date.now();
  if (r.running || now - r.lastRun < DPI_INTERVAL) return;
  r.running = true;
  r.lastRun = now;
  for (const [mac, net] of clientNet) if (net !== 'unassigned') r.macNet.set(mac, net);
  void (async () => {
    try {
      if (opts.mock) backfillMock(site, data, now);
      const rows = await fetch();
      store(site, r, rows, now);
      r.status = { lastAt: now, lastError: null, clients: rows.filter((x) => x.by_app?.length).length, entries: rows.reduce((s, x) => s + (x.by_app?.length ?? 0), 0) };
    } catch (err) {
      r.status = { ...r.status, lastError: (err as Error).message || 'Unknown error' };
      console.warn(`[dpi] Reading DPI counters for site "${site}" failed:`, r.status.lastError);
    } finally {
      r.running = false;
    }
  })();
}

function store(site: string, r: SiteRec, rows: RawStaDpi[], now: number) {
  const next = new Map<string, [number, number]>();
  const deltas = new Map<string, [number, number]>();
  for (const sta of rows) {
    const net = r.macNet.get(sta.mac);
    for (const e of sta.by_app ?? []) {
      const key = `${sta.mac}|${e.cat}|${e.app}`;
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
}

/**
 * Top services per group for 24 h, 7 days and 30 days. Cached briefly, the data only grows every
 * DPI_INTERVAL.
 */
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
    const rows = stmt.all(site, now - SERVICE_RANGES[range]) as { net_id: string; cat: number; app: number; rx: number; tx: number }[];
    const byNet = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = byNet.get(row.net_id) ?? [];
      list.push(row);
      byNet.set(row.net_id, list);
    }
    const out: Record<string, GroupServices> = {};
    for (const grp of groups) {
      const items = new Map<string, ServiceItem>();
      for (const id of grp.networkIds) {
        for (const row of byNet.get(id) ?? []) {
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
      const total: [number, number] = [all.reduce((s, i) => s + i.down, 0), all.reduce((s, i) => s + i.up, 0)];
      if (!total[0] && !total[1]) continue;
      const top = {} as GroupServices['top'];
      for (const dir of DIRS) {
        const v = (i: ServiceItem) => (dir === 'down' ? i.down : dir === 'up' ? i.up : i.down + i.up);
        top[dir] = all
          .filter((i) => v(i) > 0)
          .sort((a, b) => v(b) - v(a))
          .slice(0, TOP_N);
      }
      out[grp.id] = { total, top };
    }
    ranges[range] = out;
  }
  const view: TopServicesView = { ranges, lastAt: r.status.lastAt, categoriesOnly: groups.filter((x) => x.categoriesOnly).map((x) => x.id) };
  r.cache = { at: now, key, view };
  return view;
}
