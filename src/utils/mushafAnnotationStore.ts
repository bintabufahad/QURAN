export interface PageCanvasSnapshot {
  highlight?: string;
  ink?: string;
}

const DB_NAME = 'bayan_mushaf_annotations_db';
const STORE_NAME = 'page_annotations';

function openAnnotationsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function isCanvasCompletelyBlank(canvas: HTMLCanvasElement | null): boolean {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return true;
  const ctx = canvas.getContext('2d');
  if (!ctx) return true;
  try {
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] !== 0) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function savePageAnnotation(
  pageNumber: number,
  snapshot: PageCanvasSnapshot
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const page = Math.max(1, Math.min(604, Math.trunc(pageNumber)));
  if (!snapshot.highlight && !snapshot.ink) {
    return deletePageAnnotation(page);
  }
  const db = await openAnnotationsDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(
      {
        highlight: snapshot.highlight || undefined,
        ink: snapshot.ink || undefined,
        updatedAt: Date.now(),
      },
      page
    );
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getPageAnnotation(
  pageNumber: number
): Promise<PageCanvasSnapshot | null> {
  if (typeof indexedDB === 'undefined') return null;
  const page = Math.max(1, Math.min(604, Math.trunc(pageNumber)));
  try {
    const db = await openAnnotationsDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(page);
      req.onsuccess = () => {
        const val = req.result as PageCanvasSnapshot | undefined;
        if (!val || (!val.highlight && !val.ink)) {
          resolve(null);
        } else {
          resolve({
            highlight: val.highlight,
            ink: val.ink,
          });
        }
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function deletePageAnnotation(pageNumber: number): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const page = Math.max(1, Math.min(604, Math.trunc(pageNumber)));
  try {
    const db = await openAnnotationsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(page);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore IDB cleanup failures
  }
}
