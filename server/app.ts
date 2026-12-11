import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';
import { getCacheDir } from './cacheDir.js';
import {
  ensureQuranLinguisticsLoaded,
  getAyahLinguistics,
  getCoverageSummary,
  getVocabularyCatalog,
  getVocabularyOccurrences,
  getWordRootConcordance,
  NounVocabCategory,
} from './quranData.js';
import { getRecitersCatalog, getSurahAyahTimings } from './recitersData.js';
import { getSadiTafsir, getTafsirByEdition, isValidTafsirEdition } from './tafsirData.js';

interface ChapterCache {
  chapters: unknown[];
}

let chaptersCache: ChapterCache | null = null;
const mushafPageCache = new Map<number, unknown>();
const surahVersesCache = new Map<number, unknown>();
const qdcSurahSegmentsCache = new Map<string, any>();
const hizbQuarterMetaCache = new Map<number, any>();

function mapReciterToQdcId(reciterId?: string): number {
  const id = String(reciterId || '').toLowerCase();
  if (id.includes('54') || id.includes('baset') || id.includes('basit')) return 2;
  if (id.includes('118') || id.includes('husary')) return 6;
  if (id.includes('112') || id.includes('minshawi')) return 9;
  if (id.includes('102') || id.includes('sudais')) return 3;
  if (id.includes('shuraim')) return 10;
  if (id.includes('rifai')) return 5;
  if (id.includes('shatri')) return 4;
  return 7; // Mishary Rashid Alafasy
}

function getPlaylistsFile(): string {
  return path.join(getCacheDir(), 'custom-recitations.json');
}

