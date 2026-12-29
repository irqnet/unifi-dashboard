import { OTHER_COLOR, OTHER_ID } from './wanTotals';

/** Point of /api/unifi/history: [down, up] in bit/s */
export interface HistoryPoint {
  t: number;
  wan: [number, number];
  groups: Record<string, [number, number]>;
}

export interface Series {
  id: string;
  name: string;
  color: string;
}

/** Rows for a stacked chart: group values scaled to the WAN total, the remainder as "other". */
export function historySeries(points: HistoryPoint[], groups: Series[], dir: 'down' | 'up', otherName: string) {
  const k = dir === 'down' ? 0 : 1;
  let anyOther = false;
  const rows = points.map((p) => {
    const vals = groups.map((g) => p.groups[g.id]?.[k] ?? 0);
    const sum = vals.reduce((s, v) => s + v, 0);
    const wan = p.wan[k];
    const f = wan > 0 && sum > wan ? wan / sum : 1;
    const row: Record<string, number> = { t: p.t };
    groups.forEach((g, i) => (row[g.id] = vals[i] * f));
    const other = wan > 0 ? Math.max(0, wan - sum * f) : 0;
    row[OTHER_ID] = other;
    if (other > 0) anyOther = true;
    return row;
  });
  const series: Series[] = groups.map(({ id, name, color }) => ({ id, name, color }));
  if (anyOther) series.push({ id: OTHER_ID, name: otherName, color: OTHER_COLOR });
  return { rows, series };
}
