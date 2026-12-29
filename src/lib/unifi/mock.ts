/**
 * Demo data for UNIFI_MOCK=true – enables development and presentations
 * without a reachable controller. Values fluctuate realistically per poll.
 */
import type { RawClient, RawDevice, RawHealth, RawNetwork, RawPort, RawSite, RawStaDpi, RawTrafficResponse, SiteRawData } from './types';

export const MOCK_SITES: RawSite[] = [
  { name: 'default', desc: 'Main site' },
  { name: 'branch', desc: 'Branch North' },
];

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const NETS: Omit<RawNetwork, '_id'>[] = [
  { name: 'LAN', purpose: 'corporate', vlan: undefined, ip_subnet: '192.168.1.1/24' },
  { name: 'Server', purpose: 'corporate', vlan: 30, vlan_enabled: true, ip_subnet: '10.0.30.1/24' },
  { name: 'Smart Home', purpose: 'corporate', vlan: 20, vlan_enabled: true, ip_subnet: '10.0.20.1/24' },
  { name: 'Cameras', purpose: 'corporate', vlan: 40, vlan_enabled: true, ip_subnet: '10.0.40.1/24' },
  { name: 'Guests', purpose: 'guest', vlan: 10, vlan_enabled: true, ip_subnet: '10.0.10.1/24' },
  { name: 'Neighbours', purpose: 'guest', vlan: 11, vlan_enabled: true, ip_subnet: '10.0.11.1/24' },
  { name: 'Management', purpose: 'corporate', vlan: 99, vlan_enabled: true, ip_subnet: '10.0.99.1/24' },
];

const HOSTS = [
  'macbook-pro', 'iphone-anna', 'pixel-8', 'nas-01', 'proxmox-1', 'proxmox-2', 'hue-bridge', 'shelly-plug-1',
  'shelly-plug-2', 'sonos-kitchen', 'tv-living-room', 'cam-driveway', 'cam-garden', 'cam-front-door', 'ipad',
  'thinkpad', 'printer', 'homeassistant', 'pihole', 'guest-phone-1', 'guest-laptop', 'neighbor-tv', 'switch-console',
  'esp32-sensor', 'tado-bridge', 'kindle', 'galaxy-tab', 'nuc-media', 'backup-srv', 'mqtt-broker',
];

/** Accumulated byte counters per site and network for the gateway's network_table */
const mockCounters = new Map<string, { t: number; bytes: Map<string, [number, number]> }>();

const net = (i: number, site: string) => `${site}-net-${i}`;

function port(idx: number, rnd: () => number, opts: Partial<RawPort> = {}): RawPort {
  const up = rnd() > 0.25;
  const speeds = [100, 1000, 1000, 1000, 2500];
  const speed = up ? speeds[Math.floor(rnd() * speeds.length)] : 0;
  const poe = rnd() > 0.5;
  return {
    port_idx: idx,
    name: `Port ${idx}`,
    up,
    enable: true,
    speed,
    full_duplex: true,
    port_poe: true,
    poe_enable: poe && up,
    poe_mode: poe ? 'auto' : 'off',
    poe_power: poe && up ? (2 + rnd() * 10).toFixed(2) : '0.00',
    ...opts,
  };
}

