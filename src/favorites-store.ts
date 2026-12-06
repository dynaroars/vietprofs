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

const idListCache = new Map<string, { raw: string | null; ids: string[] }>();

function readIdList(key: string, limit?: number): string[] {
  const local = storage();
  if (!local) return [];
  const raw = local.getItem(key);
  const cached = idListCache.get(key);
  let ids: string[];
  if (cached && cached.raw === raw) {
    ids = cached.ids;
  } else {
    ids = [];
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          ids = [...new Set(parsed.filter((id) => typeof id === 'string' && PROFILE_ID.test(id)))];
        }
      } catch {
        ids = [];
      }
    }
    idListCache.set(key, { raw, ids });
  }
  return limit === undefined ? ids.slice() : ids.slice(0, limit);
}

export function loadFavorites(): string[] {
  return readIdList(STORAGE_KEY);
}

export function saveFavorites(ids: string[]): string[] {
  const unique = [...new Set(ids.filter((id) => typeof id === 'string' && PROFILE_ID.test(id)))];
  const local = storage();
  if (!local) throw new Error('Browser storage is unavailable');
  const serialized = JSON.stringify(unique);
  local.setItem(STORAGE_KEY, serialized);
  idListCache.set(STORAGE_KEY, { raw: serialized, ids: unique });
  return unique.slice();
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
    const serialized = JSON.stringify(next);
    storage()?.setItem(RECENT_STORAGE_KEY, serialized);
    idListCache.set(RECENT_STORAGE_KEY, { raw: serialized, ids: next });
  } catch {
    return loadRecentProfiles();
  }
  return next;
}

export function clearRecentProfiles(): void {
  try {
    storage()?.removeItem(RECENT_STORAGE_KEY);
    idListCache.delete(RECENT_STORAGE_KEY);
  } catch {
    // Ignore storage errors when clearing recent history.
  }
}
