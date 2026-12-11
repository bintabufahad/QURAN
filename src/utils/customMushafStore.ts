export interface CustomMushafMeta {
  id: string;
  name: string;
  type: 'pdf' | 'images';
  totalPages: number;
  pageOffset: number; // storedFilePage = madaniPage + pageOffset
  /** Optional explicit mapping: Madani Quran page (stringified number "1".."604") -> stored file page (1..totalPages) */
  pageMap?: Record<string, number>;
  syncWithMadaniPage: boolean;
  updatedAt: string;
}

const DB_NAME = 'bayan_custom_mushaf_db';
const DB_VERSION = 1;
const PDF_STORE = 'pdf_files';
const IMAGE_STORE = 'page_images';
const META_KEY = 'bayan_custom_mushaf_meta_v1';

function openMushafDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PDF_STORE)) {
        db.createObjectStore(PDF_STORE);
      }
      if (!db.objectStoreNames.contains(IMAGE_STORE)) {
        db.createObjectStore(IMAGE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function loadCustomMushafMeta(): CustomMushafMeta | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CustomMushafMeta;
    return parsed && parsed.id ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCustomMushafMeta(meta: CustomMushafMeta | null): void {
  if (!meta) {
    localStorage.removeItem(META_KEY);
  } else {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  }
}

export function resolveCustomTargetPage(
  meta: CustomMushafMeta | null,
  madaniPage: number,
  standalonePage: number
): number {
  if (!meta) return 1;
  if (!meta.syncWithMadaniPage) {
    return Math.max(1, Math.min(meta.totalPages, standalonePage));
  }
  const mapped = meta.pageMap?.[String(madaniPage)];
  if (typeof mapped === 'number' && Number.isFinite(mapped)) {
    return Math.max(1, Math.min(meta.totalPages, mapped));
  }
  const raw = madaniPage + (meta.pageOffset || 0);
  return Math.max(1, Math.min(meta.totalPages, raw));
}

export async function saveCustomMushafPdf(
  file: File,
  totalPages: number,
  pageOffset = 0
): Promise<CustomMushafMeta> {
  const db = await openMushafDb();
  const id = `mushaf-pdf-${Date.now()}`;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([PDF_STORE, IMAGE_STORE], 'readwrite');
    tx.objectStore(PDF_STORE).clear();
    tx.objectStore(IMAGE_STORE).clear();
    tx.objectStore(PDF_STORE).put(file, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  const meta: CustomMushafMeta = {
    id,
    name: file.name,
    type: 'pdf',
    totalPages: Math.max(1, totalPages),
    pageOffset,
    syncWithMadaniPage: true,
    updatedAt: new Date().toISOString(),
  };
  saveCustomMushafMeta(meta);
  return meta;
}

export async function getCustomMushafPdfBlob(id: string): Promise<Blob | null> {
  const db = await openMushafDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PDF_STORE, 'readonly');
    const req = tx.objectStore(PDF_STORE).get(id);
    req.onsuccess = () => resolve((req.result as Blob) || null);
    req.onerror = () => reject(req.error);
  });
}

function extractNaturalSortNumber(filename: string): number {
  const m = filename.match(/(\d+)/g);
  if (!m || m.length === 0) return 0;
  return Number(m[m.length - 1]) || 0;
}

export function sortImageFilesNaturally(files: FileList | File[]): File[] {
  return Array.from(files).sort((a, b) => {
    const na = extractNaturalSortNumber(a.name);
    const nb = extractNaturalSortNumber(b.name);
    if (na !== nb) return na - nb;
    return a.name.localeCompare(b.name);
  });
}

export async function saveCustomMushafImages(
  orderedFiles: File[],
  name = 'My Mushaf Pages',
  pageOffset = 0,
  pageMap?: Record<string, number>
): Promise<CustomMushafMeta> {
  const db = await openMushafDb();
  const id = `mushaf-imgs-${Date.now()}`;

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([PDF_STORE, IMAGE_STORE], 'readwrite');
    tx.objectStore(PDF_STORE).clear();
    tx.objectStore(IMAGE_STORE).clear();
    const imgStore = tx.objectStore(IMAGE_STORE);
    orderedFiles.forEach((file, idx) => {
      imgStore.put(file, `${id}:page:${idx + 1}`);
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  const meta: CustomMushafMeta = {
    id,
    name,
    type: 'images',
    totalPages: orderedFiles.length,
    pageOffset,
    pageMap,
    syncWithMadaniPage: true,
    updatedAt: new Date().toISOString(),
  };
  saveCustomMushafMeta(meta);
  return meta;
}

export async function getCustomMushafPageImageUrl(
  mushafId: string,
  pageNumber: number
): Promise<string | null> {
  const db = await openMushafDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IMAGE_STORE, 'readonly');
    const req = tx.objectStore(IMAGE_STORE).get(`${mushafId}:page:${pageNumber}`);
    req.onsuccess = () => {
      const blob = req.result as Blob | undefined;
      resolve(blob ? URL.createObjectURL(blob) : null);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function clearCustomMushaf(): Promise<void> {
  const db = await openMushafDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([PDF_STORE, IMAGE_STORE], 'readwrite');
    tx.objectStore(PDF_STORE).clear();
    tx.objectStore(IMAGE_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  saveCustomMushafMeta(null);
}