export function mockSiteData(site: string, now = Date.now()): SiteRawData {
  const base = site === 'default' ? 1 : 7;
  const stable = seeded(base * 9973);
  const live = seeded(Math.floor(now / 1000) + base);
  const wave = (phase: number) => 0.6 + 0.4 * Math.sin(now / 45_000 + phase);

  const netList: RawNetwork[] = (site === 'default' ? NETS : NETS.slice(0, 4)).map((n, i) => ({ ...n, _id: net(i, site), enabled: true }));
  netList.push(
    {
      _id: `${site}-wan1`,
      name: 'Internet 1',
      purpose: 'wan',
      wan_networkgroup: 'WAN',
      enabled: true,
      wan_load_balance_type: 'weighted',
      wan_load_balance_weight: 80,
      wan_provider_capabilities: { download_kilobits_per_second: 1_000_000, upload_kilobits_per_second: 500_000 },
    },
    {
      _id: `${site}-wan2`,
      name: 'LTE Backup',
      purpose: 'wan',
      wan_networkgroup: 'WAN2',
      enabled: true,
      wan_load_balance_type: 'weighted',
      wan_load_balance_weight: 20,
      wan_provider_capabilities: { download_kilobits_per_second: 150_000, upload_kilobits_per_second: 50_000 },
    },
  );

  const devices: RawDevice[] = [];
  const gwMac = `aa:00:00:${base}0:00:01`;
  devices.push({
    _id: `${site}-gw`,
    mac: gwMac,
    name: site === 'default' ? 'Dream Machine Pro' : 'Cloud Gateway',
    model: 'UDMPRO',
    type: 'udm',
    ip: '192.168.1.1',
    version: '4.1.13',
    uptime: 1_234_567 + Math.floor(now / 1000) % 100000,
    state: 1,
    'system-stats': { cpu: (12 + live() * 20).toFixed(1), mem: (48 + live() * 8).toFixed(1) },
    uplink: { name: 'eth8', comment: 'WAN' },
    wan1: { ip: site === 'default' ? '203.0.113.42' : '198.51.100.7', up: true },
    wan2: { ip: '100.64.12.9', up: true },
    geo_info: { WAN: { isp_name: 'Fibre ISP' } },
  });

  const switches = site === 'default' ? 2 : 1;
  for (let s = 0; s < switches; s++) {
    const nPorts = s === 0 ? 24 : 8;
    const ports: RawPort[] = [];
    for (let p = 1; p <= nPorts; p++) ports.push(port(p, stable));
    if (s === 0) {
      ports.push({ port_idx: 25, name: 'SFP+ 1', up: true, enable: true, speed: 10000, media: 'SFP+', is_uplink: true, sfp_found: true });
      ports.push({ port_idx: 26, name: 'SFP+ 2', up: false, enable: true, speed: 0, media: 'SFP+' });
      ports[0].is_uplink = false;
    } else {
      ports[nPorts - 1].is_uplink = true;
      ports[nPorts - 1].speed = 1000;
      ports[nPorts - 1].up = true;
    }
    for (const p of ports) {
      if (p.up) {
        p['rx_bytes-r'] = Math.floor(live() * 4_000_000);
        p['tx_bytes-r'] = Math.floor(live() * 8_000_000);
      }
    }
    devices.push({
      _id: `${site}-sw-${s}`,
      mac: `aa:00:00:${base}1:00:0${s}`,
      name: s === 0 ? 'Core Switch' : 'Office Switch',
      model: s === 0 ? 'USW-Pro-24-PoE' : 'USW-Lite-8-PoE',
      type: 'usw',
      ip: `192.168.1.${2 + s}`,
      version: '7.1.26',
      uptime: 864_000 + s * 3600,
      state: s === 1 && site === 'branch' ? 0 : 1,
      general_temperature: 38 + live() * 12,
      has_temperature: true,
      total_max_power: s === 0 ? 400 : 52,
      port_table: ports,
    });
  }

  const aps = site === 'default' ? ['AP Ground floor', 'AP Upstairs', 'AP Garden'] : ['AP Branch'];
  aps.forEach((name, a) => {
    const radios = [
      { name: 'wifi0', radio: 'ng', channel: [1, 6, 11][a % 3], cu_total: Math.floor(20 + live() * 50), num_sta: Math.floor(live() * 8) },
      { name: 'wifi1', radio: 'na', channel: [36, 52, 100][a % 3], cu_total: Math.floor(5 + live() * 40), num_sta: Math.floor(live() * 14) },
    ];
    if (a === 0) radios.push({ name: 'wifi2', radio: '6e', channel: 37, cu_total: Math.floor(live() * 15), num_sta: Math.floor(live() * 3) });
    devices.push({
      _id: `${site}-ap-${a}`,
      mac: `aa:00:00:${base}2:00:0${a}`,
      name,
      model: a === 0 ? 'U7-Pro' : 'U6-LR',
      type: 'uap',
      ip: `192.168.1.${10 + a}`,
      version: '6.6.77',
      uptime: 500_000 + a * 7200,
      state: 1,
      radio_table_stats: radios,
      num_sta: radios.reduce((s, r) => s + r.num_sta, 0),
      'tx_bytes-r': Math.floor(wave(a) * live() * 6_000_000),
      'rx_bytes-r': Math.floor(wave(a) * live() * 1_500_000),
    });
  });

  const clients: RawClient[] = [];
  const nClients = site === 'default' ? 30 : 9;
  for (let i = 0; i < nClients; i++) {
    const n = Math.floor(stable() * netList.length);
    const nw = netList[n];
    const wired = stable() > 0.55;
    const subnet = (nw.ip_subnet ?? '').split('.').slice(0, 3).join('.');
    const heavy = stable() > 0.8 ? 20 : 1;
    const down = Math.floor(wave(i) * live() * 400_000 * heavy);
    const up = Math.floor(wave(i + 1) * live() * 80_000 * heavy);
    const ap = devices.filter((d) => d.type === 'uap')[i % aps.length];
    const sw = devices.find((d) => d.type === 'usw');
    clients.push({
      mac: `de:ad:be:ef:${base.toString(16).padStart(2, '0')}:${i.toString(16).padStart(2, '0')}`,
      // Some devices without a host name (shown by IP)
      hostname: i % 7 === 3 ? undefined : HOSTS[i % HOSTS.length],
      ip: `${subnet}.${20 + i}`,
      is_wired: wired,
      is_guest: nw.purpose === 'guest',
      network_id: nw._id,
      network: nw.name,
      ap_mac: wired ? undefined : ap?.mac,
      sw_mac: wired ? sw?.mac : undefined,
      uptime: 3600 * (1 + i),
      ...(wired
        ? { 'wired-rx_bytes-r': up, 'wired-tx_bytes-r': down }
        : { 'rx_bytes-r': up, 'tx_bytes-r': down }),
    });
  }

  // Gateway's own traffic (updates, DNS, cloud) that no client accounts for
  const gwOwnDown = Math.floor(wave(7) * live() * 600_000);
  const gwOwnUp = Math.floor(wave(8) * live() * 60_000);
  const totalDown = clients.reduce((s, c) => s + (c['tx_bytes-r'] ?? c['wired-tx_bytes-r'] ?? 0), 0) + gwOwnDown;
  const totalUp = clients.reduce((s, c) => s + (c['rx_bytes-r'] ?? c['wired-rx_bytes-r'] ?? 0), 0) + gwOwnUp;

  // Byte counters per network on the gateway (tx = towards the network), accumulated between polls
  const acc = mockCounters.get(site) ?? { t: now, bytes: new Map<string, [number, number]>() };
  const dt = Math.max(0, (now - acc.t) / 1000);
  for (const nw of netList.filter((n) => n.purpose !== 'wan')) {
    const cs = clients.filter((c) => c.network_id === nw._id);
    const down = cs.reduce((s, c) => s + (c['tx_bytes-r'] ?? c['wired-tx_bytes-r'] ?? 0), 0);
    const up = cs.reduce((s, c) => s + (c['rx_bytes-r'] ?? c['wired-rx_bytes-r'] ?? 0), 0);
    const [tx, rx] = acc.bytes.get(nw._id) ?? [1e9, 2e8];
    acc.bytes.set(nw._id, [tx + down * dt, rx + up * dt]);
  }
  acc.t = now;
  mockCounters.set(site, acc);
  devices[0].network_table = netList
    .filter((n) => n.purpose !== 'wan')
    .map((n) => {
      const [tx, rx] = acc.bytes.get(n._id)!;
      return { _id: n._id, name: n.name, purpose: n.purpose, tx_bytes: Math.floor(tx), rx_bytes: Math.floor(rx) };
    });
  // Throughput per WAN connection (load balancing: most of it via WAN1)
  const gwWan = devices[0];
  if (gwWan.wan1) Object.assign(gwWan.wan1, { 'rx_bytes-r': totalDown * 0.85, 'tx_bytes-r': totalUp * 0.85 });
  if (gwWan.wan2) Object.assign(gwWan.wan2, { 'rx_bytes-r': totalDown * 0.15, 'tx_bytes-r': totalUp * 0.15 });
  const health: RawHealth[] = [
    {
      subsystem: 'wan',
      status: 'ok',
      wan_ip: site === 'default' ? '203.0.113.42' : '198.51.100.7',
      isp_name: 'Fibre ISP',
      gw_mac: gwMac,
      'gw_system-stats': devices[0]['system-stats'],
      'rx_bytes-r': totalDown,
      'tx_bytes-r': totalUp,
    },
    {
      subsystem: 'www',
      status: 'ok',
      latency: Math.floor(8 + live() * 10),
      xput_down: 942.3,
      xput_up: 487.1,
      speedtest_ping: 9,
    },
    { subsystem: 'lan', status: 'ok', num_user: clients.filter((c) => c.is_wired).length },
    { subsystem: 'wlan', status: 'ok', num_user: clients.filter((c) => !c.is_wired).length },
  ];
  if (site === 'branch') health[2].status = 'warning';

  return { devices, clients, networks: netList, health };
}

