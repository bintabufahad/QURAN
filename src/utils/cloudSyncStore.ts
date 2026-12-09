import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CustomRecitationConfig,
  CustomVoiceMapping,
  DividedAyahPreset,
} from '../types/quran';
import {
  deleteCustomAudioBlob,
  getCustomAudioBlob,
  saveCustomAudioBlob,
} from './customAudioStore';
import {
  loadDividedAyahPresets,
  loadVoiceMappings,
} from './audioDivisionStore';

const REVISION_STORAGE_KEY = 'bayan_hizb_revision_v1';
const LOCAL_PLAYLISTS_KEY = 'bayan_local_playlists_v1';
const VOICE_MAPPINGS_KEY = 'bayan_voice_mappings_v1';
const DIVISION_PRESETS_KEY = 'bayan_divided_ayah_presets_v1';

export type QuarterMaskMap = Record<number, string>; // key: 1..240, value: 50-char '0'|'1' string

export function loadLocalRevisionMasks(): QuarterMaskMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(REVISION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveLocalRevisionMasks(map: QuarterMaskMap): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(REVISION_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalPlaylists(): CustomRecitationConfig[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_PLAYLISTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalPlaylists(playlists: CustomRecitationConfig[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_PLAYLISTS_KEY, JSON.stringify(playlists));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeMasksUnion(localMask: string | undefined, cloudMask: string | undefined): string {
  const a = localMask && /^[01]{50}$/.test(localMask) ? localMask : '0'.repeat(50);
  const b = cloudMask && /^[01]{50}$/.test(cloudMask) ? cloudMask : '0'.repeat(50);
  let out = '';
  for (let i = 0; i < 50; i++) {
    out += a[i] === '1' || b[i] === '1' ? '1' : '0';
  }
  return out;
}

export function countOnesInMask(mask: string | undefined): number {
  if (!mask) return 0;
  let c = 0;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === '1') c++;
  }
  return c;
}

function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `item_${Date.now()}`;
}

export async function ensureUserProfileDoc(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: user.uid,
        email: user.email || 'user@example.com',
        displayName: user.displayName || user.email?.split('@')[0] || 'Hifz Student',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: user.displayName || snap.data()?.displayName || 'Hifz Student',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncRevisionQuarterToCloud(
  user: User,
  quarterNumber: number,
  mask: string
): Promise<void> {
  const docId = `q_${quarterNumber}`;
  const path = `users/${user.uid}/revisionQuarters/${docId}`;
  const ref = doc(db, 'users', user.uid, 'revisionQuarters', docId);
  const validMask = /^[01]{50}$/.test(mask) ? mask : '0'.repeat(50);
  const totalDone = countOnesInMask(validMask);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        completedMask: validMask,
        totalDone,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: user.uid,
        quarterNumber,
        completedMask: validMask,
        totalDone,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadAllRevisionQuartersFromCloud(user: User): Promise<QuarterMaskMap> {
  const colPath = `users/${user.uid}/revisionQuarters`;
  try {
    const q = query(
      collection(db, colPath),
      where('ownerId', '==', user.uid),
      limit(250)
    );
    const snap = await getDocs(q);
    const merged: QuarterMaskMap = { ...loadLocalRevisionMasks() };
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const qNum = Number(data.quarterNumber);
      if (qNum >= 1 && qNum <= 240 && typeof data.completedMask === 'string') {
        merged[qNum] = mergeMasksUnion(merged[qNum], data.completedMask);
      }
    });
    saveLocalRevisionMasks(merged);
    return merged;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

function blobToPureBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binStr = atob(base64);
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'audio/webm' });
}

