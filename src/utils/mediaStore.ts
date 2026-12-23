const DB_NAME = 'ai-infinite-canvas-media-v1';
const DB_VERSION = 1;
const STORE_NAME = 'assets';

interface MediaRecord {
  id: string;
  blob: Blob;
  name: string;
  type: string;
  createdAt: number;
}

const liveUrlCache = new Map<string, string>();
let dbPromise: Promise<IDBDatabase | null> | null = null;

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export async function saveMediaBlob(
  blob: Blob,
  name = ''
): Promise<{ assetId: string; objectUrl: string }> {
  const assetId = `media-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const objectUrl = URL.createObjectURL(blob);
  liveUrlCache.set(assetId, objectUrl);

  const db = await openMediaDb();
  if (!db) {
    return { assetId, objectUrl };
  }

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record: MediaRecord = {
        id: assetId,
        blob,
        name,
        type: blob.type || '',
        createdAt: Date.now(),
      };
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });

  return { assetId, objectUrl };
}

export async function loadMediaObjectUrl(assetId: string): Promise<string | null> {
  const cached = liveUrlCache.get(assetId);
  if (cached) return cached;

  const db = await openMediaDb();
  if (!db) return null;

  const record = await new Promise<MediaRecord | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(assetId);
      req.onsuccess = () => resolve((req.result as MediaRecord | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  if (!record?.blob) return null;
  const objectUrl = URL.createObjectURL(record.blob);
  liveUrlCache.set(assetId, objectUrl);
  return objectUrl;
}

export async function pruneUnusedMediaAssets(activeAssetIds: Set<string>): Promise<void> {
  const db = await openMediaDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const keys = req.result;
        for (const key of keys) {
          if (typeof key === 'string' && !activeAssetIds.has(key)) {
            store.delete(key);
          }
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