// --- DPI demo data ---------------------------------------------------------------
/** [cat, app, share of the client's traffic, upload share] */
type DpiProfile = [number, number, number, number][];
const DPI_PROFILES: DpiProfile[] = [
  // streaming household
  [[4, 132, 0.34, 0.03], [4, 112, 0.22, 0.04], [8, 111, 0.16, 0.03], [4, 273, 0.1, 0.03], [3, 150, 0.06, 0.5], [4, 130, 0.03, 0.05], [0, 41, 0.02, 0.4], [13, 15, 0.07, 0.15], [255, 65535, 0.14, 0.12]],
  // social & gaming
  [[4, 112, 0.3, 0.04], [4, 248, 0.2, 0.08], [24, 158, 0.14, 0.12], [8, 142, 0.12, 0.05], [4, 130, 0.05, 0.05], [0, 41, 0.03, 0.4], [13, 15, 0.16, 0.15], [255, 65535, 0.3, 0.2]],
  // home office
  [[6, 37, 0.24, 0.42], [14, 9, 0.18, 0.02], [17, 62, 0.12, 0.45], [4, 112, 0.12, 0.04], [3, 84, 0.08, 0.6], [5, 95, 0.04, 0.3], [13, 15, 0.22, 0.15]],
  // TV evening
  [[4, 193, 0.28, 0.03], [4, 112, 0.24, 0.04], [4, 19, 0.14, 0.03], [24, 3, 0.08, 0.1], [0, 41, 0.03, 0.4], [14, 9, 0.05, 0.02], [13, 15, 0.18, 0.15]],
];