export async function syncVoiceRecordingToCloud(
  user: User,
  mapping: CustomVoiceMapping,
  blob: Blob
): Promise<{ synced: boolean; reason?: string }> {
  // Firestore single-doc limit is 1 MiB (~700KB base64 budget keeps document strictly safe)
  const b64 = await blobToPureBase64(blob);
  if (b64.length > 690000) {
    return {
      synced: false,
      reason: 'Clip exceeds 500 KB cloud doc limit — kept safely in persistent IndexedDB & downloadable Backup.',
    };
  }

  const docId = sanitizeDocId(mapping.id);
  const path = `users/${user.uid}/voiceRecordings/${docId}`;
  const ref = doc(db, 'users', user.uid, 'voiceRecordings', docId);
  try {
    await setDoc(ref, {
      ownerId: user.uid,
      label: mapping.label.slice(0, 180),
      surah: mapping.surah,
      ayah: mapping.ayah,
      wordStart: mapping.wordStart ?? -1,
      wordEnd: mapping.wordEnd ?? -1,
      arabicSnippet: (mapping.arabicSnippet || '').slice(0, 1500),
      mimeType: blob.type || 'audio/webm',
      durationSec: Math.max(0, Math.round(mapping.durationSec || 0)),
      audioBase64: b64,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { synced: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteVoiceRecordingFromCloud(user: User, voiceId: string): Promise<void> {
  const docId = sanitizeDocId(voiceId);
  const path = `users/${user.uid}/voiceRecordings/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'voiceRecordings', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function syncVoiceRecordingsFromCloud(user: User): Promise<CustomVoiceMapping[]> {
  const colPath = `users/${user.uid}/voiceRecordings`;
  try {
    const q = query(collection(db, colPath), where('ownerId', '==', user.uid), limit(100));
    const snap = await getDocs(q);
    const local = loadVoiceMappings();
    const byId = new Map<string, CustomVoiceMapping>(local.map((v) => [v.id, v]));

    for (const d of snap.docs) {
      const data = d.data();
      const id = d.id;
      const existingEntry = byId.get(id);
      const blobId = existingEntry?.audioBlobId || `voice-blob-${id}`;
      const existingLocal = await getCustomAudioBlob(blobId).catch(() => null);
      if (!existingLocal && typeof data.audioBase64 === 'string') {
        const restoredBlob = base64ToBlob(data.audioBase64, data.mimeType || 'audio/webm');
        await saveCustomAudioBlob(blobId, restoredBlob);
      }
      if (!existingEntry) {
        byId.set(id, {
          id,
          label: String(data.label || 'Cloud Voice Clip'),
          surah: Number(data.surah || 1),
          ayah: Number(data.ayah || 1),
          wordStart: Number(data.wordStart) > 0 ? Number(data.wordStart) : null,
          wordEnd: Number(data.wordEnd) > 0 ? Number(data.wordEnd) : null,
          arabicSnippet: String(data.arabicSnippet || ''),
          audioBlobId: blobId,
          durationSec: Number(data.durationSec || 0),
          createdAt: new Date().toISOString(),
        });
      }
    }

    const merged = Array.from(byId.values());
    localStorage.setItem(VOICE_MAPPINGS_KEY, JSON.stringify(merged));
    return merged;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function syncDivisionPresetToCloud(
  user: User,
  preset: DividedAyahPreset
): Promise<void> {
  const docId = sanitizeDocId(preset.id);
  const path = `users/${user.uid}/divisionPresets/${docId}`;
  const ref = doc(db, 'users', user.uid, 'divisionPresets', docId);
  try {
    await setDoc(ref, {
      ownerId: user.uid,
      name: preset.name.slice(0, 180),
      surah: preset.surah,
      ayah: preset.ayah,
      reciterId: preset.reciterId.slice(0, 100),
      orderMode: preset.orderMode,
      loopCount: String(preset.loopCount),
      parts: preset.parts.slice(0, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncPlaylistToCloud(
  user: User,
  config: CustomRecitationConfig
): Promise<void> {
  const docId = sanitizeDocId(config.id);
  const path = `users/${user.uid}/playlists/${docId}`;
  const ref = doc(db, 'users', user.uid, 'playlists', docId);
  try {
    await setDoc(ref, {
      ownerId: user.uid,
      name: (config.name || 'Custom Playlist').slice(0, 180),
      description: (config.description || '').slice(0, 300),
      surah: Number(config.surah || 1),
      autoFallback: Boolean(config.autoFallback ?? true),
      defaultFallbackReciterId: String(config.defaultFallbackReciterId || 'mp3q-123').slice(0, 100),
      segments: (config.segments || []).slice(0, 100),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deletePlaylistFromCloud(user: User, id: string): Promise<void> {
  const docId = sanitizeDocId(id);
  const path = `users/${user.uid}/playlists/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'playlists', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function loadPlaylistsFromCloud(user: User): Promise<CustomRecitationConfig[]> {
  const colPath = `users/${user.uid}/playlists`;
  try {
    const q = query(collection(db, colPath), where('ownerId', '==', user.uid), limit(50));
    const snap = await getDocs(q);
    const local = loadLocalPlaylists();
    const byId = new Map<string, CustomRecitationConfig>(local.map((p) => [p.id, p]));
    snap.forEach((d) => {
      const data = d.data();
      byId.set(d.id, {
        id: d.id,
        name: String(data.name || 'Playlist'),
        description: data.description ? String(data.description) : undefined,
        surah: Number(data.surah || 1),
        autoFallback: Boolean(data.autoFallback ?? true),
        defaultFallbackReciterId: String(data.defaultFallbackReciterId || 'mp3q-123'),
        segments: Array.isArray(data.segments) ? data.segments : [],
        updatedAt: new Date().toISOString(),
      });
    });
    const merged = Array.from(byId.values());
    saveLocalPlaylists(merged);
    return merged;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export async function requestBrowserPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
  try {
    const already = await navigator.storage.persisted();
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getStorageQuotaSummary(): Promise<{
  usedMb: number;
  quotaMb: number;
  persisted: boolean;
}> {
  let usedMb = 0;
  let quotaMb = 0;
  let persisted = false;
  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (navigator.storage.persisted) persisted = await navigator.storage.persisted();
      if (navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        usedMb = Number(((est.usage || 0) / (1024 * 1024)).toFixed(2));
        quotaMb = Number(((est.quota || 0) / (1024 * 1024)).toFixed(0));
      }
    } catch {
      // ignore
    }
  }
  return { usedMb, quotaMb, persisted };
}

export interface FullWorkspaceBackupPayload {
  version: 1;
  exportedAt: string;
  revisionMasks: QuarterMaskMap;
  dividedPresets: DividedAyahPreset[];
  playlists: CustomRecitationConfig[];
  voiceMappings: CustomVoiceMapping[];
  voiceBlobsBase64: Record<string, { mimeType: string; dataBase64: string }>;
  preferences: {
    quranFontSize?: string | null;
    englishFontSize?: string | null;
    tarteelEmbedUrl?: string | null;
  };
}

export async function exportFullWorkspaceBackup(): Promise<string> {
  const voiceMappings = loadVoiceMappings();
  const voiceBlobsBase64: Record<string, { mimeType: string; dataBase64: string }> = {};
  for (const vm of voiceMappings) {
    try {
      const blob = await getCustomAudioBlob(vm.audioBlobId);
      if (blob) {
        voiceBlobsBase64[vm.audioBlobId] = {
          mimeType: blob.type || 'audio/webm',
          dataBase64: await blobToPureBase64(blob),
        };
      }
    } catch {
      // skip missing blob
    }
  }

  const payload: FullWorkspaceBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    revisionMasks: loadLocalRevisionMasks(),
    dividedPresets: loadDividedAyahPresets(),
    playlists: loadLocalPlaylists(),
    voiceMappings,
    voiceBlobsBase64,
    preferences: {
      quranFontSize: localStorage.getItem('bayan_quran_font_size_v1'),
      englishFontSize: localStorage.getItem('bayan_english_font_size_v1'),
      tarteelEmbedUrl: localStorage.getItem('bayan_tarteel_embed_url_v1'),
    },
  };
  return JSON.stringify(payload, null, 2);
}

export async function importFullWorkspaceBackup(
  jsonText: string
): Promise<{ importedVoices: number; importedQuarters: number; importedPresets: number }> {
  const parsed = JSON.parse(jsonText) as Partial<FullWorkspaceBackupPayload>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup file format.');
  }

  let importedQuarters = 0;
  if (parsed.revisionMasks && typeof parsed.revisionMasks === 'object') {
    const existing = loadLocalRevisionMasks();
    const merged: QuarterMaskMap = { ...existing };
    for (const [k, v] of Object.entries(parsed.revisionMasks)) {
      const qNum = Number(k);
      if (qNum >= 1 && qNum <= 240 && typeof v === 'string') {
        merged[qNum] = mergeMasksUnion(merged[qNum], v);
        importedQuarters++;
      }
    }
    saveLocalRevisionMasks(merged);
  }

  let importedPresets = 0;
  if (Array.isArray(parsed.dividedPresets)) {
    const existing = loadDividedAyahPresets();
    const map = new Map(existing.map((p) => [p.id, p]));
    for (const p of parsed.dividedPresets) {
      if (p?.id) {
        map.set(p.id, p);
        importedPresets++;
      }
    }
    localStorage.setItem(DIVISION_PRESETS_KEY, JSON.stringify(Array.from(map.values())));
  }

  if (Array.isArray(parsed.playlists)) {
    const existing = loadLocalPlaylists();
    const map = new Map(existing.map((p) => [p.id, p]));
    for (const p of parsed.playlists) {
      if (p?.id) map.set(p.id, p);
    }
    saveLocalPlaylists(Array.from(map.values()));
  }

  let importedVoices = 0;
  if (Array.isArray(parsed.voiceMappings)) {
    const existing = loadVoiceMappings();
    const map = new Map(existing.map((v) => [v.id, v]));
    for (const vm of parsed.voiceMappings) {
      if (!vm?.id) continue;
      const entry = parsed.voiceBlobsBase64?.[vm.audioBlobId];
      if (entry?.dataBase64) {
        await saveCustomAudioBlob(vm.audioBlobId, base64ToBlob(entry.dataBase64, entry.mimeType));
      }
      map.set(vm.id, vm);
      importedVoices++;
    }
    localStorage.setItem(VOICE_MAPPINGS_KEY, JSON.stringify(Array.from(map.values())));
  }

  if (parsed.preferences) {
    if (parsed.preferences.quranFontSize) {
      localStorage.setItem('bayan_quran_font_size_v1', parsed.preferences.quranFontSize);
    }
    if (parsed.preferences.englishFontSize) {
      localStorage.setItem('bayan_english_font_size_v1', parsed.preferences.englishFontSize);
    }
    if (parsed.preferences.tarteelEmbedUrl) {
      localStorage.setItem('bayan_tarteel_embed_url_v1', parsed.preferences.tarteelEmbedUrl);
    }
  }

  return { importedVoices, importedQuarters, importedPresets };
}

export async function clearAllCloudVoiceFallback(voiceId: string): Promise<void> {
  await deleteCustomAudioBlob(`voice-${voiceId}`).catch(() => {});
}
