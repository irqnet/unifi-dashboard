/** Normalised data types delivered to the frontend (client & server). */

export type SystemStatus = 'online' | 'degraded' | 'offline' | 'unknown';

export interface TrafficPoint {
  t: number;
  down: number; // bit/s
  up: number; // bit/s
  clients: number;
}

export interface ClientCounts {
  total: number;
  wired: number;
  wireless: number;
}

export interface ClientRow {
  key: string;
  /** Host name; without one the IP, then the MAC */
  name: string;
  /** true if UniFi knows a name (alias or host name) for the device */
  named: boolean;
  ip: string | null;
  mac: string | null;
  wired: boolean;
  down: number;
  up: number;
  via: string | null;
  networkId: string;
}

export interface NetworkView {
  id: string;
  name: string;
  vlan: number | null;
  subnet: string | null;
  purpose: string;
  anonymized: boolean;
  clients: ClientCounts;
  down: number;
  up: number;
  history: TrafficPoint[];
  topClients: ClientRow[];
}

export interface GroupView {
  id: string;
  name: string;
  description: string;
  color: string;
  displayMode: 'consolidated' | 'expanded';
  anonymized: boolean;
  networkIds: string[];
  clients: ClientCounts;
  down: number;
  up: number;
  history: TrafficPoint[];
  topClients: ClientRow[];
}

export interface PortView {
  idx: number;
  name: string;
  up: boolean;
  enabled: boolean;
  speed: number; // Mbit/s
  media: string | null;
  uplink: boolean;
  poe: boolean;
  poeCapable: boolean;
  poePower: number; // W
  down: number;
  up_: number;
}

export interface SwitchView {
  id: string;
  mac: string;
  name: string;
  model: string;
  ip: string | null;
  version: string | null;
  uptime: number | null;
  online: boolean;
  temperature: number | null;
  overheating: boolean;
  poeUsed: number | null;
  poeBudget: number | null;
  clients: number;
  ports: PortView[];
}

export interface RadioView {
  band: '2.4' | '5' | '6' | '?';
  channel: number | null;
  utilization: number | null;
  clients: number;
}

export interface ApView {
  id: string;
  mac: string;
  name: string;
  model: string;
  ip: string | null;
  version: string | null;
  uptime: number | null;
  online: boolean;
  clients: number;
  radios: RadioView[];
  down: number;
  up: number;
}

export interface WanView {
  status: SystemStatus;
  ip: string | null;
  isp: string | null;
  latency: number | null;
  xputDown: number | null; // Mbit/s (Speedtest)
  xputUp: number | null;
  down: number; // current throughput bit/s
  up: number;
  history: TrafficPoint[];
  /** Capacity for the utilisation display in bit/s and its source */
  capacityDown: number | null;
  capacityUp: number | null;
  capacitySource: 'isp' | 'config' | 'speedtest' | 'peak' | null;
  /** Active WAN connection (name from UniFi, e.g. "Internet 1") */
  activeWan: string | null;
  /** Expected ISP speeds of the active WAN in bit/s */
  expectedDown: number | null;
  expectedUp: number | null;
}

/** A single WAN connection (with multi-WAN one tile per provider) */
export interface WanLinkView extends WanView {
  /** WAN group from UniFi: WAN, WAN2 … */
  key: string;
  /** Network name from UniFi, e.g. "Internet 1" */
  name: string;
  /** Currently carries the traffic (leading WAN according to the gateway) */
  isActive: boolean;
  /** Multi-WAN mode from the UniFi configuration, null if unknown */
  mode: 'failover' | 'loadbalance' | null;
  /** Display state: active, standby (failover reserve) or offline */
  role: 'active' | 'standby' | 'offline';
  /** Load-balancing share in percent */
  weight: number | null;
}

export interface GatewayView {
  name: string | null;
  model: string | null;
  cpu: number | null;
  mem: number | null;
  uptime: number | null;
}

export interface SiteInfo {
  name: string;
  desc: string;
}

export interface DashboardPayload {
  site: string;
  sites: SiteInfo[];
  generatedAt: number;
  lastPoll: number | null;
  error: string | null;
  pollingIntervalMs: number;
  isAdmin: boolean;
  status: SystemStatus;
  wan: WanView;
  /** WAN connections individually (one entry with a single provider) */
  wans: WanLinkView[];
  gateway: GatewayView;
  totals: ClientCounts & { down: number; up: number };
  groups: GroupView[];
  networks: Record<string, NetworkView>;
  /** Network IDs without a group (only if enabled in the admin area) */
  ungrouped: string[];
  switches: SwitchView[];
  aps: ApView[];
  /** Device groups in admin order (hidden groups are not included) */
  deviceGroups: DeviceGroupView[];
  /** IDs of ungrouped switches/APs (empty if hidden in the admin area) */
  ungroupedSwitches: string[];
  ungroupedAps: string[];
  /** Data for the "WAN usage by network" tile */
  wanSplit?: WanSplitView;
  /** Set when the response is restricted to a status page */
  statusPage?: StatusPageInfo;
  /** "Top services per household" (DPI); missing when switched off for this view */
  topServices?: TopServicesView;
}

