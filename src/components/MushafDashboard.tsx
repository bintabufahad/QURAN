import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  Square,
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
  Undo2,
  Redo2,
  Maximize2,
  Minimize2,
  Scissors,
  SlidersHorizontal,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  AyahLinguisticsResponse,
  AyahTiming,
  Chapter,
  CustomAudioSource,
  CustomVoiceMapping,
  DividedAyahPart,
  DividedAyahPreset,
  QuranVerse,
  QuranWord,
  ReciterProfile,
  SavedLearningWord,
  TafsirEditionId,
  TafsirSadiResponse,
  WordMorphology,
} from '../types/quran';
import { DependencyGraphCanvas } from './DependencyGraphCanvas';
import { TafsirSadiCard } from './TafsirSadiCard';
import { TranslationWithFootnotes } from './TranslationWithFootnotes';
import { WordGrammarInspector } from './WordGrammarInspector';
import { WordRootModal } from './WordRootModal';
import { CustomMushafView } from './CustomMushafView';
import { TarteelModeView } from './TarteelModeView';
import { HizbRevisionView } from './HizbRevisionView';
import {
  findMatchingVoiceMapping,
  getVoiceMappingAudioUrl,
  loadDividedAyahPresets,
} from '../utils/audioDivisionStore';
import {
  decodeAudioBufferForUrl,
  DividedSliceHandle,
  playBufferSlice,
  unlockAudioContext,
} from '../utils/dividedAudioEngine';
import { getAudioBlobUrl, loadCustomAudioMeta } from '../utils/customAudioStore';
import { getOfflineAudioBlobUrl } from '../utils/offlineStudioStore';
import {
  deletePageAnnotation,
  getPageAnnotation,
  isCanvasCompletelyBlank,
  PageCanvasSnapshot,
  savePageAnnotation,
} from '../utils/mushafAnnotationStore';
import {
  buildLearningWordId,
  loadLocalMushafAudioPrefs,
  loadLocalMushafPosition,
  loadMushafPageAnnotationFromCloud,
  PersistedMushafMode,
  QuarterMaskMap,
  saveLocalMushafAudioPrefs,
  saveLocalMushafPosition,
  syncMushafPageAnnotationToCloud,
} from '../utils/cloudSyncStore';

export type DashboardLayoutMode = 'landscape' | 'portrait' | 'mobile' | 'quarter';

interface MushafDashboardProps {
  chapters: Chapter[];
  reciters: ReciterProfile[];
  initialPage?: number;
  layoutMode?: DashboardLayoutMode;
  activePlayingAyahKey?: string | null;
  voiceMappings?: CustomVoiceMapping[];
  customAudioSources?: CustomAudioSource[];
  dividedPresets?: DividedAyahPreset[];
  preferredDividedPreset?: { presetId: string; nonce: number; autoPlay?: boolean } | null;
  tarteelEmbedUrl: string;
  onChangeTarteelEmbedUrl: (url: string) => void;
  revisionMasks: QuarterMaskMap;
  onChangeRevisionMasks: (next: QuarterMaskMap) => void;
  firebaseUser: User | null;
  learningWords?: SavedLearningWord[];
  onSaveLearningWord?: (word: SavedLearningWord) => void;
  onRemoveLearningWord?: (wordId: string) => void;
  onOpenLearningFolder?: () => void;
  externalJump?: { page: number; ayahKey?: string; wordIndex?: number; nonce: number } | null;
  onOpenCreateRecitation: () => void;
  onOpenAudioDivision?: (ayahKey: string) => void;
}

type AnnotationTool = 'none' | 'pen' | 'highlighter' | 'hider' | 'eraser';
type NavMode = 'surah' | 'juz' | 'page';
type MushafViewMode = PersistedMushafMode;
type OptionalTabId = 'corpus-irab' | TafsirEditionId;
type InspectorTabId = 'translations' | OptionalTabId;
type RepeatCount = number | 'inf';

const NAS_FONT_SIZE_KEY = 'bayan_nas_font_size_v1';
const NAS_WBW_FONT_SIZE_KEY = 'bayan_nas_wbw_font_size_v1';
const NAS_TRANS_FONT_SIZE_KEY = 'bayan_nas_trans_font_size_v1';
const SWIPE_RTL_KEY = 'bayan_swipe_rtl_v1';
const NAS_WBW_KEY = 'bayan_nas_wbw_v1';
const NAS_TAJWEED_KEY = 'bayan_nas_tajweed_v1';

