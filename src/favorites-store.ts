const STORAGE_KEY = 'vietprofs:favorites';
const RECENT_STORAGE_KEY = 'vietprofs:recent-profiles';
const PROFILE_ID = /^vp-\d{4,}$/;
const MAX_SAVED_ITEMS = 8;

function storage() {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function readIdList(key: string, limit?: number): string[] {
  const local = storage();
  if (!local) return [];
  try {
    const raw = local.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const ids = [...new Set(parsed.filter((id) => typeof id === 'string' && PROFILE_ID.test(id)))];
    return limit === undefined ? ids : ids.slice(0, limit);
  } catch {
    return [];
  }
}

export function loadFavorites(): string[] {
  return readIdList(STORAGE_KEY);
}

export function saveFavorites(ids: string[]): string[] {
  const unique = [...new Set(ids.filter((id) => typeof id === 'string' && PROFILE_ID.test(id)))];
  const local = storage();
  if (!local) throw new Error('Browser storage is unavailable');
  local.setItem(STORAGE_KEY, JSON.stringify(unique));
  return unique;
}

export function isFavorite(id: string): boolean {
  return loadFavorites().includes(id);
}

export function toggleFavorite(id: string): boolean {
  const current = loadFavorites();
  const next = current.includes(id) ? current.filter((value) => value !== id) : [...current, id];
  const saved = saveFavorites(next);
  return saved.includes(id);
}

export function loadRecentProfiles(): string[] {
  return readIdList(RECENT_STORAGE_KEY, MAX_SAVED_ITEMS);
}

export function recordRecentProfile(id: string): string[] {
  if (!PROFILE_ID.test(id)) return loadRecentProfiles();
  const next = [id, ...loadRecentProfiles().filter((value) => value !== id)].slice(
    0,
    MAX_SAVED_ITEMS,
  );
  try {
    storage()?.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    return loadRecentProfiles();
  }
  return next;
}

export function clearRecentProfiles(): void {
  storage()?.removeItem(RECENT_STORAGE_KEY);
}
