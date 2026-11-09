type CacheEntry<T> = {
  timestamp: number;
  data: T;
};

const STORAGE_PREFIX = "wynnventory:cache:v1:";
const inFlight = new Map<string, Promise<unknown>>();

function getStorageKey(key: string) {
  return `${STORAGE_PREFIX}${key}`;
}

export function readCachedJson<T>(key: string, maxAgeMs: number): T | null {
  if (typeof window === "undefined") return null;
  if (maxAgeMs <= 0) return null;

  const storageKey = getStorageKey(key);
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry<T>;
    if (!entry?.timestamp) return null;
    if (Date.now() - entry.timestamp > maxAgeMs) return null;
    return entry.data;
  } catch {
    return null;
  }
}

export function writeCachedJson<T>(key: string, data: T) {
  if (typeof window === "undefined") return;

  const storageKey = getStorageKey(key);
  const entry: CacheEntry<T> = {
    timestamp: Date.now(),
    data,
  };

  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify(entry));
  } catch {
    // Ignore storage failures (quota, privacy mode, etc.)
  }
}

export interface FetchJsonOptions extends RequestInit {
  cacheKey?: string;
  maxAgeMs?: number;
  forceRefresh?: boolean;
}

export async function fetchJsonWithCache<T>(
  url: string,
  options: FetchJsonOptions = {}
): Promise<T> {
  const { cacheKey = url, maxAgeMs = 0, forceRefresh, ...fetchOptions } = options;

  if (!forceRefresh) {
    const cached = readCachedJson<T>(cacheKey, maxAgeMs);
    if (cached !== null) {
      return cached;
    }
  }

  if (inFlight.has(cacheKey)) {
    return inFlight.get(cacheKey) as Promise<T>;
  }

  const request = fetch(url, fetchOptions).then(async (res) => {
    if (!res.ok) {
      throw new Error(`Request failed: ${res.status}`);
    }
    const data = (await res.json()) as T;
    if (maxAgeMs > 0) {
      writeCachedJson(cacheKey, data);
    }
    return data;
  });

  inFlight.set(cacheKey, request);
  try {
    return await request;
  } finally {
    inFlight.delete(cacheKey);
  }
}

export function prefetchJson<T>(url: string, options: FetchJsonOptions = {}) {
  void fetchJsonWithCache<T>(url, options).catch(() => undefined);
}