function loadSavedPlaylists(): unknown[] {
  const playlistsFile = getPlaylistsFile();
  if (!fs.existsSync(playlistsFile)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(playlistsFile, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePlaylists(list: unknown[]): void {
  const playlistsFile = getPlaylistsFile();
  try {
    fs.writeFileSync(playlistsFile, JSON.stringify(list, null, 2), 'utf-8');
  } catch {
    // Ignore read-only write issues on stateless serverless instances
  }
}

async function fetchQuranComJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) {
    throw new Error(`Quran.com API error ${res.status}: ${url}`);
  }
  return res.json();
}

const rawMushafPageCache = new Map<number, any[]>();

async function fetchRawQuranComPage(rawPage: number): Promise<any[]> {
  if (rawMushafPageCache.has(rawPage)) {
    return rawMushafPageCache.get(rawPage)!;
  }
  const allVerses: any[] = [];
  let paginationPage = 1;
  let totalPages = 1;
  while (paginationPage <= totalPages) {
    const url = `https://api.quran.com/api/v4/verses/by_page/${rawPage}?words=true&word_fields=code_v2,v2_page,text_uthmani,text_uthmani_tajweed,line_number,page_number,location&translations=20,203&translation_fields=text,resource_id&per_page=50&page=${paginationPage}`;
    const data = await fetchQuranComJson(url);
    if (Array.isArray(data?.verses)) {
      allVerses.push(...data.verses);
    }
    totalPages = data?.pagination?.total_pages || 1;
    paginationPage++;
  }
  rawMushafPageCache.set(rawPage, allVerses);
  return allVerses;
}

const V2_CHAPTER_PAGE_OVERRIDES: Record<number, [number, number]> = {
  80: [585, 586],
  84: [589, 590],
  88: [592, 593],
  90: [594, 595],
  94: [596, 597],
  96: [597, 598],
};

export function createApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.get('/api/chapters', async (_req, res) => {
    try {
      if (!chaptersCache) {
        const data = await fetchQuranComJson('https://api.quran.com/api/v4/chapters?language=en');
        if (Array.isArray(data?.chapters)) {
          data.chapters = data.chapters.map((ch: any) => {
            const override = V2_CHAPTER_PAGE_OVERRIDES[Number(ch?.id)];
            return override ? { ...ch, pages: override } : ch;
          });
        }
        chaptersCache = data;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.json(chaptersCache);
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to load chapters' });
    }
  });

  app.get('/api/mushaf/page/:pageNumber', async (req, res) => {
    const page = Number(req.params.pageNumber);
    if (!Number.isInteger(page) || page < 1 || page > 604) {
      res.status(400).json({ error: 'Page number must be between 1 and 604' });
      return;
    }

    try {
      if (!mushafPageCache.has(page)) {
        // Quran.com /verses/by_page/:p paginates by V1 (1405H) page_number, while
        // QCF V4 glyphs & line_number follow V2 (1421H/1441H) v2_page boundaries.
        // Gather candidate verses from [page-2 .. page+2] and slice strictly by word.v2_page === page.
        const candidateRawPages: number[] = [];
        for (let p = Math.max(1, page - 2); p <= Math.min(604, page + 2); p++) {
          candidateRawPages.push(p);
        }
        const fetchedLists = await Promise.all(candidateRawPages.map((p) => fetchRawQuranComPage(p)));
        const verseMap = new Map<string, any>();

        for (const list of fetchedLists) {
          for (const v of list) {
            if (!v || !v.verse_key || !Array.isArray(v.words)) continue;
            const wordsOnPage = v.words
              .filter((w: any) => Number(w.v2_page || w.page_number) === page)
              .sort((a: any, b: any) => Number(a.position || 0) - Number(b.position || 0));

            if (wordsOnPage.length === 0) continue;
            if (!verseMap.has(v.verse_key)) {
              verseMap.set(v.verse_key, {
                ...v,
                page_number: page,
                words: wordsOnPage,
              });
            }
          }
        }

        const orderedVerses = Array.from(verseMap.values()).sort((a, b) => {
          const [as, aa] = String(a.verse_key).split(':').map(Number);
          const [bs, ba] = String(b.verse_key).split(':').map(Number);
          if (as !== bs) return as - bs;
          return aa - ba;
        });

        mushafPageCache.set(page, { verses: orderedVerses, page, layoutVersion: 'v2-15line' });
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.json(mushafPageCache.get(page));
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to load Mushaf page' });
    }
  });

  app.get('/api/fonts/qbsml.woff2', async (_req, res) => {
    try {
      const fontPath = path.join(getCacheDir(), 'QCF4_QBSML.woff2');
      let buf: Buffer;
      if (fs.existsSync(fontPath) && fs.statSync(fontPath).size > 100000) {
        buf = fs.readFileSync(fontPath);
      } else {
        const fontRes = await fetch(
          'https://huggingface.co/datasets/MohamadHajjRabee/quran-qcf4/resolve/main/fonts-woff2/QCF4_QBSML.woff2',
          { signal: AbortSignal.timeout(15000) }
        );
        if (!fontRes.ok) {
          throw new Error(`Failed to fetch QCF4_QBSML.woff2: ${fontRes.status}`);
        }
        buf = Buffer.from(await fontRes.arrayBuffer());
        try {
          fs.writeFileSync(fontPath, buf);
        } catch {
          // Ignore disk cache write errors
        }
      }
      res.setHeader('Content-Type', 'font/woff2');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(buf);
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to load QCF4 Surah header font' });
    }
  });

  app.get('/api/surah/:surahNumber/verses', async (req, res) => {
    const surah = Number(req.params.surahNumber);
    if (!Number.isInteger(surah) || surah < 1 || surah > 114) {
      res.status(400).json({ error: 'Surah number must be between 1 and 114' });
      return;
    }

    try {
      if (!surahVersesCache.has(surah)) {
        const allVerses: any[] = [];
        let page = 1;
        let totalPages = 1;
        while (page <= totalPages) {
          const url = `https://api.quran.com/api/v4/verses/by_chapter/${surah}?words=true&word_translation_language=en&word_fields=code_v2,v2_page,text_uthmani,text_uthmani_tajweed,line_number,page_number,location&translations=20,203&translation_fields=text,resource_id&per_page=50&page=${page}`;
          const data = await fetchQuranComJson(url);
          if (Array.isArray(data.verses)) {
            allVerses.push(...data.verses);
          }
          totalPages = data.pagination?.total_pages || 1;
          page++;
        }
        surahVersesCache.set(surah, { surah, verses: allVerses });
      }
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      res.json(surahVersesCache.get(surah));
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to load Surah verses' });
    }
  });

  app.get('/api/linguistics/ayah/:surah/:ayah', async (req, res) => {
    const surah = Number(req.params.surah);
    const ayah = Number(req.params.ayah);
    if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1) {
      res.status(400).json({ error: 'Invalid surah or ayah coordinate' });
      return;
    }

    try {
      const [ling, quranVerseRes] = await Promise.all([
        getAyahLinguistics(surah, ayah),
        fetchQuranComJson(
          `https://api.quran.com/api/v4/verses/by_key/${surah}:${ayah}?words=true&word_fields=text_uthmani,text_uthmani_tajweed,location&translations=20,203&translation_fields=text,resource_id`
        ).catch(() => null),
      ]);

      const verseData = quranVerseRes?.verse || null;
      const rawTranslations: Array<{ resource_id: number; text: string }> =
        verseData?.translations || [];
      const cleanTransHtml = (raw: string) =>
        raw
          .replace(/<sup[^>]*>(\d+)<\/sup>/gi, ' [$1]')
          .replace(/<[^>]+>/g, '')
          .replace(/\s+/g, ' ')
          .trim();
      const sahihRaw = rawTranslations.find((t) => t.resource_id === 20)?.text || '';
      const khanRaw = rawTranslations.find((t) => t.resource_id === 203)?.text || '';
      const sahihTranslation = cleanTransHtml(sahihRaw);
      const muhsinKhanTranslation = cleanTransHtml(khanRaw);
      const wbwTranslations: Record<
        number,
        { translation: string; transliteration: string; audioUrl: string | null; textTajweed: string }
      > = {};
      if (verseData?.words) {
        let spokenWordPos = 0;
        const sPad = String(surah).padStart(3, '0');
        const aPad = String(ayah).padStart(3, '0');
        for (const w of verseData.words) {
          if (w.char_type_name === 'word') {
            spokenWordPos++;
            const pPad = String(spokenWordPos).padStart(3, '0');
            wbwTranslations[spokenWordPos] = {
              translation: w.translation?.text || '',
              transliteration: w.transliteration?.text || '',
              audioUrl: `https://audio.qurancdn.com/wbw/${sPad}_${aPad}_${pPad}.mp3`,
              textTajweed: w.text_uthmani_tajweed || w.text_uthmani || '',
            };
          }
        }
      }

      const enrichedWords = ling.words.map((w, idx) => {
        const entry = wbwTranslations[w.wordIndex] || wbwTranslations[idx + 1];
        return {
          ...w,
          wbwTranslation: entry?.translation || '',
          transliteration: entry?.transliteration || '',
          wordAudioUrl: entry?.audioUrl || null,
          textTajweed: entry?.textTajweed || w.arabicFull,
        };
      });

      const enrichedGraphs = ling.graphs.map((g) => ({
        ...g,
        nodes: g.nodes.map((node) => {
          if (
            (node.kind === 'word' || node.kind === 'reference') &&
            node.location &&
            (node.displaySegments !== undefined || node.segmentIndex === 0)
          ) {
            const locParts = node.location.split(':').map(Number);
            if (locParts[0] === surah && locParts[1] === ayah) {
              const wbw = wbwTranslations[locParts[2]];
              if (wbw) {
                return {
                  ...node,
                  phonetic: node.phonetic || wbw.transliteration || undefined,
                  translation: node.translation || wbw.translation || undefined,
                };
              }
            }
          }
          return node;
        }),
      }));

      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      res.json({
        ...ling,
        graphs: enrichedGraphs,
        verseTextUthmani: verseData?.text_uthmani || enrichedWords.map((w) => w.arabicFull).join(' '),
        verseTranslation: sahihTranslation || muhsinKhanTranslation || '',
        sahihTranslation,
        muhsinKhanTranslation,
        words: enrichedWords,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to compute ayah linguistics' });
    }
  });

  app.get('/api/linguistics/coverage', async (_req, res) => {
    try {
      await ensureQuranLinguisticsLoaded();
      const summary = await getCoverageSummary();
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      res.json(summary);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to read coverage summary' });
    }
  });

  app.get('/api/linguistics/word-root', async (req, res) => {
    const surah = Number(req.query.surah || 1);
    const ayah = Number(req.query.ayah || 1);
    const word = Number(req.query.word || 1);
    const rootOverride = typeof req.query.root === 'string' ? req.query.root : undefined;

    if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1) {
      res.status(400).json({ error: 'Invalid surah or ayah coordinate' });
      return;
    }

    try {
      const [rootData, quranVerseRes] = await Promise.all([
        getWordRootConcordance(surah, ayah, word, rootOverride),
        fetchQuranComJson(
          `https://api.quran.com/api/v4/verses/by_key/${surah}:${ayah}?words=true&word_fields=text_uthmani,location,v2_page,page_number&fields=text_uthmani,page_number&translations=20,203&translation_fields=text,resource_id`
        ).catch(() => null),
      ]);

      let wbwTranslation = '';
      let transliteration = '';
      let wordAudioUrl: string | null = null;
      let wordPageNumber: number | undefined;
      let uthmaniWordText = '';
      const verseObj = quranVerseRes?.verse;
      const rawWords = verseObj?.words;
      if (Array.isArray(rawWords)) {
        let spokenPos = 0;
        for (const w of rawWords) {
          if (w.char_type_name === 'word') {
            spokenPos++;
            if (spokenPos === word) {
              wbwTranslation = w.translation?.text || '';
              transliteration = w.transliteration?.text || '';
              uthmaniWordText = w.text_uthmani || '';
              wordPageNumber = Number(w.v2_page || w.page_number || verseObj?.page_number) || undefined;
              const sPad = String(surah).padStart(3, '0');
              const aPad = String(ayah).padStart(3, '0');
              const wPad = String(spokenPos).padStart(3, '0');
              wordAudioUrl = `https://audio.qurancdn.com/wbw/${sPad}_${aPad}_${wPad}.mp3`;
              break;
            }
          }
        }
      }

      const rawTranslations: Array<{ resource_id: number; text: string }> =
        verseObj?.translations || [];
      const cleanTrans = (raw: string) =>
        raw
          .replace(/<sup[^>]*>(\d+)<\/sup>/gi, ' [$1]')
          .replace(/<[^>]+>/g, '')
          .replace(/\s+/g, ' ')
          .trim();
      const sahihRaw = rawTranslations.find((t) => t.resource_id === 20)?.text || '';
      const khanRaw = rawTranslations.find((t) => t.resource_id === 203)?.text || '';
      const ayahTranslation = cleanTrans(sahihRaw || khanRaw || '');
      const ayahTextUthmani = verseObj?.text_uthmani || '';

      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      res.json({
        ...rootData,
        arabicWord: rootData.arabicWord || uthmaniWordText,
        wbwTranslation,
        transliteration,
        wordAudioUrl,
        pageNumber: wordPageNumber || Number(verseObj?.page_number) || undefined,
        ayahTextUthmani,
        ayahTranslation,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to compute word root concordance' });
    }
  });

  app.get('/api/linguistics/vocabulary', async (_req, res) => {
    try {
      const catalog = await getVocabularyCatalog();
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      res.json(catalog);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to build Quran vocabulary catalog' });
    }
  });

  app.get('/api/linguistics/vocabulary/occurrences', async (req, res) => {
    const kind = String(req.query.kind || 'root') as 'particle' | 'verb' | 'noun' | 'root';
    if (!['particle', 'verb', 'noun', 'root'].includes(kind)) {
      res.status(400).json({ error: 'Invalid vocabulary kind' });
      return;
    }
    const lemma = typeof req.query.lemma === 'string' ? req.query.lemma : undefined;
    const pos = typeof req.query.pos === 'string' ? req.query.pos : undefined;
    const verbForm = typeof req.query.verbForm === 'string' ? req.query.verbForm : undefined;
    const voiceRaw = typeof req.query.voice === 'string' ? req.query.voice : undefined;
    const voice = voiceRaw === 'ACT' || voiceRaw === 'PASS' ? voiceRaw : undefined;
    const aspectRaw = typeof req.query.aspect === 'string' ? req.query.aspect : undefined;
    const aspect =
      aspectRaw === 'PERF' || aspectRaw === 'IMPF' || aspectRaw === 'IMPV'
        ? aspectRaw
        : undefined;
    const nounCategory =
      typeof req.query.nounCategory === 'string'
        ? (req.query.nounCategory as NounVocabCategory)
        : undefined;
    const root = typeof req.query.root === 'string' ? req.query.root : undefined;
    const surah = req.query.surah ? Number(req.query.surah) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;

    try {
      const result = await getVocabularyOccurrences({
        kind,
        lemma,
        pos,
        verbForm,
        voice,
        aspect,
        nounCategory,
        root,
        surah: surah && Number.isInteger(surah) ? surah : undefined,
        limit: limit && Number.isInteger(limit) ? limit : undefined,
      });
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Failed to query vocabulary occurrences' });
    }
  });

  app.post('/api/tarteel/verify', async (req, res) => {
    const { audioBase64, mimeType, expectedWords, ayahKey } = req.body || {};
    if (!Array.isArray(expectedWords) || expectedWords.length === 0) {
      res.status(400).json({ error: 'expectedWords array is required' });
      return;
    }
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'Recorded audioBase64 payload is required' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error:
          'Server audio AI verification is not configured (GEMINI_API_KEY missing). Use Live Mic Word Tracking in the browser or configure GEMINI_API_KEY.',
      });
      return;
    }

    try {
      const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '').trim();
      const safeMime =
        typeof mimeType === 'string' && mimeType.startsWith('audio/')
          ? mimeType.split(';')[0]
          : 'audio/webm';

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const indexedList = expectedWords
        .map((w: string, i: number) => `${i + 1}: ${w}`)
        .join(' | ');

      const prompt = [
        `Listen carefully to this Quranic Arabic recitation of Ayah ${ayahKey || ''}.`,
        `Expected words (1-indexed): ${indexedList}`,
        `1. Transcribe the exact Arabic words heard in the audio.`,
        `2. Compare against each expected word (ignoring minor pause marks, checking actual letters/harakat).`,
        `3. Identify matched 1-based word indices, missed 1-based word indices, and any substituted/mispronounced words.`,
        `4. Compute accuracyPct (0-100) and give brief constructive Hifz feedback.`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            inlineData: {
              mimeType: safeMime,
              data: cleanBase64,
            },
          },
          { text: prompt },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              transcript: { type: Type.STRING },
              matchedWordIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
              missedWordIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
              mistakenWords: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    wordIndex: { type: Type.INTEGER },
                    expected: { type: Type.STRING },
                    heard: { type: Type.STRING },
                    note: { type: Type.STRING },
                  },
                },
              },
              feedback: { type: Type.STRING },
              accuracyPct: { type: Type.NUMBER },
            },
            required: [
              'transcript',
              'matchedWordIndices',
              'missedWordIndices',
              'mistakenWords',
              'feedback',
              'accuracyPct',
            ],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}');
      res.json(parsed);
    } catch (err: any) {
      res.status(502).json({
        error: err?.message || 'Failed to verify recitation audio',
      });
    }
  });

  app.get('/api/tafsir/sadi/:surah/:ayah', async (req, res) => {
    const surah = Number(req.params.surah);
    const ayah = Number(req.params.ayah);
    if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1) {
      res.status(400).json({ error: 'Invalid surah or ayah coordinate' });
      return;
    }
    try {
      const tafsir = await getSadiTafsir(surah, ayah);
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      res.json(tafsir);
    } catch (err: any) {
      res.status(502).json({ error: err?.message || "Failed to load Tafsir as-Sa'di" });
    }
  });

  app.get('/api/tafsir/:edition/:surah/:ayah', async (req, res) => {
    const edition = req.params.edition;
    const surah = Number(req.params.surah);
    const ayah = Number(req.params.ayah);
    if (!isValidTafsirEdition(edition)) {
      res.status(400).json({ error: 'Unsupported tafsir edition' });
      return;
    }
    if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1) {
      res.status(400).json({ error: 'Invalid surah or ayah coordinate' });
      return;
    }
    try {
      const tafsir = await getTafsirByEdition(edition, surah, ayah);
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      res.json(tafsir);
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to load tafsir edition' });
    }
  });

  app.get('/api/reciters', async (req, res) => {
    try {
      const catalog = await getRecitersCatalog();
      const query = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
      const featuredOnly = req.query.featured === 'true';

      let result = catalog;
      if (featuredOnly) {
        result = result.filter((r) => r.featured);
      } else if (query) {
        result = result.filter(
          (r) =>
            r.name.toLowerCase().includes(query) ||
            (r.arabicName && r.arabicName.includes(query)) ||
            r.rewaya.toLowerCase().includes(query)
        );
      }
      res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
      res.json({ reciters: result, total: catalog.length });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to load reciters catalog' });
    }
  });

  app.get('/api/recitations/timing/:readId/:surah', async (req, res) => {
    const readId = Number(req.params.readId);
    const surah = Number(req.params.surah);
    if (!Number.isInteger(readId) || !Number.isInteger(surah) || surah < 1 || surah > 114) {
      res.status(400).json({ error: 'Invalid readId or surah number' });
      return;
    }

    try {
      const timings = await getSurahAyahTimings(readId, surah);
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      res.json({ readId, surah, timings });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to load ayah timings' });
    }
  });

  app.get('/api/recitations/word-timings/:surah/:ayah', async (req, res) => {
    const surah = Number(req.params.surah);
    const ayah = Number(req.params.ayah);
    if (!Number.isInteger(surah) || surah < 1 || surah > 114 || !Number.isInteger(ayah) || ayah < 1) {
      res.status(400).json({ error: 'Invalid surah or ayah coordinate' });
      return;
    }

    const qdcId = req.query.qdcId
      ? Number(req.query.qdcId)
      : mapReciterToQdcId(typeof req.query.reciterId === 'string' ? req.query.reciterId : undefined);
    const safeQdcId = Number.isInteger(qdcId) && qdcId > 0 ? qdcId : 7;
    const cacheKey = `${safeQdcId}:${surah}`;

    try {
      if (!qdcSurahSegmentsCache.has(cacheKey)) {
        const url = `https://api.quran.com/api/v4/chapter_recitations/${safeQdcId}/${surah}?segments=true`;
        const data = await fetchQuranComJson(url);
        qdcSurahSegmentsCache.set(cacheKey, data?.audio_file || null);
      }

      const audioFile = qdcSurahSegmentsCache.get(cacheKey);
      const ayahKey = `${surah}:${ayah}`;
      const ts = (audioFile?.timestamps || []).find((t: any) => t.verse_key === ayahKey);
      if (!ts) {
        res.json({
          surah,
          ayah,
          qdcId: safeQdcId,
          qdcAudioUrl: audioFile?.audio_url || null,
          durationSec: 0,
          wordSegments: [],
        });
        return;
      }

      const baseFromMs = Number(ts.timestamp_from || 0);
      const rawEndMs = Number(ts.timestamp_to || baseFromMs);
      const durSec = Math.max(0.2, (rawEndMs - baseFromMs) / 1000);
      const rawSegs: Array<[number, number, number]> = Array.isArray(ts.segments) ? ts.segments : [];
      const wordSegments = rawSegs
        .filter((s) => Array.isArray(s) && s.length >= 3)
        .map(([wordIdx, sMs, eMs]) => ({
          wordIndex: Number(wordIdx),
          startSec: Number(Math.max(0, (Number(sMs) - baseFromMs) / 1000).toFixed(2)),
          endSec: Number(Math.max(0.05, (Number(eMs) - baseFromMs) / 1000).toFixed(2)),
        }));

      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      res.json({
        surah,
        ayah,
        qdcId: safeQdcId,
        qdcAudioUrl: audioFile?.audio_url || null,
        qdcAyahStartSec: Number((baseFromMs / 1000).toFixed(3)),
        qdcAyahEndSec: Number((rawEndMs / 1000).toFixed(3)),
        durationSec: Number(durSec.toFixed(2)),
        wordSegments,
      });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to load word timings' });
    }
  });

  app.get('/api/hizb-quarters/:quarterNumber', async (req, res) => {
    const q = Number(req.params.quarterNumber);
    if (!Number.isInteger(q) || q < 1 || q > 240) {
      res.status(400).json({ error: 'Quarter number must be between 1 and 240' });
      return;
    }

    try {
      if (!hizbQuarterMetaCache.has(q)) {
        const data = await fetchQuranComJson(
          `https://api.quran.com/api/v4/verses/by_rub/${q}?per_page=1&words=true&word_fields=v2_page`
        );
        const firstVerse = data?.verses?.[0];
        const verseKey = firstVerse?.verse_key || '1:1';
        const [s, a] = verseKey.split(':').map(Number);
        const v2Page = firstVerse?.words?.[0]?.v2_page || firstVerse?.page_number;
        hizbQuarterMetaCache.set(q, {
          quarterNumber: q,
          juz: Math.ceil(q / 8),
          hizb: Math.ceil(q / 4),
          quarterInHizb: ((q - 1) % 4) + 1,
          verseKey,
          surah: s || 1,
          ayah: a || 1,
          pageNumber: Number(v2Page || 1),
        });
      }
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
      res.json(hizbQuarterMetaCache.get(q));
    } catch (err: any) {
      res.status(502).json({ error: err?.message || 'Failed to resolve quarter-Hizb metadata' });
    }
  });

  app.get('/api/recitations/playlists', (_req, res) => {
    res.json({ playlists: loadSavedPlaylists() });
  });

  app.post('/api/recitations/playlists', (req, res) => {
    const body = req.body;
    if (!body || typeof body.name !== 'string' || !Array.isArray(body.segments)) {
      res.status(400).json({ error: 'Invalid recitation configuration payload' });
      return;
    }
    const existing = loadSavedPlaylists() as Array<{ id: string }>;
    const id = typeof body.id === 'string' && body.id ? body.id : `rec-${Date.now()}`;
    const item = {
      ...body,
      id,
      updatedAt: new Date().toISOString(),
    };
    const filtered = existing.filter((p) => p.id !== id);
    filtered.unshift(item);
    savePlaylists(filtered);
    res.json({ playlist: item, playlists: filtered });
  });

  app.delete('/api/recitations/playlists/:id', (req, res) => {
    const id = req.params.id;
    const existing = loadSavedPlaylists() as Array<{ id: string }>;
    const filtered = existing.filter((p) => p.id !== id);
    savePlaylists(filtered);
    res.json({ playlists: filtered });
  });

  return app;
}