export type ServiceRange = '24' | '168' | '720';
export type ServiceDir = 'sum' | 'down' | 'up';

export interface ServiceItem {
  /** a:<cat>:<app> for an application, c:<cat> for a category */
  id: string;
  kind: 'app' | 'cat';
  /** Application or category name as UniFi knows it (English) */
  name: string;
  cat: number;
  /** Bytes in the time range */
  down: number;
  up: number;
}

export interface UnknownDevice {
  /** Device name; null for anonymised networks or devices without a name */
  name: string | null;
  /** Last known IP and MAC (null for anonymised networks; MAC masked for visitors if configured) */
  ip: string | null;
  mac: string | null;
  down: number;
  up: number;
}

export interface GroupServices {
  /** All traffic of the group: [down, up] bytes (incl. traffic UniFi did not recognise) */
  total: [number, number];
  /** Top 5 recognised services by total, download and upload */
  top: Record<ServiceDir, ServiceItem[]>;
  /** Traffic UniFi could not assign to a service: [down, up] bytes */
  unknown: [number, number];
  /** Devices behind the unrecognised traffic (largest first, max. 8; empty with the stat/stadpi source) */
  unknownDevices: UnknownDevice[];
}

export interface TopServicesView {
  /** Per time range (hours) and group id; groups without data are missing */
  ranges: Record<ServiceRange, Record<string, GroupServices>>;
  /** Time of the last DPI reading */
  lastAt: number | null;
  /** Groups that only show categories */
  categoriesOnly: string[];
}

/**
 * Where WAN traffic outside the shown groups comes from. ungrouped = networks without a group,
 * hidden = hidden networks/groups, outside = networks not on this status page,
 * unassigned = clients without a known network, vpn = VPN networks.
 */
export type WanOtherKind = 'ungrouped' | 'hidden' | 'outside' | 'unassigned' | 'vpn';

export interface WanOtherBucket {
  kind: WanOtherKind;
  down: number;
  up: number;
  /** Network names with traffic, busiest first (admins only) */
  names: string[];
}

export interface WanSplitView {
  /** gateway = byte counters per network on the gateway, clients = sum of the client rates */
  source: 'gateway' | 'clients';
  /** [down, up] per group ID from that source */
  groups: Record<string, [number, number]>;
  buckets: WanOtherBucket[];
  /** Show the "Other / gateway" row (admin setting) */
  showOther: boolean;
}

export interface StatusPageInfo {
  slug: string;
  title: string;
  description: string;
  showWan: boolean;
  isPublic: boolean;
  /** Viewer is signed in (otherwise public view without login) */
  loggedIn: boolean;
  /** All status pages the viewer may see (navigation) */
  pages: { slug: string; title: string }[];
}

export interface DeviceGroupView {
  id: string;
  name: string;
  description: string;
  color: string;
  switchIds: string[];
  apIds: string[];
}

export interface AdminDevice {
  mac: string;
  name: string;
  model: string;
  type: 'switch' | 'ap';
  ip: string | null;
  online: boolean;
  groupId: number | null;
}

/** WAN connection in the admin area with the detected and the manually set provider. */
export interface AdminWan {
  key: string;
  name: string;
  detectedProvider: string | null;
  provider: string | null;
  /** Monthly data allowance in GB, null = no limit */
  quotaGb: number | null;
  /** Day of the month on which the allowance resets (1–28) */
  cycleDay: number;
}

/** Admin diagnosis: where WAN traffic outside the groups comes from (live, latest poll). */
export interface AdminWanDiagnosis {
  /** The gateway delivers byte counters per network */
  gatewayCounters: boolean;
  /** Source currently used for the tile */
  source: 'gateway' | 'clients';
  wan: { down: number; up: number };
  /** WAN traffic that the shown groups account for (same source as the tile) */
  groups: { down: number; up: number };
  networks: {
    id: string;
    name: string;
    vlan: number | null;
    /** group = in a group shown on the dashboard */
    kind: 'group' | 'ungrouped' | 'hidden' | 'vpn';
    group: string | null;
    clientDown: number;
    clientUp: number;
    clients: number;
    gatewayDown: number | null;
    gatewayUp: number | null;
  }[];
  unassigned: { down: number; up: number; clients: number };
  /** Busiest clients outside the shown groups */
  clients: { name: string; ip: string | null; mac: string; network: string | null; wired: boolean; down: number; up: number }[];
}

export interface AdminNetwork {
  id: string;
  name: string;
  vlan: number | null;
  subnet: string | null;
  purpose: string;
  enabled: boolean;
  hidden: boolean;
  anonymizeClients: boolean;
  groupId: number | null;
}

/**
 * Masked error code for status pages (the real controller error stays on the server);
 * the UI shows a translated message for it.
 */
export const CONTROLLER_ERROR = 'controller_unreachable';