const mockDpi = new Map<string, { t: number; bytes: Map<string, [number, number]> }>();

function dpiProfileFor(networkIdx: number): DpiProfile {
  return DPI_PROFILES[networkIdx % DPI_PROFILES.length];
}

/** Cumulative DPI counters per client (stat/stadpi by_app), growing with the demo client rates. */
export function mockStationDpi(site: string, data: SiteRawData, now = Date.now()): RawStaDpi[] {
  const acc = mockDpi.get(site) ?? { t: now - 600_000, bytes: new Map<string, [number, number]>() };
  const dt = Math.max(0, (now - acc.t) / 1000);
  const netIdx = new Map(data.networks.map((n, i) => [n._id, i]));
  const out: RawStaDpi[] = [];
  for (const c of data.clients) {
    const idx = netIdx.get(c.network_id ?? '') ?? 0;
    // Average volume per client: about 10–40 GB a day spread over the profile
    const perSec = (120_000 + (idx * 53_000) % 350_000) * (1 + (parseInt(c.mac.slice(-2), 16) % 5) / 4);
    const by_app = dpiProfileFor(idx).map(([cat, app, share, upShare]) => {
      const a = app;
      const key = `${c.mac}|${cat}|${a}`;
      const [rx, tx] = acc.bytes.get(key) ?? [0, 0];
      const vol = perSec * share * dt;
      const next: [number, number] = [rx + vol * (1 - upShare), tx + vol * upShare];
      acc.bytes.set(key, next);
      return { cat, app: a, rx_bytes: Math.floor(next[0]), tx_bytes: Math.floor(next[1]) };
    });
    out.push({ mac: c.mac, by_app });
  }
  acc.t = now;
  mockDpi.set(site, acc);
  return out;
}

/** Hourly demo history for the last `days` days: [hour, networkId, cat, app, rx, tx]. */
export function mockDpiBackfill(site: string, data: SiteRawData, days: number, now = Date.now()): [number, string, number, number, number, number][] {
  const rows: [number, string, number, number, number, number][] = [];
  const HOUR = 3_600_000;
  const end = Math.floor(now / HOUR) * HOUR;
  const rnd = seeded(site.length * 7919);
  data.networks.forEach((n, idx) => {
    if (n.purpose === 'wan' || n.purpose === 'vpn-client') return;
    const clients = data.clients.filter((c) => c.network_id === n._id).length;
    if (!clients) return;
    for (let t = end - days * 24 * HOUR; t < end; t += HOUR) {
      const h = new Date(t).getHours();
      const daily = h < 6 ? 0.15 : h < 17 ? 0.6 : h < 23 ? 1.6 : 0.6;
      const perHour = clients * 150_000_000 * daily * (0.6 + rnd() * 0.8);
      for (const [cat, app, share, upShare] of dpiProfileFor(idx)) {
        const vol = perHour * share * (0.7 + rnd() * 0.6);
        rows.push([t, n._id, cat, app, vol * (1 - upShare), vol * upShare]);
      }
    }
  });
  return rows;
}

/** Demo answer of the v2 traffic API: volume per client and application in the window. */
export function mockTraffic(site: string, data: SiteRawData, start: number, end: number): RawTrafficResponse {
  const secs = Math.max(0, (end - start) / 1000);
  const netIdx = new Map(data.networks.map((n, i) => [n._id, i]));
  const rnd = seeded(site.length * 104729 + Math.floor(secs / 3600));
  return {
    client_usage_by_app: data.clients.map((c) => {
      const idx = netIdx.get(c.network_id ?? '') ?? 0;
      const perSec = (120_000 + (idx * 53_000) % 350_000) * (1 + (parseInt(c.mac.slice(-2), 16) % 5) / 4);
      return {
        client: { mac: c.mac },
        usage_by_app: dpiProfileFor(idx).map(([cat, app, share, upShare]) => {
          const vol = perSec * secs * share * 0.12 * (0.8 + rnd() * 0.4);
          return { application: app, category: cat, bytes_received: Math.floor(vol * (1 - upShare)), bytes_transmitted: Math.floor(vol * upShare), total_bytes: Math.floor(vol) };
        }),
      };
    }),
  };
}
