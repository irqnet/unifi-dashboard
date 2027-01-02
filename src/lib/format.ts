/**
 * Throughput is always shown in Mbit/s, so that values can be compared at a glance.
 * Two decimals below 10, one below 100, none above; traffic too small for that reads "<0.01".
 */
export function formatMbitValue(bps: number): string {
  const v = Math.max(0, bps) / 1e6;
  if (v === 0) return '0';
  if (v < 0.005) return '<0.01';
  return v.toFixed(v >= 99.95 ? 0 : v >= 9.995 ? 1 : 2);
}

export function formatBps(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return '–';
  return `${formatMbitValue(bps)} Mbit/s`;
}

/** Plain Mbit/s number without needless decimals, for chart axes and scales (0.005, 2.5, 1150) */
export function formatBpsShort(bps: number): string {
  return String(+(bps / 1e6).toFixed(3));
}

/** Configured bandwidth without needless decimals: 5 Mbit/s, 1000 Mbit/s */
export function formatBandwidth(bps: number): string {
  return `${formatBpsShort(bps)} Mbit/s`;
}

export function formatMbps(mbps: number | null | undefined): string {
  if (mbps === null || mbps === undefined) return '–';
  return formatBps(mbps * 1e6);
}

export function formatUptime(seconds: number | null | undefined): string {
  if (!seconds || seconds < 0) return '–';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/** `tag` is a BCP 47 locale tag (see LOCALE_TAGS); en-GB keeps the 24-hour clock. */
export function formatTime(ts: number | null | undefined, tag: string): string {
  if (!ts) return '–';
  return new Date(ts).toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** Port link speed; 0 = no link (shown as "Offline" in both languages). */
export function formatSpeed(mbit: number): string {
  if (!mbit) return 'Offline';
  if (mbit >= 1000) return `${mbit % 1000 === 0 ? mbit / 1000 : (mbit / 1000).toFixed(1)}G`;
  return `${mbit}M`;
}

/** Data volume in bytes (decimal units, like UniFi). */
export function formatBytes(bytes: number, tag: string): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = Math.max(0, bytes);
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v.toLocaleString(tag, { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 })} ${units[i]}`;
}
