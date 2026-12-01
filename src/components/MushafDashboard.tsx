import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  RotateCcw,
  PenTool,
  Highlighter,
  Eraser,
  EyeOff,
  MousePointer,
  Volume2,
  Loader2,
  Languages,
  Repeat,
  Settings,
  X,
} from 'lucide-react';
import {
  AyahLinguisticsResponse,
  AyahTiming,
  Chapter,
  QuranVerse,
  QuranWord,
  ReciterProfile,
  TafsirEditionId,
  TafsirSadiResponse,
} from '../types/quran';
import { DependencyGraphCanvas } from './DependencyGraphCanvas';
import { TafsirSadiCard } from './TafsirSadiCard';
import { WordGrammarInspector } from './WordGrammarInspector';

export type DashboardLayoutMode = 'landscape' | 'portrait' | 'quarter';

interface MushafDashboardProps {
  chapters: Chapter[];
  reciters: ReciterProfile[];
  initialPage?: number;
  layoutMode?: DashboardLayoutMode;
  activePlayingAyahKey?: string | null;
  onOpenCreateRecitation: () => void;
}

type AnnotationTool = 'none' | 'pen' | 'highlighter' | 'hider' | 'eraser';
type NavMode = 'surah' | 'juz' | 'page';
type OptionalTabId = 'corpus-irab' | TafsirEditionId;
type InspectorTabId = 'translations' | OptionalTabId;
type RepeatCount = number | 'inf';

// Exact Madani Mushaf 15-line Juz start pages (Juz 1..30)
const JUZ_START_PAGES = [
  1, 22, 42, 62, 82, 102, 121, 142, 162, 182,
  201, 222, 242, 262, 282, 302, 322, 342, 362, 382,
  402, 422, 442, 462, 482, 502, 522, 542, 562, 582,
];

const TOOL_COLORS = [
  '#FACC15', // Classic Bright Yellow Highlighter
  '#B6CDA2', // Pistachio
  '#4ADE80', // Mint Green
  '#38BDF8', // Sky Blue
  '#F472B6', // Rose Pink
  '#FB923C', // Warm Orange
  '#C084FC', // Soft Violet
  '#DC2626', // Crimson Ink
];

const OPTIONAL_TABS_META: Array<{
  id: OptionalTabId;
  label: string;
  compactLabel: string;
  description: string;
}> = [
  {
    id: 'corpus-irab',
    label: "Corpus I'rab",
    compactLabel: "I'rab",
    description: 'Quran Corpus Word-by-Word Grammar & Morphology',
  },
  {
    id: 'saadi-ar',
    label: "Sa'di (AR)",
    compactLabel: "Sa'di AR",
    description: 'تفسير السعدي — تيسير الكريم الرحمن (عربي)',
  },
  {
    id: 'ibn-kathir-en',
    label: 'Ibn Kathir (EN)',
    compactLabel: 'Kathir EN',
    description: 'Tafsir Ibn Kathir — Darussalam Abridged (English)',
  },
  {
    id: 'ibn-kathir-ar',
    label: 'Ibn Kathir (AR)',
    compactLabel: 'Kathir AR',
    description: 'تفسير القرآن العظيم لابن كثير (عربي)',
  },
  {
    id: 'khulasa-en',
    label: 'Mukhtasar (EN)',
    compactLabel: 'Khulasa EN',
    description: 'Al-Mukhtasar / Khulasa Tafsir (English)',
  },
  {
    id: 'khulasa-ar',
    label: 'Mukhtasar (AR)',
    compactLabel: 'Khulasa AR',
    description: 'المختصر في تفسير القرآن الكريم — الخلاصة (عربي)',
  },
];

const DEFAULT_ENABLED_TABS: Record<OptionalTabId, boolean> = {
  'corpus-irab': true,
  'saadi-ar': true,
  'ibn-kathir-en': true,
  'ibn-kathir-ar': false,
  'khulasa-en': true,
  'khulasa-ar': false,
};

const TABS_STORAGE_KEY = 'bayan_enabled_tabs_v1';

function loadSavedTabSettings(): Record<OptionalTabId, boolean> {
  if (typeof window === 'undefined') return { ...DEFAULT_ENABLED_TABS };
  try {
    const raw = localStorage.getItem(TABS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ENABLED_TABS };
    const parsed = JSON.parse(raw) as Partial<Record<OptionalTabId, boolean>>;
    return { ...DEFAULT_ENABLED_TABS, ...parsed };
  } catch {
    return { ...DEFAULT_ENABLED_TABS };
  }
}

const loadedFontPages = new Set<number>();
let qbsmlRegistered = false;

function ensurePageFontStyle(pageNum: number): void {
  const styleId = `qcf-v4-style-${pageNum}`;
  if (document.getElementById(styleId)) return;
  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = `
    @font-face {
      font-family: 'QCF_V4_P${pageNum}';
      src: url('https://verses.quran.foundation/fonts/quran/hafs/v4/colrv1/woff2/p${pageNum}.woff2') format('woff2');
      font-display: swap;
    }
  `;
  document.head.appendChild(style);
}

function ensureQbsmlFontStyle(): void {
  if (qbsmlRegistered) return;
  qbsmlRegistered = true;
  const style = document.createElement('style');
  style.id = 'qcf-v4-qbsml-style';
  style.textContent = `
    @font-face {
      font-family: 'QCF4_QBSML';
      src: url('/api/fonts/qbsml.woff2') format('woff2');
      font-display: swap;
    }
  `;
  document.head.appendChild(style);
}

function cleanTranslationText(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/<sup[^>]*>(\d+)<\/sup>/gi, ' [$1]')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildSequentialWbwAudioUrl(surah: number, ayah: number, wordIdx: number): string {
  const sPad = String(surah).padStart(3, '0');
  const aPad = String(ayah).padStart(3, '0');
  const wPad = String(wordIdx).padStart(3, '0');
  return `https://audio.qurancdn.com/wbw/${sPad}_${aPad}_${wPad}.mp3`;
}

function buildPerAyahAudioUrl(baseUrl: string, surah: number, ayah: number): string {
  const clean = baseUrl.replace(/\/+$/, '');
  return `${clean}/${String(surah).padStart(3, '0')}${String(ayah).padStart(3, '0')}.mp3`;
}

function buildAyahSequence(
  from: { surah: number; ayah: number },
  to: { surah: number; ayah: number },
  chapters: Chapter[]
): Array<{ surah: number; ayah: number }> {
  const getCount = (s: number) => chapters.find((c) => c.id === s)?.verses_count || 286;
  let startS = Math.max(1, Math.min(114, from.surah));
  let startA = Math.max(1, Math.min(getCount(startS), from.ayah));
  let endS = Math.max(1, Math.min(114, to.surah));
  let endA = Math.max(1, Math.min(getCount(endS), to.ayah));

  if (endS < startS || (endS === startS && endA < startA)) {
    [startS, endS] = [endS, startS];
    [startA, endA] = [endA, startA];
  }

  const seq: Array<{ surah: number; ayah: number }> = [];
  for (let s = startS; s <= endS; s++) {
    const aStart = s === startS ? startA : 1;
    const aEnd = s === endS ? endA : getCount(s);
    for (let a = aStart; a <= aEnd; a++) {
      seq.push({ surah: s, ayah: a });
      if (seq.length >= 6236) return seq;
    }
  }
  return seq.length > 0 ? seq : [{ surah: startS, ayah: startA }];
}

interface LineWordEntry {
  verse: QuranVerse;
  word: QuranWord;
  verseWordIndex: number;
}

