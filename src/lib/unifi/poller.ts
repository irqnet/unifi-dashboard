/**
 * Background poller with an in-memory ring buffer.
 * Polls all configured sites every POLLING_INTERVAL_MS and stores a compact sample per poll
 * (traffic + clients per network, WAN throughput) for the last
 * HISTORY_MINUTES minutes. Runs as a singleton in the Node process (globalThis).
 */
import 'server-only';
import { getConfig } from '../env';
import { getSettings } from '../db';
import { recordPoll } from '../history';
import { UniFiClient } from './client';
import { MOCK_SITES, mockSiteData, mockStationDpi, mockTraffic } from './mock';
import { maybeCollectDpi } from '../dpi';
import type { RawClient, RawDevice, RawNetwork, RawSite, SiteRawData } from './types';

/** [down bps, up bps, total clients, wired clients] */
export type NetSample = [number, number, number, number];

export interface Sample {
  t: number;
  wanDown: number;
  wanUp: number;
  /** Throughput per WAN connection (keys WAN, WAN2 …), if the gateway provides it */
  wans?: Record<string, [number, number]>;
  nets: Record<string, NetSample>;
}

export class RingBuffer<T> {
  private buf: (T | undefined)[];
  private start = 0;
  private len = 0;
  constructor(private capacity: number) {
    this.buf = new Array(capacity);
  }
  push(item: T) {
    const idx = (this.start + this.len) % this.capacity;
    this.buf[idx] = item;
    if (this.len < this.capacity) this.len++;
    else this.start = (this.start + 1) % this.capacity;
  }
  toArray(): T[] {
    const out: T[] = [];
    for (let i = 0; i < this.len; i++) out.push(this.buf[(this.start + i) % this.capacity] as T);
    return out;
  }
  last(): T | undefined {
    return this.len ? this.buf[(this.start + this.len - 1) % this.capacity] : undefined;
  }
}

export interface SiteState {
  site: string;
  data: SiteRawData | null;
  /** Client MAC → network ID mapping of the last poll */
  clientNet: Map<string, string>;
  lastPoll: number | null;
  lastAttempt: number | null;
  error: string | null;
  /** Errors of individual endpoints during an otherwise successful poll */
  partialError: string | null;
  history: RingBuffer<Sample>;
  networksFetchedAt: number;
  /** Last byte counters per network from the gateway's network_table (t = when they last changed) */
  gwCounters: Map<string, { rx: number; tx: number; t: number }>;
  /** Rates per network derived from those counters, [down, up] in bit/s (empty if the gateway has none) */
  gwRates: Record<string, [number, number]>;
}

const NETWORK_CACHE_MS = 60_000;

/** Rate of a client in bit/s from the client's perspective (down = towards the client). */
export function clientRates(c: RawClient): { down: number; up: number } {
  const tx = c.is_wired ? c['wired-tx_bytes-r'] ?? c['tx_bytes-r'] : c['tx_bytes-r'];
  const rx = c.is_wired ? c['wired-rx_bytes-r'] ?? c['rx_bytes-r'] : c['rx_bytes-r'];
  return { down: Math.max(0, (tx ?? 0) * 8), up: Math.max(0, (rx ?? 0) * 8) };
}

