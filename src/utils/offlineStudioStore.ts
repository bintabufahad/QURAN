const DB_NAME = 'bayan_offline_studio_db';
const DB_VERSION = 1;
const AUDIO_STORE = 'offline_audio_files';
const JSON_STORE = 'offline_quran_json';
const MAX_OFFLINE_AUDIO_BYTES = 60 * 1024 * 1024;

export interface OfflineAudioRecord {
  key: string;
  url: string;
  blob: Blob;
  contentType: string;
  sizeBytes: number;
  cachedAt: string;
}

interface OfflineJsonRecord {
  key: string;
  data: unknown;
  cachedAt: string;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openOfflineDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(AUDIO_STORE)) {
          db.createObjectStore(AUDIO_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(JSON_STORE)) {
          db.createObjectStore(JSON_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
    });
  }
  return dbPromise;
}

export async function saveOfflineAudioBlob(
  key: string,
  url: string,
  blob: Blob
): Promise<void> {
  if (!key || !blob || blob.size === 0 || blob.size > MAX_OFFLINE_AUDIO_BYTES) return;
  const db = await openOfflineDb();
  const record: OfflineAudioRecord = {
    key,
    url,
    blob,
    contentType: blob.type || 'audio/mpeg',
    sizeBytes: blob.size,
    cachedAt: new Date().toISOString(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(AUDIO_STORE, 'readwrite');
    tx.objectStore(AUDIO_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getOfflineAudioRecord(
  ...keys: Array<string | undefined | null>
): Promise<OfflineAudioRecord | null> {
  const uniqueKeys = Array.from(
    new Set(keys.map((k) => (typeof k === 'string' ? k.trim() : '')).filter(Boolean))
  );
  if (uniqueKeys.length === 0) return null;

  try {
    const db = await openOfflineDb();
    for (const k of uniqueKeys) {
      const found = await new Promise<OfflineAudioRecord | null>((resolve) => {
        const tx = db.transaction(AUDIO_STORE, 'readonly');
        const req = tx.objectStore(AUDIO_STORE).get(k);
        req.onsuccess = () => resolve((req.result as OfflineAudioRecord) || null);
        req.onerror = () => resolve(null);
      });
      if (found?.blob && found.blob.size > 0) {
        return found;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export async function getOfflineAudioBlob(
  ...keys: Array<string | undefined | null>
): Promise<Blob | null> {
  const rec = await getOfflineAudioRecord(...keys);
  return rec?.blob || null;
}

export async function getOfflineAudioBlobUrl(
  ...keys: Array<string | undefined | null>
): Promise<string | null> {
  const blob = await getOfflineAudioBlob(...keys);
  if (!blob) return null;
  return URL.createObjectURL(blob);
}

export async function hasOfflineAudio(
  ...keys: Array<string | undefined | null>
): Promise<boolean> {
  const rec = await getOfflineAudioRecord(...keys);
  return Boolean(rec);
}

export async function fetchAndCacheAudioForOffline(
  url: string,
  cacheKeyOverride?: string
): Promise<{ sizeBytes: number; cached: boolean }> {
  if (!url) return { sizeBytes: 0, cached: false };
  const primaryKey = cacheKeyOverride || url;

  const existing = await getOfflineAudioRecord(primaryKey, url);
  if (existing) {
    return { sizeBytes: existing.sizeBytes, cached: true };
  }

  if (url.startsWith('blob:')) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    await saveOfflineAudioBlob(primaryKey, url, blob);
    return { sizeBytes: blob.size, cached: true };
  }

  let res: Response | null = null;
  const isLocalOrRelative = url.startsWith('data:') || url.startsWith('/');
  if (isLocalOrRelative) {
    res = await fetch(url);
  } else {
    try {
      res = await fetch(url, { mode: 'cors' });
    } catch {
      res = null;
    }
    if (!res || !res.ok) {
      res = await fetch(`/api/audio-proxy?url=${encodeURIComponent(url)}`);
    }
  }

  if (!res || !res.ok) {
    throw new Error('Could not download audio for offline storage');
  }

  const blob = await res.blob();
  if (!blob || blob.size === 0) {
    throw new Error('Downloaded audio file was empty');
  }
  if (blob.size > MAX_OFFLINE_AUDIO_BYTES) {
    throw new Error('Audio track exceeds 60 MB offline browser limit');
  }

  await saveOfflineAudioBlob(primaryKey, url, blob);
  if (cacheKeyOverride && cacheKeyOverride !== url) {
    await saveOfflineAudioBlob(url, url, blob).catch(() => {});
  }
  return { sizeBytes: blob.size, cached: true };
}

export async function saveOfflineJson(key: string, data: unknown): Promise<void> {
  if (!key) return;
  try {
    const db = await openOfflineDb();
    const record: OfflineJsonRecord = {
      key,
      data,
      cachedAt: new Date().toISOString(),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(JSON_STORE, 'readwrite');
      tx.objectStore(JSON_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage quota errors
  }
}

export async function getOfflineJson<T>(key: string): Promise<T | null> {
  if (!key) return null;
  try {
    const db = await openOfflineDb();
    const rec = await new Promise<OfflineJsonRecord | null>((resolve) => {
      const tx = db.transaction(JSON_STORE, 'readonly');
      const req = tx.objectStore(JSON_STORE).get(key);
      req.onsuccess = () => resolve((req.result as OfflineJsonRecord) || null);
      req.onerror = () => resolve(null);
    });
    return rec ? (rec.data as T) : null;
  } catch {
    return null;
  }
}

export async function fetchJsonWithOfflineCache<T>(
  url: string,
  cacheKey: string
): Promise<T | null> {
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isOffline) {
    const cached = await getOfflineJson<T>(cacheKey);
    if (cached !== null) return cached;
  }

  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as T;
    void saveOfflineJson(cacheKey, data);
    return data;
  } catch {
    return getOfflineJson<T>(cacheKey);
  }
}

export async function listOfflineAudioStats(): Promise<{ count: number; totalBytes: number }> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(AUDIO_STORE, 'readonly');
      const req = tx.objectStore(AUDIO_STORE).getAll();
      req.onsuccess = () => {
        const rows = (req.result as OfflineAudioRecord[]) || [];
        const uniqueUrls = new Map<string, number>();
        for (const r of rows) {
          uniqueUrls.set(r.url || r.key, r.sizeBytes || r.blob?.size || 0);
        }
        let totalBytes = 0;
        uniqueUrls.forEach((b) => {
          totalBytes += b;
        });
        resolve({ count: uniqueUrls.size, totalBytes });
      };
      req.onerror = () => resolve({ count: 0, totalBytes: 0 });
    });
  } catch {
    return { count: 0, totalBytes: 0 };
  }
}
