import { cacheBusterQuery } from './utils.ts';

export interface StatsHistoryPoint {
  date: string;
  count: number;
  institutions?: number;
  countries?: number;
  portraits?: number;
  honors?: number;
  codeLines?: number;
}

export async function loadStatsHistory(): Promise<StatsHistoryPoint[]> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}stats-history.json${cacheBusterQuery()}`);
    if (!res.ok) return [];
    const data: unknown = await res.json();
    return Array.isArray(data) ? (data as StatsHistoryPoint[]) : [];
  } catch {
    return [];
  }
}