export const MushafDashboard: React.FC<MushafDashboardProps> = ({
  chapters,
  reciters,
  initialPage = 1,
  layoutMode = 'landscape',
  activePlayingAyahKey,
  onOpenCreateRecitation,
}) => {
  const [page, setPage] = useState<number>(initialPage);
  const [navMode, setNavMode] = useState<NavMode>('surah');
  const [verses, setVerses] = useState<QuranVerse[]>([]);
  const [loading, setLoading] = useState(true);

  const [v4FontReady, setV4FontReady] = useState<boolean>(loadedFontPages.has(page));
  const [tajweedEnabled, setTajweedEnabled] = useState(true);
  const [wbwOnMushaf, setWbwOnMushaf] = useState(false);

  // Dual-Layer Annotation Canvas State:
  // - highlightCanvasRef sits BEHIND text (z-[5]) so highlights never obscure Arabic letters
  // - inkCanvasRef sits ABOVE text (z-20) for Pen + opaque Black Hider, and receives pointer events
  const [activeTool, setActiveTool] = useState<AnnotationTool>('none');
  const [penColor, setPenColor] = useState('#FACC15');
  const [isDrawing, setIsDrawing] = useState(false);
  const highlightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [sheetSize, setSheetSize] = useState<{ width: number; height: number }>({
    width: 520,
    height: 640,
  });
  const pageAnnotationsRef = useRef<Map<number, { highlight?: string; ink?: string }>>(new Map());
  const prevPageRef = useRef<number>(page);

  // Selection, Dependency Graph & Tafsir/Grammar state
  const [selectedAyahKey, setSelectedAyahKey] = useState<string>('1:1');
  const [selectedWordIndex, setSelectedWordIndex] = useState<number | null>(null);
  const [ayahLing, setAyahLing] = useState<AyahLinguisticsResponse | null>(null);
  const [loadingLing, setLoadingLing] = useState(false);
  const [graphMaximized, setGraphMaximized] = useState(false);

  // Tab & Settings State
  const [enabledTabs, setEnabledTabs] = useState<Record<OptionalTabId, boolean>>(loadSavedTabSettings);
  const [activeTab, setActiveTab] = useState<InspectorTabId>('translations');
  const [showTabSettings, setShowTabSettings] = useState(false);

  // Generic Authentic Tafsir State (Ibn Kathir AR/EN, Al-Mukhtasar AR/EN)
  const [activeTafsirData, setActiveTafsirData] = useState<TafsirSadiResponse | null>(null);
  const [loadingEditionTafsir, setLoadingEditionTafsir] = useState(false);
  const [editionTafsirError, setEditionTafsirError] = useState<string | null>(null);
  const tafsirCacheRef = useRef<Map<string, TafsirSadiResponse>>(new Map());

  // Reciter Audio + Range & Dual Repeat Engine State (Default: Mishary Alafasy mp3q-123)
  const [selectedReciterId, setSelectedReciterId] = useState<string>('mp3q-123');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBufferingAudio, setIsBufferingAudio] = useState(false);
  const [audioStatusMsg, setAudioStatusMsg] = useState<string | null>(null);
  const [repeatStatusLabel, setRepeatStatusLabel] = useState<string | null>(null);

  const [customRangeActive, setCustomRangeActive] = useState(false);
  const [rangeFrom, setRangeFrom] = useState<{ surah: number; ayah: number }>({ surah: 1, ayah: 1 });
  const [rangeTo, setRangeTo] = useState<{ surah: number; ayah: number }>({ surah: 1, ayah: 1 });
  const [ayahRepeat, setAyahRepeat] = useState<RepeatCount>(1);
  const [rangeRepeat, setRangeRepeat] = useState<RepeatCount>(1);
  const [showRangePopover, setShowRangePopover] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const wordAudioRef = useRef<HTMLAudioElement | null>(null);
  const preloadAudioRef = useRef<HTMLAudioElement | null>(null);
  const timingsRef = useRef<AyahTiming[]>([]);
  const activePlayTargetRef = useRef<{ surah: number; ayah: number; reciterId: string } | null>(null);
  const surahVersesCacheRef = useRef<Map<number, QuranVerse[]>>(new Map());
  const isPlayingRef = useRef(false);
  const ayahRepeatRef = useRef<RepeatCount>(ayahRepeat);
  const rangeRepeatRef = useRef<RepeatCount>(rangeRepeat);
  const stepCompletingRef = useRef(false);
  const loopStateRef = useRef<{
    sequence: Array<{ surah: number; ayah: number }>;
    seqIdx: number;
    ayahIter: number;
    rangeIter: number;
    reciterId: string;
  } | null>(null);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    ayahRepeatRef.current = ayahRepeat;
  }, [ayahRepeat]);

  useEffect(() => {
    rangeRepeatRef.current = rangeRepeat;
  }, [rangeRepeat]);

  useEffect(() => {
    if (reciters.length > 0 && !reciters.some((r) => r.id === selectedReciterId)) {
      const preferred = reciters.find((r) => r.id === 'mp3q-123') || reciters[0];
      if (preferred) setSelectedReciterId(preferred.id);
    }
  }, [reciters, selectedReciterId]);

  useEffect(() => {
    if (activePlayingAyahKey) {
      setSelectedAyahKey(activePlayingAyahKey);
    }
  }, [activePlayingAyahKey]);

  // Persist tab settings
  useEffect(() => {
    try {
      localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(enabledTabs));
    } catch {
      // ignore storage errors
    }
    if (activeTab !== 'translations' && !enabledTabs[activeTab]) {
      setActiveTab('translations');
    }
  }, [enabledTabs, activeTab]);

  const [selectedSurahNum, selectedAyahNum] = selectedAyahKey.split(':').map(Number);

  // Sync range inputs to selected ayah automatically unless user explicitly picked a custom range
  useEffect(() => {
    if (!customRangeActive) {
      const s = selectedSurahNum || 1;
      const a = selectedAyahNum || 1;
      setRangeFrom({ surah: s, ayah: a });
      setRangeTo({ surah: s, ayah: a });
    }
  }, [selectedSurahNum, selectedAyahNum, customRangeActive]);

  // Fetch non-Sa'di authentic Tafsir editions when active
  useEffect(() => {
    if (
      layoutMode === 'quarter' ||
      activeTab === 'translations' ||
      activeTab === 'corpus-irab' ||
      activeTab === 'saadi-ar'
    ) {
      return;
    }

    const s = selectedSurahNum || 1;
    const a = selectedAyahNum || 1;
    const cacheKey = `${activeTab}:${s}:${a}`;
    const cached = tafsirCacheRef.current.get(cacheKey);
    if (cached) {
      setActiveTafsirData(cached);
      setEditionTafsirError(null);
      setLoadingEditionTafsir(false);
      return;
    }

    let cancelled = false;
    setLoadingEditionTafsir(true);
    setEditionTafsirError(null);
    fetch(`/api/tafsir/${activeTab}/${s}/${a}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json: TafsirSadiResponse) => {
        if (!cancelled) {
          tafsirCacheRef.current.set(cacheKey, json);
          setActiveTafsirData(json);
          setLoadingEditionTafsir(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setEditionTafsirError(err?.message || 'Failed to load Tafsir');
          setLoadingEditionTafsir(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedSurahNum, selectedAyahNum, layoutMode]);

  const activeChapter =
    chapters.find((c) => page >= c.pages[0] && page <= c.pages[1]) ||
    chapters[0] || {
      id: 1,
      revelation_place: 'makkah',
      revelation_order: 5,
      bismillah_pre: true,
      name_simple: 'Al-Fatihah',
      name_complex: 'Al-Fatihah',
      name_arabic: 'الفاتحة',
      verses_count: 7,
      pages: [1, 1],
    };

  const activeJuz = useMemo(() => {
    if (verses[0]?.juz_number) return verses[0].juz_number;
    let juz = 1;
    for (let i = 0; i < JUZ_START_PAGES.length; i++) {
      if (page >= JUZ_START_PAGES[i]) juz = i + 1;
    }
    return juz;
  }, [verses, page]);

  const selectedSurahChapter =
    chapters.find((c) => c.id === (selectedSurahNum || 1)) || activeChapter;

  useEffect(() => {
    if (layoutMode === 'quarter') return;
    ensureQbsmlFontStyle();
    ensurePageFontStyle(page);
    if (page > 1) ensurePageFontStyle(page - 1);
    if (page < 604) ensurePageFontStyle(page + 1);

    setV4FontReady(loadedFontPages.has(page));

    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts
        .load(`24px 'QCF_V4_P${page}'`)
        .then(() => {
          loadedFontPages.add(page);
          setV4FontReady(true);
        })
        .catch(() => {});

      document.fonts.load(`28px 'QCF4_QBSML'`).catch(() => {});
    }
  }, [page, layoutMode]);

  useEffect(() => {
    if (layoutMode === 'quarter') return;
    let cancelled = false;
    setLoading(true);
    fetch(`/api/mushaf/page/${page}`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) {
          const loadedVerses: QuranVerse[] = data.verses || [];
          setVerses(loadedVerses);
          setLoading(false);
          if (
            loadedVerses.length > 0 &&
            !isPlayingRef.current &&
            !loadedVerses.some((v) => v.verse_key === selectedAyahKey)
          ) {
            setSelectedAyahKey(loadedVerses[0].verse_key);
            setSelectedWordIndex(null);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, layoutMode]);

  useEffect(() => {
    let cancelled = false;
    const [s, a] = selectedAyahKey.split(':').map(Number);
    setLoadingLing(true);
    fetch(`/api/linguistics/ayah/${s || 1}/${a || 1}`)
      .then((r) => r.json())
      .then((json: AyahLinguisticsResponse) => {
        if (!cancelled) {
          setAyahLing(json);
          setLoadingLing(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingLing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedAyahKey]);

  const currentMushafVerse = useMemo(
    () => verses.find((v) => v.verse_key === selectedAyahKey),
    [verses, selectedAyahKey]
  );

  const sahihTranslationText = useMemo(() => {
    if (ayahLing?.sahihTranslation) return ayahLing.sahihTranslation;
    const fromVerse = currentMushafVerse?.translations?.find((t) => t.resource_id === 20)?.text;
    if (fromVerse) return cleanTranslationText(fromVerse);
    return cleanTranslationText(ayahLing?.verseTranslation);
  }, [ayahLing, currentMushafVerse]);

  const muhsinKhanTranslationText = useMemo(() => {
    if (ayahLing?.muhsinKhanTranslation) return ayahLing.muhsinKhanTranslation;
    const fromVerse = currentMushafVerse?.translations?.find((t) => t.resource_id === 203)?.text;
    if (fromVerse) return cleanTranslationText(fromVerse);
    return '';
  }, [ayahLing, currentMushafVerse]);

  // Authentic 15-line Madani Mushaf rows with strict sequential spoken-word indices
  const mushafLines = useMemo(() => {
    const byLine = new Map<number, LineWordEntry[]>();
    const surahHeaderAtLine = new Map<number, { chapter: Chapter; showBismillah: boolean }>();

    for (const v of verses) {
      const surahId = Number(v.verse_key.split(':')[0]);
      if (v.verse_number === 1 && v.words.length > 0) {
        const firstLine = v.words[0].line_number;
        const ch = chapters.find((c) => c.id === surahId);
        if (ch) {
          const showBismillah = surahId !== 1 && surahId !== 9;
          const headerLine = showBismillah ? Math.max(1, firstLine - 2) : Math.max(1, firstLine - 1);
          surahHeaderAtLine.set(headerLine, { chapter: ch, showBismillah });
        }
      }

      let wordCounter = 0;
      for (const w of v.words) {
        if (w.char_type_name === 'word') wordCounter++;
        const ln = w.line_number || 1;
        if (!byLine.has(ln)) byLine.set(ln, []);
        byLine.get(ln)!.push({
          verse: v,
          word: w,
          verseWordIndex: w.char_type_name === 'word' ? wordCounter : 0,
        });
      }
    }

    const lineNumbers = Array.from(
      new Set([...Array.from(byLine.keys()), ...Array.from(surahHeaderAtLine.keys())])
    ).sort((a, b) => a - b);

    return { byLine, surahHeaderAtLine, lineNumbers };
  }, [verses, chapters]);

  // Dynamically compute exact font size so ALL 15 lines + Surah banners fit inside the Mushaf box with ZERO scroll
  const mushafFontMetrics = useMemo(() => {
    let visualUnits = 0;
    let maxWordsInLine = 6;

    for (const ln of mushafLines.lineNumbers) {
      const header = mushafLines.surahHeaderAtLine.get(ln);
      if (header) {
        visualUnits += header.showBismillah ? 2.15 : 1.15;
      }
      const entries = mushafLines.byLine.get(ln) || [];
      if (entries.length > 0) {
        visualUnits += wbwOnMushaf ? 1.55 : 1.0;
        if (entries.length > maxWordsInLine) maxWordsInLine = entries.length;
      }
    }

    const units = Math.max(8, visualUnits);
    const availH = Math.max(200, sheetSize.height - 14);
    const availW = Math.max(200, sheetSize.width - 24);

    const perRowHeight = availH / units;
    const byHeight = Math.floor(perRowHeight * (wbwOnMushaf ? 0.44 : 0.6));
    const byWidth = Math.floor(availW / Math.max(15.5, maxWordsInLine * 1.48));

    const glyphPx = Math.max(11, Math.min(28, Math.min(byHeight, byWidth)));
    const headerPx = Math.max(11, Math.min(21, Math.floor(glyphPx * 0.85)));

    return { glyphPx, headerPx };
  }, [mushafLines, sheetSize, wbwOnMushaf]);

  // Dual-canvas persistence (highlight + ink) across page turns & resizes
  const saveCurrentCanvases = useCallback((targetPage: number) => {
    const hl = highlightCanvasRef.current;
    const ink = inkCanvasRef.current;
    if (!hl && !ink) return;
    try {
      const highlight = hl && hl.width > 0 && hl.height > 0 ? hl.toDataURL('image/png') : undefined;
      const inkData = ink && ink.width > 0 && ink.height > 0 ? ink.toDataURL('image/png') : undefined;
      pageAnnotationsRef.current.set(targetPage, { highlight, ink: inkData });
    } catch {
      // ignore
    }
  }, []);

  const restoreCanvasLayer = (canvas: HTMLCanvasElement | null, w: number, h: number, dataUrl?: string) => {
    if (!canvas) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (dataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        ctx.restore();
      };
      img.src = dataUrl;
    }
  };

  const restoreCanvasesForPage = useCallback((targetPage: number) => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const w = sheet.clientWidth;
    const h = sheet.clientHeight;
    if (w <= 0 || h <= 0) return;

    const saved = pageAnnotationsRef.current.get(targetPage);
    restoreCanvasLayer(highlightCanvasRef.current, w, h, saved?.highlight);
    restoreCanvasLayer(inkCanvasRef.current, w, h, saved?.ink);
  }, []);

  useEffect(() => {
    if (layoutMode === 'quarter') return;
    if (prevPageRef.current !== page) {
      saveCurrentCanvases(prevPageRef.current);
      prevPageRef.current = page;
    }
    restoreCanvasesForPage(page);
  }, [page, layoutMode, saveCurrentCanvases, restoreCanvasesForPage]);

  useEffect(() => {
    if (layoutMode === 'quarter') return;
    const sheet = sheetRef.current;
    if (!sheet || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      setSheetSize({
        width: sheet.clientWidth,
        height: sheet.clientHeight,
      });
      saveCurrentCanvases(prevPageRef.current);
      restoreCanvasesForPage(prevPageRef.current);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(sheet);
    return () => ro.disconnect();
  }, [layoutMode, saveCurrentCanvases, restoreCanvasesForPage]);

  const getPointerCoords = (e: React.PointerEvent<HTMLCanvasElement>, canvas: HTMLCanvasElement) => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTool === 'none') return;
    const inkCanvas = inkCanvasRef.current;
    const hlCanvas = highlightCanvasRef.current;
    if (!inkCanvas || !hlCanvas) return;

    inkCanvas.setPointerCapture(e.pointerId);
    setIsDrawing(true);

    const { x, y } = getPointerCoords(e, inkCanvas);
    const hlCtx = hlCanvas.getContext('2d');
    const inkCtx = inkCanvas.getContext('2d');

    if (activeTool === 'highlighter' && hlCtx) {
      hlCtx.save();
      hlCtx.beginPath();
      hlCtx.moveTo(x, y);
      hlCtx.lineCap = 'round';
      hlCtx.lineJoin = 'round';
      hlCtx.globalCompositeOperation = 'source-over';
      hlCtx.globalAlpha = 0.55;
      hlCtx.strokeStyle = penColor;
      hlCtx.lineWidth = 22;
    } else if (activeTool === 'pen' && inkCtx) {
      inkCtx.save();
      inkCtx.beginPath();
      inkCtx.moveTo(x, y);
      inkCtx.lineCap = 'round';
      inkCtx.lineJoin = 'round';
      inkCtx.globalCompositeOperation = 'source-over';
      inkCtx.globalAlpha = 1;
      inkCtx.strokeStyle = penColor;
      inkCtx.lineWidth = 3;
    } else if (activeTool === 'hider' && inkCtx) {
      inkCtx.save();
      inkCtx.beginPath();
      inkCtx.moveTo(x, y);
      inkCtx.lineCap = 'round';
      inkCtx.lineJoin = 'round';
      inkCtx.globalCompositeOperation = 'source-over';
      inkCtx.globalAlpha = 1;
      inkCtx.strokeStyle = '#000000';
      inkCtx.lineWidth = 34;
    } else if (activeTool === 'eraser') {
      for (const ctx of [hlCtx, inkCtx]) {
        if (!ctx) continue;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalCompositeOperation = 'destination-out';
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(0,0,0,1)';
        ctx.lineWidth = 28;
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing || activeTool === 'none') return;
    const inkCanvas = inkCanvasRef.current;
    const hlCanvas = highlightCanvasRef.current;
    if (!inkCanvas || !hlCanvas) return;

    const { x, y } = getPointerCoords(e, inkCanvas);
    const hlCtx = hlCanvas.getContext('2d');
    const inkCtx = inkCanvas.getContext('2d');

    if (activeTool === 'highlighter' && hlCtx) {
      hlCtx.lineTo(x, y);
      hlCtx.stroke();
    } else if ((activeTool === 'pen' || activeTool === 'hider') && inkCtx) {
      inkCtx.lineTo(x, y);
      inkCtx.stroke();
    } else if (activeTool === 'eraser') {
      if (hlCtx) {
        hlCtx.lineTo(x, y);
        hlCtx.stroke();
      }
      if (inkCtx) {
        inkCtx.lineTo(x, y);
        inkCtx.stroke();
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    setIsDrawing(false);
    const inkCanvas = inkCanvasRef.current;
    const hlCanvas = highlightCanvasRef.current;
    hlCanvas?.getContext('2d')?.restore();
    inkCanvas?.getContext('2d')?.restore();
    if (inkCanvas && inkCanvas.hasPointerCapture(e.pointerId)) {
      inkCanvas.releasePointerCapture(e.pointerId);
    }
    saveCurrentCanvases(page);
  };

  const clearCanvas = () => {
    for (const c of [highlightCanvasRef.current, inkCanvasRef.current]) {
      if (!c) continue;
      const ctx = c.getContext('2d');
      if (!ctx) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.restore();
    }
    pageAnnotationsRef.current.delete(page);
  };

  const playWordClip = (surah: number, ayah: number, wordIdx: number, fallbackUrl?: string | null) => {
    const url =
      surah > 0 && ayah > 0 && wordIdx > 0
        ? buildSequentialWbwAudioUrl(surah, ayah, wordIdx)
        : fallbackUrl;
    if (!url) return;
    if (wordAudioRef.current) {
      wordAudioRef.current.pause();
    }
    const audio = new Audio(url);
    wordAudioRef.current = audio;
    audio.play().catch(() => {});
  };

  const computeProportionalTimings = (
    surahNum: number,
    surahVerses: QuranVerse[],
    durationSec: number
  ): AyahTiming[] => {
    if (!surahVerses.length || !durationSec || isNaN(durationSec)) return [];
    const totalChars = surahVerses.reduce((sum, v) => {
      const txt = v.words.map((w) => w.text_uthmani).join(' ');
      return sum + Math.max(8, txt.length);
    }, 0);
    const introOffset = surahNum !== 1 && surahNum !== 9 ? Math.min(4, durationSec * 0.02) : 0;
    const usableDuration = Math.max(1, durationSec - introOffset);
    let cursor = introOffset;

    return surahVerses.map((v) => {
      const txtLen = Math.max(8, v.words.map((w) => w.text_uthmani).join(' ').length);
      const span = (txtLen / totalChars) * usableDuration;
      const startTimeMs = Math.round(cursor * 1000);
      cursor += span;
      const endTimeMs = Math.round(cursor * 1000);
      return {
        ayah: v.verse_number,
        startTimeMs,
        endTimeMs,
        precision: 'proportional',
      };
    });
  };

  const formatRepeatProgress = useCallback(() => {
    const st = loopStateRef.current;
    if (!st) return null;
    const ar = ayahRepeatRef.current;
    const rr = rangeRepeatRef.current;
    const parts: string[] = [];
    if (ar !== 1) {
      parts.push(`Ayah ${st.ayahIter}/${ar === 'inf' ? '∞' : ar}`);
    }
    if (st.sequence.length > 1) {
      parts.push(`${st.seqIdx + 1}/${st.sequence.length}`);
    }
    if (rr !== 1) {
      parts.push(`Loop ${st.rangeIter}/${rr === 'inf' ? '∞' : rr}`);
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  }, []);

  const syncPageIfNeeded = useCallback(
    async (s: number, a: number) => {
      if (layoutMode === 'quarter') return;
      let list = surahVersesCacheRef.current.get(s);
      if (!list) {
        try {
          const r = await fetch(`/api/surah/${s}/verses`);
          const d = await r.json();
          list = d.verses || [];
          surahVersesCacheRef.current.set(s, list!);
        } catch {
          return;
        }
      }
      const match = list?.find((v) => v.verse_number === a);
      if (match?.page_number) {
        setPage((prev) => (prev === match.page_number ? prev : match.page_number));
      }
    },
    [layoutMode]
  );

  const playSingleAyahRef = useRef<(s: number, a: number, reciterIdOverride?: string) => Promise<void>>(
    async () => {}
  );

  const advancePlaybackLoop = useCallback(() => {
    const st = loopStateRef.current;
    if (!st) {
      setIsPlaying(false);
      setRepeatStatusLabel(null);
      return;
    }

    const maxAyahIter = ayahRepeatRef.current;
    const maxRangeIter = rangeRepeatRef.current;

    // 1. Repeat current Ayah if needed
    if (maxAyahIter === 'inf' || st.ayahIter < maxAyahIter) {
      st.ayahIter += 1;
      const cur = st.sequence[st.seqIdx];
      playSingleAyahRef.current(cur.surah, cur.ayah, st.reciterId);
      return;
    }

    // 2. Advance to next Ayah in range
    if (st.seqIdx + 1 < st.sequence.length) {
      st.seqIdx += 1;
      st.ayahIter = 1;
      const next = st.sequence[st.seqIdx];
      playSingleAyahRef.current(next.surah, next.ayah, st.reciterId);
      return;
    }

    // 3. Repeat entire range if needed
    if (maxRangeIter === 'inf' || st.rangeIter < maxRangeIter) {
      st.rangeIter += 1;
      st.seqIdx = 0;
      st.ayahIter = 1;
      const first = st.sequence[0];
      playSingleAyahRef.current(first.surah, first.ayah, st.reciterId);
      return;
    }

    // 4. Finished all repeats
    audioRef.current?.pause();
    setIsPlaying(false);
    setRepeatStatusLabel(null);
    loopStateRef.current = null;
  }, []);

  const playSurahAyah = useCallback(
    async (s: number, a: number, reciterIdOverride?: string) => {
      const chosenId = reciterIdOverride || selectedReciterId;
      const reciter = reciters.find((r) => r.id === chosenId) || reciters[0];
      if (!reciter) {
        setAudioStatusMsg('Loading reciters…');
        return;
      }

      stepCompletingRef.current = false;
      setAudioStatusMsg(null);
      setSelectedAyahKey(`${s}:${a}`);
      setRepeatStatusLabel(formatRepeatProgress());
      syncPageIfNeeded(s, a);

      // Path A: Exact EveryAyah Per-Ayah MP3 (Zero drift, instant load, crisp onended loop)
      if (reciter.ayahAudioBaseUrl) {
        setIsBufferingAudio(true);
        const ayahUrl = buildPerAyahAudioUrl(reciter.ayahAudioBaseUrl, s, a);
        const existingAudio = audioRef.current;
        if (existingAudio) {
          existingAudio.pause();
          existingAudio.onloadedmetadata = null;
          existingAudio.ontimeupdate = null;
          existingAudio.onended = null;
          existingAudio.onerror = null;
        }

        activePlayTargetRef.current = { surah: s, ayah: a, reciterId: reciter.id };
        const audio = new Audio(ayahUrl);
        audio.preload = 'auto';
        audioRef.current = audio;

        audio.onloadedmetadata = () => {
          setIsBufferingAudio(false);
          audio
            .play()
            .then(() => {
              setIsPlaying(true);
              // Preload next ayah if in sequence
              const st = loopStateRef.current;
              if (st && preloadAudioRef.current) {
                const nextItem = st.sequence[st.seqIdx + 1] || st.sequence[0];
                if (nextItem) {
                  preloadAudioRef.current.src = buildPerAyahAudioUrl(
                    reciter.ayahAudioBaseUrl!,
                    nextItem.surah,
                    nextItem.ayah
                  );
                }
              }
            })
            .catch(() => {
              setIsPlaying(false);
              setAudioStatusMsg('Browser blocked playback — click Play again.');
            });
        };

        audio.onended = () => {
          if (stepCompletingRef.current) return;
          stepCompletingRef.current = true;
          advancePlaybackLoop();
        };

        audio.onerror = () => {
          setIsBufferingAudio(false);
          setIsPlaying(false);
          setAudioStatusMsg(`Unable to stream audio from ${reciter.name}.`);
        };
        return;
      }

      // Path B: Exact MS Timings on MP3Quran Surah Stream (e.g. Ahmad Al-Nafis mp3q-259)
      setIsBufferingAudio(true);
      const paddedSurah = String(s).padStart(3, '0');
      const cleanServer = reciter.serverUrl.replace(/\/+$/, '');
      const audioUrl = `${cleanServer}/${paddedSurah}.mp3`;

      const prevTarget = activePlayTargetRef.current;
      const existingAudio = audioRef.current;
      if (
        existingAudio &&
        prevTarget &&
        prevTarget.surah === s &&
        prevTarget.reciterId === reciter.id &&
        existingAudio.src === audioUrl &&
        timingsRef.current.length > 0 &&
        existingAudio.readyState >= 1
      ) {
        const entry = timingsRef.current.find((t) => t.ayah === a);
        if (entry) {
          existingAudio.currentTime = entry.startTimeMs / 1000;
        }
        activePlayTargetRef.current = { surah: s, ayah: a, reciterId: reciter.id };
        try {
          await existingAudio.play();
          setIsPlaying(true);
          setIsBufferingAudio(false);
          return;
        } catch {
          // continue to reload
        }
      }

      if (existingAudio) {
        existingAudio.pause();
        existingAudio.onloadedmetadata = null;
        existingAudio.ontimeupdate = null;
        existingAudio.onended = null;
        existingAudio.onerror = null;
      }

      try {
        const [timingRes, surahVerses] = await Promise.all([
          reciter.hasExactAyahTiming && reciter.timingReadId
            ? fetch(`/api/recitations/timing/${reciter.timingReadId}/${s}`)
                .then((r) => r.json())
                .catch(() => ({ timings: [] }))
            : Promise.resolve({ timings: [] }),
          surahVersesCacheRef.current.has(s)
            ? Promise.resolve(surahVersesCacheRef.current.get(s)!)
            : fetch(`/api/surah/${s}/verses`)
                .then((r) => r.json())
                .then((d) => {
                  const list: QuranVerse[] = d.verses || [];
                  surahVersesCacheRef.current.set(s, list);
                  return list;
                })
                .catch(() => [] as QuranVerse[]),
        ]);

        const loadedTimings: AyahTiming[] = Array.isArray(timingRes?.timings)
          ? timingRes.timings
          : [];
        timingsRef.current = loadedTimings;
        activePlayTargetRef.current = { surah: s, ayah: a, reciterId: reciter.id };

        const audio = new Audio(audioUrl);
        audio.preload = 'auto';
        audioRef.current = audio;

        audio.onloadedmetadata = () => {
          if (timingsRef.current.length === 0 && audio.duration) {
            timingsRef.current = computeProportionalTimings(s, surahVerses, audio.duration);
          }
          const target = activePlayTargetRef.current;
          if (target) {
            const entry = timingsRef.current.find((t) => t.ayah === target.ayah);
            if (entry) {
              audio.currentTime = entry.startTimeMs / 1000;
            }
          }
          setIsBufferingAudio(false);
          audio
            .play()
            .then(() => setIsPlaying(true))
            .catch(() => {
              setIsPlaying(false);
              setAudioStatusMsg('Browser blocked playback — click Play again.');
            });
        };

        audio.ontimeupdate = () => {
          if (stepCompletingRef.current) return;
          const target = activePlayTargetRef.current;
          if (!target || !timingsRef.current.length) return;
          const entry = timingsRef.current.find((t) => t.ayah === target.ayah);
          if (!entry) return;
          const currMs = audio.currentTime * 1000;

          if (currMs >= entry.endTimeMs - 90) {
            stepCompletingRef.current = true;
            advancePlaybackLoop();
          }
        };

        audio.onended = () => {
          if (stepCompletingRef.current) return;
          stepCompletingRef.current = true;
          advancePlaybackLoop();
        };

        audio.onerror = () => {
          setIsBufferingAudio(false);
          setIsPlaying(false);
          setAudioStatusMsg(`Unable to stream audio from ${reciter.name}.`);
        };
      } catch {
        setIsBufferingAudio(false);
        setIsPlaying(false);
        setAudioStatusMsg('Failed to initialize recitation audio.');
      }
    },
    [reciters, selectedReciterId, formatRepeatProgress, syncPageIfNeeded, advancePlaybackLoop]
  );

  useEffect(() => {
    playSingleAyahRef.current = playSurahAyah;
  }, [playSurahAyah]);

  const startRangePlayback = useCallback(
    (reciterIdOverride?: string) => {
      const from = customRangeActive
        ? rangeFrom
        : { surah: selectedSurahNum || 1, ayah: selectedAyahNum || 1 };
      const to = customRangeActive
        ? rangeTo
        : { surah: selectedSurahNum || 1, ayah: selectedAyahNum || 1 };
      const sequence = buildAyahSequence(from, to, chapters);
      const chosenId = reciterIdOverride || selectedReciterId;

      loopStateRef.current = {
        sequence,
        seqIdx: 0,
        ayahIter: 1,
        rangeIter: 1,
        reciterId: chosenId,
      };
      setShowRangePopover(false);
      playSurahAyah(sequence[0].surah, sequence[0].ayah, chosenId);
    },
    [customRangeActive, rangeFrom, rangeTo, selectedSurahNum, selectedAyahNum, chapters, selectedReciterId, playSurahAyah]
  );

  const togglePlaySelectedAyah = () => {
    if (isPlaying && audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else if (loopStateRef.current && audioRef.current && audioRef.current.src) {
      // Resume if paused mid-sequence
      audioRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => startRangePlayback());
    } else {
      startRangePlayback();
    }
  };

  const handleReciterChange = (newReciterId: string) => {
    setSelectedReciterId(newReciterId);
    if (loopStateRef.current) {
      loopStateRef.current.reciterId = newReciterId;
    }
    if (isPlayingRef.current) {
      playSurahAyah(selectedSurahNum || 1, selectedAyahNum || 1, newReciterId);
    }
  };

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      wordAudioRef.current?.pause();
    };
  }, []);

  const currentReciter = useMemo(
    () => reciters.find((r) => r.id === selectedReciterId) || reciters[0],
    [reciters, selectedReciterId]
  );

  const visibleOptionalTabs = useMemo(
    () => OPTIONAL_TABS_META.filter((t) => enabledTabs[t.id]),
    [enabledTabs]
  );

  // Reusable Panel: Full-Page KFGQPC V4 Mushaf Card
  const renderMushafCard = (compactHeader = false) => (
    <section className="min-w-0 w-full h-full min-h-0 relative rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] p-2 sm:p-2.5 shadow-2xl flex flex-col overflow-hidden">
      {/* Fixed-Height Single-Line Mushaf Header Bar with Surah / Juz / Page Selector */}
      <div
        dir="rtl"
        className="h-[38px] shrink-0 flex items-center justify-between gap-1.5 pb-1.5 mb-1 border-b border-[#B6CDA2]/40 text-xs text-stone-900 overflow-hidden whitespace-nowrap"
      >
        <div className="flex items-center gap-1 min-w-0">
          {/* Nav Mode Selector: Surah | Juz | Page */}
          <select
            aria-label="طريقة التصفح · Navigate by"
            value={navMode}
            onChange={(e) => setNavMode(e.target.value as NavMode)}
            className="bg-[#EEF4DF] text-stone-900 border border-[#B6CDA2] rounded-lg px-1.5 py-1 text-[10.5px] font-bold focus:outline-none shrink-0"
          >
            <option value="surah">سورة · Surah</option>
            <option value="juz">جزء · Juz</option>
            <option value="page">صفحة · Page</option>
          </select>

          {/* Dynamic Scrollable Jump Selector */}
          {navMode === 'surah' && (
            <select
              aria-label="اختر السورة"
              value={activeChapter.id}
              onChange={(e) => {
                const ch = chapters.find((c) => c.id === Number(e.target.value));
                if (ch) setPage(ch.pages[0]);
              }}
              className={`${
                compactHeader ? 'w-[100px]' : 'w-[145px]'
              } truncate bg-white text-stone-900 border border-[#B6CDA2] rounded-lg px-1.5 py-1 text-[11px] font-bold focus:outline-none shrink-0`}
            >
              {chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.id}. {ch.name_arabic} ({ch.name_simple})
                </option>
              ))}
            </select>
          )}

          {navMode === 'juz' && (
            <select
              aria-label="اختر الجزء"
              value={activeJuz}
              onChange={(e) => {
                const j = Number(e.target.value);
                const startPg = JUZ_START_PAGES[j - 1];
                if (startPg) setPage(startPg);
              }}
              className={`${
                compactHeader ? 'w-[100px]' : 'w-[145px]'
              } truncate bg-white text-stone-900 border border-[#B6CDA2] rounded-lg px-1.5 py-1 text-[11px] font-bold focus:outline-none shrink-0`}
            >
              {JUZ_START_PAGES.map((pg, idx) => (
                <option key={idx + 1} value={idx + 1}>
                  الجزء {idx + 1} · Juz {idx + 1} (p.{pg})
                </option>
              ))}
            </select>
          )}

          {navMode === 'page' && (
            <select
              aria-label="اختر الصفحة"
              value={page}
              onChange={(e) => setPage(Number(e.target.value))}
              className={`${
                compactHeader ? 'w-[100px]' : 'w-[145px]'
              } truncate bg-white text-stone-900 border border-[#B6CDA2] rounded-lg px-1.5 py-1 text-[11px] font-bold focus:outline-none shrink-0`}
            >
              {Array.from({ length: 604 }, (_, idx) => idx + 1).map((pg) => (
                <option key={pg} value={pg}>
                  صفحة {pg} · Page {pg}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setWbwOnMushaf((v) => !v)}
            title="إظهار الترجمة كلمة بكلمة أسفل كلمات المصحف · Toggle Word-to-Word under Mushaf"
            className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-lg border text-[10px] font-bold transition-colors shrink-0 ${
              wbwOnMushaf
                ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                : 'bg-white border-[#B6CDA2]/70 text-stone-800 hover:bg-[#B6CDA2]/20'
            }`}
          >
            <Languages className="w-3 h-3" />
            <span>WBW</span>
          </button>

          <button
            type="button"
            onClick={() => setTajweedEnabled((t) => !t)}
            className={`px-1.5 py-1 rounded-lg border text-[10px] font-bold transition-colors shrink-0 ${
              tajweedEnabled
                ? 'bg-emerald-800 border-emerald-800 text-white'
                : 'bg-white border-[#B6CDA2]/70 text-stone-700'
            }`}
          >
            تجويد
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0" dir="ltr">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            aria-label="Previous Mushaf Page"
            className="p-1 rounded-lg border border-[#B6CDA2] bg-white text-stone-900 hover:bg-[#B6CDA2]/25 disabled:opacity-40"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono-tabular text-[11px] font-bold text-stone-900 w-[56px] text-center">
            {page}/604
          </span>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(604, p + 1))}
            disabled={page >= 604}
            aria-label="Next Mushaf Page"
            className="p-1 rounded-lg border border-[#B6CDA2] bg-white text-stone-900 hover:bg-[#B6CDA2]/25 disabled:opacity-40"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Mushaf Sheet Frame — Fits Whole Page Without Scrolling */}
      <div
        ref={sheetRef}
        className="mushaf-sheet relative flex-1 min-h-0 w-full rounded-xl border border-[#B6CDA2]/60 bg-[#FCF9F0] px-2.5 sm:px-4 py-1 flex flex-col justify-between overflow-hidden"
      >
        {/* LAYER 1 (z-[5], BEHIND Arabic text): Translucent Highlighter Ink Canvas */}
        <canvas
          ref={highlightCanvasRef}
          className="absolute inset-0 z-[5] pointer-events-none"
        />

        {/* LAYER 3 (z-20, ABOVE Arabic text): Opaque Pen & Black Hider Canvas + Pointer Capture */}
        <canvas
          ref={inkCanvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`absolute inset-0 z-20 ${
            activeTool !== 'none'
              ? 'cursor-crosshair pointer-events-auto touch-none'
              : 'pointer-events-none'
          }`}
        />

        {/* LAYER 2 (z-10): Crisp Mushaf Arabic Text */}
        {loading ? (
          <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-2 text-stone-600">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-700" />
            <span className="text-xs font-medium">جاري تحميل صفحة المصحف…</span>
          </div>
        ) : (
          <div
            dir="rtl"
            className={`relative z-10 flex-1 min-h-0 flex flex-col ${
              page <= 2 ? 'justify-center gap-2' : 'justify-evenly'
            } ${tajweedEnabled ? 'tajweed-enabled' : ''}`}
          >
            {mushafLines.lineNumbers.map((lineNum) => {
              const headerMeta = mushafLines.surahHeaderAtLine.get(lineNum);
              const lineEntries = mushafLines.byLine.get(lineNum) || [];
              const isShortCenteredLine = page <= 2 || lineEntries.length <= 4;

              return (
                <React.Fragment key={lineNum}>
                  {headerMeta && (
                    <div className="shrink-0 space-y-0.5 my-0.5">
                      <div
                        style={{ fontSize: `${mushafFontMetrics.headerPx}px` }}
                        className="py-0.5 px-2.5 rounded-lg border border-[#B6CDA2] bg-[#EFE6CE] text-center font-quran font-bold text-stone-900 leading-snug"
                      >
                        سُورَةُ {headerMeta.chapter.name_arabic}
                      </div>
                      {headerMeta.showBismillah && (
                        <div
                          style={{ fontSize: `${mushafFontMetrics.headerPx}px` }}
                          className="text-center font-quran text-stone-900 leading-tight"
                        >
                          بِسْمِ اللَّهِ الرَّحْمَـٰنِ الرَّحِيمِ
                        </div>
                      )}
                    </div>
                  )}

                  {lineEntries.length > 0 && (
                    <div
                      className={`flex flex-nowrap items-center ${
                        isShortCenteredLine
                          ? 'justify-center gap-x-[1.6cqw]'
                          : 'justify-between gap-x-[0.25cqw]'
                      } border-b border-stone-300/30 last:border-b-0 min-w-0`}
                    >
                      {lineEntries.map(({ verse, word, verseWordIndex }) => {
                        const isAyahSelected = selectedAyahKey === verse.verse_key;
                        const isWordSelected =
                          isAyahSelected &&
                          verseWordIndex > 0 &&
                          selectedWordIndex === verseWordIndex;
                        const wordPage = word.v2_page || page;
                        const canRenderV4Glyph =
                          tajweedEnabled && v4FontReady && Boolean(word.code_v2);

                        if (word.char_type_name === 'end') {
                          return (
                            <button
                              key={word.id}
                              type="button"
                              onClick={() => {
                                setSelectedAyahKey(verse.verse_key);
                                setSelectedWordIndex(null);
                              }}
                              className={`inline-flex items-center justify-center px-0.5 rounded-full shrink-0 transition-colors ${
                                isAyahSelected
                                  ? 'ring-2 ring-emerald-700 bg-[#B6CDA2]/45'
                                  : 'hover:bg-[#B6CDA2]/25'
                              }`}
                            >
                              {canRenderV4Glyph ? (
                                <span
                                  style={{
                                    fontFamily: `'QCF_V4_P${wordPage}', 'Amiri Quran', serif`,
                                    fontSize: `${mushafFontMetrics.glyphPx}px`,
                                  }}
                                  className="leading-[1.15] text-stone-900"
                                >
                                  {word.code_v2}
                                </span>
                              ) : (
                                <span
                                  style={{
                                    fontSize: `${Math.max(11, mushafFontMetrics.glyphPx - 3)}px`,
                                  }}
                                  className="font-quran text-[#8E651C]"
                                >
                                  ۝{verse.verse_number}
                                </span>
                              )}
                            </button>
                          );
                        }

                        const wbwText = word.translation?.text?.trim();
                        const [vSurah, vAyah] = verse.verse_key.split(':').map(Number);

                        return (
                          <button
                            key={word.id}
                            type="button"
                            onClick={() => {
                              setSelectedAyahKey(verse.verse_key);
                              setSelectedWordIndex(verseWordIndex || null);
                              if (wbwOnMushaf && verseWordIndex > 0) {
                                playWordClip(vSurah, vAyah, verseWordIndex);
                              }
                            }}
                            title={wbwText || word.text_uthmani}
                            className={`inline-flex flex-col items-center px-0.5 rounded transition-colors min-w-0 ${
                              isWordSelected
                                ? 'bg-[#B6CDA2]/70 ring-1 ring-emerald-800'
                                : isAyahSelected
                                  ? 'bg-[#B6CDA2]/30'
                                  : 'hover:bg-stone-200/40'
                            }`}
                          >
                            {canRenderV4Glyph ? (
                              <span
                                style={{
                                  fontFamily: `'QCF_V4_P${wordPage}', 'Amiri Quran', serif`,
                                  fontSize: `${mushafFontMetrics.glyphPx}px`,
                                }}
                                className="leading-[1.2] text-stone-900 whitespace-nowrap"
                              >
                                {word.code_v2}
                              </span>
                            ) : (
                              <span
                                style={{ fontSize: `${mushafFontMetrics.glyphPx}px` }}
                                className="font-quran leading-[1.2] text-stone-900 whitespace-nowrap"
                              >
                                {word.text_uthmani}
                              </span>
                            )}
                            {wbwOnMushaf && wbwText && (
                              <span
                                dir="ltr"
                                className="text-[8px] leading-[1.05] font-sans font-semibold text-emerald-900 max-w-[54px] truncate"
                              >
                                {wbwText}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );

  // Reusable Panel: Top Annotation & Create Recitation Toolbar
  const renderAnnotationToolbar = (compact = false) => (
    <div
      dir="rtl"
      className={`${
        compact ? 'h-[36px] px-1.5 mb-1.5' : 'h-[42px] px-2.5'
      } shrink-0 w-full min-w-0 flex items-center justify-between gap-1.5 rounded-xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 shadow-lg overflow-x-auto custom-scrollbar whitespace-nowrap`}
    >
      <button
        type="button"
        onClick={onOpenCreateRecitation}
        className={`${
          compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'
        } font-bold rounded-lg bg-[#B6CDA2] text-black hover:bg-[#a3be8c] transition-colors shadow-xs whitespace-nowrap shrink-0`}
      >
        {compact ? 'إنشاء تلاوة' : 'إنشاء تلاوة · Create Recitation'}
      </button>

      <div className="flex items-center gap-1 shrink-0">
        <div className="flex items-center gap-0.5 bg-white p-0.5 rounded-lg border border-[#B6CDA2]/60 shadow-2xs shrink-0">
          <button
            type="button"
            onClick={() => setActiveTool('none')}
            title="Select Ayah / Cursor Mode"
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors flex items-center gap-1 whitespace-nowrap ${
              activeTool === 'none'
                ? 'bg-[#B6CDA2] text-black'
                : 'text-stone-700 hover:bg-stone-100'
            }`}
          >
            <MousePointer className="w-3 h-3" />
            {!compact && <span>Select</span>}
          </button>

          <button
            type="button"
            onClick={() => setActiveTool(activeTool === 'pen' ? 'none' : 'pen')}
            title="Ink Pen"
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors flex items-center gap-1 whitespace-nowrap ${
              activeTool === 'pen'
                ? 'bg-[#B6CDA2] text-black'
                : 'text-stone-700 hover:bg-stone-100'
            }`}
          >
            <PenTool className="w-3 h-3" />
            {!compact && <span>Pen</span>}
          </button>

          <button
            type="button"
            onClick={() => setActiveTool(activeTool === 'highlighter' ? 'none' : 'highlighter')}
            title="Highlighter (Behind Text)"
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors flex items-center gap-1 whitespace-nowrap ${
              activeTool === 'highlighter'
                ? 'bg-amber-300 text-black'
                : 'text-stone-700 hover:bg-stone-100'
            }`}
          >
            <Highlighter className="w-3 h-3" />
            {!compact && <span>Highlighter</span>}
          </button>

          <button
            type="button"
            onClick={() => setActiveTool(activeTool === 'hider' ? 'none' : 'hider')}
            title="Solid Black Cover (Hide Ayah for Memorization)"
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors flex items-center gap-1 whitespace-nowrap ${
              activeTool === 'hider'
                ? 'bg-stone-900 text-white'
                : 'text-stone-700 hover:bg-stone-100'
            }`}
          >
            <EyeOff className="w-3 h-3" />
            {!compact && <span>Hide Ayah</span>}
          </button>

          <button
            type="button"
            onClick={() => setActiveTool(activeTool === 'eraser' ? 'none' : 'eraser')}
            title="Eraser"
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors flex items-center gap-1 whitespace-nowrap ${
              activeTool === 'eraser'
                ? 'bg-[#B6CDA2] text-black'
                : 'text-stone-700 hover:bg-stone-100'
            }`}
          >
            <Eraser className="w-3 h-3" />
            {!compact && <span>Eraser</span>}
          </button>

          <button
            type="button"
            onClick={clearCanvas}
            title="Clear Page Ink & Highlights"
            className="p-0.5 rounded text-red-700 hover:bg-red-50 shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>

        <div className="flex items-center gap-1 bg-white px-1 py-0.5 rounded-lg border border-[#B6CDA2]/60 shrink-0">
          {TOOL_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Color ${c}`}
              onClick={() => setPenColor(c)}
              className={`w-3 h-3 rounded-full border transition-transform ${
                penColor === c
                  ? 'scale-125 border-stone-900 ring-1 ring-stone-900'
                  : 'border-stone-300'
              }`}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
      </div>
    </div>
  );

  // Reusable Panel: Dependency Graph Card (with Full-Screen Quran Corpus I'rab Table)
  const renderDependencyGraphCard = (containerClassName: string, showQuickAyahNav = false) => {
    if (graphMaximized) {
      return (
        <div className="fixed inset-2.5 sm:inset-5 z-50 rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] p-2.5 sm:p-3.5 shadow-2xl flex flex-col gap-2.5 overflow-hidden">
          <div className="h-[52%] min-h-[250px] shrink-0 w-full min-w-0">
            {loadingLing && !ayahLing ? (
              <div className="h-full flex items-center justify-center gap-2 text-stone-500 text-xs bg-white rounded-xl border border-[#B6CDA2]/40">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                <span>Loading dependency graphs…</span>
              </div>
            ) : ayahLing ? (
              <DependencyGraphCanvas
                graphs={ayahLing.graphs}
                words={ayahLing.words}
                ayahKey={selectedAyahKey}
                selectedWordIndex={selectedWordIndex}
                onSelectWord={(idx) => setSelectedWordIndex(idx)}
                isMaximized={true}
                onToggleMaximize={() => setGraphMaximized(false)}
              />
            ) : null}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar space-y-3 pr-0.5">
            {ayahLing && (
              <WordGrammarInspector
                data={ayahLing}
                selectedWordIndex={selectedWordIndex}
                onSelectWord={(idx) => setSelectedWordIndex(idx)}
              />
            )}

            {ayahLing?.irab && ayahLing.irab.length > 0 && (
              <div
                dir="rtl"
                className="rounded-xl border border-[#B6CDA2]/70 bg-white p-3.5 space-y-2"
              >
                <div className="text-xs font-bold text-emerald-900">
                  الإعراب التفصيلي للآية ({selectedAyahKey})
                </div>
                <div className="space-y-1.5 text-xs sm:text-sm text-stone-800 leading-relaxed font-corpus-label">
                  {ayahLing.irab.map((item, i) => (
                    <p key={i} className="border-b border-dashed border-stone-200 pb-1 last:border-b-0">
                      {item.text}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }

    return (
      <div
        className={`${containerClassName} w-full min-w-0 rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] p-1.5 sm:p-2 shadow-xl flex flex-col overflow-hidden`}
      >
        {/* Only show Surah/Ayah navigator strip inside 1/4th Split Mode */}
        {showQuickAyahNav && (
          <div className="h-[30px] shrink-0 flex items-center justify-between gap-1.5 pb-1 mb-1 border-b border-[#B6CDA2]/40 text-stone-900 overflow-hidden whitespace-nowrap">
            <select
              aria-label="Select Surah"
              value={selectedSurahNum || 1}
              onChange={(e) => setSelectedAyahKey(`${Number(e.target.value)}:1`)}
              className="w-[125px] truncate bg-white text-stone-900 border border-[#B6CDA2] rounded px-1.5 py-0.5 text-[10px] font-bold"
            >
              {chapters.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.id}. {ch.name_simple}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const prev = Math.max(1, (selectedAyahNum || 1) - 1);
                  setSelectedAyahKey(`${selectedSurahNum || 1}:${prev}`);
                }}
                disabled={(selectedAyahNum || 1) <= 1}
                className="p-0.5 rounded border border-[#B6CDA2] bg-white text-stone-800 disabled:opacity-40"
                title="Previous Ayah"
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
              <span className="font-mono-tabular text-[10px] font-bold text-stone-800 min-w-[34px] text-center">
                {selectedAyahNum || 1}/{selectedSurahChapter.verses_count || 7}
              </span>
              <button
                type="button"
                onClick={() => {
                  const maxA = selectedSurahChapter.verses_count || 7;
                  const next = Math.min(maxA, (selectedAyahNum || 1) + 1);
                  setSelectedAyahKey(`${selectedSurahNum || 1}:${next}`);
                }}
                disabled={(selectedAyahNum || 1) >= (selectedSurahChapter.verses_count || 7)}
                className="p-0.5 rounded border border-[#B6CDA2] bg-white text-stone-800 disabled:opacity-40"
                title="Next Ayah"
              >
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 w-full min-w-0 overflow-hidden">
          {loadingLing && !ayahLing ? (
            <div className="h-full flex items-center justify-center gap-2 text-stone-500 text-xs bg-white rounded-xl border border-[#B6CDA2]/40">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
              <span>Loading dependency graphs…</span>
            </div>
          ) : ayahLing ? (
            <DependencyGraphCanvas
              graphs={ayahLing.graphs}
              words={ayahLing.words}
              ayahKey={selectedAyahKey}
              selectedWordIndex={selectedWordIndex}
              onSelectWord={(idx) => setSelectedWordIndex(idx)}
              isMaximized={false}
              onToggleMaximize={() => setGraphMaximized(true)}
            />
          ) : null}
        </div>
      </div>
    );
  };

  // Reusable Panel: Translations, Corpus Grammar & Configurable Authentic Tafsirs
  const renderTranslationsCard = (compactTabs = false, extraClassName = 'flex-1 min-h-0') => (
    <div
      className={`relative ${extraClassName} w-full min-w-0 rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] p-2 shadow-xl flex flex-col overflow-hidden`}
    >
      {/* Header Tabs + Settings Gear */}
      <div className="h-[30px] shrink-0 flex items-center justify-between gap-1 pb-1 mb-1 border-b border-[#B6CDA2]/40 text-[11px]">
        <div className="flex items-center gap-1 overflow-x-auto custom-scrollbar flex-nowrap whitespace-nowrap min-w-0">
          <button
            type="button"
            onClick={() => setActiveTab('translations')}
            className={`px-2 py-0.5 rounded-lg font-bold whitespace-nowrap shrink-0 transition-colors ${
              activeTab === 'translations'
                ? 'bg-[#B6CDA2] text-black'
                : 'bg-white text-stone-700 border border-[#B6CDA2]/40 hover:bg-[#B6CDA2]/20'
            }`}
          >
            {compactTabs ? 'Translation' : 'Translation'}
          </button>

          {visibleOptionalTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-2 py-0.5 rounded-lg font-bold whitespace-nowrap shrink-0 transition-colors ${
                activeTab === t.id
                  ? 'bg-[#B6CDA2] text-black'
                  : 'bg-white text-stone-700 border border-[#B6CDA2]/40 hover:bg-[#B6CDA2]/20'
              }`}
            >
              {compactTabs ? t.compactLabel : t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowTabSettings((s) => !s)}
          title="Settings: Choose visible Tafsirs & Corpus I'rab"
          aria-label="Tab settings"
          className={`p-1 rounded-lg border shrink-0 transition-colors ${
            showTabSettings
              ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
              : 'bg-white border-[#B6CDA2]/60 text-stone-700 hover:bg-[#B6CDA2]/20'
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Settings Popover */}
      {showTabSettings && (
        <div className="absolute top-10 right-2 z-30 w-64 rounded-xl border-2 border-[#B6CDA2] bg-[#FCF9F0] shadow-2xl p-2.5 text-xs text-stone-900">
          <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-[#B6CDA2]/40">
            <span className="font-bold text-[11px] text-emerald-950">
              Visible Tafsirs & Corpus I'rab
            </span>
            <button
              type="button"
              onClick={() => setShowTabSettings(false)}
              className="p-0.5 rounded hover:bg-[#B6CDA2]/30 text-stone-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-1.5">
            {OPTIONAL_TABS_META.map((opt) => (
              <label
                key={opt.id}
                className="flex items-start gap-2 cursor-pointer p-1 rounded hover:bg-[#B6CDA2]/20"
              >
                <input
                  type="checkbox"
                  checked={enabledTabs[opt.id]}
                  onChange={(e) =>
                    setEnabledTabs((prev) => ({
                      ...prev,
                      [opt.id]: e.target.checked,
                    }))
                  }
                  className="mt-0.5 rounded border-[#B6CDA2] text-emerald-800 focus:ring-emerald-700"
                />
                <span className="leading-tight">
                  <span className="block font-semibold text-stone-900 text-[11px]">
                    {opt.label}
                  </span>
                  <span className="block text-[9.5px] text-stone-500">
                    {opt.description}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Scrollable Tab Content Body */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar bg-white rounded-xl p-2 sm:p-2.5 border border-[#B6CDA2]/40 text-stone-900 text-xs leading-relaxed">
        {activeTab === 'translations' && (
          <div className="space-y-2">
            <div>
              <span className="font-bold text-emerald-900 text-[10px] uppercase tracking-wide block mb-0.5">
                Sahih International
              </span>
              <p className="text-stone-900 leading-relaxed font-sans text-xs">
                {sahihTranslationText || 'Loading Sahih International translation…'}
              </p>
            </div>

            <div className="pt-1.5 border-t border-stone-200">
              <span className="font-bold text-amber-900 text-[10px] uppercase tracking-wide block mb-0.5">
                Al-Hilali & Muhsin Khan
              </span>
              <p className="text-stone-900 leading-relaxed font-sans text-xs">
                {muhsinKhanTranslationText || 'Loading Al-Hilali & Muhsin Khan translation…'}
              </p>
            </div>

            {ayahLing?.words && ayahLing.words.length > 0 && (
              <div className="pt-1.5 border-t border-stone-200">
                <span className="font-bold text-emerald-900 text-[10px] block mb-1">
                  Word-to-Word (Click word for audio)
                </span>
                <div className="flex flex-wrap gap-1" dir="rtl">
                  {ayahLing.words.map((w, idx) => {
                    const spokenIdx = idx + 1;
                    return (
                      <button
                        key={`${w.location}-${idx}`}
                        type="button"
                        onClick={() => {
                          setSelectedWordIndex(w.wordIndex);
                          playWordClip(w.surah, w.ayah, spokenIdx, w.wordAudioUrl);
                        }}
                        className={`flex flex-col items-center rounded-lg p-1 min-w-[54px] border transition-colors ${
                          selectedWordIndex === w.wordIndex
                            ? 'bg-[#B6CDA2]/45 border-emerald-800'
                            : 'bg-[#FCF9F0] border-[#B6CDA2] hover:bg-[#B6CDA2]/20'
                        }`}
                      >
                        <span className="font-quran text-[15px] text-stone-900 leading-snug">
                          {w.arabicFull}
                        </span>
                        {w.transliteration && (
                          <span dir="ltr" className="text-[8.5px] text-sky-800 font-mono">
                            {w.transliteration}
                          </span>
                        )}
                        <span
                          dir="ltr"
                          className="text-[9.5px] font-semibold text-emerald-900 text-center leading-tight"
                        >
                          {w.wbwTranslation || '—'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'corpus-irab' && ayahLing && (
          <div className="space-y-2.5">
            <WordGrammarInspector
              data={ayahLing}
              selectedWordIndex={selectedWordIndex}
              onSelectWord={(idx) => setSelectedWordIndex(idx)}
              compact
            />
            {ayahLing.irab && ayahLing.irab.length > 0 && (
              <div dir="rtl" className="rounded-lg border border-[#B6CDA2]/60 bg-[#FCF9F0] p-2.5 space-y-1">
                <div className="text-[11px] font-bold text-emerald-900">
                  الإعراب النصي ({selectedAyahKey})
                </div>
                {ayahLing.irab.map((entry, idx) => (
                  <p key={idx} className="text-xs font-corpus-label text-stone-800 leading-relaxed">
                    {entry.text}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'saadi-ar' && (
          <TafsirSadiCard
            surah={selectedSurahNum || 1}
            ayah={selectedAyahNum || 1}
            compact
          />
        )}

        {(activeTab === 'ibn-kathir-ar' ||
          activeTab === 'ibn-kathir-en' ||
          activeTab === 'khulasa-ar' ||
          activeTab === 'khulasa-en') && (
          <div className="space-y-2" dir={activeTab.endsWith('-ar') ? 'rtl' : 'ltr'}>
            <div className="pb-1.5 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-emerald-900 text-xs">
                  {activeTafsirData?.bookTitle ||
                    OPTIONAL_TABS_META.find((m) => m.id === activeTab)?.description}
                </h4>
                <p className="text-[10px] text-stone-500">
                  {activeTafsirData?.author || ''} · Ayah {selectedAyahKey}
                </p>
              </div>
              {activeTafsirData?.sourceLabel && (
                <span className="text-[10px] text-emerald-800 font-medium">
                  {activeTafsirData.sourceLabel}
                </span>
              )}
            </div>

            {loadingEditionTafsir ? (
              <div className="py-6 flex items-center justify-center gap-2 text-stone-500 text-xs">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                <span>Loading authentic Tafsir…</span>
              </div>
            ) : editionTafsirError ? (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">
                {editionTafsirError}
              </div>
            ) : (
              <div className="space-y-2">
                {activeTafsirData?.ayahText && (
                  <div
                    dir="rtl"
                    className="p-2 rounded-lg bg-[#FCF9F0] border border-[#B6CDA2]/60 font-quran text-base text-stone-900"
                  >
                    {activeTafsirData.ayahText}
                  </div>
                )}
                {(activeTafsirData?.tafsirText || '')
                  .split(/\n{2,}/)
                  .filter(Boolean)
                  .map((para, i) => (
                    <p
                      key={i}
                      className={`text-stone-800 leading-relaxed ${
                        activeTab.endsWith('-ar')
                          ? 'font-corpus-label text-[15px] leading-[1.95]'
                          : 'font-sans text-xs'
                      }`}
                    >
                      {para}
                    </p>
                  ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  // Reusable Panel: Fixed-Height Surah Ayah Reciter Bar + Range & Dual Repeat Popover
  const renderReciterBar = (compact = false) => {
    const fromChapter = chapters.find((c) => c.id === rangeFrom.surah);
    const toChapter = chapters.find((c) => c.id === rangeTo.surah);
    const hasCustomRepeat =
      customRangeActive || ayahRepeat !== 1 || rangeRepeat !== 1;

    return (
      <div
        className={`relative ${
          compact ? 'h-[48px] px-2.5' : 'h-[54px] px-3'
        } shrink-0 w-full min-w-0 rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] shadow-xl flex items-center justify-between gap-2 whitespace-nowrap`}
      >
        {/* Hidden audio preloader */}
        <audio ref={preloadAudioRef} preload="auto" className="hidden" />

        {/* Range & Dual Repeat Popover */}
        {showRangePopover && (
          <div className="absolute bottom-[58px] right-2 z-40 w-[300px] sm:w-[340px] rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] shadow-2xl p-3 text-xs text-stone-900 space-y-2.5 whitespace-normal">
            <div className="flex items-center justify-between pb-1.5 border-b border-[#B6CDA2]/50">
              <span className="font-bold text-emerald-950 flex items-center gap-1.5">
                <Repeat className="w-3.5 h-3.5 text-emerald-800" />
                <span>Ayah Range & Dual Repeat</span>
              </span>
              <button
                type="button"
                onClick={() => setShowRangePopover(false)}
                className="p-0.5 rounded hover:bg-[#B6CDA2]/30 text-stone-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Quick Presets */}
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const s = selectedSurahNum || 1;
                  const a = selectedAyahNum || 1;
                  setCustomRangeActive(false);
                  setRangeFrom({ surah: s, ayah: a });
                  setRangeTo({ surah: s, ayah: a });
                }}
                className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold ${
                  !customRangeActive
                    ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                    : 'bg-white border-[#B6CDA2]/60 text-stone-700 hover:bg-[#B6CDA2]/20'
                }`}
              >
                Current Ayah ({selectedAyahKey})
              </button>
              <button
                type="button"
                onClick={() => {
                  if (verses.length === 0) return;
                  const first = verses[0].verse_key.split(':').map(Number);
                  const last = verses[verses.length - 1].verse_key.split(':').map(Number);
                  setCustomRangeActive(true);
                  setRangeFrom({ surah: first[0] || 1, ayah: first[1] || 1 });
                  setRangeTo({ surah: last[0] || 1, ayah: last[1] || 1 });
                }}
                className="px-2 py-0.5 rounded-md border border-[#B6CDA2]/60 bg-white text-stone-700 hover:bg-[#B6CDA2]/20 text-[10.5px] font-semibold"
              >
                This Page
              </button>
              <button
                type="button"
                onClick={() => {
                  const s = selectedSurahNum || 1;
                  const count = chapters.find((c) => c.id === s)?.verses_count || 7;
                  setCustomRangeActive(true);
                  setRangeFrom({ surah: s, ayah: 1 });
                  setRangeTo({ surah: s, ayah: count });
                }}
                className="px-2 py-0.5 rounded-md border border-[#B6CDA2]/60 bg-white text-stone-700 hover:bg-[#B6CDA2]/20 text-[10.5px] font-semibold"
              >
                This Surah
              </button>
            </div>

            {/* From & To Ayah Selectors */}
            <div className="space-y-1.5 bg-white p-2 rounded-xl border border-[#B6CDA2]/50">
              <div className="flex items-center gap-1.5">
                <span className="w-10 text-[10.5px] font-bold text-stone-600 shrink-0">From</span>
                <select
                  value={rangeFrom.surah}
                  onChange={(e) => {
                    const ns = Number(e.target.value);
                    const maxA = chapters.find((c) => c.id === ns)?.verses_count || 7;
                    setCustomRangeActive(true);
                    setRangeFrom((prev) => ({ surah: ns, ayah: Math.min(prev.ayah, maxA) }));
                  }}
                  className="flex-1 min-w-0 px-1.5 py-1 rounded border border-[#B6CDA2] bg-[#FCF9F0] text-[11px] font-semibold truncate"
                >
                  {chapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id}. {c.name_simple}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={fromChapter?.verses_count || 286}
                  value={rangeFrom.ayah}
                  onChange={(e) => {
                    const val = Math.max(
                      1,
                      Math.min(fromChapter?.verses_count || 286, Number(e.target.value) || 1)
                    );
                    setCustomRangeActive(true);
                    setRangeFrom((prev) => ({ ...prev, ayah: val }));
                  }}
                  className="w-14 px-1.5 py-1 rounded border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular text-[11px] text-center"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="w-10 text-[10.5px] font-bold text-stone-600 shrink-0">To</span>
                <select
                  value={rangeTo.surah}
                  onChange={(e) => {
                    const ns = Number(e.target.value);
                    const maxA = chapters.find((c) => c.id === ns)?.verses_count || 7;
                    setCustomRangeActive(true);
                    setRangeTo((prev) => ({ surah: ns, ayah: Math.min(prev.ayah, maxA) }));
                  }}
                  className="flex-1 min-w-0 px-1.5 py-1 rounded border border-[#B6CDA2] bg-[#FCF9F0] text-[11px] font-semibold truncate"
                >
                  {chapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id}. {c.name_simple}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={toChapter?.verses_count || 286}
                  value={rangeTo.ayah}
                  onChange={(e) => {
                    const val = Math.max(
                      1,
                      Math.min(toChapter?.verses_count || 286, Number(e.target.value) || 1)
                    );
                    setCustomRangeActive(true);
                    setRangeTo((prev) => ({ ...prev, ayah: val }));
                  }}
                  className="w-14 px-1.5 py-1 rounded border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular text-[11px] text-center"
                />
              </div>
            </div>

            {/* Each Ayah Repeat */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] font-bold text-stone-700">
                <span>Repeat Each Ayah</span>
                <span className="text-emerald-800 font-mono-tabular">
                  {ayahRepeat === 'inf' ? '∞' : `${ayahRepeat}×`}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {([1, 2, 3, 5, 'inf'] as RepeatCount[]).map((val) => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => setAyahRepeat(val)}
                    className={`px-2 py-0.5 rounded border text-[10.5px] font-bold ${
                      ayahRepeat === val
                        ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                        : 'bg-white border-[#B6CDA2]/60 text-stone-700 hover:bg-[#B6CDA2]/20'
                    }`}
                  >
                    {val === 'inf' ? '∞' : `${val}×`}
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={999}
                  placeholder="#"
                  value={typeof ayahRepeat === 'number' ? ayahRepeat : ''}
                  onChange={(e) => {
                    const n = Math.max(1, Math.min(999, Number(e.target.value) || 1));
                    setAyahRepeat(n);
                  }}
                  className="w-12 px-1.5 py-0.5 rounded border border-[#B6CDA2] bg-white text-[10.5px] font-mono-tabular text-center"
                />
              </div>
            </div>

            {/* Whole Range Repeat */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] font-bold text-stone-700">
                <span>Repeat Whole Range</span>
                <span className="text-emerald-800 font-mono-tabular">
                  {rangeRepeat === 'inf' ? '∞' : `${rangeRepeat}×`}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {([1, 2, 3, 5, 'inf'] as RepeatCount[]).map((val) => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => setRangeRepeat(val)}
                    className={`px-2 py-0.5 rounded border text-[10.5px] font-bold ${
                      rangeRepeat === val
                        ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                        : 'bg-white border-[#B6CDA2]/60 text-stone-700 hover:bg-[#B6CDA2]/20'
                    }`}
                  >
                    {val === 'inf' ? '∞' : `${val}×`}
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={999}
                  placeholder="#"
                  value={typeof rangeRepeat === 'number' ? rangeRepeat : ''}
                  onChange={(e) => {
                    const n = Math.max(1, Math.min(999, Number(e.target.value) || 1));
                    setRangeRepeat(n);
                  }}
                  className="w-12 px-1.5 py-0.5 rounded border border-[#B6CDA2] bg-white text-[10.5px] font-mono-tabular text-center"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => startRangePlayback()}
              className="w-full py-1.5 rounded-xl bg-emerald-800 text-white font-bold hover:bg-emerald-900 transition-colors flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              <span>
                Play {rangeFrom.surah}:{rangeFrom.ayah}
                {customRangeActive && (rangeFrom.surah !== rangeTo.surah || rangeFrom.ayah !== rangeTo.ayah)
                  ? ` – ${rangeTo.surah}:${rangeTo.ayah}`
                  : ''}
              </span>
            </button>
          </div>
        )}

        <div className="flex items-center gap-2 min-w-0 overflow-hidden">
          <Volume2 className="w-4 h-4 text-emerald-800 shrink-0" />
          <div className="min-w-0 overflow-hidden">
            <div className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
              <span className="truncate">{compact ? 'Ayah' : 'Surah Ayah Reciter'}</span>
              <span className="font-mono-tabular text-emerald-900 bg-white px-1.5 py-0.5 rounded border border-[#B6CDA2] shrink-0 text-[11px]">
                {selectedAyahKey}
              </span>
            </div>
            {!compact && (
              <div className="text-[10px] text-stone-600 truncate">
                {audioStatusMsg ||
                  repeatStatusLabel ||
                  (currentReciter
                    ? `${currentReciter.arabicName || currentReciter.name}`
                    : 'Loading reciters…')}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <select
            aria-label="اختر القارئ · Select Reciter"
            value={selectedReciterId}
            onChange={(e) => handleReciterChange(e.target.value)}
            className={`${
              compact ? 'w-[125px] sm:w-[165px]' : 'w-[155px] sm:w-[200px]'
            } truncate bg-white text-stone-900 border border-[#B6CDA2] rounded-lg px-2 py-1 text-xs font-semibold focus:outline-none`}
          >
            {reciters.map((r) => (
              <option key={r.id} value={r.id}>
                {r.arabicName || r.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowRangePopover((s) => !s)}
            title="Ayah Range & Repeat Controls"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold transition-colors shrink-0 ${
              hasCustomRepeat || showRangePopover
                ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            {!compact && (
              <span className="font-mono-tabular">
                {ayahRepeat === 'inf' ? '∞' : ayahRepeat}×/{rangeRepeat === 'inf' ? '∞' : rangeRepeat}×
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={togglePlaySelectedAyah}
            disabled={isBufferingAudio || reciters.length === 0}
            className={`inline-flex items-center gap-1 ${
              compact ? 'px-2.5 py-1' : 'px-3.5 py-1.5'
            } rounded-xl bg-emerald-800 text-white font-bold hover:bg-emerald-900 disabled:opacity-60 transition-colors shadow-xs shrink-0`}
          >
            {isBufferingAudio ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span className="text-xs">
              {isBufferingAudio ? '…' : isPlaying ? 'Pause' : 'Play'}
            </span>
          </button>
        </div>
      </div>
    );
  };

  // MODE 1: 1/4th Split-Screen Mode (Only Dependency Graph + Bottom Reciter Bar)
  if (layoutMode === 'quarter') {
    return (
      <div className="relative z-10 w-full h-screen overflow-hidden p-2 flex flex-col gap-2">
        {renderDependencyGraphCard('flex-1 min-h-0', true)}
        {renderReciterBar(true)}
      </div>
    );
  }

  // MODE 2: Tablet Portrait Mode (Top: Mushaf 62% + Tafsir/Translation 38%; Middle: Bigger Graph; Bottom: Reciter)
  if (layoutMode === 'portrait') {
    return (
      <div className="relative z-10 w-full max-w-[1100px] mx-auto px-2.5 sm:px-4 py-2 h-[calc(100vh-49px)] overflow-hidden flex flex-col gap-2">
        <div className="flex-1 min-h-0 grid grid-cols-[minmax(0,62%)_minmax(0,38%)] gap-2">
          {renderMushafCard(true)}
          <div className="min-w-0 h-full min-h-0 flex flex-col overflow-hidden">
            {renderAnnotationToolbar(true)}
            {renderTranslationsCard(true)}
          </div>
        </div>

        {/* Middle Row: Larger Full-Width Dependency Graph */}
        {renderDependencyGraphCard('h-[41%] min-h-[235px] max-h-[340px] shrink-0')}

        {/* Bottom Row: Full-Width Reciter */}
        {renderReciterBar(false)}
      </div>
    );
  }

  // MODE 3: Standard Landscape / Desktop Mode (Left 44%: Full-Height Mushaf; Right 56%: Toolbar + Bigger Graph + Compact Tafsir + Reciter)
  return (
    <div className="relative z-10 w-full max-w-[1760px] mx-auto px-3 sm:px-5 py-2.5 h-[calc(100vh-49px)] overflow-hidden">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,44%)_minmax(0,56%)] gap-3 h-full min-h-0">
        {renderMushafCard(false)}

        <section className="min-w-0 w-full h-full min-h-0 flex flex-col gap-2 overflow-hidden">
          {renderAnnotationToolbar(false)}
          {renderDependencyGraphCard('flex-[1.55] min-h-0')}
          {renderTranslationsCard(false, 'flex-[0.85] min-h-0')}
          {renderReciterBar(false)}
        </section>
      </div>
    </div>
  );
};
