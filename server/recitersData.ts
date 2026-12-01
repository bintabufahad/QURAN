export interface ReciterProfile {
  id: string;
  mp3quranReciterId: number;
  moshafId: number;
  name: string;
  arabicName?: string;
  rewaya: string;
  serverUrl: string;
  ayahAudioBaseUrl?: string;
  surahTotal: number;
  availableSurahs: number[];
  missingSurahs: number[];
  isComplete: boolean;
  hasExactAyahTiming: boolean;
  timingReadId?: number;
  featured: boolean;
  notes?: string;
}

export interface AyahTiming {
  ayah: number;
  startTimeMs: number;
  endTimeMs: number;
  precision: 'exact-ms' | 'proportional';
}

const ALL_114_SURAHS = Array.from({ length: 114 }, (_, i) => i + 1);

/**
 * Curated, 100%-complete (114/114 Surahs) reciters with verified exact per-ayah playback.
 * EveryAyah reciters serve direct individual ayah MP3s ({SSS}{AAA}.mp3), eliminating whole-surah
 * timestamp drift completely. Ahmad Al-Nafis uses verified MP3Quran exact ms timings.
 */
const CURATED_RECITERS: ReciterProfile[] = [
  {
    id: 'mp3q-123',
    mp3quranReciterId: 123,
    moshafId: 123,
    name: 'Mishary Rashid Alafasy',
    arabicName: 'الشيخ مشاري راشد العفاسي',
    rewaya: "Hafs 'an 'Asim · Murattal",
    serverUrl: 'https://cdn.mp3quran.net/audio/mishary-alafasy/r1/',
    ayahAudioBaseUrl: 'https://everyayah.com/data/Alafasy_128kbps/',
    surahTotal: 114,
    availableSurahs: ALL_114_SURAHS,
    missingSurahs: [],
    isComplete: true,
    hasExactAyahTiming: true,
    timingReadId: 123,
    featured: true,
    notes: 'Exact per-ayah MP3s · Complete 114/114 Surahs',
  },
  {
    id: 'mp3q-259',
    mp3quranReciterId: 259,
    moshafId: 259,
    name: 'Ahmad Al-Nafis',
    arabicName: 'الشيخ أحمد النفيس',
    rewaya: "Hafs 'an 'Asim · Murattal",
    serverUrl: 'https://cdn.mp3quran.net/audio/ahmad-nufais/r1/',
    surahTotal: 114,
    availableSurahs: ALL_114_SURAHS,
    missingSurahs: [],
    isComplete: true,
    hasExactAyahTiming: true,
    timingReadId: 259,
    featured: true,
    notes: 'Verified millisecond ayah timings · Complete 114/114 Surahs',
  },
  {
    id: 'mp3q-86',
    mp3quranReciterId: 86,
    moshafId: 86,
    name: 'Nasser Al-Qatami',
    arabicName: 'الشيخ ناصر القطامي',
    rewaya: "Hafs 'an 'Asim · Murattal",
    serverUrl: 'https://cdn.mp3quran.net/audio/nasser-qatami/r1/',
    ayahAudioBaseUrl: 'https://everyayah.com/data/Nasser_Alqatami_128kbps/',
    surahTotal: 114,
    availableSurahs: ALL_114_SURAHS,
    missingSurahs: [],
    isComplete: true,
    hasExactAyahTiming: true,
    timingReadId: 86,
    featured: true,
    notes: 'Exact per-ayah MP3s · Complete 114/114 Surahs',
  },
  {
    id: 'mp3q-92',
    mp3quranReciterId: 92,
    moshafId: 92,
    name: 'Yasser Al-Dosari',
    arabicName: 'الشيخ ياسر الدوسري',
    rewaya: "Hafs 'an 'Asim · Murattal",
    serverUrl: 'https://cdn.mp3quran.net/audio/yasser-dosari/r1/',
    ayahAudioBaseUrl: 'https://everyayah.com/data/Yasser_Ad-Dussary_128kbps/',
    surahTotal: 114,
    availableSurahs: ALL_114_SURAHS,
    missingSurahs: [],
    isComplete: true,
    hasExactAyahTiming: true,
    timingReadId: 92,
    featured: true,
    notes: 'Exact per-ayah MP3s · Complete 114/114 Surahs',
  },
  {
    id: 'ea-muaiqly',
    mp3quranReciterId: 102,
    moshafId: 102,
    name: 'Maher Al-Muaiqly',
    arabicName: 'الشيخ ماهر المعيقلي',
    rewaya: "Hafs 'an 'Asim · Murattal",
    serverUrl: 'https://server12.mp3quran.net/maher/',
    ayahAudioBaseUrl: 'https://everyayah.com/data/MaherAlMuaiqly128kbps/',
    surahTotal: 114,
    availableSurahs: ALL_114_SURAHS,
    missingSurahs: [],
    isComplete: true,
    hasExactAyahTiming: true,
    featured: true,
    notes: 'Exact per-ayah MP3s · Complete 114/114 Surahs',
  },
  {
    id: 'mp3q-51',
    mp3quranReciterId: 51,
    moshafId: 51,
    name: 'Abdulbasit Abdulsamad (Mujawwad)',
    arabicName: 'الشيخ عبد الباسط عبد الصمد (المجود)',
    rewaya: "Hafs 'an 'Asim · Mujawwad",
    serverUrl: 'https://cdn.mp3quran.net/audio/abdulbasit-abdulsamad/r1/',
    ayahAudioBaseUrl: 'https://everyayah.com/data/Abdul_Basit_Mujawwad_128kbps/',
    surahTotal: 114,
    availableSurahs: ALL_114_SURAHS,
    missingSurahs: [],
    isComplete: true,
    hasExactAyahTiming: true,
    timingReadId: 51,
    featured: true,
    notes: 'Exact per-ayah MP3s · Mujawwad Complete 114/114',
  },
  {
    id: 'mp3q-113',
    mp3quranReciterId: 112,
    moshafId: 113,
    name: 'Mohammed Siddiq Al-Minshawi (Mujawwad)',
    arabicName: 'الشيخ محمد صديق المنشاوي (المجود)',
    rewaya: "Hafs 'an 'Asim · Mujawwad",
    serverUrl: 'https://cdn.mp3quran.net/audio/muhammad-minshawi/r2/',
    ayahAudioBaseUrl: 'https://everyayah.com/data/Minshawy_Mujawwad_192kbps/',
    surahTotal: 114,
    availableSurahs: ALL_114_SURAHS,
    missingSurahs: [],
    isComplete: true,
    hasExactAyahTiming: true,
    featured: true,
    notes: 'Exact per-ayah MP3s · Mujawwad Complete 114/114',
  },
  {
    id: 'ea-minshawi-murattal',
    mp3quranReciterId: 112,
    moshafId: 112,
    name: 'Mohammed Siddiq Al-Minshawi (Murattal)',
    arabicName: 'الشيخ محمد صديق المنشاوي (المرتل)',
    rewaya: "Hafs 'an 'Asim · Murattal",
    serverUrl: 'https://cdn.mp3quran.net/audio/muhammad-minshawi/r1/',
    ayahAudioBaseUrl: 'https://everyayah.com/data/Minshawy_Murattal_128kbps/',
    surahTotal: 114,
    availableSurahs: ALL_114_SURAHS,
    missingSurahs: [],
    isComplete: true,
    hasExactAyahTiming: true,
    timingReadId: 112,
    featured: true,
    notes: 'Exact per-ayah MP3s · Complete 114/114 Surahs',
  },
  {
    id: 'mp3q-119',
    mp3quranReciterId: 118,
    moshafId: 119,
    name: 'Mahmoud Khalil Al-Husary (Mujawwad)',
    arabicName: 'الشيخ محمود خليل الحصري (المجود)',
    rewaya: "Hafs 'an 'Asim · Mujawwad",
    serverUrl: 'https://cdn.mp3quran.net/audio/mahmoud-husary/r2/',
    ayahAudioBaseUrl: 'https://everyayah.com/data/Husary_Mujawwad_64kbps/',
    surahTotal: 114,
    availableSurahs: ALL_114_SURAHS,
    missingSurahs: [],
    isComplete: true,
    hasExactAyahTiming: true,
    timingReadId: 119,
    featured: true,
    notes: 'Exact per-ayah MP3s · Mujawwad Complete 114/114',
  },
  {
    id: 'ea-husary-murattal',
    mp3quranReciterId: 118,
    moshafId: 118,
    name: 'Mahmoud Khalil Al-Husary (Murattal)',
    arabicName: 'الشيخ محمود خليل الحصري (المرتل)',
    rewaya: "Hafs 'an 'Asim · Murattal",
    serverUrl: 'https://cdn.mp3quran.net/audio/mahmoud-husary/r1/',
    ayahAudioBaseUrl: 'https://everyayah.com/data/Husary_128kbps/',
    surahTotal: 114,
    availableSurahs: ALL_114_SURAHS,
    missingSurahs: [],
    isComplete: true,
    hasExactAyahTiming: true,
    timingReadId: 118,
    featured: true,
    notes: 'Exact per-ayah MP3s · Complete 114/114 Surahs',
  },
  {
    id: 'ea-sudais',
    mp3quranReciterId: 54,
    moshafId: 54,
    name: 'Abdur-Rahman Al-Sudais',
    arabicName: 'الشيخ عبد الرحمن السديس',
    rewaya: "Hafs 'an 'Asim · Murattal",
    serverUrl: 'https://server11.mp3quran.net/sds/',
    ayahAudioBaseUrl: 'https://everyayah.com/data/Abdurrahmaan_As-Sudais_192kbps/',
    surahTotal: 114,
    availableSurahs: ALL_114_SURAHS,
    missingSurahs: [],
    isComplete: true,
    hasExactAyahTiming: true,
    featured: true,
    notes: 'Exact per-ayah MP3s · Complete 114/114 Surahs',
  },
  {
    id: 'ea-shuraim',
    mp3quranReciterId: 31,
    moshafId: 31,
    name: "Sa'ud Al-Shuraim",
    arabicName: 'الشيخ سعود الشريم',
    rewaya: "Hafs 'an 'Asim · Murattal",
    serverUrl: 'https://server7.mp3quran.net/shur/',
    ayahAudioBaseUrl: 'https://everyayah.com/data/Saood_ash-Shuraym_128kbps/',
    surahTotal: 114,
    availableSurahs: ALL_114_SURAHS,
    missingSurahs: [],
    isComplete: true,
    hasExactAyahTiming: true,
    featured: true,
    notes: 'Exact per-ayah MP3s · Complete 114/114 Surahs',
  },
];

const timingCache = new Map<string, AyahTiming[]>();

export async function getRecitersCatalog(): Promise<ReciterProfile[]> {
  return CURATED_RECITERS;
}

export async function getSurahAyahTimings(readId: number, surah: number): Promise<AyahTiming[]> {
  const key = `${readId}:${surah}`;
  if (timingCache.has(key)) return timingCache.get(key)!;

  const url = `https://www.mp3quran.net/api/v3/ayat_timing?surah=${surah}&read=${readId}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) return [];

  const data = (await res.json()) as Array<{
    ayah: number;
    start_time: number;
    end_time: number;
  }>;

  if (!Array.isArray(data)) return [];

  const timings: AyahTiming[] = data
    .filter((d) => d.ayah >= 1)
    .map((d) => ({
      ayah: Number(d.ayah),
      startTimeMs: Number(d.start_time),
      endTimeMs: Number(d.end_time),
      precision: 'exact-ms' as const,
    }))
    .sort((a, b) => a.ayah - b.ayah);

  timingCache.set(key, timings);
  return timings;
}
