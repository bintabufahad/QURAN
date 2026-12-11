export interface VerseTranslationsPayload {
  ayahKey: string;
  surah: number;
  ayah: number;
  verseTextUthmani: string;
  sahihTranslation: string;
  muhsinKhanTranslation: string;
}

const verseTranslationsCache = new Map<string, VerseTranslationsPayload>();
const verseTranslationsInFlight = new Map<string, Promise<VerseTranslationsPayload>>();

export async function fetchVerseTranslations(
  surah: number,
  ayah: number
): Promise<VerseTranslationsPayload> {
  const key = `${surah}:${ayah}`;
  const cached = verseTranslationsCache.get(key);
  if (cached) return cached;

  const existing = verseTranslationsInFlight.get(key);
  if (existing) return existing;

  const req = fetch(`/api/linguistics/verse-translations?surah=${surah}&ayah=${ayah}`)
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: VerseTranslationsPayload = await res.json();
      verseTranslationsCache.set(key, json);
      return json;
    })
    .finally(() => {
      verseTranslationsInFlight.delete(key);
    });

  verseTranslationsInFlight.set(key, req);
  return req;
}
