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
  SavedLearningWord,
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
export const TARTEEL_EMBED_STORAGE_KEY = 'bayan_tarteel_embed_url_v1';
const MUSHAF_POS_STORAGE_KEY = 'bayan_mushaf_position_v1';
const MUSHAF_AUDIO_PREFS_STORAGE_KEY = 'bayan_mushaf_audio_prefs_v1';
const LEARNING_WORDS_STORAGE_KEY = 'bayan_learning_words_v1';

export function buildLearningWordId(surah: number, ayah: number, wordIndex: number): string {
  return `w_${surah}_${ayah}_${wordIndex}`;
}

export function loadLocalLearningWords(): SavedLearningWord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LEARNING_WORDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalLearningWords(words: SavedLearningWord[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LEARNING_WORDS_STORAGE_KEY, JSON.stringify(words));
  } catch {
    // ignore storage quota errors
  }
}

export type PersistedMushafMode = 'mushaf' | 'nas' | 'custom' | 'tarteel';

export interface PersistedMushafPosition {
  page: number;
  ayahKey: string;
  mushafMode: PersistedMushafMode;
  wbwSurahId: number;
}

export function loadLocalTarteelEmbedUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem(TARTEEL_EMBED_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveLocalTarteelEmbedUrl(url: string): void {
  if (typeof window === 'undefined') return;
  try {
    const trimmed = url.trim();
    if (trimmed) {
      localStorage.setItem(TARTEEL_EMBED_STORAGE_KEY, trimmed);
    } else {
      localStorage.removeItem(TARTEEL_EMBED_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function loadLocalMushafPosition(): PersistedMushafPosition {
  const fallback: PersistedMushafPosition = {
    page: 1,
    ayahKey: '1:1',
    mushafMode: 'mushaf',
    wbwSurahId: 1,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(MUSHAF_POS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedMushafPosition>;
    const pg = Number(parsed.page);
    const wbwS = Number(parsed.wbwSurahId);
    const mode = parsed.mushafMode;
    return {
      page: Number.isInteger(pg) && pg >= 1 && pg <= 604 ? pg : 1,
      ayahKey: typeof parsed.ayahKey === 'string' && /^\d+:\d+$/.test(parsed.ayahKey) ? parsed.ayahKey : '1:1',
      mushafMode:
        mode === 'mushaf' || mode === 'nas' || mode === 'custom' || mode === 'tarteel'
          ? mode
          : 'mushaf',
      wbwSurahId: Number.isInteger(wbwS) && wbwS >= 1 && wbwS <= 114 ? wbwS : 1,
    };
  } catch {
    return fallback;
  }
}

export function saveLocalMushafPosition(pos: PersistedMushafPosition): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(MUSHAF_POS_STORAGE_KEY, JSON.stringify(pos));
  } catch {
    // ignore storage quota errors
  }
}

export interface PersistedMushafAudioPrefs {
  selectedReciterId: string;
  customRangeActive: boolean;
  rangeFrom: { surah: number; ayah: number };
  rangeTo: { surah: number; ayah: number };
  ayahRepeat: number | 'inf';
  rangeRepeat: number | 'inf';
}

export function loadLocalMushafAudioPrefs(): PersistedMushafAudioPrefs {
  const fallback: PersistedMushafAudioPrefs = {
    selectedReciterId: 'mp3q-123',
    customRangeActive: false,
    rangeFrom: { surah: 1, ayah: 1 },
    rangeTo: { surah: 1, ayah: 1 },
    ayahRepeat: 1,
    rangeRepeat: 1,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(MUSHAF_AUDIO_PREFS_STORAGE_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw) as Partial<PersistedMushafAudioPrefs>;
    const reciterId =
      typeof p.selectedReciterId === 'string' && p.selectedReciterId.trim()
        ? p.selectedReciterId
        : 'mp3q-123';
    const normRep = (v: unknown): number | 'inf' =>
      v === 'inf' ? 'inf' : Math.max(1, Math.min(999, Math.trunc(Number(v) || 1)));
    const normCoord = (c: unknown): { surah: number; ayah: number } => {
      const obj = (c && typeof c === 'object' ? c : {}) as { surah?: unknown; ayah?: unknown };
      return {
        surah: Math.max(1, Math.min(114, Math.trunc(Number(obj.surah) || 1))),
        ayah: Math.max(1, Math.min(286, Math.trunc(Number(obj.ayah) || 1))),
      };
    };
    return {
      selectedReciterId: reciterId,
      customRangeActive: Boolean(p.customRangeActive),
      rangeFrom: normCoord(p.rangeFrom),
      rangeTo: normCoord(p.rangeTo),
      ayahRepeat: normRep(p.ayahRepeat),
      rangeRepeat: normRep(p.rangeRepeat),
    };
  } catch {
    return fallback;
  }
}

export function saveLocalMushafAudioPrefs(prefs: PersistedMushafAudioPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(MUSHAF_AUDIO_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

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
        tarteelEmbedUrl: loadLocalTarteelEmbedUrl().slice(0, 500),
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

export async function loadTarteelEmbedUrlFromCloud(user: User): Promise<string> {
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    const remote = snap.exists() ? String(snap.data()?.tarteelEmbedUrl || '').trim() : '';
    const local = loadLocalTarteelEmbedUrl();
    if (remote && !local) {
      saveLocalTarteelEmbedUrl(remote);
      return remote;
    }
    return local || remote;
  } catch {
    return loadLocalTarteelEmbedUrl();
  }
}

export async function syncTarteelEmbedUrlToCloud(user: User, url: string): Promise<void> {
  saveLocalTarteelEmbedUrl(url);
  try {
    const ref = doc(db, 'users', user.uid);
    await updateDoc(ref, {
      tarteelEmbedUrl: url.trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Local persistence still guaranteed even if offline or unverified email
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

export async function syncLearningWordToCloud(
  user: User,
  word: SavedLearningWord
): Promise<void> {
  const docId = sanitizeDocId(word.id || buildLearningWordId(word.surah, word.ayah, word.wordIndex));
  const path = `users/${user.uid}/learningWords/${docId}`;
  const ref = doc(db, 'users', user.uid, 'learningWords', docId);
  try {
    const existingSnap = await getDoc(ref);
    const optionalPayload: Record<string, unknown> = {
      surahNameAr: (word.surahNameAr || '').slice(0, 80),
      surahNameEn: (word.surahNameEn || '').slice(0, 80),
      transliteration: (word.transliteration || '').slice(0, 160),
      rootArabic: (word.rootArabic || '').slice(0, 40),
      lemmaArabic: (word.lemmaArabic || '').slice(0, 80),
      posLabel: (word.posLabel || '').slice(0, 80),
      posArabic: (word.posArabic || '').slice(0, 80),
      verbForm: (word.verbForm || '').slice(0, 40),
      grammarSummaryEn: (word.grammarSummaryEn || '').slice(0, 500),
      grammarSummaryAr: (word.grammarSummaryAr || '').slice(0, 500),
      ayahTextUthmani: (word.ayahTextUthmani || '').slice(0, 2500),
      ayahTranslation: (word.ayahTranslation || '').slice(0, 2500),
      wordAudioUrl: (word.wordAudioUrl || '').slice(0, 300),
      note: (word.note || '').slice(0, 500),
    };
    if (
      typeof word.pageNumber === 'number' &&
      Number.isInteger(word.pageNumber) &&
      word.pageNumber >= 0 &&
      word.pageNumber <= 604
    ) {
      optionalPayload.pageNumber = word.pageNumber;
    }

    if (existingSnap.exists()) {
      await updateDoc(ref, {
        wbwTranslation: (word.wbwTranslation || '').slice(0, 300),
        ...optionalPayload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: user.uid,
        surah: Math.max(1, Math.min(114, Math.trunc(word.surah))),
        ayah: Math.max(1, Math.min(286, Math.trunc(word.ayah))),
        wordIndex: Math.max(1, Math.min(300, Math.trunc(word.wordIndex))),
        location: (word.location || `${word.surah}:${word.ayah}:${word.wordIndex}`).slice(0, 32),
        arabicWord: (word.arabicWord || '—').slice(0, 120),
        wbwTranslation: (word.wbwTranslation || '').slice(0, 300),
        ...optionalPayload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteLearningWordFromCloud(user: User, wordId: string): Promise<void> {
  const docId = sanitizeDocId(wordId);
  const path = `users/${user.uid}/learningWords/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'learningWords', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function loadLearningWordsFromCloud(user: User): Promise<SavedLearningWord[]> {
  const colPath = `users/${user.uid}/learningWords`;
  try {
    const q = query(collection(db, colPath), where('ownerId', '==', user.uid), limit(500));
    const snap = await getDocs(q);
    const local = loadLocalLearningWords();
    const byId = new Map<string, SavedLearningWord>(local.map((w) => [w.id, w]));

    snap.forEach((d) => {
      const data = d.data();
      const surah = Number(data.surah || 1);
      const ayah = Number(data.ayah || 1);
      const wordIndex = Number(data.wordIndex || 1);
      const id = d.id || buildLearningWordId(surah, ayah, wordIndex);
      const existingLocal = byId.get(id);
      byId.set(id, {
        id,
        surah,
        ayah,
        wordIndex,
        location: String(data.location || `${surah}:${ayah}:${wordIndex}`),
        pageNumber: Number(data.pageNumber) > 0 ? Number(data.pageNumber) : existingLocal?.pageNumber,
        surahNameAr: data.surahNameAr ? String(data.surahNameAr) : existingLocal?.surahNameAr,
        surahNameEn: data.surahNameEn ? String(data.surahNameEn) : existingLocal?.surahNameEn,
        arabicWord: String(data.arabicWord || existingLocal?.arabicWord || ''),
        wbwTranslation: String(data.wbwTranslation || existingLocal?.wbwTranslation || ''),
        transliteration: data.transliteration ? String(data.transliteration) : undefined,
        rootArabic: data.rootArabic ? String(data.rootArabic) : null,
        lemmaArabic: data.lemmaArabic ? String(data.lemmaArabic) : null,
        posLabel: data.posLabel ? String(data.posLabel) : undefined,
        posArabic: data.posArabic ? String(data.posArabic) : undefined,
        verbForm: data.verbForm ? String(data.verbForm) : null,
        grammarSummaryEn: data.grammarSummaryEn ? String(data.grammarSummaryEn) : undefined,
        grammarSummaryAr: data.grammarSummaryAr ? String(data.grammarSummaryAr) : undefined,
        ayahTextUthmani: data.ayahTextUthmani ? String(data.ayahTextUthmani) : undefined,
        ayahTranslation: data.ayahTranslation ? String(data.ayahTranslation) : undefined,
        wordAudioUrl: data.wordAudioUrl ? String(data.wordAudioUrl) : null,
        note: data.note ? String(data.note) : existingLocal?.note,
        savedAt: existingLocal?.savedAt || new Date().toISOString(),
      });
    });

    const merged = Array.from(byId.values()).sort((a, b) =>
      b.savedAt.localeCompare(a.savedAt)
    );
    saveLocalLearningWords(merged);
    return merged;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colPath);
  }
}

export interface FullWorkspaceBackupPayload {
  version: 1;
  exportedAt: string;
  revisionMasks: QuarterMaskMap;
  dividedPresets: DividedAyahPreset[];
  playlists: CustomRecitationConfig[];
  learningWords?: SavedLearningWord[];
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
    learningWords: loadLocalLearningWords(),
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

  if (Array.isArray(parsed.learningWords)) {
    const existing = loadLocalLearningWords();
    const map = new Map(existing.map((w) => [w.id, w]));
    for (const w of parsed.learningWords) {
      if (w?.id) map.set(w.id, w);
    }
    saveLocalLearningWords(Array.from(map.values()));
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

export async function syncMushafPageAnnotationToCloud(
  user: User,
  pageNumber: number,
  snap: { highlight?: string; ink?: string }
): Promise<void> {
  const safePage = Math.max(1, Math.min(604, Math.trunc(pageNumber)));
  const docId = `page_${safePage}`;
  const path = `users/${user.uid}/mushafPages/${docId}`;
  const ref = doc(db, 'users', user.uid, 'mushafPages', docId);
  const hl = snap.highlight && snap.highlight.length <= 450000 ? snap.highlight : '';
  const ink = snap.ink && snap.ink.length <= 450000 ? snap.ink : '';
  if (!hl && !ink) {
    await deleteDoc(ref).catch(() => {});
    return;
  }
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        highlightDataUrl: hl,
        inkDataUrl: ink,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: user.uid,
        pageNumber: safePage,
        highlightDataUrl: hl,
        inkDataUrl: ink,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function loadMushafPageAnnotationFromCloud(
  user: User,
  pageNumber: number
): Promise<{ highlight?: string; ink?: string } | null> {
  const safePage = Math.max(1, Math.min(604, Math.trunc(pageNumber)));
  const docId = `page_${safePage}`;
  const ref = doc(db, 'users', user.uid, 'mushafPages', docId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data();
    const hl = typeof data.highlightDataUrl === 'string' && data.highlightDataUrl ? data.highlightDataUrl : undefined;
    const ink = typeof data.inkDataUrl === 'string' && data.inkDataUrl ? data.inkDataUrl : undefined;
    if (!hl && !ink) return null;
    return { highlight: hl, ink };
  } catch {
    return null;
  }
}

export async function clearAllCloudVoiceFallback(voiceId: string): Promise<void> {
  await deleteCustomAudioBlob(`voice-${voiceId}`).catch(() => {});
}
