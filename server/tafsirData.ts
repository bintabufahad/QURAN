import fs from 'fs';
import path from 'path';
import { getCacheDir } from './cacheDir.js';

export type TafsirEditionId =
  | 'saadi-ar'
  | 'ibn-kathir-ar'
  | 'ibn-kathir-en'
  | 'khulasa-ar'
  | 'khulasa-en';

export interface TafsirEntryResult {
  edition: TafsirEditionId;
  ayahKey: string;
  surah: number;
  ayah: number;
  ayahText: string;
  tafsirText: string;
  bookTitle: string;
  author: string;
  sourceLabel: string;
  language: 'ar' | 'en';
  tashkeelPolicy?: string;
}

export type TafsirSadiResult = TafsirEntryResult;

const EDITION_META: Record<
  TafsirEditionId,
  {
    bookTitle: string;
    author: string;
    sourceLabel: string;
    language: 'ar' | 'en';
    spa5kSlug: string;
    quranComId?: number;
    tafsirAppSlug?: string;
  }
> = {
  'saadi-ar': {
    bookTitle: 'تيسير الكريم الرحمن في تفسير كلام المنان (تفسير السعدي)',
    author: 'الشيخ عبد الرحمن بن ناصر السعدي (ت ١٣٧٦ هـ)',
    sourceLabel: 'مركز تفسير / Tafsir as-Sa‘dī (Arabic)',
    language: 'ar',
    spa5kSlug: 'ar-tafsir-as-saadi',
    quranComId: 91,
    tafsirAppSlug: 'saadi',
  },
  'ibn-kathir-ar': {
    bookTitle: 'تفسير القرآن العظيم (تفسير ابن كثير)',
    author: 'الحافظ عماد الدين إسماعيل بن كثير (ت ٧٧٤ هـ)',
    sourceLabel: 'Tafsīr Ibn Kathīr (Arabic)',
    language: 'ar',
    spa5kSlug: 'ar-tafsir-ibn-kathir',
    quranComId: 14,
  },
  'ibn-kathir-en': {
    bookTitle: 'Tafsīr Ibn Kathīr (Abridged — Darussalam)',
    author: 'Ḥāfiẓ Ibn Kathīr · Ed. Shaykh Ṣafī-ur-Raḥmān al-Mubārakpūrī',
    sourceLabel: 'Darussalam Scholarly Translation (Quran.com #169)',
    language: 'en',
    spa5kSlug: 'en-tafisr-ibn-kathir',
    quranComId: 169,
  },
  'khulasa-ar': {
    bookTitle: 'المختصر في تفسير القرآن الكريم (الخلاصة)',
    author: 'مركز تفسير للدراسات القرآنية',
    sourceLabel: 'المختصر في التفسير · Markaz Tafsir',
    language: 'ar',
    spa5kSlug: 'ar-tafsir-al-mukhtasar',
  },
  'khulasa-en': {
    bookTitle: 'Al-Mukhtaṣar fī Tafsīr al-Qur’ān (Abridged Explanation)',
    author: 'Markaz Tafsīr Center for Qur’ānic Studies',
    sourceLabel: 'Al-Mukhtaṣar Official English Edition',
    language: 'en',
    spa5kSlug: 'en-tafsir-al-mukhtasar',
  },
};

const memCache = new Map<string, TafsirEntryResult>();

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function cleanTafsirHtml(raw: string): string {
  return decodeHtmlEntities(raw)
    .replace(/\r\n/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<h[1-6][^>]*>/gi, '\n')
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function isValidTafsirEdition(val: string): val is TafsirEditionId {
  return val in EDITION_META;
}

export async function getTafsirByEdition(
  edition: TafsirEditionId,
  surah: number,
  ayah: number
): Promise<TafsirEntryResult> {
  const ayahKey = `${surah}:${ayah}`;
  const cacheKey = `${edition}:${ayahKey}`;
  const cachedMem = memCache.get(cacheKey);
  if (cachedMem) return cachedMem;

  const cacheFile = path.join(getCacheDir(`tafsir-${edition}`), `${surah}-${ayah}.json`);
  if (fs.existsSync(cacheFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf-8')) as TafsirEntryResult;
      if (parsed && parsed.tafsirText) {
        memCache.set(cacheKey, parsed);
        return parsed;
      }
    } catch {
      // Re-fetch on corrupt cache
    }
  }

  const meta = EDITION_META[edition];
  let ayahText = '';
  let tafsirText = '';
  let sourceLabel = meta.sourceLabel;

  // 1. If tafsir.app authentic source is configured (e.g., Tafsir as-Sa'di AR)
  if (meta.tafsirAppSlug) {
    try {
      const res = await fetch(
        `https://tafsir.app/get.php?src=${meta.tafsirAppSlug}&s=${encodeURIComponent(String(surah))}&a=${encodeURIComponent(String(ayah))}`,
        { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) }
      );
      if (res.ok) {
        const json = (await res.json()) as { ayah?: string; data?: string };
        if (json?.data && json.data.trim().length > 0) {
          ayahText = cleanTafsirHtml(json.ayah || '');
          tafsirText = cleanTafsirHtml(json.data);
        }
      }
    } catch {
      // Fall through to spa5k / Quran.com below
    }
  }

  // 2. Primary reliable CDN scholarly JSON: spa5k/tafsir_api (verified Ibn Kathir, Sa'di, Al-Mukhtasar AR/EN)
  if (!tafsirText && meta.spa5kSlug) {
    try {
      const spaUrl = `https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/${meta.spa5kSlug}/${surah}/${ayah}.json`;
      const sRes = await fetch(spaUrl, { signal: AbortSignal.timeout(10000) });
      if (sRes.ok) {
        const sJson = (await sRes.json()) as { text?: string };
        if (sJson?.text && sJson.text.trim().length > 0) {
          tafsirText = cleanTafsirHtml(sJson.text);
        }
      }
    } catch {
      // Fall through to Quran.com v4 below
    }
  }

  // 3. Quran.com v4 API fallback if available
  if (!tafsirText && meta.quranComId) {
    const qRes = await fetch(
      `https://api.quran.com/api/v4/tafsirs/${meta.quranComId}/by_ayah/${encodeURIComponent(ayahKey)}`,
      { signal: AbortSignal.timeout(12000) }
    );
    if (qRes.ok) {
      const qJson = (await qRes.json()) as { tafsir?: { text?: string } };
      const rawHtml = qJson?.tafsir?.text || '';
      if (rawHtml.trim()) {
        tafsirText = cleanTafsirHtml(rawHtml);
      }
    }
  }

  if (!tafsirText) {
    throw new Error(`No authentic text returned for ${edition} on ${ayahKey}`);
  }

  const result: TafsirEntryResult = {
    edition,
    ayahKey,
    surah,
    ayah,
    ayahText,
    tafsirText,
    bookTitle: meta.bookTitle,
    author: meta.author,
    sourceLabel,
    language: meta.language,
    tashkeelPolicy:
      edition === 'saadi-ar'
        ? 'النص العلمي المعتمد كما نشره مركز تفسير للدراسات القرآنية.'
        : undefined,
  };

  memCache.set(cacheKey, result);
  try {
    fs.writeFileSync(cacheFile, JSON.stringify(result, null, 2), 'utf-8');
  } catch {
    // Ignore disk cache write errors in read-only environments
  }

  return result;
}

export async function getSadiTafsir(surah: number, ayah: number): Promise<TafsirEntryResult> {
  return getTafsirByEdition('saadi-ar', surah, ayah);
}
