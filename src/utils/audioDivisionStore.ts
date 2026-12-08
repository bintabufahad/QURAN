import { CustomVoiceMapping, DividedAyahPreset } from '../types/quran';
import { deleteAudioBlob, getAudioBlobUrl, saveAudioBlob } from './customAudioStore';

const VOICE_MAPPINGS_KEY = 'bayan_voice_mappings_v1';
const DIVIDED_PRESETS_KEY = 'bayan_divided_ayah_presets_v1';

export function loadVoiceMappings(): CustomVoiceMapping[] {
  try {
    const raw = localStorage.getItem(VOICE_MAPPINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function persistVoiceMappings(list: CustomVoiceMapping[]): void {
  localStorage.setItem(VOICE_MAPPINGS_KEY, JSON.stringify(list));
}

export async function saveVoiceMappingWithBlob(
  mapping: Omit<CustomVoiceMapping, 'id' | 'audioBlobId' | 'createdAt'>,
  blob: Blob
): Promise<{ mapping: CustomVoiceMapping; all: CustomVoiceMapping[] }> {
  const id = `voice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const audioBlobId = `voice-blob-${id}`;
  await saveAudioBlob(audioBlobId, blob);

  const entry: CustomVoiceMapping = {
    ...mapping,
    id,
    audioBlobId,
    createdAt: new Date().toISOString(),
  };

  const existing = loadVoiceMappings();
  const next = [entry, ...existing];
  persistVoiceMappings(next);
  return { mapping: entry, all: next };
}

export async function deleteVoiceMapping(id: string): Promise<CustomVoiceMapping[]> {
  const existing = loadVoiceMappings();
  const target = existing.find((m) => m.id === id);
  if (target?.audioBlobId) {
    await deleteAudioBlob(target.audioBlobId).catch(() => {});
  }
  const next = existing.filter((m) => m.id !== id);
  persistVoiceMappings(next);
  return next;
}

export async function getVoiceMappingAudioUrl(mapping: CustomVoiceMapping): Promise<string | null> {
  return getAudioBlobUrl(mapping.audioBlobId);
}

/**
 * Matches user's recorded/uploaded voice specifically by clicked word span first,
 * otherwise falling back to full-ayah recording, otherwise matching ayah span.
 */
export function findMatchingVoiceMapping(
  mappings: CustomVoiceMapping[],
  surah: number,
  ayah: number,
  wordIndex?: number | null
): CustomVoiceMapping | null {
  const forAyah = mappings.filter((m) => m.surah === surah && m.ayah === ayah);
  if (forAyah.length === 0) return null;

  if (wordIndex && wordIndex > 0) {
    const exactWordMatch = forAyah.find(
      (m) =>
        m.wordStart !== null &&
        m.wordEnd !== null &&
        wordIndex >= m.wordStart &&
        wordIndex <= m.wordEnd
    );
    if (exactWordMatch) return exactWordMatch;
  }

  const fullAyahMatch = forAyah.find((m) => m.wordStart === null && m.wordEnd === null);
  return fullAyahMatch || forAyah[0];
}

export function loadDividedAyahPresets(): DividedAyahPreset[] {
  try {
    const raw = localStorage.getItem(DIVIDED_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveDividedAyahPreset(preset: DividedAyahPreset): DividedAyahPreset[] {
  const existing = loadDividedAyahPresets().filter((p) => p.id !== preset.id);
  const next = [{ ...preset, updatedAt: new Date().toISOString() }, ...existing];
  localStorage.setItem(DIVIDED_PRESETS_KEY, JSON.stringify(next));
  return next;
}

export function deleteDividedAyahPreset(id: string): DividedAyahPreset[] {
  const next = loadDividedAyahPresets().filter((p) => p.id !== id);
  localStorage.setItem(DIVIDED_PRESETS_KEY, JSON.stringify(next));
  return next;
}