function loadNumericPref(key: string, fallback: number, min: number, max: number): number {
  if (typeof window === 'undefined') return fallback;
  try {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) && v >= min && v <= max ? v : fallback;
  } catch {
    return fallback;
  }
}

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
  const tokens: string[] = [];
  let idx = 0;
  let tokenized = raw.replace(
    /<sup\b([^>]*)>([\s\S]*?)<\/sup>/gi,
    (_full, attrs: string, inner: string) => {
      const idMatch = String(attrs || '').match(/foot_note\s*=\s*(?:["']?)(\d+)(?:["']?)/i);
      const label = String(inner || '').replace(/<[^>]+>/g, '').trim();
      if (!idMatch || !label) return label ? ` [${label}]` : '';
      const token = `__SUP_FN_${idx++}__`;
      tokens.push(`<sup foot_note="${idMatch[1]}">${label}</sup>`);
      return token;
    }
  );
  tokenized = tokenized
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (let i = 0; i < tokens.length; i++) {
    tokenized = tokenized.replace(`__SUP_FN_${i}__`, tokens[i]);
  }
  return tokenized.replace(/\s+([.,;:!?])/g, '$1').trim();
}

function parseTajweedTokens(raw?: string): Array<{ text: string; ruleClass?: string }> {
  if (!raw) return [];
  const tokens: Array<{ text: string; ruleClass?: string }> = [];
  const regex = /<tajweed\s+class=(?:["']?)([a-zA-Z0-9_-]+)(?:["']?)[^>]*>([\s\S]*?)<\/tajweed>/gi;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIdx) {
      const plain = raw.slice(lastIdx, match.index).replace(/<[^>]+>/g, '');
      if (plain) tokens.push({ text: plain });
    }
    const inner = match[2].replace(/<[^>]+>/g, '');
    if (inner) tokens.push({ text: inner, ruleClass: `tj-${match[1]}` });
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < raw.length) {
    const rest = raw.slice(lastIdx).replace(/<[^>]+>/g, '');
    if (rest) tokens.push({ text: rest });
  }
  return tokens;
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

const EMPTY_VOICE_MAPPINGS: CustomVoiceMapping[] = [];
const EMPTY_CUSTOM_AUDIO_SOURCES: CustomAudioSource[] = [];
const EMPTY_DIVIDED_PRESETS: DividedAyahPreset[] = [];
const EMPTY_LEARNING_WORDS: SavedLearningWord[] = [];

export const MushafDashboard: React.FC<MushafDashboardProps> = ({
  chapters,
  reciters,
  initialPage,
  layoutMode = 'landscape',
  activePlayingAyahKey,
  voiceMappings = EMPTY_VOICE_MAPPINGS,
  customAudioSources = EMPTY_CUSTOM_AUDIO_SOURCES,
  dividedPresets = EMPTY_DIVIDED_PRESETS,
  preferredDividedPreset = null,
  tarteelEmbedUrl,
  onChangeTarteelEmbedUrl,
  revisionMasks,
  onChangeRevisionMasks,
  firebaseUser,
  learningWords = EMPTY_LEARNING_WORDS,
  onSaveLearningWord,
  onRemoveLearningWord,
  onOpenLearningFolder,
  externalJump = null,
  onOpenCreateRecitation,
  onOpenAudioDivision,
}) => {
  const initialPersistedRef = useRef(loadLocalMushafPosition());

  const [page, setPage] = useState<number>(
    externalJump?.page || initialPage || initialPersistedRef.current.page || 1
  );
  const [navMode, setNavMode] = useState<NavMode>('surah');
  const [mushafMode, setMushafMode] = useState<MushafViewMode>(
    initialPersistedRef.current.mushafMode || 'mushaf'
  );
  const [verses, setVerses] = useState<QuranVerse[]>([]);
  const [loading, setLoading] = useState(true);

  // Continuous Nas / Word-by-Word Surah state
  const [wbwSurahId, setWbwSurahId] = useState<number>(() => {
    if (externalJump?.ayahKey) {
      const s = Number(externalJump.ayahKey.split(':')[0]);
      if (s >= 1 && s <= 114) return s;
    }
    return initialPersistedRef.current.wbwSurahId || 1;
  });
  const [wbwSurahVerses, setWbwSurahVerses] = useState<QuranVerse[]>([]);
  const [loadingWbwSurah, setLoadingWbwSurah] = useState(false);

  const [v4FontReady, setV4FontReady] = useState<boolean>(loadedFontPages.has(page));
  const [tajweedEnabled, setTajweedEnabled] = useState(true);
  const [nasShowWbw, setNasShowWbw] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return localStorage.getItem(NAS_WBW_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [nasTajweed, setNasTajweed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return localStorage.getItem(NAS_TAJWEED_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [tarteelRevisionSplit, setTarteelRevisionSplit] = useState(false);

  const [swipeRtl, setSwipeRtl] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return localStorage.getItem(SWIPE_RTL_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const touchSwipeRef = useRef<{ x: number; y: number; time: number } | null>(null);

  // Dedicated Independent Font Sizes strictly for An-Nas (النص) — Bismillah & 15-line Mushaf stay unaffected
  const [nasFontSize, setNasFontSize] = useState<number>(() =>
    loadNumericPref(NAS_FONT_SIZE_KEY, 30, 16, 84)
  );
  const [nasWbwFontSize, setNasWbwFontSize] = useState<number>(() =>
    loadNumericPref(NAS_WBW_FONT_SIZE_KEY, 12, 9, 26)
  );
  const [nasTransFontSize, setNasTransFontSize] = useState<number>(() =>
    loadNumericPref(NAS_TRANS_FONT_SIZE_KEY, 15, 11, 30)
  );
  const [showNasSizePanel, setShowNasSizePanel] = useState(false);
  const [showMushafSettings, setShowMushafSettings] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(NAS_FONT_SIZE_KEY, String(nasFontSize));
      localStorage.setItem(NAS_WBW_FONT_SIZE_KEY, String(nasWbwFontSize));
      localStorage.setItem(NAS_TRANS_FONT_SIZE_KEY, String(nasTransFontSize));
      localStorage.setItem(SWIPE_RTL_KEY, String(swipeRtl));
      localStorage.setItem(NAS_WBW_KEY, String(nasShowWbw));
      localStorage.setItem(NAS_TAJWEED_KEY, String(nasTajweed));
    } catch {
      // ignore
    }
  }, [nasFontSize, nasWbwFontSize, nasTransFontSize, swipeRtl, nasShowWbw, nasTajweed]);

  // Dual-Layer Annotation Canvas State + Undo/Redo History:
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
  const pageAnnotationsRef = useRef<Map<number, PageCanvasSnapshot>>(new Map());
  const undoStackRef = useRef<Map<number, PageCanvasSnapshot[]>>(new Map());
  const redoStackRef = useRef<Map<number, PageCanvasSnapshot[]>>(new Map());
  const [historyTick, setHistoryTick] = useState(0);
  const prevPageRef = useRef<number>(page);

  // Selection, Word Root Inspector Modal, Dependency Graph & Maximize States
  const [selectedAyahKey, setSelectedAyahKey] = useState<string>(
    externalJump?.ayahKey || initialPersistedRef.current.ayahKey || '1:1'
  );
  const [selectedWordIndex, setSelectedWordIndex] = useState<number | null>(null);
  const [rootModalTarget, setRootModalTarget] = useState<{
    surah: number;
    ayah: number;
    wordIndex: number;
  } | null>(null);
  const [pendingJumpCoord, setPendingJumpCoord] = useState<{
    surah: number;
    ayah: number;
    wordIndex: number;
  } | null>(null);
  const pendingJumpCoordRef = useRef(pendingJumpCoord);
  useEffect(() => {
    pendingJumpCoordRef.current = pendingJumpCoord;
  }, [pendingJumpCoord]);
  const [ayahLing, setAyahLing] = useState<AyahLinguisticsResponse | null>(null);
  const [loadingLing, setLoadingLing] = useState(false);
  const [graphMaximized, setGraphMaximized] = useState(false);
  const [mushafMaximized, setMushafMaximized] = useState(false);
  const [translationsMaximized, setTranslationsMaximized] = useState(false);

  // Tab & Settings State
  const [enabledTabs, setEnabledTabs] = useState<Record<OptionalTabId, boolean>>(loadSavedTabSettings);
  const [activeTab, setActiveTab] = useState<InspectorTabId>('translations');
  const [showTabSettings, setShowTabSettings] = useState(false);

  // Generic Authentic Tafsir State (Ibn Kathir AR/EN, Al-Mukhtasar AR/EN)
  const [activeTafsirData, setActiveTafsirData] = useState<TafsirSadiResponse | null>(null);
  const [loadingEditionTafsir, setLoadingEditionTafsir] = useState(false);
  const [editionTafsirError, setEditionTafsirError] = useState<string | null>(null);
  const tafsirCacheRef = useRef<Map<string, TafsirSadiResponse>>(new Map());

  // Reciter Audio + Range & Dual Repeat Engine State (Persisted across refreshes!)
  const initialAudioPrefsRef = useRef(loadLocalMushafAudioPrefs());
  const [selectedReciterId, setSelectedReciterId] = useState<string>(
    initialAudioPrefsRef.current.selectedReciterId
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPausedAudio, setIsPausedAudio] = useState(false);
  const [isBufferingAudio, setIsBufferingAudio] = useState(false);
  const [audioStatusMsg, setAudioStatusMsg] = useState<string | null>(null);
  const [repeatStatusLabel, setRepeatStatusLabel] = useState<string | null>(null);

  const [customRangeActive, setCustomRangeActive] = useState<boolean>(
    initialAudioPrefsRef.current.customRangeActive
  );
  const [rangeFrom, setRangeFrom] = useState<{ surah: number; ayah: number }>(
    initialAudioPrefsRef.current.rangeFrom
  );
  const [rangeTo, setRangeTo] = useState<{ surah: number; ayah: number }>(
    initialAudioPrefsRef.current.rangeTo
  );
  const [fromAyahDraft, setFromAyahDraft] = useState(
    String(initialAudioPrefsRef.current.rangeFrom.ayah)
  );
  const [toAyahDraft, setToAyahDraft] = useState(
    String(initialAudioPrefsRef.current.rangeTo.ayah)
  );
  const [ayahRepeat, setAyahRepeat] = useState<RepeatCount>(
    initialAudioPrefsRef.current.ayahRepeat
  );
  const [rangeRepeat, setRangeRepeat] = useState<RepeatCount>(
    initialAudioPrefsRef.current.rangeRepeat
  );
  const [ayahRepeatDraft, setAyahRepeatDraft] = useState(
    initialAudioPrefsRef.current.ayahRepeat === 'inf'
      ? '1'
      : String(initialAudioPrefsRef.current.ayahRepeat)
  );
  const [rangeRepeatDraft, setRangeRepeatDraft] = useState(
    initialAudioPrefsRef.current.rangeRepeat === 'inf'
      ? '1'
      : String(initialAudioPrefsRef.current.rangeRepeat)
  );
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
  const dividedPollRef = useRef<number | null>(null);
  const dividedSliceHandleRef = useRef<DividedSliceHandle | null>(null);
  const dividedRunIdRef = useRef<number>(0);
  const dividedPausedRef = useRef<boolean>(false);
  const inDividedGapRef = useRef<boolean>(false);
  const dividedFallbackResumeRef = useRef<(() => void) | null>(null);
  const activeDividedSourceKeyRef = useRef<string | null>(null);
  const activeDividedBlobUrlRef = useRef<string | null>(null);
  const lastPreferredDivNonceRef = useRef<number>(0);
  const [activeDividedPartIdx, setActiveDividedPartIdx] = useState<number | null>(null);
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
    saveLocalMushafPosition({
      page,
      ayahKey: selectedAyahKey,
      mushafMode,
      wbwSurahId,
    });
  }, [page, selectedAyahKey, mushafMode, wbwSurahId]);

  useEffect(() => {
    saveLocalMushafAudioPrefs({
      selectedReciterId,
      customRangeActive,
      rangeFrom,
      rangeTo,
      ayahRepeat,
      rangeRepeat,
    });
  }, [selectedReciterId, customRangeActive, rangeFrom, rangeTo, ayahRepeat, rangeRepeat]);

  useEffect(() => {
    if (
      reciters.length > 0 &&
      selectedReciterId !== 'my-voice' &&
      !selectedReciterId.startsWith('custom:') &&
      !selectedReciterId.startsWith('divided:') &&
      !reciters.some((r) => r.id === selectedReciterId)
    ) {
      const preferred = reciters.find((r) => r.id === 'mp3q-123') || reciters[0];
      if (preferred) setSelectedReciterId(preferred.id);
    }
  }, [reciters, selectedReciterId]);

  // Sync for preferredDividedPreset is handled right after playAllDividedPreset is defined.

  useEffect(() => {
    if (activePlayingAyahKey) {
      setSelectedAyahKey(activePlayingAyahKey);
      const [s, a] = activePlayingAyahKey.split(':').map(Number);
      if (s >= 1 && s <= 114) {
        setWbwSurahId(s);
        syncPageIfNeededRef.current(s, a || 1);
      }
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
      setFromAyahDraft(String(a));
      setToAyahDraft(String(a));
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

  const activeChapter = useMemo(() => {
    if (chapters.length > 0) {
      if (selectedSurahNum && verses.some((v) => v.verse_key === selectedAyahKey)) {
        const fromSel = chapters.find((c) => c.id === selectedSurahNum);
        if (fromSel) return fromSel;
      }
      const fromPage = chapters.find((c) => page >= c.pages[0] && page <= c.pages[1]);
      if (fromPage) return fromPage;
      return chapters[0];
    }
    return {
      id: 1,
      revelation_place: 'makkah',
      revelation_order: 5,
      bismillah_pre: true,
      name_simple: 'Al-Fatihah',
      name_complex: 'Al-Fatihah',
      name_arabic: 'الفاتحة',
      verses_count: 7,
      pages: [1, 1] as [number, number],
    };
  }, [chapters, page, verses, selectedAyahKey, selectedSurahNum]);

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

  const wbwChapter = useMemo(() => {
    const byId = chapters.find((c) => c.id === wbwSurahId);
    if (byId) return byId;
    if (wbwSurahVerses.length > 0) {
      const loadedSid = Number(wbwSurahVerses[0]?.verse_key?.split(':')[0]);
      const byLoaded = chapters.find((c) => c.id === loadedSid);
      if (byLoaded) return byLoaded;
    }
    if (chapters.length === 0) {
      return {
        id: wbwSurahId,
        revelation_place: 'makkah',
        revelation_order: 1,
        bismillah_pre: wbwSurahId !== 1 && wbwSurahId !== 9,
        name_simple: `Surah ${wbwSurahId}`,
        name_complex: `Surah ${wbwSurahId}`,
        name_arabic: '',
        verses_count: wbwSurahVerses.length,
        pages: [page, page] as [number, number],
      };
    }
    return activeChapter;
  }, [chapters, wbwSurahId, wbwSurahVerses, activeChapter, page]);

  // Handle jump requests from Revision tracker, Learning Folder, or external callers
  useEffect(() => {
    if (!externalJump) return;
    const clampedPage = Math.max(1, Math.min(604, externalJump.page || 1));
    setPage(clampedPage);
    if (externalJump.ayahKey) {
      setSelectedAyahKey(externalJump.ayahKey);
      const s = Number(externalJump.ayahKey.split(':')[0]);
      if (s >= 1 && s <= 114) {
        setWbwSurahId(s);
      }
    }
    if (externalJump.wordIndex !== undefined) {
      setSelectedWordIndex(externalJump.wordIndex);
    }
  }, [externalJump]);

  const savedLearningIds = useMemo(
    () => new Set(learningWords.map((w) => w.id)),
    [learningWords]
  );

  const handleToggleSaveFromInspector = useCallback(
    (word: WordMorphology, ling: AyahLinguisticsResponse) => {
      const id = buildLearningWordId(word.surah, word.ayah, word.wordIndex);
      if (savedLearningIds.has(id)) {
        onRemoveLearningWord?.(id);
        return;
      }
      const ch = chapters.find((c) => c.id === word.surah);
      const stem = word.segments.find((s) => s.role === 'STEM') || word.segments[0];
      const romanMap: Record<string, string> = {
        '1': 'I', '2': 'II', '3': 'III', '4': 'IV', '5': 'V', '6': 'VI',
        '7': 'VII', '8': 'VIII', '9': 'IX', '10': 'X', '11': 'XI', '12': 'XII',
      };
      const rawVf = stem?.verbForm || word.segments.find((s) => s.verbForm)?.verbForm;
      const sPad = String(word.surah).padStart(3, '0');
      const aPad = String(word.ayah).padStart(3, '0');
      const wPad = String(word.wordIndex).padStart(3, '0');
      const grammarEn = word.segments
        .map((s) => s.englishDescription || s.posLabel)
        .filter(Boolean)
        .join(' + ');

      onSaveLearningWord?.({
        id,
        surah: word.surah,
        ayah: word.ayah,
        wordIndex: word.wordIndex,
        location: word.location,
        pageNumber: page,
        surahNameAr: ch?.name_arabic,
        surahNameEn: ch?.name_simple,
        arabicWord: word.arabicFull,
        wbwTranslation: word.wbwTranslation || '',
        transliteration: word.transliteration,
        rootArabic: word.root || null,
        lemmaArabic: word.lemma || stem?.lemma || null,
        posLabel: word.primaryPosLabel,
        posArabic: stem?.posArabic,
        verbForm: rawVf ? `Form ${romanMap[rawVf] || rawVf}` : null,
        grammarSummaryEn: grammarEn || stem?.englishDescription,
        grammarSummaryAr: word.corpusArabicLine,
        ayahTextUthmani: ling.verseTextUthmani,
        ayahTranslation: ling.sahihTranslation || ling.verseTranslation,
        wordAudioUrl:
          word.wordAudioUrl || `https://audio.qurancdn.com/wbw/${sPad}_${aPad}_${wPad}.mp3`,
        savedAt: new Date().toISOString(),
      });
    },
    [chapters, onRemoveLearningWord, onSaveLearningWord, page, savedLearningIds]
  );

  // Keep Nas Surah aligned when explicitly switching INTO Nas mode (after chapters have loaded)
  const prevModeRef = useRef<MushafViewMode>(mushafMode);
  useEffect(() => {
    if (chapters.length === 0) return;
    if (mushafMode === 'nas' && prevModeRef.current !== 'nas') {
      setWbwSurahId(activeChapter.id || 1);
    }
    prevModeRef.current = mushafMode;
  }, [mushafMode, activeChapter.id, chapters.length]);

  const selectNasSurah = useCallback(
    (sid: number) => {
      const clamped = Math.max(1, Math.min(114, sid));
      setWbwSurahId(clamped);
      const ch = chapters.find((c) => c.id === clamped);
      if (ch?.pages?.[0]) {
        setPage(ch.pages[0]);
      }
      if (!selectedAyahKey.startsWith(`${clamped}:`)) {
        setSelectedAyahKey(`${clamped}:1`);
        setSelectedWordIndex(null);
      }
    },
    [chapters, selectedAyahKey]
  );

  useEffect(() => {
    if (layoutMode === 'quarter') return;
    let cancelled = false;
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
          if (!cancelled) setV4FontReady(true);
        })
        .catch(() => {});

      document.fonts.load(`28px 'QCF4_QBSML'`).catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [page, layoutMode]);

  useEffect(() => {
    if (layoutMode === 'quarter') return;
    let cancelled = false;
    setLoading(true);
    setVerses([]);
    fetch(`/api/mushaf/page/${page}?v=v2-15line`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) {
          const rawVerses: QuranVerse[] = Array.isArray(data?.verses) ? data.verses : [];
          // Enforce strict V2 page slicing & monotonic Surah/Ayah/word order so verses can never mix
          const loadedVerses: QuranVerse[] = rawVerses
            .map((v) => ({
              ...v,
              words: (v.words || [])
                .filter((w) => !w.v2_page || Number(w.v2_page) === page)
                .sort((a, b) => Number(a.position || 0) - Number(b.position || 0)),
            }))
            .filter((v) => v.words.length > 0)
            .sort((a, b) => {
              const [as, aa] = String(a.verse_key).split(':').map(Number);
              const [bs, ba] = String(b.verse_key).split(':').map(Number);
              if (as !== bs) return as - bs;
              return aa - ba;
            });

          setVerses(loadedVerses);
          setLoading(false);
          const pending = pendingJumpCoordRef.current;
          if (pending) {
            const jumpKey = `${pending.surah}:${pending.ayah}`;
            if (loadedVerses.some((v) => v.verse_key === jumpKey)) {
              setSelectedAyahKey(jumpKey);
              setSelectedWordIndex(pending.wordIndex || null);
              setPendingJumpCoord(null);
              return;
            }
          }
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

  // Load whole Surah verses for continuous scrollable Nas (`النص`) view
  useEffect(() => {
    if (mushafMode !== 'nas' || layoutMode === 'quarter') return;
    const targetSurah = Math.max(1, Math.min(114, wbwSurahId || 1));
    const cached = surahVersesCacheRef.current.get(targetSurah);
    if (cached && cached.length > 0) {
      setWbwSurahVerses(cached);
      setLoadingWbwSurah(false);
      return;
    }

    let cancelled = false;
    setLoadingWbwSurah(true);
    fetch(`/api/surah/${targetSurah}/verses`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const list: QuranVerse[] = Array.isArray(d.verses) ? d.verses : [];
        if (list.length > 0) {
          surahVersesCacheRef.current.set(targetSurah, list);
        }
        setWbwSurahVerses(list);
        setLoadingWbwSurah(false);
      })
      .catch(() => {
        if (!cancelled) setLoadingWbwSurah(false);
      });

    return () => {
      cancelled = true;
    };
  }, [mushafMode, wbwSurahId, layoutMode]);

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

  // Authentic 15-line Madani Mushaf rows with collision-free Surah headers directly before starting line
  const mushafLines = useMemo(() => {
    const byLine = new Map<number, LineWordEntry[]>();
    const surahHeaderBeforeLine = new Map<number, { chapter: Chapter; showBismillah: boolean }>();

    for (const v of verses) {
      const surahId = Number(v.verse_key.split(':')[0]);
      if (v.verse_number === 1 && v.words.length > 0) {
        const firstLine = v.words[0].line_number || 1;
        const ch = chapters.find((c) => c.id === surahId);
        if (ch) {
          const showBismillah = surahId !== 1 && surahId !== 9;
          surahHeaderBeforeLine.set(firstLine, { chapter: ch, showBismillah });
        }
      }

      let wordCounter = 0;
      for (const w of v.words) {
        let globalPos = 0;
        if (w.char_type_name === 'word') {
          wordCounter++;
          const locIdx = Number(w.location?.split(':')[2]);
          globalPos = Number.isInteger(locIdx) && locIdx > 0 ? locIdx : w.position || wordCounter;
        }
        const ln = w.line_number || 1;
        if (!byLine.has(ln)) byLine.set(ln, []);
        byLine.get(ln)!.push({
          verse: v,
          word: w,
          verseWordIndex: globalPos,
        });
      }
    }

    const lineNumbers = Array.from(byLine.keys()).sort((a, b) => a - b);

    return { byLine, surahHeaderBeforeLine, lineNumbers };
  }, [verses, chapters]);

  // Lock exact stable 15-line fit-page font size (never triggers scrollbar feedback loop)
  const mushafFontMetrics = useMemo(() => {
    let visualUnits = 0;
    let maxWordsInLine = 6;

    for (const ln of mushafLines.lineNumbers) {
      const header = mushafLines.surahHeaderBeforeLine.get(ln);
      if (header) {
        visualUnits += header.showBismillah ? 2.45 : 1.3;
      }
      const entries = mushafLines.byLine.get(ln) || [];
      if (entries.length > 0) {
        visualUnits += 1.0;
        if (entries.length > maxWordsInLine) maxWordsInLine = entries.length;
      }
    }

    const units = Math.max(8, visualUnits);
    const availH = Math.max(200, sheetSize.height - 14);
    const availW = Math.max(200, sheetSize.width - 24);

    const perRowHeight = availH / units;
    const byHeight = Math.floor(perRowHeight * 0.56);
    const byWidth = Math.floor(availW / Math.max(16, maxWordsInLine * 1.62));

    const glyphPx = Math.max(11, Math.min(28, Math.min(byHeight, byWidth)));
    const headerPx = Math.max(11, Math.min(24, Math.round(glyphPx * 0.85)));

    return {
      glyphPx,
      headerPx,
      allowScroll: false,
    };
  }, [mushafLines, sheetSize]);

  // Dual-canvas persistence (RAM + IndexedDB + optional Firestore) & Undo/Redo history
  const hydratedPagesRef = useRef<Set<number>>(new Set());

  const captureCurrentSnapshot = useCallback((): PageCanvasSnapshot => {
    const hl = highlightCanvasRef.current;
    const ink = inkCanvasRef.current;
    try {
      return {
        highlight:
          hl && hl.width > 0 && hl.height > 0 && !isCanvasCompletelyBlank(hl)
            ? hl.toDataURL('image/png')
            : undefined,
        ink:
          ink && ink.width > 0 && ink.height > 0 && !isCanvasCompletelyBlank(ink)
            ? ink.toDataURL('image/png')
            : undefined,
      };
    } catch {
      return {};
    }
  }, []);

  const persistSnapshotToStorage = useCallback(
    (targetPage: number, snap: PageCanvasSnapshot) => {
      hydratedPagesRef.current.add(targetPage);
      if (!snap.highlight && !snap.ink) {
        pageAnnotationsRef.current.delete(targetPage);
        deletePageAnnotation(targetPage).catch(() => {});
      } else {
        pageAnnotationsRef.current.set(targetPage, snap);
        savePageAnnotation(targetPage, snap).catch(() => {});
      }
      if (firebaseUser) {
        syncMushafPageAnnotationToCloud(firebaseUser, targetPage, snap).catch(() => {});
      }
    },
    [firebaseUser]
  );

  const saveCurrentCanvases = useCallback(
    (targetPage: number, persistNow = false) => {
      const snap = captureCurrentSnapshot();
      if (snap.highlight || snap.ink) {
        pageAnnotationsRef.current.set(targetPage, snap);
        if (persistNow) persistSnapshotToStorage(targetPage, snap);
      } else if (persistNow) {
        persistSnapshotToStorage(targetPage, {});
      }
    },
    [captureCurrentSnapshot, persistSnapshotToStorage]
  );

  const pushUndoSnapshot = useCallback(
    (targetPage: number) => {
      const snap = captureCurrentSnapshot();
      const stack = undoStackRef.current.get(targetPage) || [];
      const nextStack = [...stack.slice(-24), snap];
      undoStackRef.current.set(targetPage, nextStack);
      redoStackRef.current.delete(targetPage);
      setHistoryTick((t) => t + 1);
    },
    [captureCurrentSnapshot]
  );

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

  const handleUndoAnnotation = useCallback(() => {
    const stack = undoStackRef.current.get(page);
    if (!stack || stack.length === 0) return;
    const prevSnap = stack[stack.length - 1];
    undoStackRef.current.set(page, stack.slice(0, -1));

    const currentSnap = captureCurrentSnapshot();
    const rStack = redoStackRef.current.get(page) || [];
    redoStackRef.current.set(page, [...rStack.slice(-24), currentSnap]);

    persistSnapshotToStorage(page, prevSnap);
    restoreCanvasesForPage(page);
    setHistoryTick((t) => t + 1);
  }, [page, captureCurrentSnapshot, persistSnapshotToStorage, restoreCanvasesForPage]);

  const handleRedoAnnotation = useCallback(() => {
    const rStack = redoStackRef.current.get(page);
    if (!rStack || rStack.length === 0) return;
    const nextSnap = rStack[rStack.length - 1];
    redoStackRef.current.set(page, rStack.slice(0, -1));

    const currentSnap = captureCurrentSnapshot();
    const uStack = undoStackRef.current.get(page) || [];
    undoStackRef.current.set(page, [...uStack.slice(-24), currentSnap]);

    persistSnapshotToStorage(page, nextSnap);
    restoreCanvasesForPage(page);
    setHistoryTick((t) => t + 1);
  }, [page, captureCurrentSnapshot, persistSnapshotToStorage, restoreCanvasesForPage]);

  useEffect(() => {
    if (layoutMode === 'quarter') return;
    let cancelled = false;
    const prevPg = prevPageRef.current;
    if (prevPg !== page) {
      if (hydratedPagesRef.current.has(prevPg)) {
        saveCurrentCanvases(prevPg, false);
      }
      prevPageRef.current = page;
    }

    const cached = pageAnnotationsRef.current.get(page);
    if (cached) {
      hydratedPagesRef.current.add(page);
      restoreCanvasesForPage(page);
      return;
    }

    restoreCanvasesForPage(page);

    (async () => {
      let stored = await getPageAnnotation(page);
      if (!stored && firebaseUser) {
        stored = await loadMushafPageAnnotationFromCloud(firebaseUser, page);
        if (stored) {
          savePageAnnotation(page, stored).catch(() => {});
        }
      }
      if (cancelled) return;
      hydratedPagesRef.current.add(page);
      if (stored) {
        pageAnnotationsRef.current.set(page, stored);
        if (prevPageRef.current === page) {
          restoreCanvasesForPage(page);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [page, layoutMode, firebaseUser, saveCurrentCanvases, restoreCanvasesForPage]);

  useEffect(() => {
    if (layoutMode === 'quarter') return;
    const sheet = sheetRef.current;
    if (!sheet || typeof ResizeObserver === 'undefined') return;

    let rafId = 0;
    let lastW = 0;
    let lastH = 0;

    const applySize = () => {
      const w = sheet.clientWidth;
      const h = sheet.clientHeight;
      if (w <= 0 || h <= 0) return;
      if (w === lastW && h === lastH) return;
      const wasMeasuredBefore = lastW > 0 && lastH > 0;
      lastW = w;
      lastH = h;
      setSheetSize((prev) =>
        prev.width === w && prev.height === h ? prev : { width: w, height: h }
      );
      if (wasMeasuredBefore && hydratedPagesRef.current.has(prevPageRef.current)) {
        saveCurrentCanvases(prevPageRef.current, false);
      }
      restoreCanvasesForPage(prevPageRef.current);
    };

    const scheduleSize = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        applySize();
      });
    };

    applySize();
    const ro = new ResizeObserver(scheduleSize);
    ro.observe(sheet);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [layoutMode, mushafMaximized, mushafMode, saveCurrentCanvases, restoreCanvasesForPage]);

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

    pushUndoSnapshot(page);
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
      hlCtx.globalAlpha = 1;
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
    saveCurrentCanvases(page, true);
  };

  const clearCanvas = () => {
    pushUndoSnapshot(page);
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
    persistSnapshotToStorage(page, {});
  };

  const canUndoPage = (undoStackRef.current.get(page)?.length || 0) > 0 && historyTick >= 0;
  const canRedoPage = (redoStackRef.current.get(page)?.length || 0) > 0 && historyTick >= 0;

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
      const targetPg =
        match?.words?.find((w) => w.v2_page)?.v2_page || match?.page_number;
      if (targetPg) {
        setPage((prev) => (prev === targetPg ? prev : targetPg));
      }
    },
    [layoutMode]
  );

  const syncPageIfNeededRef = useRef(syncPageIfNeeded);
  useEffect(() => {
    syncPageIfNeededRef.current = syncPageIfNeeded;
  }, [syncPageIfNeeded]);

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
    dividedPausedRef.current = false;
    setIsPlaying(false);
    setIsPausedAudio(false);
    setRepeatStatusLabel(null);
    loopStateRef.current = null;
  }, []);

  const clearDividedTimers = useCallback(() => {
    dividedRunIdRef.current += 1;
    dividedPausedRef.current = false;
    inDividedGapRef.current = false;
    dividedFallbackResumeRef.current = null;
    dividedSliceHandleRef.current?.stop();
    dividedSliceHandleRef.current = null;
    if (dividedPollRef.current !== null) {
      window.clearInterval(dividedPollRef.current);
      dividedPollRef.current = null;
    }
  }, []);

  const stopAudioPlayback = useCallback(() => {
    clearDividedTimers();
    stepCompletingRef.current = false;
    loopStateRef.current = null;
    activePlayTargetRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      if (audioRef.current.readyState >= 1) {
        try {
          audioRef.current.currentTime = 0;
        } catch {
          // ignore
        }
      }
    }
    setIsPlaying(false);
    setIsPausedAudio(false);
    setIsBufferingAudio(false);
    setRepeatStatusLabel(null);
    setActiveDividedPartIdx(null);
    setAudioStatusMsg(null);
  }, [clearDividedTimers]);

  const resolveDividedPresetAudioSource = useCallback(
    async (
      preset: DividedAyahPreset,
      surahOverride?: number,
      ayahOverride?: number
    ): Promise<{ url: string; offsetSec: number; sourceKey: string } | null> => {
      const cid =
        preset.customAudioId ||
        (preset.reciterId.startsWith('custom:')
          ? preset.reciterId.slice('custom:'.length)
          : undefined);
      const sNum = surahOverride || preset.surah || 1;
      const aNum = ayahOverride || preset.ayah || 1;

      if (cid) {
        const sourceKey = `custom:${cid}`;
        if (
          activeDividedSourceKeyRef.current === sourceKey &&
          activeDividedBlobUrlRef.current
        ) {
          return {
            url: activeDividedBlobUrlRef.current,
            offsetSec: preset.startOffsetSec || 0,
            sourceKey,
          };
        }
        const src =
          customAudioSources.find((c) => c.id === cid) ||
          loadCustomAudioMeta().find((c) => c.id === cid);
        if (src && !src.isLocalUpload && src.url) {
          activeDividedSourceKeyRef.current = sourceKey;
          return {
            url: src.url,
            offsetSec: preset.startOffsetSec || 0,
            sourceKey,
          };
        }
        const blobUrl = await getAudioBlobUrl(cid);
        if (blobUrl) {
          if (
            activeDividedBlobUrlRef.current &&
            activeDividedBlobUrlRef.current !== blobUrl
          ) {
            URL.revokeObjectURL(activeDividedBlobUrlRef.current);
          }
          activeDividedBlobUrlRef.current = blobUrl;
          activeDividedSourceKeyRef.current = sourceKey;
          return {
            url: blobUrl,
            offsetSec: preset.startOffsetSec || 0,
            sourceKey,
          };
        }
      }

      if (preset.audioUrl) {
        const sKey = `url:${preset.audioUrl}`;
        const offlineUrl = await getOfflineAudioBlobUrl(preset.audioUrl, sKey);
        if (offlineUrl) {
          if (activeDividedBlobUrlRef.current && activeDividedBlobUrlRef.current !== offlineUrl) {
            URL.revokeObjectURL(activeDividedBlobUrlRef.current);
          }
          activeDividedBlobUrlRef.current = offlineUrl;
          activeDividedSourceKeyRef.current = sKey;
          return {
            url: offlineUrl,
            offsetSec: preset.startOffsetSec || 0,
            sourceKey: sKey,
          };
        }
        return {
          url: preset.audioUrl,
          offsetSec: preset.startOffsetSec || 0,
          sourceKey: sKey,
        };
      }

      const rec = reciters.find((r) => r.id === preset.reciterId);
      if (rec) {
        const sPad = String(sNum).padStart(3, '0');
        const aPad = String(aNum).padStart(3, '0');
        const url =
          preset.scope === 'ayah' && rec.ayahAudioBaseUrl
            ? `${rec.ayahAudioBaseUrl.replace(/\/+$/, '')}/${sPad}${aPad}.mp3`
            : `${rec.serverUrl.replace(/\/+$/, '')}/${sPad}.mp3`;
        const sKey = `rec:${rec.id}:${sNum}:${preset.scope === 'ayah' ? aNum : 'surah'}`;
        const offlineUrl = await getOfflineAudioBlobUrl(url, sKey);
        if (offlineUrl) {
          if (activeDividedBlobUrlRef.current && activeDividedBlobUrlRef.current !== offlineUrl) {
            URL.revokeObjectURL(activeDividedBlobUrlRef.current);
          }
          activeDividedBlobUrlRef.current = offlineUrl;
          activeDividedSourceKeyRef.current = sKey;
          return {
            url: offlineUrl,
            offsetSec: preset.startOffsetSec || 0,
            sourceKey: sKey,
          };
        }
        return {
          url,
          offsetSec: preset.startOffsetSec || 0,
          sourceKey: sKey,
        };
      }
      return null;
    },
    [customAudioSources, reciters]
  );

  const waitDividedGap = useCallback(async (ms: number, runId: number): Promise<void> => {
    inDividedGapRef.current = true;
    try {
      let remaining = ms;
      while (dividedRunIdRef.current === runId && (dividedPausedRef.current || remaining > 0)) {
        const step = dividedPausedRef.current ? 90 : Math.min(80, remaining);
        await new Promise<void>((resolve) => window.setTimeout(resolve, step));
        if (!dividedPausedRef.current) {
          remaining -= step;
        }
      }
    } finally {
      inDividedGapRef.current = false;
    }
  }, []);

  const playDividedSliceOnce = useCallback(
    async (
      url: string,
      sourceKey: string,
      startAbsSec: number,
      endAbsSec: number,
      runId: number,
      voiceMappingId?: string
    ): Promise<void> => {
      if (dividedRunIdRef.current !== runId) return;

      if (voiceMappingId) {
        const vm = voiceMappings.find((v) => v.id === voiceMappingId);
        if (vm) {
          const vUrl = await getVoiceMappingAudioUrl(vm);
          if (vUrl && dividedRunIdRef.current === runId) {
            await new Promise<void>((resolve) => {
              const va = new Audio(vUrl);
              audioRef.current?.pause();
              activeDividedSourceKeyRef.current = null;
              audioRef.current = va;
              const done = () => {
                va.pause();
                URL.revokeObjectURL(vUrl);
                resolve();
              };
              va.onended = done;
              va.onerror = done;
              va
                .play()
                .then(() => {
                  setIsBufferingAudio(false);
                  setIsPlaying(true);
                })
                .catch(done);
            });
            return;
          }
        }
      }

      // Primary path: Sample-accurate Web Audio AudioBufferSourceNode slice playback
      const decodedBuffer = await decodeAudioBufferForUrl(url, sourceKey);
      if (dividedRunIdRef.current !== runId) return;

      if (decodedBuffer && decodedBuffer.duration > 0.05) {
        const safeStart = Math.max(0, Math.min(decodedBuffer.duration - 0.1, startAbsSec));
        const safeEnd = Math.max(safeStart + 0.1, Math.min(decodedBuffer.duration, endAbsSec));
        if (safeEnd <= safeStart + 0.03) return;

        audioRef.current?.pause();
        const handle = await playBufferSlice(
          decodedBuffer,
          safeStart,
          safeEnd,
          () => dividedRunIdRef.current !== runId,
          () => dividedPausedRef.current,
          {
            onPlayStateChange: (playing) => {
              if (playing && dividedRunIdRef.current === runId) {
                dividedPausedRef.current = false;
                setIsPausedAudio(false);
                setIsPlaying(true);
                setIsBufferingAudio(false);
              }
            },
          }
        );
        dividedSliceHandleRef.current = handle;
        const startedOk = await handle.started;
        if (dividedRunIdRef.current !== runId) {
          if (dividedSliceHandleRef.current === handle) {
            dividedSliceHandleRef.current = null;
          }
          return;
        }
        if (startedOk) {
          await handle.done;
          if (dividedSliceHandleRef.current === handle) {
            dividedSliceHandleRef.current = null;
          }
          return;
        }
        if (dividedSliceHandleRef.current === handle) {
          dividedSliceHandleRef.current = null;
        }
      }

      // Fallback path: Hardened HTMLAudioElement with post-play() re-seek check
      const ensureDividedAudioEl = async (forceRecreate = false): Promise<HTMLAudioElement | null> => {
        let el = audioRef.current;
        if (
          forceRecreate ||
          !el ||
          activeDividedSourceKeyRef.current !== sourceKey ||
          !el.src ||
          Boolean(el.error)
        ) {
          if (el) {
            el.pause();
            el.onloadedmetadata = null;
            el.ontimeupdate = null;
            el.onended = null;
            el.onerror = null;
          }
          el = new Audio(url);
          el.preload = 'auto';
          audioRef.current = el;
          activeDividedSourceKeyRef.current = sourceKey;
        }

        // Wait for HAVE_CURRENT_DATA (readyState >= 2) so seeking into uploaded blobs NEVER snaps back to 0:00
        if (el.readyState < 2) {
          const loaded = await new Promise<boolean>((resolve) => {
            let done = false;
            let metaFallbackTimer = 0;
            const finishWait = (ok: boolean) => {
              if (done) return;
              done = true;
              window.clearTimeout(metaFallbackTimer);
              window.clearTimeout(hardTimer);
              el!.removeEventListener('loadeddata', onReadyData);
              el!.removeEventListener('canplay', onReadyData);
              el!.removeEventListener('loadedmetadata', onMeta);
              el!.removeEventListener('error', onErr);
              resolve(ok);
            };
            const onReadyData = () => finishWait(true);
            const onMeta = () => {
              if (el!.readyState >= 2) {
                finishWait(true);
              } else {
                metaFallbackTimer = window.setTimeout(() => finishWait(el!.readyState >= 1), 1600);
              }
            };
            const onErr = () => finishWait(false);
            const hardTimer = window.setTimeout(() => finishWait(el!.readyState >= 1), 7500);
            el!.addEventListener('loadeddata', onReadyData);
            el!.addEventListener('canplay', onReadyData);
            el!.addEventListener('loadedmetadata', onMeta);
            el!.addEventListener('error', onErr);
            if (el!.readyState >= 2) finishWait(true);
          });
          if (!loaded || dividedRunIdRef.current !== runId) return null;
        }
        return el;
      };

      let audio = await ensureDividedAudioEl(false);
      if (!audio || dividedRunIdRef.current !== runId) return;

      const maxDur =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : Number.POSITIVE_INFINITY;
      const safeStart = Math.max(0, Math.min(maxDur - 0.12, startAbsSec));
      const safeEnd = Math.max(safeStart + 0.12, Math.min(maxDur, endAbsSec));
      if (safeEnd <= safeStart + 0.04) return;

      const awaitSeek = (el: HTMLAudioElement, targetSec: number, timeoutMs: number) =>
        new Promise<void>((resolve) => {
          if (!el.paused) {
            el.pause();
          }
          let seekDone = false;
          const finishSeek = () => {
            if (seekDone) return;
            seekDone = true;
            window.clearTimeout(t);
            el.removeEventListener('seeked', onSeeked);
            resolve();
          };
          const onSeeked = () => finishSeek();
          const t = window.setTimeout(finishSeek, timeoutMs);
          el.addEventListener('seeked', onSeeked);
          try {
            el.currentTime = targetSec;
          } catch {
            finishSeek();
          }
        });

      const needsSeek =
        Math.abs(audio.currentTime - safeStart) > 0.06 ||
        audio.ended ||
        audio.currentTime >= safeEnd - 0.08;

      if (needsSeek) {
        await awaitSeek(audio, safeStart, 2000);
        if (dividedRunIdRef.current !== runId) return;

        // Second-chance seek if VBR MP3 / WebM blob snapped slightly off-target
        if (audio.currentTime >= safeEnd - 0.08 || Math.abs(audio.currentTime - safeStart) > 0.4) {
          await awaitSeek(audio, safeStart, 1200);
          if (dividedRunIdRef.current !== runId) return;
        }

        // If persistent element still refuses backwards seek on repeat loops, recreate cleanly
        if (audio.currentTime >= safeEnd - 0.08) {
          const fresh = await ensureDividedAudioEl(true);
          if (!fresh || dividedRunIdRef.current !== runId) return;
          audio = fresh;
          if (safeStart > 0.05) {
            await awaitSeek(audio, safeStart, 2000);
            if (dividedRunIdRef.current !== runId) return;
          }
        }
      }

      if (dividedRunIdRef.current !== runId) return;

      await new Promise<void>((resolve) => {
        if (!audio || dividedRunIdRef.current !== runId) {
          resolve();
          return;
        }
        const activeAudio = audio;
        let settled = false;
        let checkTimer: number | null = null;
        let rafId: number | null = null;
        let playStartedAt = 0;
        let sawInsideWindow = false;
        const sliceDurMs = Math.max(180, (safeEnd - safeStart) * 1000);

        const cleanup = () => {
          if (settled) return;
          settled = true;
          activeAudio.pause();
          dividedFallbackResumeRef.current = null;
          if (checkTimer !== null) window.clearInterval(checkTimer);
          if (rafId !== null) window.cancelAnimationFrame(rafId);
          activeAudio.ontimeupdate = null;
          activeAudio.onended = null;
          activeAudio.onerror = null;
          resolve();
        };

        const checkProgress = () => {
          if (settled || dividedRunIdRef.current !== runId) {
            cleanup();
            return;
          }
          if (dividedPausedRef.current) {
            return;
          }
          const cur = activeAudio.currentTime;
          if (cur < safeEnd - 0.12 && cur >= Math.max(0, safeStart - 0.5)) {
            sawInsideWindow = true;
          }
          const elapsedMs = performance.now() - playStartedAt;
          const pastInitialSettle =
            sawInsideWindow || elapsedMs >= Math.min(2000, sliceDurMs * 0.65);
          if (activeAudio.ended || (cur >= safeEnd - 0.04 && pastInitialSettle)) {
            cleanup();
          }
        };

        const rafTick = () => {
          if (settled || dividedPausedRef.current) return;
          checkProgress();
          if (!settled && !dividedPausedRef.current) {
            rafId = window.requestAnimationFrame(rafTick);
          }
        };

        const attachWatchers = () => {
          if (!playStartedAt) playStartedAt = performance.now();
          activeAudio.ontimeupdate = checkProgress;
          if (checkTimer === null) {
            checkTimer = window.setInterval(checkProgress, 40);
          }
          if (rafId === null && !dividedPausedRef.current) {
            rafId = window.requestAnimationFrame(rafTick);
          }
        };

        dividedFallbackResumeRef.current = () => {
          if (!settled && !dividedPausedRef.current) {
            setAudioStatusMsg(null);
            attachWatchers();
          }
        };

        const onAudioEnded = () => {
          if (dividedPausedRef.current) return;
          cleanup();
        };

        activeAudio.onended = onAudioEnded;
        activeAudio.onerror = cleanup;

        const startPlay = async () => {
          while (dividedPausedRef.current && dividedRunIdRef.current === runId) {
            await new Promise<void>((r) => window.setTimeout(r, 90));
          }
          if (settled || dividedRunIdRef.current !== runId) {
            cleanup();
            return;
          }
          activeAudio
            .play()
            .then(() => {
              if (settled || dividedRunIdRef.current !== runId) {
                cleanup();
                return;
              }
              playStartedAt = performance.now();
              if (safeStart > 0.25 && Math.abs(activeAudio.currentTime - safeStart) > 0.6) {
                try {
                  activeAudio.currentTime = safeStart;
                } catch {
                  // ignore
                }
              }
              dividedPausedRef.current = false;
              setIsPausedAudio(false);
              setIsPlaying(true);
              setIsBufferingAudio(false);
              setAudioStatusMsg(null);
              // Attach watchers strictly AFTER play() resolves so stale currentTime NEVER skips repeats!
              attachWatchers();
            })
            .catch(() => {
              if (settled || dividedRunIdRef.current !== runId) {
                cleanup();
                return;
              }
              dividedPausedRef.current = true;
              setIsPlaying(false);
              setIsPausedAudio(true);
              setIsBufferingAudio(false);
              setAudioStatusMsg('Tap Resume to allow audio playback.');
            });
        };

        void startPlay();
      });
    },
    [voiceMappings]
  );

  const playDividedPresetQueue = useCallback(
    async (
      preset: DividedAyahPreset,
      startPartIdx = 0,
      singlePartOnly = false
    ) => {
      if (preset.parts.length === 0) return;
      clearDividedTimers();
      loopStateRef.current = null;
      activePlayTargetRef.current = null;
      const runId = dividedRunIdRef.current;
      dividedPausedRef.current = false;
      setIsPausedAudio(false);
      setIsBufferingAudio(true);
      setAudioStatusMsg(null);

      const safeStartIdx = Math.max(0, Math.min(preset.parts.length - 1, startPartIdx));
      const firstPart = preset.parts[safeStartIdx] || preset.parts[0];
      const targetS = firstPart?.surahNumber || preset.surah || 1;
      const targetA = firstPart?.ayahNumber || preset.startAyah || preset.ayah || 1;
      setSelectedAyahKey(`${targetS}:${targetA}`);
      syncPageIfNeededRef.current(targetS, targetA);

      const resolved = await resolveDividedPresetAudioSource(preset, targetS, targetA);
      if (!resolved || dividedRunIdRef.current !== runId) {
        setIsBufferingAudio(false);
        setIsPlaying(false);
        if (!resolved) setAudioStatusMsg(`Audio source missing for "${preset.name}".`);
        return;
      }

      const outerLoops = singlePartOnly
        ? 1
        : preset.loopCount === 'inf'
        ? 999
        : Math.max(1, Number(preset.loopCount) || 1);

      const endIdx = singlePartOnly ? safeStartIdx : preset.parts.length - 1;

      for (let loop = 1; loop <= outerLoops; loop++) {
        if (dividedRunIdRef.current !== runId) break;
        for (let idx = safeStartIdx; idx <= endIdx; idx++) {
          if (dividedRunIdRef.current !== runId) break;
          const part: DividedAyahPart = preset.parts[idx];
          if (!part) continue;

          if (idx > safeStartIdx || loop > 1) {
            audioRef.current?.pause();
            setRepeatStatusLabel(`Next: ${part.label} (${part.startSec}s–${part.endSec}s)…`);
            await waitDividedGap(420, runId);
            if (dividedRunIdRef.current !== runId) break;
          }

          setActiveDividedPartIdx(idx);
          if (part.ayahNumber) {
            const pS = part.surahNumber || preset.surah || targetS;
            setSelectedAyahKey(`${pS}:${part.ayahNumber}`);
            syncPageIfNeededRef.current(pS, part.ayahNumber);
          }

          const reps =
            part.repeatCount === 'inf' ? 999 : Math.max(1, Number(part.repeatCount) || 1);
          for (let r = 1; r <= reps; r++) {
            if (dividedRunIdRef.current !== runId) break;
            if (r > 1) {
              audioRef.current?.pause();
              setRepeatStatusLabel(`${part.label} · Repeat ${r}/${part.repeatCount === 'inf' ? '∞' : reps}…`);
              await waitDividedGap(340, runId);
              if (dividedRunIdRef.current !== runId) break;
            }
            setRepeatStatusLabel(
              `${part.label} (${part.startSec}s–${part.endSec}s) · ${r}/${
                part.repeatCount === 'inf' ? '∞' : reps
              }`
            );
            await playDividedSliceOnce(
              resolved.url,
              resolved.sourceKey,
              resolved.offsetSec + part.startSec,
              resolved.offsetSec + part.endSec,
              runId,
              part.useVoiceMappingId
            );
          }

          if (
            !singlePartOnly &&
            preset.orderMode === 'cumulative' &&
            idx >= 1 &&
            dividedRunIdRef.current === runId
          ) {
            audioRef.current?.pause();
            await waitDividedGap(380, runId);
            if (dividedRunIdRef.current !== runId) break;
            setRepeatStatusLabel(`Connecting Parts 1–${idx + 1}…`);
            const cumSlice = preset.parts.slice(0, idx + 1);
            const cumStart = Math.min(...cumSlice.map((p) => p.startSec));
            const cumEnd = Math.max(...cumSlice.map((p) => p.endSec));
            await playDividedSliceOnce(
              resolved.url,
              resolved.sourceKey,
              resolved.offsetSec + cumStart,
              resolved.offsetSec + cumEnd,
              runId
            );
          }
        }
      }

      if (dividedRunIdRef.current === runId) {
        audioRef.current?.pause();
        dividedPausedRef.current = false;
        setIsPlaying(false);
        setIsPausedAudio(false);
        setIsBufferingAudio(false);
        setRepeatStatusLabel(null);
        setActiveDividedPartIdx(null);
      }
    },
    [clearDividedTimers, resolveDividedPresetAudioSource, playDividedSliceOnce, waitDividedGap]
  );

  const playSurahAyah = useCallback(
    async (s: number, a: number, reciterIdOverride?: string) => {
      const chosenId = reciterIdOverride || selectedReciterId;

      clearDividedTimers();
      dividedPausedRef.current = false;
      setIsPausedAudio(false);
      stepCompletingRef.current = false;
      setAudioStatusMsg(null);

      // Path -2: Divided Audio Preset (`divided:<presetId>`) — ALWAYS honor part repeats & cumulative mode
      if (chosenId.startsWith('divided:')) {
        const presetId = chosenId.slice('divided:'.length);
        const preset =
          dividedPresets.find((p) => p.id === presetId) ||
          loadDividedAyahPresets().find((p) => p.id === presetId);
        if (!preset || preset.parts.length === 0) {
          setIsPlaying(false);
          setIsBufferingAudio(false);
          setAudioStatusMsg('Divided preset not found.');
          return;
        }

        const hasPerAyahParts = preset.parts.some((p) => typeof p.ayahNumber === 'number');
        if (!hasPerAyahParts || preset.scope === 'ayah') {
          await playDividedPresetQueue(preset, 0, preset.orderMode === 'single');
          return;
        }

        const partIdx = preset.parts.findIndex(
          (p) => (p.surahNumber || preset.surah) === s && p.ayahNumber === a
        );
        if (partIdx < 0) {
          setIsPlaying(false);
          setIsBufferingAudio(false);
          setAudioStatusMsg(
            `Ayah ${s}:${a} is not in "${preset.name}" — tap Play or switch Ayah.`
          );
          loopStateRef.current = null;
          return;
        }

        await playDividedPresetQueue(preset, partIdx, preset.orderMode === 'single');
        return;
      }

      // Path -1: Uploaded Custom Recitation Audio (`custom:<id>`)
      if (chosenId.startsWith('custom:')) {
        const customId = chosenId.slice('custom:'.length);
        const src =
          customAudioSources.find((item) => item.id === customId) ||
          loadCustomAudioMeta().find((item) => item.id === customId);
        if (!src) {
          setIsPlaying(false);
          setIsBufferingAudio(false);
          setAudioStatusMsg('Uploaded recitation source not found.');
          return;
        }
        let resolvedUrl = src.url || '';
        let revokeLater: string | null = null;
        if (src.isLocalUpload) {
          const objUrl = await getAudioBlobUrl(src.id);
          if (objUrl) {
            resolvedUrl = objUrl;
            revokeLater = objUrl;
          }
        }
        if (!resolvedUrl) {
          setIsPlaying(false);
          setIsBufferingAudio(false);
          setAudioStatusMsg(`Missing local file for "${src.label}".`);
          return;
        }

        const srcTargetSurah = src.surah || s;
        const srcTargetAyah = src.startAyah || a;
        if (src.surah && src.surah !== s) {
          const ch = chapters.find((c) => c.id === src.surah);
          const jumpPg = src.pageStart || ch?.pages[0];
          if (jumpPg) setPage(jumpPg);
          setSelectedAyahKey(`${srcTargetSurah}:${srcTargetAyah}`);
        } else if (src.pageStart && page !== src.pageStart && src.scopeType === 'page') {
          setPage(src.pageStart);
        }

        const existingAudio = audioRef.current;
        if (existingAudio) {
          existingAudio.pause();
          existingAudio.onloadedmetadata = null;
          existingAudio.ontimeupdate = null;
          existingAudio.onended = null;
          existingAudio.onerror = null;
        }
        activeDividedSourceKeyRef.current = null;
        activePlayTargetRef.current = {
          surah: srcTargetSurah,
          ayah: srcTargetAyah,
          reciterId: chosenId,
        };
        const audio = new Audio(resolvedUrl);
        audioRef.current = audio;
        audio.onended = () => {
          if (revokeLater) URL.revokeObjectURL(revokeLater);
          setIsPlaying(false);
        };
        audio.onerror = () => {
          if (revokeLater) URL.revokeObjectURL(revokeLater);
          setIsPlaying(false);
          setAudioStatusMsg(`Could not play "${src.label}".`);
        };
        audio
          .play()
          .then(() => setIsPlaying(true))
          .catch(() => setAudioStatusMsg('Browser blocked playback — click Play again.'));
        return;
      }

      setSelectedAyahKey(`${s}:${a}`);
      setRepeatStatusLabel(formatRepeatProgress());
      syncPageIfNeeded(s, a);

      // Path 0: Personal "My Voice" IndexedDB Memory Matched to Clicked Word/Ayah
      if (chosenId === 'my-voice') {
        const match = findMatchingVoiceMapping(voiceMappings, s, a, selectedWordIndex);
        if (!match) {
          setIsPlaying(false);
          setIsBufferingAudio(false);
          setAudioStatusMsg(`No personal recording saved for ${s}:${a} — record in Audio Division.`);
          return;
        }
        const blobUrl = await getVoiceMappingAudioUrl(match);
        if (!blobUrl) {
          setAudioStatusMsg(`Saved voice blob missing for ${s}:${a}.`);
          return;
        }
        const existingAudio = audioRef.current;
        if (existingAudio) {
          existingAudio.pause();
          existingAudio.onloadedmetadata = null;
          existingAudio.ontimeupdate = null;
          existingAudio.onended = null;
          existingAudio.onerror = null;
        }
        activeDividedSourceKeyRef.current = null;
        activePlayTargetRef.current = { surah: s, ayah: a, reciterId: 'my-voice' };
        const audio = new Audio(blobUrl);
        audioRef.current = audio;
        audio.onended = () => {
          URL.revokeObjectURL(blobUrl);
          if (stepCompletingRef.current) return;
          stepCompletingRef.current = true;
          advancePlaybackLoop();
        };
        audio.onerror = () => {
          URL.revokeObjectURL(blobUrl);
          setIsPlaying(false);
          setAudioStatusMsg('Could not play personal voice recording.');
        };
        audio
          .play()
          .then(() => setIsPlaying(true))
          .catch(() => setAudioStatusMsg('Browser blocked playback — click Play again.'));
        return;
      }

      const reciter = reciters.find((r) => r.id === chosenId) || reciters[0];
      if (!reciter) {
        setAudioStatusMsg('Loading reciters…');
        return;
      }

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

        activeDividedSourceKeyRef.current = null;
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
        activeDividedSourceKeyRef.current = null;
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
          if (stepCompletingRef.current || dividedPausedRef.current) return;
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
    [reciters, selectedReciterId, voiceMappings, selectedWordIndex, dividedPresets, playDividedPresetQueue, formatRepeatProgress, syncPageIfNeeded, advancePlaybackLoop]
  );

  useEffect(() => {
    playSingleAyahRef.current = playSurahAyah;
  }, [playSurahAyah]);

  const playAllDividedPreset = useCallback(
    (preset: DividedAyahPreset) => {
      void unlockAudioContext();
      if (preset.parts.length === 0) return;
      setShowRangePopover(false);
      playDividedPresetQueue(preset, 0, preset.orderMode === 'single');
    },
    [playDividedPresetQueue]
  );

  useEffect(() => {
    if (
      preferredDividedPreset &&
      preferredDividedPreset.nonce !== lastPreferredDivNonceRef.current
    ) {
      const preset = dividedPresets.find((p) => p.id === preferredDividedPreset.presetId);
      if (preset) {
        lastPreferredDivNonceRef.current = preferredDividedPreset.nonce;
        stopAudioPlayback();
        activeDividedSourceKeyRef.current = null;
        setCustomRangeActive(false);
        setSelectedReciterId(`divided:${preset.id}`);
        setActiveDividedPartIdx(null);
        setAudioStatusMsg(null);
        const firstPart = preset.parts[0];
        const targetS = firstPart?.surahNumber || preset.surah || 1;
        const targetA = firstPart?.ayahNumber || preset.startAyah || preset.ayah || 1;
        setSelectedAyahKey(`${targetS}:${targetA}`);
        if (preset.pageStart) {
          setPage(preset.pageStart);
        } else {
          syncPageIfNeededRef.current(targetS, targetA);
        }
        if (preferredDividedPreset.autoPlay) {
          playDividedPresetQueue(preset, 0, preset.orderMode === 'single');
        }
      }
    }
  }, [preferredDividedPreset, dividedPresets, stopAudioPlayback, playDividedPresetQueue]);

  const startRangePlayback = useCallback(
    (reciterIdOverride?: string) => {
      void unlockAudioContext();
      const chosenId = reciterIdOverride || selectedReciterId;
      if (chosenId.startsWith('divided:')) {
        const presetId = chosenId.slice('divided:'.length);
        const preset =
          dividedPresets.find((p) => p.id === presetId) ||
          loadDividedAyahPresets().find((p) => p.id === presetId);
        if (preset && preset.parts.length > 0) {
          setShowRangePopover(false);
          if (preset.orderMode === 'single') {
            playDividedPresetQueue(preset, activeDividedPartIdx ?? 0, true);
          } else {
            playDividedPresetQueue(preset, 0, false);
          }
          return;
        }
      }

      const from = customRangeActive
        ? rangeFrom
        : { surah: selectedSurahNum || 1, ayah: selectedAyahNum || 1 };
      const to = customRangeActive
        ? rangeTo
        : { surah: selectedSurahNum || 1, ayah: selectedAyahNum || 1 };
      const sequence = buildAyahSequence(from, to, chapters);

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
    [
      customRangeActive,
      rangeFrom,
      rangeTo,
      selectedSurahNum,
      selectedAyahNum,
      chapters,
      selectedReciterId,
      dividedPresets,
      activeDividedPartIdx,
      playDividedPresetQueue,
      playSurahAyah,
    ]
  );

  const togglePlaySelectedAyah = () => {
    void unlockAudioContext();
    if (isPlaying) {
      dividedPausedRef.current = true;
      dividedSliceHandleRef.current?.pause();
      audioRef.current?.pause();
      setIsPlaying(false);
      setIsPausedAudio(true);
    } else if (
      isPausedAudio &&
      (dividedRunIdRef.current > 0 ||
        dividedSliceHandleRef.current !== null ||
        loopStateRef.current !== null ||
        activePlayTargetRef.current !== null)
    ) {
      const target = activePlayTargetRef.current;
      const singleTargetChanged =
        !customRangeActive &&
        loopStateRef.current?.sequence.length === 1 &&
        target &&
        `${target.surah}:${target.ayah}` !== selectedAyahKey;

      if (singleTargetChanged) {
        startRangePlayback();
        return;
      }

      // Resume right where playback paused (either mid-slice or during inter-part gap)!
      dividedPausedRef.current = false;
      setIsPausedAudio(false);
      if (inDividedGapRef.current) {
        setIsPlaying(true);
      } else if (dividedSliceHandleRef.current) {
        dividedSliceHandleRef.current.resume();
        setIsPlaying(true);
      } else if (audioRef.current && audioRef.current.src && !audioRef.current.ended) {
        audioRef.current
          .play()
          .then(() => {
            setIsPlaying(true);
            dividedFallbackResumeRef.current?.();
          })
          .catch(() => startRangePlayback());
      } else {
        setIsPlaying(true);
      }
    } else {
      startRangePlayback();
    }
  };

  const handleReciterChange = (newReciterId: string) => {
    if (isPlayingRef.current) {
      void unlockAudioContext();
    }
    clearDividedTimers();
    audioRef.current?.pause();
    activeDividedSourceKeyRef.current = null;
    dividedPausedRef.current = false;
    setIsPlaying(false);
    setIsPausedAudio(false);
    setIsBufferingAudio(false);
    setRepeatStatusLabel(null);
    setActiveDividedPartIdx(null);
    setAudioStatusMsg(null);
    setSelectedReciterId(newReciterId);
    loopStateRef.current = null;
    activePlayTargetRef.current = null;

    if (newReciterId.startsWith('divided:')) {
      setCustomRangeActive(false);
      setShowRangePopover(false);
      const pid = newReciterId.slice('divided:'.length);
      const preset =
        dividedPresets.find((p) => p.id === pid) ||
        loadDividedAyahPresets().find((p) => p.id === pid);
      if (preset) {
        const firstPart = preset.parts[0];
        const targetS = firstPart?.surahNumber || preset.surah || 1;
        const targetA = firstPart?.ayahNumber || preset.startAyah || preset.ayah || 1;
        setSelectedAyahKey(`${targetS}:${targetA}`);
        if (preset.pageStart && page !== preset.pageStart) {
          setPage(preset.pageStart);
        } else {
          syncPageIfNeededRef.current(targetS, targetA);
        }
        if (isPlayingRef.current) {
          playAllDividedPreset(preset);
        }
        return;
      }
    }

    if (isPlayingRef.current) {
      playSurahAyah(selectedSurahNum || 1, selectedAyahNum || 1, newReciterId);
    }
  };

  useEffect(() => {
    return () => {
      clearDividedTimers();
      audioRef.current?.pause();
      wordAudioRef.current?.pause();
      if (activeDividedBlobUrlRef.current) {
        URL.revokeObjectURL(activeDividedBlobUrlRef.current);
      }
    };
  }, [clearDividedTimers]);

  const currentReciter = useMemo(
    () => reciters.find((r) => r.id === selectedReciterId) || reciters[0],
    [reciters, selectedReciterId]
  );

  const activeDividedPreset = useMemo(
    () =>
      selectedReciterId.startsWith('divided:')
        ? dividedPresets.find((p) => `divided:${p.id}` === selectedReciterId) || null
        : null,
    [selectedReciterId, dividedPresets]
  );

  const visibleOptionalTabs = useMemo(
    () => OPTIONAL_TABS_META.filter((t) => enabledTabs[t.id]),
    [enabledTabs]
  );

  const handleJumpFromRootModal = (targetSurah: number, targetAyah: number, targetWord: number) => {
    setSelectedAyahKey(`${targetSurah}:${targetAyah}`);
    setSelectedWordIndex(targetWord || null);
    setPendingJumpCoord({ surah: targetSurah, ayah: targetAyah, wordIndex: targetWord });
    setWbwSurahId(targetSurah);
    syncPageIfNeeded(targetSurah, targetAyah);
  };

  const handleSheetTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (
      activeTool !== 'none' ||
      (mushafMode !== 'mushaf' && mushafMode !== 'custom') ||
      e.touches.length !== 1
    ) {
      touchSwipeRef.current = null;
      return;
    }
    const t = e.touches[0];
    touchSwipeRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
  };

  const handleSheetTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchSwipeRef.current;
    touchSwipeRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const dt = Date.now() - start.time;

    if (dt > 750 || Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.35) {
      return;
    }

    const goNext = swipeRtl ? dx > 0 : dx < 0;
    if (goNext) {
      setPage((p) => Math.min(604, p + 1));
    } else {
      setPage((p) => Math.max(1, p - 1));
    }
  };

  const mushafModeShortLabel =
    mushafMode === 'mushaf'
      ? 'المصحف'
      : mushafMode === 'nas'
      ? 'النص'
      : mushafMode === 'custom'
      ? 'مصحفي'
      : 'ترتيل';

  // Reusable Panel: Full-Page KFGQPC V4 Mushaf Card (Streamlined Header: Settings ⚙️ + Page/Surah Skip + Maximize)
  const renderMushafCard = (_compactHeader = false) => (
    <section
      className={`${
        mushafMaximized
          ? 'fixed inset-2 sm:inset-4 z-[80]'
          : 'min-w-0 w-full h-full min-h-0 relative z-10'
      } rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] p-2 sm:p-2.5 shadow-2xl flex flex-col overflow-hidden`}
    >
      {/* Ultra-Clean Mushaf Header Bar: Single ⚙️ Settings + Nas Size Controls (when Nas) + Skip Buttons + Maximize */}
      <div
        dir="rtl"
        className="min-h-[38px] shrink-0 flex flex-wrap sm:flex-nowrap items-center justify-between gap-1.5 pb-1.5 mb-1 border-b border-[#B6CDA2]/40 text-xs text-stone-900"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setShowMushafSettings((s) => !s)}
            title="المصحف والإعدادات · Navigation, View Mode & Text Sizes"
            aria-label="Mushaf Settings"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-lg border text-[11px] font-bold transition-colors shrink-0 ${
              showMushafSettings
                ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                : 'bg-white border-[#B6CDA2] text-stone-900 hover:bg-[#B6CDA2]/25'
            }`}
          >
            <Settings className="w-3.5 h-3.5 text-emerald-800" />
            <span>الإعدادات</span>
          </button>

          <span className="truncate font-ar text-[12px] font-bold text-emerald-950">
            {mushafModeShortLabel}
            {(mushafMode === 'nas' ? wbwChapter.name_arabic : activeChapter.name_arabic)
              ? ` · ${mushafMode === 'nas' ? wbwChapter.name_arabic : activeChapter.name_arabic}`
              : ''}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0" dir="ltr">
          {mushafMode === 'nas' ? (
            <>
              <button
                type="button"
                onClick={() => selectNasSurah(wbwSurahId - 1)}
                disabled={wbwSurahId <= 1}
                aria-label="Previous Surah"
                className="p-1 rounded-lg border border-[#B6CDA2] bg-white text-stone-900 hover:bg-[#B6CDA2]/25 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono-tabular text-[10.5px] font-bold text-stone-900 w-[44px] sm:w-[48px] text-center">
                {wbwSurahId}/114
              </span>
              <button
                type="button"
                onClick={() => selectNasSurah(wbwSurahId + 1)}
                disabled={wbwSurahId >= 114}
                aria-label="Next Surah"
                className="p-1 rounded-lg border border-[#B6CDA2] bg-white text-stone-900 hover:bg-[#B6CDA2]/25 disabled:opacity-40"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                aria-label="Previous Mushaf Page"
                className="p-1 rounded-lg border border-[#B6CDA2] bg-white text-stone-900 hover:bg-[#B6CDA2]/25 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="font-mono-tabular text-[10.5px] font-bold text-stone-900 w-[48px] text-center">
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
            </>
          )}

          <button
            type="button"
            onClick={() => setMushafMaximized((m) => !m)}
            title={mushafMaximized ? 'Restore Mushaf panel' : 'Maximize Mushaf panel'}
            aria-label="Toggle Mushaf fullscreen"
            className="p-1 rounded-lg border border-[#B6CDA2] bg-white text-stone-800 hover:bg-[#B6CDA2]/25"
          >
            {mushafMaximized ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Unified Mushaf Settings Popover (Exact 4 View Modes, Navigation, Tajweed & Sizing) */}
      {showMushafSettings && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute top-12 right-2.5 z-40 w-[calc(100%-20px)] max-w-[330px] max-h-[82vh] overflow-y-auto custom-scrollbar rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] shadow-2xl p-3 text-xs text-stone-900 space-y-3"
        >
          <div className="flex items-center justify-between pb-1.5 border-b border-[#B6CDA2]/50">
            <span className="font-bold text-emerald-950 flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-800" />
              <span>إعدادات المصحف · Mushaf Settings</span>
            </span>
            <button
              type="button"
              onClick={() => setShowMushafSettings(false)}
              className="p-0.5 rounded hover:bg-[#B6CDA2]/30"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* 1. Exact 4 View Modes */}
          <div className="space-y-1">
            <div className="text-[10.5px] font-bold text-stone-700">عرض المصحف · View Mode</div>
            <div className="grid grid-cols-2 gap-1">
              {(
                [
                  { id: 'mushaf', label: 'المصحف' },
                  { id: 'nas', label: 'النص · Nas' },
                  { id: 'custom', label: 'مصحفي' },
                  { id: 'tarteel', label: 'ترتيل · Tarteel' },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    setMushafMode(mode.id);
                    if (mode.id === 'nas') {
                      setWbwSurahId(activeChapter.id || 1);
                    }
                  }}
                  className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold transition-colors ${
                    mushafMode === mode.id
                      ? 'bg-emerald-800 border-emerald-900 text-white'
                      : 'bg-white border-[#B6CDA2] text-stone-800 hover:bg-[#B6CDA2]/20'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Navigate By Surah / Juz / Page */}
          <div className="space-y-1.5 bg-white p-2 rounded-xl border border-[#B6CDA2]/60">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10.5px] font-bold text-stone-700">الانتقال · Navigate By</span>
              <div className="flex items-center gap-0.5 bg-[#EEF4DF] p-0.5 rounded-lg border border-[#B6CDA2]/70">
                {(['surah', 'juz', 'page'] as NavMode[]).map((nm) => (
                  <button
                    key={nm}
                    type="button"
                    onClick={() => setNavMode(nm)}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold capitalize ${
                      navMode === nm ? 'bg-[#B6CDA2] text-black' : 'text-stone-700'
                    }`}
                  >
                    {nm}
                  </button>
                ))}
              </div>
            </div>

            {navMode === 'surah' && (
              <select
                aria-label="اختر السورة"
                value={mushafMode === 'nas' ? wbwSurahId : activeChapter.id}
                onChange={(e) => {
                  const sid = Number(e.target.value);
                  selectNasSurah(sid);
                }}
                className="w-full bg-[#FCF9F0] text-stone-900 border border-[#B6CDA2] rounded-lg px-2 py-1.5 text-[11px] font-bold focus:outline-none"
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
                  if (startPg) {
                    setPage(startPg);
                    const ch = chapters.find((c) => startPg >= c.pages[0] && startPg <= c.pages[1]);
                    if (ch) setWbwSurahId(ch.id);
                  }
                }}
                className="w-full bg-[#FCF9F0] text-stone-900 border border-[#B6CDA2] rounded-lg px-2 py-1.5 text-[11px] font-bold focus:outline-none"
              >
                {JUZ_START_PAGES.map((pg, idx) => (
                  <option key={idx + 1} value={idx + 1}>
                    الجزء {idx + 1} · Juz {idx + 1} (Page {pg})
                  </option>
                ))}
              </select>
            )}

            {navMode === 'page' && (
              <select
                aria-label="اختر الصفحة"
                value={page}
                onChange={(e) => {
                  const pg = Number(e.target.value);
                  setPage(pg);
                  const ch = chapters.find((c) => pg >= c.pages[0] && pg <= c.pages[1]);
                  if (ch) setWbwSurahId(ch.id);
                }}
                className="w-full bg-[#FCF9F0] text-stone-900 border border-[#B6CDA2] rounded-lg px-2 py-1.5 text-[11px] font-bold focus:outline-none"
              >
                {Array.from({ length: 604 }, (_, idx) => idx + 1).map((pg) => (
                  <option key={pg} value={pg}>
                    صفحة {pg} · Page {pg}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* 3. Reading, Nas Toggles & Swipe Toggles */}
          <div className="flex flex-wrap gap-1.5">
            {mushafMode === 'mushaf' && (
              <button
                type="button"
                onClick={() => setTajweedEnabled((t) => !t)}
                className={`w-full px-2 py-1.5 rounded-lg border text-[10.5px] font-bold transition-colors ${
                  tajweedEnabled
                    ? 'bg-emerald-800 border-emerald-800 text-white'
                    : 'bg-white border-[#B6CDA2] text-stone-700'
                }`}
              >
                ألوان التجويد (المصحف) · Tajweed {tajweedEnabled ? 'ON' : 'OFF'}
              </button>
            )}

            {mushafMode === 'nas' && (
              <>
                <button
                  type="button"
                  onClick={() => setNasShowWbw((v) => !v)}
                  className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border text-[10.5px] font-bold transition-colors ${
                    nasShowWbw
                      ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                      : 'bg-white border-[#B6CDA2] text-stone-800 hover:bg-[#B6CDA2]/20'
                  }`}
                >
                  <Languages className="w-3.5 h-3.5" />
                  <span>كلمة بكلمة {nasShowWbw ? 'ON' : 'OFF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNasTajweed((t) => !t)}
                  className={`flex-1 px-2 py-1.5 rounded-lg border text-[10.5px] font-bold transition-colors ${
                    nasTajweed
                      ? 'bg-emerald-800 border-emerald-800 text-white'
                      : 'bg-white border-[#B6CDA2] text-stone-700'
                  }`}
                >
                  تجويد {nasTajweed ? 'ON' : 'OFF'}
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setSwipeRtl((v) => !v)}
              title="Change touch swipe direction for turning Mushaf pages"
              className="w-full px-2 py-1 rounded-lg border border-[#B6CDA2] bg-white text-[10.5px] font-bold text-stone-800 hover:bg-[#B6CDA2]/20"
            >
              Swipe Pages: {swipeRtl ? 'Arabic RTL Book (→ Next)' : 'Standard LTR (← Next)'}
            </button>
          </div>
        </div>
      )}

      {mushafMaximized && (
        <div className="relative z-20 shrink-0 mb-1.5">
          {renderAnnotationToolbar(layoutMode === 'mobile')}
        </div>
      )}

      {/* Mushaf Sheet Frame — Swipeable Page / Continuous Nas Text + Annotation Canvases */}
      <div
        ref={sheetRef}
        onTouchStart={handleSheetTouchStart}
        onTouchEnd={handleSheetTouchEnd}
        className="mushaf-sheet relative flex-1 min-h-0 w-full rounded-xl border border-[#B6CDA2]/60 bg-[#FCF9F0] px-2.5 sm:px-4 py-1 flex flex-col justify-between overflow-hidden"
      >
        {/* Highlighter Layer (z-[15] + mix-blend-multiply keeps BOTH 15-line DOM & opaque PDF/Images 100% readable) */}
        <canvas
          ref={highlightCanvasRef}
          className="absolute inset-0 z-[15] opacity-55 mix-blend-multiply pointer-events-none"
        />

        {/* Pen & Hide-Ayah Layer (z-20) */}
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

        {/* Active View Content (z-10) */}
        {mushafMode === 'custom' ? (
          <CustomMushafView madaniPage={page} chapters={chapters} />
        ) : mushafMode === 'tarteel' ? (
          <div className="relative z-10 flex-1 min-h-0 flex flex-col">
            <TarteelModeView
              embedUrl={tarteelEmbedUrl}
              onChangeEmbedUrl={onChangeTarteelEmbedUrl}
              isRevisionSideOpen={tarteelRevisionSplit}
              onToggleRevisionSide={() => setTarteelRevisionSplit((v) => !v)}
            />
          </div>
        ) : mushafMode === 'nas' ? (
          loadingWbwSurah ? (
            <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-2 text-stone-600">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-700" />
              <span className="text-xs font-medium">
                جاري تحميل سورة {wbwChapter.name_arabic || wbwChapter.name_simple}…
              </span>
            </div>
          ) : (
            <div
              className={`relative z-10 flex-1 min-h-0 overflow-y-auto custom-scrollbar px-1 sm:px-3 py-2 ${
                nasTajweed ? 'tajweed-enabled' : ''
              }`}
            >
              {/* Clean Classic Parchment Surah Header & Nas-Exclusive Controls */}
              <div className="pb-3 mb-3 border-b border-stone-300/80 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span dir="rtl" className="font-quran text-xl sm:text-2xl font-bold text-stone-900">
                      {wbwChapter.name_arabic ? `سُورَةُ ${wbwChapter.name_arabic}` : `Surah ${wbwSurahId}`}
                    </span>
                    <span className="text-xs font-medium text-stone-600">
                      {wbwChapter.name_simple} ({wbwSurahVerses.length})
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowNasSizePanel((v) => !v)}
                      title="Independent font sizes for Text Quran (Arabic, Word-by-Word, Translations)"
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                        showNasSizePanel
                          ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                          : 'bg-white border-[#B6CDA2] text-stone-800 hover:bg-[#B6CDA2]/20'
                      }`}
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      <span>Text Sizes</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNasShowWbw((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                        nasShowWbw
                          ? 'bg-emerald-800 border-emerald-900 text-white'
                          : 'bg-white border-[#B6CDA2] text-stone-800'
                      }`}
                    >
                      <Languages className="w-3 h-3" />
                      <span>كلمة بكلمة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNasTajweed((t) => !t)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
                        nasTajweed
                          ? 'bg-emerald-800 border-emerald-900 text-white'
                          : 'bg-white border-[#B6CDA2] text-stone-800'
                      }`}
                    >
                      تجويد {nasTajweed ? 'ON' : 'OFF'}
                    </button>
                    <select
                      aria-label="Choose Surah for Nas Reading"
                      value={wbwSurahId}
                      onChange={(e) => selectNasSurah(Number(e.target.value))}
                      className="bg-white border border-[#B6CDA2] rounded-lg px-2 py-1 text-xs font-bold text-stone-900 max-w-[165px]"
                    >
                      {chapters.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          {ch.id}. {ch.name_arabic} — {ch.name_simple}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Nas-Exclusive 3-Layer Font Size Controls (Quran Arabic / Word-to-Word EN / Translation EN) */}
                {showNasSizePanel && (
                  <div
                    dir="ltr"
                    className="rounded-xl border border-[#B6CDA2] bg-white p-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between font-bold text-stone-800">
                        <span>Quran Arabic</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setNasFontSize((s) => Math.max(16, s - 2))}
                            className="w-5 h-5 rounded border border-[#B6CDA2] bg-[#FCF9F0] font-bold"
                          >
                            −
                          </button>
                          <span className="font-mono-tabular text-emerald-900 w-9 text-center">
                            {nasFontSize}px
                          </span>
                          <button
                            type="button"
                            onClick={() => setNasFontSize((s) => Math.min(84, s + 2))}
                            className="w-5 h-5 rounded border border-[#B6CDA2] bg-[#FCF9F0] font-bold"
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={16}
                        max={84}
                        value={nasFontSize}
                        onChange={(e) => setNasFontSize(Number(e.target.value))}
                        className="w-full accent-emerald-800"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between font-bold text-stone-800">
                        <span>Word-to-Word EN</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setNasWbwFontSize((s) => Math.max(9, s - 1))}
                            className="w-5 h-5 rounded border border-[#B6CDA2] bg-[#FCF9F0] font-bold"
                          >
                            −
                          </button>
                          <span className="font-mono-tabular text-emerald-900 w-9 text-center">
                            {nasWbwFontSize}px
                          </span>
                          <button
                            type="button"
                            onClick={() => setNasWbwFontSize((s) => Math.min(26, s + 1))}
                            className="w-5 h-5 rounded border border-[#B6CDA2] bg-[#FCF9F0] font-bold"
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={9}
                        max={26}
                        value={nasWbwFontSize}
                        onChange={(e) => setNasWbwFontSize(Number(e.target.value))}
                        className="w-full accent-emerald-800"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between font-bold text-stone-800">
                        <span>Translation EN</span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setNasTransFontSize((s) => Math.max(11, s - 1))}
                            className="w-5 h-5 rounded border border-[#B6CDA2] bg-[#FCF9F0] font-bold"
                          >
                            −
                          </button>
                          <span className="font-mono-tabular text-emerald-900 w-9 text-center">
                            {nasTransFontSize}px
                          </span>
                          <button
                            type="button"
                            onClick={() => setNasTransFontSize((s) => Math.min(30, s + 1))}
                            className="w-5 h-5 rounded border border-[#B6CDA2] bg-[#FCF9F0] font-bold"
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={11}
                        max={30}
                        value={nasTransFontSize}
                        onChange={(e) => setNasTransFontSize(Number(e.target.value))}
                        className="w-full accent-emerald-800"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Bismillah stays fixed size cleanly — never bloated or shrunk by Arabic verse size */}
              {wbwSurahId !== 1 && wbwSurahId !== 9 && (
                <div
                  dir="rtl"
                  style={{ fontSize: '24px' }}
                  className="text-center font-quran text-stone-900 pb-4 mb-2 border-b border-stone-200/80"
                >
                  بِسْمِ اللَّهِ الرَّحْمَـٰنِ الرَّحِيمِ
                </div>
              )}

              <div className="divide-y divide-stone-300/75">
                {wbwSurahVerses.map((v) => {
                  const isSelected = selectedAyahKey === v.verse_key;
                  const [vS, vA] = v.verse_key.split(':').map(Number);
                  const sahihTrans = cleanTranslationText(
                    v.translations?.find((t) => t.resource_id === 20)?.text ||
                      v.translations?.[0]?.text
                  );
                  const muhsinTrans = cleanTranslationText(
                    v.translations?.find((t) => t.resource_id === 203)?.text
                  );
                  let spokenPos = 0;

                  return (
                    <article
                      key={v.verse_key}
                      onClick={() => setSelectedAyahKey(v.verse_key)}
                      className={`py-5 first:pt-2 space-y-5 transition-colors ${
                        isSelected ? 'bg-[#EFE6CE]/35 -mx-2 px-2 rounded-lg' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-stone-500">
                        <span className="font-mono-tabular font-semibold text-emerald-900">
                          {v.verse_key}
                        </span>
                        <span className="text-[10.5px] text-stone-400">
                          Tap Arabic word for morphology &amp; roots
                        </span>
                      </div>

                      {nasShowWbw ? (
                        <div
                          dir="rtl"
                          className="flex flex-wrap items-end gap-x-4 sm:gap-x-5 gap-y-5"
                        >
                          {v.words.map((w) => {
                            if (w.char_type_name === 'end') {
                              return (
                                <span
                                  key={w.id}
                                  style={{ fontSize: `${Math.max(16, Math.min(36, Math.round(nasFontSize * 0.72)))}px` }}
                                  className="self-center font-quran text-[#8E651C] px-1 pb-2"
                                >
                                  ۝{v.verse_number}
                                </span>
                              );
                            }
                            spokenPos++;
                            const thisPos = spokenPos;
                            const isWordSel = isSelected && selectedWordIndex === thisPos;
                            const tjTokens = nasTajweed
                              ? parseTajweedTokens(w.text_uthmani_tajweed)
                              : [];

                            return (
                              <button
                                key={w.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedAyahKey(v.verse_key);
                                  setSelectedWordIndex(thisPos);
                                  setRootModalTarget({ surah: vS, ayah: vA, wordIndex: thisPos });
                                }}
                                title="Tap for Word Root, Morphology & Audio"
                                className={`group inline-flex flex-col items-center pb-2 border-b text-center transition-colors ${
                                  isWordSel
                                    ? 'border-emerald-800 bg-[#B6CDA2]/30 px-1.5 rounded-t'
                                    : 'border-stone-300/85 hover:border-emerald-700'
                                }`}
                              >
                                <span
                                  style={{ fontSize: `${nasFontSize}px` }}
                                  className="font-quran text-stone-900 leading-[1.65] group-hover:text-emerald-950"
                                >
                                  {tjTokens.length > 0
                                    ? tjTokens.map((tok, ti) => (
                                        <span key={ti} className={tok.ruleClass}>
                                          {tok.text}
                                        </span>
                                      ))
                                    : w.text_uthmani}
                                </span>
                                <span
                                  dir="ltr"
                                  style={{ fontSize: `${nasWbwFontSize}px` }}
                                  className="mt-1 font-sans text-stone-600 leading-snug max-w-[195px]"
                                >
                                  {w.translation?.text || '—'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div
                          dir="rtl"
                          className="flex flex-wrap items-baseline gap-x-2 gap-y-2 leading-[2.2]"
                        >
                          {v.words.map((w) => {
                            if (w.char_type_name === 'end') {
                              return (
                                <span
                                  key={w.id}
                                  style={{ fontSize: `${Math.max(16, Math.min(36, Math.round(nasFontSize * 0.72)))}px` }}
                                  className="font-quran text-[#8E651C] px-0.5"
                                >
                                  ۝{v.verse_number}
                                </span>
                              );
                            }
                            spokenPos++;
                            const thisPos = spokenPos;
                            const tjTokens = nasTajweed
                              ? parseTajweedTokens(w.text_uthmani_tajweed)
                              : [];
                            return (
                              <button
                                key={w.id}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedAyahKey(v.verse_key);
                                  setSelectedWordIndex(thisPos);
                                  setRootModalTarget({ surah: vS, ayah: vA, wordIndex: thisPos });
                                }}
                                style={{ fontSize: `${nasFontSize}px` }}
                                className="font-quran text-stone-900 hover:bg-[#B6CDA2]/25 rounded px-0.5"
                              >
                                {tjTokens.length > 0
                                  ? tjTokens.map((tok, ti) => (
                                      <span key={ti} className={tok.ruleClass}>
                                        {tok.text}
                                      </span>
                                    ))
                                  : w.text_uthmani}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {(sahihTrans || muhsinTrans) && (
                        <div className="space-y-4 pt-1" dir="ltr">
                          {sahihTrans && (
                            <div className="space-y-1">
                              <div className="text-[12px] font-serif text-stone-500">
                                English - Sahih International
                              </div>
                              <TranslationWithFootnotes
                                text={sahihTrans}
                                dir="ltr"
                                style={{ fontSize: `${nasTransFontSize}px` }}
                                className="text-stone-900 font-sans leading-relaxed"
                              />
                            </div>
                          )}

                          {muhsinTrans && (
                            <div className="space-y-1">
                              <div className="text-[12px] font-serif text-stone-500">
                                English - Mohsin Khan/Taqi-ud-Din al-Hilali
                              </div>
                              <TranslationWithFootnotes
                                text={muhsinTrans}
                                dir="ltr"
                                style={{ fontSize: `${nasTransFontSize}px` }}
                                className="text-stone-900 font-sans leading-relaxed"
                                accentClassName="text-amber-900 hover:text-amber-950"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          )
        ) : loading ? (
          <div className="relative z-10 flex-1 flex flex-col items-center justify-center gap-2 text-stone-600">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-700" />
            <span className="text-xs font-medium">جاري تحميل صفحة المصحف…</span>
          </div>
        ) : (
          <div
            dir="rtl"
            className={`relative z-10 ${
              mushafFontMetrics.allowScroll
                ? 'flex flex-col gap-1.5 py-1'
                : `flex-1 min-h-0 flex flex-col ${page <= 2 ? 'justify-center gap-2' : 'justify-evenly'}`
            } ${tajweedEnabled ? 'tajweed-enabled' : ''}`}
          >
            {mushafLines.lineNumbers.map((lineNum) => {
              const headerMeta = mushafLines.surahHeaderBeforeLine.get(lineNum);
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
                      className={`shrink-0 flex flex-nowrap items-center ${
                        isShortCenteredLine
                          ? 'justify-center gap-x-[1.6cqw]'
                          : 'justify-between gap-x-[0.25cqw]'
                      } py-[1px] border-b border-stone-300/30 last:border-b-0`}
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
                              if (verseWordIndex > 0) {
                                setRootModalTarget({
                                  surah: vSurah,
                                  ayah: vAyah,
                                  wordIndex: verseWordIndex,
                                });
                              }
                            }}
                            title={wbwText || word.text_uthmani}
                            className={`shrink-0 inline-flex flex-col items-center px-0.5 rounded transition-colors ${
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

      {mushafMaximized && (
        <div className="relative z-30 shrink-0 pt-1.5">
          {renderReciterBar(false)}
        </div>
      )}
    </section>
  );

  // Reusable Panel: Top Annotation & Create Recitation Toolbar
  const renderAnnotationToolbar = (compact = false) => (
    <div
      dir="rtl"
      className={`${
        compact ? 'h-[36px] px-1.5 mb-1.5' : 'h-[42px] px-2.5'
      } relative z-10 shrink-0 w-full min-w-0 flex items-center justify-between gap-1.5 rounded-xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 shadow-lg overflow-x-auto custom-scrollbar whitespace-nowrap`}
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
            onClick={handleUndoAnnotation}
            disabled={!canUndoPage}
            title="Undo last stroke / highlight"
            aria-label="Undo annotation"
            className="p-0.5 rounded text-stone-700 hover:bg-stone-100 disabled:opacity-30 shrink-0"
          >
            <Undo2 className="w-3 h-3" />
          </button>

          <button
            type="button"
            onClick={handleRedoAnnotation}
            disabled={!canRedoPage}
            title="Redo annotation"
            aria-label="Redo annotation"
            className="p-0.5 rounded text-stone-700 hover:bg-stone-100 disabled:opacity-30 shrink-0"
          >
            <Redo2 className="w-3 h-3" />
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

  // Reusable Panel: Dependency Graph Card (Full ~85vh Screen Graph first; Scroll down for Corpus I'rab Table)
  const renderDependencyGraphCard = (containerClassName: string, showQuickAyahNav = false) => {
    if (graphMaximized) {
      return (
        <div className="fixed inset-2 sm:inset-4 z-[80] rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] p-2.5 sm:p-3.5 shadow-2xl overflow-y-auto custom-scrollbar space-y-4">
          <div className="h-[85vh] min-h-[460px] w-full min-w-0 shrink-0">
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

          <div className="space-y-3 pb-4">
            {ayahLing && (
              <WordGrammarInspector
                data={ayahLing}
                selectedWordIndex={selectedWordIndex}
                onSelectWord={(idx) => setSelectedWordIndex(idx)}
                savedWordIds={savedLearningIds}
                onToggleSaveWord={onSaveLearningWord ? handleToggleSaveFromInspector : undefined}
                onInspectWordRoot={(s, a, wi) =>
                  setRootModalTarget({ surah: s, ayah: a, wordIndex: wi })
                }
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
        className={`${containerClassName} relative z-10 w-full min-w-0 rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] p-1.5 sm:p-2 shadow-xl flex flex-col overflow-hidden`}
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

  // Reusable Panel: Translations, Corpus Grammar & Configurable Authentic Tafsirs (with Maximize & Dynamic Font Size)
  const renderTranslationsCard = (compactTabs = false, extraClassName = 'flex-1 min-h-0') => (
    <div
      className={`${
        translationsMaximized
          ? 'fixed inset-2 sm:inset-4 z-[80]'
          : `relative z-10 ${extraClassName} w-full min-w-0`
      } rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] p-2 shadow-xl flex flex-col overflow-hidden`}
    >
      {/* Header Tabs + Settings Gear + Maximize */}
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

        <div className="flex items-center gap-1 shrink-0">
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

          <button
            type="button"
            onClick={() => setTranslationsMaximized((m) => !m)}
            title={translationsMaximized ? 'Restore panel' : 'Maximize Translations & Tafsir'}
            aria-label="Maximize translations and tafsir"
            className="p-1 rounded-lg border border-[#B6CDA2]/60 bg-white text-stone-700 hover:bg-[#B6CDA2]/20 shrink-0"
          >
            {translationsMaximized ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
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
              <TranslationWithFootnotes
                text={sahihTranslationText}
                fallbackText="Loading Sahih International translation…"
                className="text-[13px] text-stone-900 leading-relaxed font-sans"
              />
            </div>

            <div className="pt-1.5 border-t border-stone-200">
              <span className="font-bold text-amber-900 text-[10px] uppercase tracking-wide block mb-0.5">
                Al-Hilali &amp; Muhsin Khan
              </span>
              <TranslationWithFootnotes
                text={muhsinKhanTranslationText}
                fallbackText="Loading Al-Hilali & Muhsin Khan translation…"
                className="text-[13px] text-stone-900 leading-relaxed font-sans"
                accentClassName="text-amber-900 hover:text-amber-950"
              />
            </div>

            {ayahLing?.words && ayahLing.words.length > 0 && (
              <div className="pt-1.5 border-t border-stone-200">
                <span className="font-bold text-emerald-900 text-[10px] block mb-1">
                  Word-to-Word (Click word for Audio · Tap Root badge for Concordance)
                </span>
                <div className="flex flex-wrap gap-1" dir="rtl">
                  {ayahLing.words.map((w, idx) => {
                    const spokenIdx = idx + 1;
                    return (
                      <div
                        key={`${w.location}-${idx}`}
                        className={`flex flex-col items-center rounded-lg p-1 min-w-[56px] border transition-colors ${
                          selectedWordIndex === w.wordIndex
                            ? 'bg-[#B6CDA2]/45 border-emerald-800'
                            : 'bg-[#FCF9F0] border-[#B6CDA2] hover:bg-[#B6CDA2]/20'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedWordIndex(w.wordIndex);
                            playWordClip(w.surah, w.ayah, spokenIdx, w.wordAudioUrl);
                          }}
                          className="flex flex-col items-center"
                        >
                          <span className="text-[19px] font-quran text-stone-900 leading-snug">
                            {w.arabicFull}
                          </span>
                          {w.transliteration && (
                            <span dir="ltr" className="text-[8.5px] text-sky-800 font-mono">
                              {w.transliteration}
                            </span>
                          )}
                          <span
                            dir="ltr"
                            className="text-[10.5px] font-semibold text-emerald-900 text-center leading-tight"
                          >
                            {w.wbwTranslation || '—'}
                          </span>
                        </button>
                        {w.root && (
                          <button
                            type="button"
                            onClick={() =>
                              setRootModalTarget({
                                surah: w.surah,
                                ayah: w.ayah,
                                wordIndex: w.wordIndex,
                              })
                            }
                            className="mt-0.5 px-1.5 py-0.2 rounded bg-white border border-[#B6CDA2] text-[8.5px] font-bold text-amber-900 hover:bg-amber-50"
                          >
                            جذر: {w.root}
                          </button>
                        )}
                      </div>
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
              savedWordIds={savedLearningIds}
              onToggleSaveWord={onSaveLearningWord ? handleToggleSaveFromInspector : undefined}
              onInspectWordRoot={(s, a, wi) =>
                setRootModalTarget({ surah: s, ayah: a, wordIndex: wi })
              }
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
                          : 'font-sans text-[13px]'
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
    const fromMaxAyah = fromChapter?.verses_count || 286;
    const toMaxAyah = toChapter?.verses_count || 286;
    const isDividedReciter =
      selectedReciterId.startsWith('divided:') && Boolean(activeDividedPreset);

    return (
      <div
        className={`relative ${
          compact ? 'min-h-[46px] px-2 py-1' : 'min-h-[52px] px-2.5 sm:px-3 py-1.5'
        } shrink-0 w-full min-w-0 rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] shadow-xl flex flex-col gap-1.5`}
      >
        <div className="w-full min-w-0 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2">
        {/* Hidden audio preloader */}
        <audio ref={preloadAudioRef} preload="auto" className="hidden" />

        {/* Range & Dual Repeat Popover (hidden when a Divided Audio preset is active — uses its own part repeats) */}
        {showRangePopover && !isDividedReciter && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="fixed bottom-20 right-3 sm:absolute sm:bottom-[58px] sm:right-2 z-[90] w-[calc(100vw-24px)] max-w-[350px] rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] shadow-2xl p-3 text-xs text-stone-900 space-y-2.5 whitespace-normal"
          >
            <div className="flex items-center justify-between pb-1.5 border-b border-[#B6CDA2]/50">
              <span className="font-bold text-emerald-950 flex items-center gap-1.5">
                <Repeat className="w-3.5 h-3.5 text-emerald-800" />
                <span>Ayah Range & Repeat Controls</span>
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
                  setFromAyahDraft(String(a));
                  setToAyahDraft(String(a));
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
                  setFromAyahDraft(String(first[1] || 1));
                  setToAyahDraft(String(last[1] || 1));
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
                  setFromAyahDraft('1');
                  setToAyahDraft(String(count));
                }}
                className="px-2 py-0.5 rounded-md border border-[#B6CDA2]/60 bg-white text-stone-700 hover:bg-[#B6CDA2]/20 text-[10.5px] font-semibold"
              >
                This Surah
              </button>
            </div>

            {/* From & To Ayah Selectors (Keyboard-safe text+inputMode="numeric" + steppers) */}
            <div className="space-y-1.5 bg-white p-2 rounded-xl border border-[#B6CDA2]/50">
              <div className="flex items-center gap-1">
                <span className="w-8 text-[10.5px] font-bold text-stone-600 shrink-0">From</span>
                <select
                  value={rangeFrom.surah}
                  onChange={(e) => {
                    const ns = Number(e.target.value);
                    const maxA = chapters.find((c) => c.id === ns)?.verses_count || 7;
                    const clamped = Math.min(rangeFrom.ayah, maxA);
                    setCustomRangeActive(true);
                    setRangeFrom({ surah: ns, ayah: clamped });
                    setFromAyahDraft(String(clamped));
                  }}
                  className="flex-1 min-w-0 px-1.5 py-1 rounded border border-[#B6CDA2] bg-[#FCF9F0] text-[11px] font-semibold truncate"
                >
                  {chapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id}. {c.name_simple}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const v = Math.max(1, rangeFrom.ayah - 1);
                    setCustomRangeActive(true);
                    setRangeFrom((prev) => ({ ...prev, ayah: v }));
                    setFromAyahDraft(String(v));
                  }}
                  className="px-2 py-1 rounded border border-[#B6CDA2] bg-[#EEF4DF] font-bold"
                >
                  −
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={fromAyahDraft}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '');
                    setFromAyahDraft(digits);
                    if (digits) {
                      const clamped = Math.max(1, Math.min(fromMaxAyah, Number(digits)));
                      setCustomRangeActive(true);
                      setRangeFrom((prev) => ({ ...prev, ayah: clamped }));
                    }
                  }}
                  onBlur={() => {
                    const clamped = Math.max(1, Math.min(fromMaxAyah, Number(fromAyahDraft) || 1));
                    setFromAyahDraft(String(clamped));
                    setRangeFrom((prev) => ({ ...prev, ayah: clamped }));
                  }}
                  className="w-12 px-1 py-1 rounded border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular text-[11px] text-center"
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = Math.min(fromMaxAyah, rangeFrom.ayah + 1);
                    setCustomRangeActive(true);
                    setRangeFrom((prev) => ({ ...prev, ayah: v }));
                    setFromAyahDraft(String(v));
                  }}
                  className="px-2 py-1 rounded border border-[#B6CDA2] bg-[#EEF4DF] font-bold"
                >
                  +
                </button>
              </div>

              <div className="flex items-center gap-1">
                <span className="w-8 text-[10.5px] font-bold text-stone-600 shrink-0">To</span>
                <select
                  value={rangeTo.surah}
                  onChange={(e) => {
                    const ns = Number(e.target.value);
                    const maxA = chapters.find((c) => c.id === ns)?.verses_count || 7;
                    const clamped = Math.min(rangeTo.ayah, maxA);
                    setCustomRangeActive(true);
                    setRangeTo({ surah: ns, ayah: clamped });
                    setToAyahDraft(String(clamped));
                  }}
                  className="flex-1 min-w-0 px-1.5 py-1 rounded border border-[#B6CDA2] bg-[#FCF9F0] text-[11px] font-semibold truncate"
                >
                  {chapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id}. {c.name_simple}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const v = Math.max(1, rangeTo.ayah - 1);
                    setCustomRangeActive(true);
                    setRangeTo((prev) => ({ ...prev, ayah: v }));
                    setToAyahDraft(String(v));
                  }}
                  className="px-2 py-1 rounded border border-[#B6CDA2] bg-[#EEF4DF] font-bold"
                >
                  −
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={toAyahDraft}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '');
                    setToAyahDraft(digits);
                    if (digits) {
                      const clamped = Math.max(1, Math.min(toMaxAyah, Number(digits)));
                      setCustomRangeActive(true);
                      setRangeTo((prev) => ({ ...prev, ayah: clamped }));
                    }
                  }}
                  onBlur={() => {
                    const clamped = Math.max(1, Math.min(toMaxAyah, Number(toAyahDraft) || 1));
                    setToAyahDraft(String(clamped));
                    setRangeTo((prev) => ({ ...prev, ayah: clamped }));
                  }}
                  className="w-12 px-1 py-1 rounded border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular text-[11px] text-center"
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = Math.min(toMaxAyah, rangeTo.ayah + 1);
                    setCustomRangeActive(true);
                    setRangeTo((prev) => ({ ...prev, ayah: v }));
                    setToAyahDraft(String(v));
                  }}
                  className="px-2 py-1 rounded border border-[#B6CDA2] bg-[#EEF4DF] font-bold"
                >
                  +
                </button>
              </div>
            </div>

            {/* Each Ayah Repeat (supports up to 50x and custom numeric input smoothly) */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px] font-bold text-stone-700">
                <span>Repeat Each Ayah</span>
                <span className="text-emerald-800 font-mono-tabular">
                  {ayahRepeat === 'inf' ? '∞' : `${ayahRepeat}×`}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {([1, 3, 5, 10, 20, 50, 'inf'] as RepeatCount[]).map((val) => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => {
                      setAyahRepeat(val);
                      if (typeof val === 'number') setAyahRepeatDraft(String(val));
                    }}
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                      ayahRepeat === val
                        ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                        : 'bg-white border-[#B6CDA2]/60 text-stone-700 hover:bg-[#B6CDA2]/20'
                    }`}
                  >
                    {val === 'inf' ? '∞' : `${val}×`}
                  </button>
                ))}
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="#"
                  value={ayahRepeat === 'inf' ? '' : ayahRepeatDraft}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '');
                    setAyahRepeatDraft(digits);
                    if (digits) {
                      setAyahRepeat(Math.max(1, Math.min(999, Number(digits))));
                    }
                  }}
                  onBlur={() => {
                    if (ayahRepeat !== 'inf') {
                      const n = Math.max(1, Math.min(999, Number(ayahRepeatDraft) || 1));
                      setAyahRepeat(n);
                      setAyahRepeatDraft(String(n));
                    }
                  }}
                  className="w-11 px-1 py-0.5 rounded border border-[#B6CDA2] bg-white text-[10.5px] font-mono-tabular text-center"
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
              <div className="flex flex-wrap items-center gap-1">
                {([1, 3, 5, 10, 20, 50, 'inf'] as RepeatCount[]).map((val) => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => {
                      setRangeRepeat(val);
                      if (typeof val === 'number') setRangeRepeatDraft(String(val));
                    }}
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                      rangeRepeat === val
                        ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                        : 'bg-white border-[#B6CDA2]/60 text-stone-700 hover:bg-[#B6CDA2]/20'
                    }`}
                  >
                    {val === 'inf' ? '∞' : `${val}×`}
                  </button>
                ))}
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="#"
                  value={rangeRepeat === 'inf' ? '' : rangeRepeatDraft}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, '');
                    setRangeRepeatDraft(digits);
                    if (digits) {
                      setRangeRepeat(Math.max(1, Math.min(999, Number(digits))));
                    }
                  }}
                  onBlur={() => {
                    if (rangeRepeat !== 'inf') {
                      const n = Math.max(1, Math.min(999, Number(rangeRepeatDraft) || 1));
                      setRangeRepeat(n);
                      setRangeRepeatDraft(String(n));
                    }
                  }}
                  className="w-11 px-1 py-0.5 rounded border border-[#B6CDA2] bg-white text-[10.5px] font-mono-tabular text-center"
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

        <div className="flex items-center gap-2 min-w-0 shrink-0 sm:shrink overflow-hidden">
          <Volume2 className="w-4 h-4 text-emerald-800 shrink-0" />
          <div className="min-w-0 overflow-hidden">
            <div className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
              <span className="truncate">{compact ? 'Ayah' : 'Reciter'}</span>
              <span className="font-mono-tabular text-emerald-900 bg-white px-1.5 py-0.5 rounded border border-[#B6CDA2] shrink-0 text-[11px]">
                {selectedAyahKey}
              </span>
            </div>
            {!compact && (
              <div className="text-[10px] text-stone-600 truncate max-w-[190px]">
                {audioStatusMsg ||
                  repeatStatusLabel ||
                  (isDividedReciter && activeDividedPreset
                    ? `${activeDividedPreset.parts.length} parts · ${activeDividedPreset.orderMode}`
                    : selectedReciterId.startsWith('divided:')
                    ? dividedPresets.find((p) => `divided:${p.id}` === selectedReciterId)?.name ||
                      'Divided Audio'
                    : selectedReciterId.startsWith('custom:')
                    ? customAudioSources.find((s) => `custom:${s.id}` === selectedReciterId)?.label ||
                      'Uploaded Recitation'
                    : selectedReciterId === 'my-voice'
                    ? `My Voice (${voiceMappings.length})`
                    : currentReciter
                    ? `${currentReciter.arabicName || currentReciter.name}`
                    : 'Loading…')}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 w-full sm:w-auto sm:flex-1 sm:justify-end min-w-0">
          {(() => {
            const targetSurah = activeChapter.id;
            const matchesDividedScope = (p: DividedAyahPreset) => {
              if (p.surah === targetSurah) return true;
              if (p.pageStart && page >= p.pageStart && page <= (p.pageEnd || p.pageStart)) {
                return true;
              }
              return p.parts.some((pt) => pt.surahNumber === targetSurah);
            };
            const matchedDivided = dividedPresets.filter(matchesDividedScope);
            const otherDivided = dividedPresets.filter((p) => !matchesDividedScope(p));

            const matchesScope = (src: CustomAudioSource) => {
              if (src.surah && src.surah === targetSurah) return true;
              if (src.scopeType === 'page' && src.pageStart) {
                return page >= src.pageStart && page <= (src.pageEnd || src.pageStart);
              }
              if (src.scopeType === 'juz' && src.juz) {
                return src.juz === activeJuz;
              }
              return false;
            };
            const matchedCustom = customAudioSources.filter(matchesScope);
            const otherCustom = customAudioSources.filter((src) => !matchesScope(src));

            return (
              <select
                aria-label="اختر القارئ · Select Reciter"
                value={selectedReciterId}
                onChange={(e) => handleReciterChange(e.target.value)}
                className="flex-1 min-w-0 w-full sm:max-w-[195px] truncate bg-white text-stone-900 border border-[#B6CDA2] rounded-lg px-2 py-1.5 sm:py-1 text-xs font-semibold focus:outline-none"
              >
                {matchedDivided.length > 0 && (
                  <optgroup label="✂️ مقسماتي لهذه السورة/الصفحة · Divided (Matching)">
                    {matchedDivided.map((p) => (
                      <option key={p.id} value={`divided:${p.id}`}>
                        ✂️ {p.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {otherDivided.length > 0 && (
                  <optgroup label="✂️ كل المقسمات · Other Divided Audios">
                    {otherDivided.map((p) => (
                      <option key={p.id} value={`divided:${p.id}`}>
                        ✂️ {p.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {matchedCustom.length > 0 && (
                  <optgroup label="⭐ تلاوتي لهذه السورة · Matching Uploads">
                    {matchedCustom.map((src) => (
                      <option key={src.id} value={`custom:${src.id}`}>
                        ⭐ {src.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {otherCustom.length > 0 && (
                  <optgroup label="📁 تلاواتي المرفوعة · Other Uploads">
                    {otherCustom.map((src) => (
                      <option key={src.id} value={`custom:${src.id}`}>
                        📁 {src.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                <option value="my-voice">🎙️ صوتي · My Voice ({voiceMappings.length})</option>
                {reciters.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.arabicName || r.name}
                  </option>
                ))}
              </select>
            );
          })()}

          {onOpenAudioDivision && !compact && (
            <button
              type="button"
              onClick={() => onOpenAudioDivision(selectedAyahKey)}
              title="Divide Ayah into Parts & Repeat up to 50× or Record My Voice"
              className="inline-flex items-center gap-1 px-2 py-1.5 sm:py-1 rounded-lg border border-[#B6CDA2]/70 bg-white text-stone-800 hover:bg-[#B6CDA2]/25 text-[11px] font-bold shrink-0"
            >
              <Scissors className="w-3 h-3 text-emerald-800" />
              <span className="hidden xs:inline sm:inline">Parts</span>
            </button>
          )}

          {!isDividedReciter && (
            <button
              type="button"
              onClick={() => setShowRangePopover((s) => !s)}
              title="Ayah Range & Repeat Controls"
              className={`inline-flex items-center gap-1 px-2 py-1.5 sm:py-1 rounded-lg border text-[11px] font-bold transition-colors shrink-0 ${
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
          )}

          <button
            type="button"
            onClick={togglePlaySelectedAyah}
            disabled={
              isBufferingAudio ||
              (selectedReciterId !== 'my-voice' &&
                !selectedReciterId.startsWith('custom:') &&
                !selectedReciterId.startsWith('divided:') &&
                reciters.length === 0)
            }
            className={`inline-flex items-center justify-center gap-1 ${
              compact ? 'px-2.5 py-1' : 'px-3 py-1.5'
            } rounded-xl ${
              isPlaying ? 'bg-amber-700 hover:bg-amber-800' : 'bg-emerald-800 hover:bg-emerald-900'
            } text-white font-bold disabled:opacity-60 transition-colors shadow-xs shrink-0`}
          >
            {isBufferingAudio ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-3.5 h-3.5" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span className="text-xs">
              {isBufferingAudio
                ? '…'
                : isPlaying
                ? 'Pause'
                : isPausedAudio
                ? 'Resume'
                : 'Play'}
            </span>
          </button>

          {(isPlaying || isPausedAudio) && (
            <button
              type="button"
              onClick={stopAudioPlayback}
              title="Stop & reset playback"
              className={`inline-flex items-center justify-center gap-1 ${
                compact ? 'p-1.5' : 'px-2 py-1.5'
              } rounded-xl border border-red-300 bg-white text-red-700 font-bold hover:bg-red-50 transition-colors shrink-0`}
            >
              <Square className="w-3 h-3" />
              {!compact && <span className="text-[11px]">Stop</span>}
            </button>
          )}
        </div>
        </div>
      </div>
    );
  };

  const renderWordRootModalIfOpen = () => {
    if (!rootModalTarget) return null;
    const targetId = buildLearningWordId(
      rootModalTarget.surah,
      rootModalTarget.ayah,
      rootModalTarget.wordIndex
    );
    const existingSaved = learningWords.find((w) => w.id === targetId);
    return (
      <WordRootModal
        surah={rootModalTarget.surah}
        ayah={rootModalTarget.ayah}
        wordIndex={rootModalTarget.wordIndex}
        chapters={chapters}
        isSaved={Boolean(existingSaved)}
        savedNote={existingSaved?.note || ''}
        onSaveWord={onSaveLearningWord}
        onRemoveWord={onRemoveLearningWord}
        onOpenLearningFolder={onOpenLearningFolder}
        onClose={() => setRootModalTarget(null)}
        onJumpToOccurrence={handleJumpFromRootModal}
      />
    );
  };

  const showRevisionBesideTarteel = mushafMode === 'tarteel' && tarteelRevisionSplit;

  // MODE 1: 1/4th Split-Screen Mode (Only Dependency Graph + Bottom Reciter Bar)
  if (layoutMode === 'quarter') {
    return (
      <div className="w-full h-screen overflow-hidden p-2 flex flex-col gap-2">
        {renderDependencyGraphCard('flex-1 min-h-0', true)}
        <div className="relative z-10 shrink-0">{renderReciterBar(true)}</div>
        {renderWordRootModalIfOpen()}
      </div>
    );
  }

  // MODE 2: Mobile Phone Vertical Stack (<768px — full-width readable Mushaf, zero squeezed columns)
  if (layoutMode === 'mobile') {
    return (
      <div className="w-full px-2 py-2 flex flex-col gap-2.5 pb-6">
        <div className="h-[68dvh] min-h-[420px] max-h-[660px] w-full min-w-0">
          {renderMushafCard(true)}
        </div>

        {showRevisionBesideTarteel ? (
          <div className="relative z-10 w-full min-w-0">
            <HizbRevisionView
              revisionMasks={revisionMasks}
              onChangeRevisionMasks={onChangeRevisionMasks}
              firebaseUser={firebaseUser}
              onJumpToMushafPage={(pg, ak) => {
                setMushafMode('mushaf');
                setTarteelRevisionSplit(false);
                setPage(pg);
                if (ak) setSelectedAyahKey(ak);
              }}
            />
          </div>
        ) : (
          <>
            {renderAnnotationToolbar(true)}
            <div className="relative z-10">{renderReciterBar(false)}</div>
            {renderTranslationsCard(true, 'min-h-[260px] max-h-[420px]')}
            {renderDependencyGraphCard('h-[330px] shrink-0')}
          </>
        )}

        {renderWordRootModalIfOpen()}
      </div>
    );
  }

  // MODE 3: Tablet Portrait Mode (Top: Mushaf 58% + Tafsir/Translation 42% OR Revision Side; Middle: Graph; Bottom: Reciter)
  if (layoutMode === 'portrait') {
    return (
      <div className="w-full max-w-[1100px] mx-auto px-3 sm:px-4 py-2 h-[calc(100vh-49px)] overflow-hidden flex flex-col gap-2">
        {showRevisionBesideTarteel ? (
          <div className="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-2 gap-2 overflow-hidden">
            {renderMushafCard(true)}
            <div className="relative z-10 min-w-0 h-full min-h-0 overflow-y-auto custom-scrollbar">
              <HizbRevisionView
                revisionMasks={revisionMasks}
                onChangeRevisionMasks={onChangeRevisionMasks}
                firebaseUser={firebaseUser}
                onJumpToMushafPage={(pg, ak) => {
                  setMushafMode('mushaf');
                  setTarteelRevisionSplit(false);
                  setPage(pg);
                  if (ak) setSelectedAyahKey(ak);
                }}
              />
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 min-h-0 grid grid-cols-[minmax(0,58%)_minmax(0,42%)] gap-2">
              {renderMushafCard(true)}
              <div className="min-w-0 h-full min-h-0 flex flex-col overflow-hidden">
                {renderAnnotationToolbar(true)}
                {renderTranslationsCard(true)}
              </div>
            </div>

            {/* Middle Row: Full-Width Dependency Graph */}
            {renderDependencyGraphCard('h-[38%] min-h-[225px] max-h-[320px] shrink-0')}
          </>
        )}

        {/* Bottom Row: Full-Width Reciter */}
        <div className="relative z-10 shrink-0">{renderReciterBar(false)}</div>
        {renderWordRootModalIfOpen()}
      </div>
    );
  }

  // MODE 4: Standard Landscape / Desktop Mode (Dominant Mushaf 55% Left; Proportional Toolbar + Graph + Tafsir 45% Right)
  return (
    <div className="w-full max-w-[1760px] mx-auto px-3 sm:px-5 py-2.5 h-[calc(100vh-49px)] overflow-hidden">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,55%)_minmax(0,45%)] gap-3 h-full min-h-0">
        {renderMushafCard(false)}

        {showRevisionBesideTarteel ? (
          <section className="relative z-10 min-w-0 w-full h-full min-h-0 overflow-y-auto custom-scrollbar">
            <HizbRevisionView
              revisionMasks={revisionMasks}
              onChangeRevisionMasks={onChangeRevisionMasks}
              firebaseUser={firebaseUser}
              onJumpToMushafPage={(pg, ak) => {
                setMushafMode('mushaf');
                setTarteelRevisionSplit(false);
                setPage(pg);
                if (ak) setSelectedAyahKey(ak);
              }}
            />
          </section>
        ) : (
          <section className="min-w-0 w-full h-full min-h-0 flex flex-col gap-2 overflow-hidden">
            {renderAnnotationToolbar(false)}
            {renderDependencyGraphCard('flex-[1.25] min-h-0')}
            {renderTranslationsCard(false, 'flex-[0.95] min-h-0')}
            <div className="relative z-10 shrink-0">{renderReciterBar(false)}</div>
          </section>
        )}
      </div>
      {renderWordRootModalIfOpen()}
    </div>
  );
};