function ipToInt(ip: string): number | null {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function inSubnet(ip: string, cidr: string): boolean {
  const [base, bitsStr] = cidr.split('/');
  const bits = Number(bitsStr);
  const a = ipToInt(ip);
  const b = ipToInt(base);
  if (a === null || b === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (a & mask) === (b & mask);
}

/** Maps a client to a network: network_id → network name → subnet match. */
export function resolveClientNetwork(c: RawClient, networks: RawNetwork[]): string {
  if (c.network_id && networks.some((n) => n._id === c.network_id)) return c.network_id;
  if (c.network) {
    const byName = networks.find((n) => n.name === c.network);
    if (byName) return byName._id;
  }
  if (c.ip) {
    const bySubnet = networks.find((n) => n.ip_subnet && inSubnet(c.ip!, n.ip_subnet));
    if (bySubnet) return bySubnet._id;
  }
  return 'unassigned';
}

/** Counters that have not changed for this long count as idle (rate 0). */
const GW_COUNTER_STALE_MS = 90_000;

/**
 * Per-network rates from the byte counters of the gateway's network_table. The gateway refreshes
 * them less often than we poll, so a rate is computed only when a counter changes (over the time
 * since its last change) and is kept until the next change. tx = towards the network = download.
 */
export function gatewayNetRates(
  counters: Map<string, { rx: number; tx: number; t: number }>,
  prevRates: Record<string, [number, number]>,
  gw: RawDevice | undefined,
  networks: RawNetwork[],
  now: number,
): Record<string, [number, number]> {
  const rates: Record<string, [number, number]> = {};
  for (const e of gw?.network_table ?? []) {
    const id = (e._id && networks.some((n) => n._id === e._id) ? e._id : networks.find((n) => n.name === e.name)?._id) ?? null;
    if (!id || typeof e.rx_bytes !== 'number' || typeof e.tx_bytes !== 'number') continue;
    const prev = counters.get(id);
    if (!prev || e.rx_bytes < prev.rx || e.tx_bytes < prev.tx) {
      // First reading or counter reset (gateway restart): no rate yet
      counters.set(id, { rx: e.rx_bytes, tx: e.tx_bytes, t: now });
      rates[id] = [0, 0];
      continue;
    }
    if (e.rx_bytes === prev.rx && e.tx_bytes === prev.tx) {
      rates[id] = now - prev.t > GW_COUNTER_STALE_MS ? [0, 0] : (prevRates[id] ?? [0, 0]);
      continue;
    }
    const dt = (now - prev.t) / 1000;
    rates[id] = dt > 0 ? [((e.tx_bytes - prev.tx) * 8) / dt, ((e.rx_bytes - prev.rx) * 8) / dt] : (prevRates[id] ?? [0, 0]);
    counters.set(id, { rx: e.rx_bytes, tx: e.tx_bytes, t: now });
  }
  return rates;
}

class Poller {
  private client: UniFiClient | null = null;
  private states = new Map<string, SiteState>();
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private sitesCache: { at: number; sites: RawSite[] } | null = null;
  private cfg = getConfig();

  private api(): UniFiClient {
    if (!this.client) this.client = new UniFiClient(this.cfg.unifi);
    return this.client;
  }

  private capacity() {
    return Math.max(10, Math.ceil((this.cfg.historyMinutes * 60_000) / this.cfg.pollingIntervalMs));
  }

  async listSites(): Promise<RawSite[]> {
    if (this.cfg.unifi.mock) return MOCK_SITES;
    const configured = this.cfg.unifi.sites;
    if (this.sitesCache && Date.now() - this.sitesCache.at < 300_000) return this.sitesCache.sites;
    let all: RawSite[] = [];
    try {
      all = await this.api().sites();
    } catch (err) {
      console.warn('[unifi] Cannot fetch site list:', (err as Error).message);
    }
    let sites: RawSite[];
    if (configured.includes('*')) {
      sites = all.length ? all : [{ name: 'default', desc: 'Default' }];
    } else {
      sites = configured.map((name) => all.find((s) => s.name === name) ?? { name, desc: name });
    }
    this.sitesCache = { at: Date.now(), sites };
    return sites;
  }

  getState(site: string): SiteState {
    let st = this.states.get(site);
    if (!st) {
      st = {
        site,
        data: null,
        clientNet: new Map(),
        lastPoll: null,
        lastAttempt: null,
        error: null,
        partialError: null,
        history: new RingBuffer<Sample>(this.capacity()),
        networksFetchedAt: 0,
        gwCounters: new Map(),
        gwRates: {},
      };
      this.states.set(site, st);
    }
    return st;
  }

  private async fetchSite(st: SiteState): Promise<SiteRawData> {
    if (this.cfg.unifi.mock) return mockSiteData(st.site);
    const api = this.api();
    const needNetworks = !st.data || Date.now() - st.networksFetchedAt > NETWORK_CACHE_MS;
    const results = await Promise.allSettled([
      api.devices(st.site),
      api.clients(st.site),
      api.health(st.site),
      needNetworks ? api.networks(st.site) : Promise.resolve(st.data!.networks),
      needNetworks || !st.data?.speedtests ? api.speedtests(st.site) : Promise.resolve(st.data.speedtests),
    ]);
    // Don't let individual failing endpoints break the whole poll:
    // keep using the last known state, but report the error.
    const prev = st.data;
    const errors: string[] = [];
    const pick = <T>(r: PromiseSettledResult<T>, fallback: T | undefined): T => {
      if (r.status === 'fulfilled') return r.value;
      errors.push((r.reason as Error)?.message ?? String(r.reason));
      if (fallback === undefined) throw r.reason;
      return fallback;
    };
    const devices = pick(results[0], prev?.devices ?? []);
    const clients = pick(results[1], prev?.clients ?? []);
    const health = pick(results[2], prev?.health ?? []);
    const networks = pick(results[3], prev?.networks ?? []);
    const speedtests = results[4].status === 'fulfilled' ? results[4].value : (prev?.speedtests ?? []);
    if (results.slice(0, 4).every((r) => r.status === 'rejected')) throw new Error(errors[0]);
    if (needNetworks && results[3].status === 'fulfilled') st.networksFetchedAt = Date.now();
    st.partialError = errors.length ? errors.join(' · ') : null;
    return { devices, clients, health, networks, speedtests };
  }

  async pollSite(site: string) {
    const st = this.getState(site);
    st.lastAttempt = Date.now();
    try {
      const data = await this.fetchSite(st);
      const nets: Record<string, NetSample> = {};
      const clientNet = new Map<string, string>();
      for (const c of data.clients) {
        const id = resolveClientNetwork(c, data.networks);
        clientNet.set(c.mac, id);
        const r = clientRates(c);
        const s = (nets[id] ??= [0, 0, 0, 0]);
        s[0] += r.down;
        s[1] += r.up;
        s[2] += 1;
        if (c.is_wired) s[3] += 1;
      }
      const wan = data.health.find((h) => h.subsystem === 'wan');
      const gw = data.devices.find((d) => ['ugw', 'udm', 'uxg'].includes(d.type));
      const wans: Record<string, [number, number]> = {};
      ([1, 2, 3] as const).forEach((i) => {
        const port = gw?.[`wan${i}`];
        if (port && (port['rx_bytes-r'] !== undefined || port['tx_bytes-r'] !== undefined)) {
          wans[i === 1 ? 'WAN' : `WAN${i}`] = [(port['rx_bytes-r'] ?? 0) * 8, (port['tx_bytes-r'] ?? 0) * 8];
        }
      });
      const sample: Sample = {
        t: Date.now(),
        wanDown: (wan?.['rx_bytes-r'] ?? 0) * 8,
        wanUp: (wan?.['tx_bytes-r'] ?? 0) * 8,
        ...(Object.keys(wans).length ? { wans } : {}),
        nets,
      };
      st.gwRates = gatewayNetRates(st.gwCounters, st.gwRates, gw, data.networks, sample.t);
      st.history.push(sample);
      recordPoll(site, sample, data);
      if (getSettings().topServices !== 'off') {
        const mock = this.cfg.unifi.mock;
        maybeCollectDpi(
          site,
          clientNet,
          {
            traffic: (start, end) => (mock ? Promise.resolve(mockTraffic(site, data, start, end)) : this.api().traffic(site, start, end)),
            stadpi: () => (mock ? Promise.resolve(mockStationDpi(site, data)) : this.api().stationDpi(site)),
          },
          { mock, data },
        );
      }
      st.data = data;
      st.clientNet = clientNet;
      st.lastPoll = Date.now();
      st.error = null;
    } catch (err) {
      st.error = (err as Error).message || 'Unknown error';
      console.error(`[unifi] Poll for site "${site}" failed:`, st.error);
      return;
    }
    if (st.partialError) console.warn(`[unifi] Poll for site "${site}" partially failed:`, st.partialError);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const sites = await this.listSites();
      await Promise.all(sites.map((s) => this.pollSite(s.name)));
    } finally {
      this.running = false;
    }
  }

  /** Starts the poller (idempotent) and waits for the first poll. */
  async ensureStarted(): Promise<void> {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.cfg.pollingIntervalMs);
    this.timer.unref?.();
    await this.tick();
  }
}

const g = globalThis as unknown as { __udPoller?: Poller };

export function getPoller(): Poller {
  if (!g.__udPoller) g.__udPoller = new Poller();
  return g.__udPoller;
}
