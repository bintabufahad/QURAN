import express from 'express';
import fs from 'fs';
import path from 'path';
import { getCacheDir } from './cacheDir.js';
import {
  ensureQuranLinguisticsLoaded,
  getAyahLinguistics,
  getCoverageSummary,
} from './quranData.js';
import { getRecitersCatalog, getSurahAyahTimings } from './recitersData.js';
import { getSadiTafsir, getTafsirByEdition, isValidTafsirEdition } from './tafsirData.js';

interface ChapterCache {
  chapters: unknown[];
}

let chaptersCache: ChapterCache | null = null;
const mushafPageCache = new Map<number, unknown>();
const surahVersesCache = new Map<number, unknown>();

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

export function createApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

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
        chaptersCache = data;
      }
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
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
        const url = `https://api.quran.com/api/v4/verses/by_page/${page}?words=true&word_fields=code_v2,v2_page,text_uthmani,text_uthmani_tajweed,line_number,page_number,location&translations=20,203&translation_fields=text,resource_id&per_page=50`;
        const data = await fetchQuranComJson(url);
        mushafPageCache.set(page, data);
      }
      res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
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
          const url = `https://api.quran.com/api/v4/verses/by_chapter/${surah}?words=true&word_fields=code_v2,v2_page,text_uthmani,text_uthmani_tajweed,line_number,page_number,location&translations=20,203&translation_fields=text,resource_id&per_page=50&page=${page}`;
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
