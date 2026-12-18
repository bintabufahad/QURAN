import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Scissors,
  Play,
  Pause,
  Square,
  Mic,
  Upload,
  Trash2,
  BookmarkCheck,
  Repeat,
  Maximize2,
  Minimize2,
  Loader2,
  Volume2,
  Merge,
  Clock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  ListChecks,
  Layers,
  RotateCcw,
  BookOpen,
  Music2,
  X,
  Download,
  Check,
  HardDrive,
  Plus,
  WifiOff,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  AyahLinguisticsResponse,
  Chapter,
  CustomAudioSource,
  CustomRecitationConfig,
  CustomVoiceMapping,
  DividedAyahPart,
  DividedAyahPreset,
  QuranVerse,
  ReciterProfile,
  WordMorphology,
} from '../types/quran';
import { RecitationBuilder } from './RecitationBuilder';
import {
  decodeAudioBufferForUrl,
  DividedSliceHandle,
  playBufferSlice,
  renderDividedPartsToWavBlob,
  unlockAudioContext,
} from '../utils/dividedAudioEngine';
import {
  deleteDividedAyahPreset,
  deleteVoiceMapping,
  getVoiceMappingAudioUrl,
  loadDividedAyahPresets,
  saveDividedAyahPreset,
  saveVoiceMappingWithBlob,
} from '../utils/audioDivisionStore';
import {
  getAudioBlobUrl,
  loadCustomAudioMeta,
  saveAudioBlob,
  saveCustomAudioMeta,
} from '../utils/customAudioStore';
import {
  fetchAndCacheAudioForOffline,
  fetchJsonWithOfflineCache,
  getOfflineAudioBlobUrl,
  getOfflineAudioRecord,
  saveOfflineJson,
} from '../utils/offlineStudioStore';
import {
  deleteVoiceRecordingFromCloud,
  syncDivisionPresetToCloud,
  syncVoiceRecordingToCloud,
} from '../utils/cloudSyncStore';

interface AudioDivisionViewProps {
  chapters: Chapter[];
  reciters: ReciterProfile[];
  initialAyahKey?: string;
  initialCustomAudioId?: string;
  initialStudioTab?: 'divide' | 'voice' | 'builder';
  initialTabNonce?: number;
  customAudioSources?: CustomAudioSource[];
  onUpdateCustomAudioSources?: (sources: CustomAudioSource[]) => void;
  voiceMappings: CustomVoiceMapping[];
  onVoiceMappingsChange: (next: CustomVoiceMapping[]) => void;
  dividedPresets?: DividedAyahPreset[];
  onDividedPresetsChange?: (next: DividedAyahPreset[], activePresetId?: string) => void;
  onUsePresetInMushaf?: (preset: DividedAyahPreset, autoPlay?: boolean) => void;
  savedPlaylists?: CustomRecitationConfig[];
  onSavePlaylist?: (config: CustomRecitationConfig) => Promise<void>;
  onDeletePlaylist?: (id: string) => Promise<void>;
  onStartPlaylistPlayback?: (config: CustomRecitationConfig, startSegmentIdx?: number) => void;
  activePlaylistConfigId?: string;
  onBackToMushaf?: () => void;
  firebaseUser?: User | null;
}

type RepeatChoice = number | 'inf';
type AudioScopeType = 'surah' | 'ayah-range' | 'page' | 'ayah';
type DivisionMethod = 'custom-parts' | 'ayah-by-ayah' | 'word-split';

interface WordTimingSegment {
  wordIndex: number;
  startSec: number;
  endSec: number;
}

interface PendingUploadDraft {
  file: File;
  blobUrl: string;
  durationSec: number;
  scopeType: AudioScopeType;
  surah: number | null;
  ayah: number | null;
  rangeFromAyah: number;
  rangeToAyah: number;
  pageStart: number;
  pageEnd: number;
  divisionMethod: DivisionMethod;
  trackLabel: string;
  saveToLibrary: boolean;
}

const PART_REPEAT_PRESETS: RepeatChoice[] = [1, 3, 5, 10, 20, 50, 'inf'];
const EMPTY_CUSTOM_SOURCES: CustomAudioSource[] = [];
const EMPTY_PLAYLISTS: CustomRecitationConfig[] = [];
const NOOP_ASYNC = async () => {};
const NOOP = () => {};

function formatSec(sec: number): string {
  const safe = Math.max(0, Number(sec) || 0);
  if (safe < 60) return `${safe.toFixed(1)}s`;
  const m = Math.floor(safe / 60);
  const s = (safe % 60).toFixed(1).padStart(4, '0');
  return `${m}:${s}`;
}

const PartTimeInput: React.FC<{
  value: number;
  minVal?: number;
  onCommit: (val: number) => void;
  className?: string;
}> = ({ value, minVal = 0, onCommit, className }) => {
  const [draft, setDraft] = useState<string>(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const commitDraft = (raw: string) => {
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed)) {
      const safe = Number(Math.max(minVal, parsed).toFixed(2));
      onCommit(safe);
      setDraft(String(safe));
    } else {
      setDraft(String(value));
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={focused ? draft : String(value)}
      onClick={(e) => e.stopPropagation()}
      onFocus={() => {
        setFocused(true);
        setDraft(String(value));
      }}
      onChange={(e) => {
        const cleaned = e.target.value.replace(/[^0-9.]/g, '');
        setDraft(cleaned);
        const parsed = Number(cleaned);
        if (cleaned !== '' && !cleaned.endsWith('.') && Number.isFinite(parsed)) {
          onCommit(Number(Math.max(minVal, parsed).toFixed(2)));
        }
      }}
      onBlur={() => {
        setFocused(false);
        commitDraft(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
};

function buildInitialPartsFromWords(
  words: WordMorphology[],
  splitPoints: number[],
  totalDurationSec: number,
  wordSegments: WordTimingSegment[],
  manualBoundaryOverrides: Record<number, number>,
  previousParts?: DividedAyahPart[]
): DividedAyahPart[] {
  if (words.length === 0) return [];
  const validSplits = splitPoints.filter((n) => n > 0 && n < words.length);
  if (validSplits.length === 0) return [];
  const boundaries = [0, ...validSplits, words.length];
  const uniqueBounds = Array.from(new Set(boundaries)).sort((a, b) => a - b);

  const segByWord = new Map<number, WordTimingSegment>();
  if (wordSegments.length > 0) {
    const rawMax = Math.max(...wordSegments.map((s) => s.endSec), 0.1);
    const scale = totalDurationSec > 0.2 ? totalDurationSec / rawMax : 1;
    for (const s of wordSegments) {
      segByWord.set(s.wordIndex, {
        wordIndex: s.wordIndex,
        startSec: Number((s.startSec * scale).toFixed(2)),
        endSec: Number((s.endSec * scale).toFixed(2)),
      });
    }
  }

  const charWeights = words.map((w) => Math.max(2, w.arabicFull.length));
  const totalWeight = Math.max(1, charWeights.reduce((a, b) => a + b, 0));
  const effectiveDuration = Math.max(1, totalDurationSec || words.length * 1.15);

  const fallbackEnds: number[] = [];
  let accW = 0;
  for (let i = 0; i < words.length; i++) {
    accW += charWeights[i];
    fallbackEnds.push(Number(((accW / totalWeight) * effectiveDuration).toFixed(2)));
  }

  const getBoundaryTimeSec = (wordBoundaryIdx: number): number => {
    if (wordBoundaryIdx <= 0) return 0;
    if (manualBoundaryOverrides[wordBoundaryIdx] !== undefined) {
      return manualBoundaryOverrides[wordBoundaryIdx];
    }
    if (wordBoundaryIdx >= words.length) return Number(effectiveDuration.toFixed(2));
    const prevWordIdx = words[wordBoundaryIdx - 1]?.wordIndex || wordBoundaryIdx;
    const nextWordIdx = words[wordBoundaryIdx]?.wordIndex || wordBoundaryIdx + 1;
    const prevSeg = segByWord.get(prevWordIdx);
    const nextSeg = segByWord.get(nextWordIdx);
    if (prevSeg && nextSeg) {
      return Number(((prevSeg.endSec + nextSeg.startSec) / 2).toFixed(2));
    }
    if (prevSeg) return prevSeg.endSec;
    return fallbackEnds[wordBoundaryIdx - 1] ?? 0;
  };

  const parts: DividedAyahPart[] = [];
  for (let i = 0; i < uniqueBounds.length - 1; i++) {
    const startIdx = uniqueBounds[i];
    const endIdx = uniqueBounds[i + 1] - 1;
    const wordStart = words[startIdx].wordIndex;
    const wordEnd = words[endIdx].wordIndex;
    const arabicSnippet = words
      .slice(startIdx, endIdx + 1)
      .map((w) => w.arabicFull)
      .join(' ');
    const startSec = getBoundaryTimeSec(startIdx);
    const endSec = Math.max(Number((startSec + 0.25).toFixed(2)), getBoundaryTimeSec(endIdx + 1));

    const matchPrev = previousParts?.[i];
    parts.push({
      id: `part-${i + 1}-${wordStart}-${wordEnd}`,
      label: `Part ${i + 1}`,
      wordStart,
      wordEnd,
      arabicSnippet,
      startSec,
      endSec: Number(endSec.toFixed(2)),
      repeatCount: matchPrev?.repeatCount ?? 1,
      useVoiceMappingId: matchPrev?.useVoiceMappingId,
    });
  }
  return parts;
}

export const AudioDivisionView: React.FC<AudioDivisionViewProps> = ({
  chapters,
  reciters,
  initialAyahKey = '',
  initialCustomAudioId = '',
  initialStudioTab = 'divide',
  initialTabNonce = 0,
  customAudioSources = EMPTY_CUSTOM_SOURCES,
  onUpdateCustomAudioSources,
  voiceMappings,
  onVoiceMappingsChange,
  dividedPresets: externalDividedPresets,
  onDividedPresetsChange,
  onUsePresetInMushaf,
  savedPlaylists = EMPTY_PLAYLISTS,
  onSavePlaylist = NOOP_ASYNC,
  onDeletePlaylist = NOOP_ASYNC,
  onStartPlaylistPlayback = NOOP,
  activePlaylistConfigId,
  onBackToMushaf,
  firebaseUser = null,
}) => {
  const parsedSeed = useMemo(() => {
    if (!initialAyahKey || !initialAyahKey.includes(':')) return null;
    const [s, a] = initialAyahKey.split(':').map(Number);
    if (s >= 1 && s <= 114 && a >= 1) return { surah: s, ayah: a };
    return null;
  }, [initialAyahKey]);

  // Explicit Zero-Guessing State
  const [scopeType, setScopeType] = useState<AudioScopeType>(parsedSeed ? 'ayah' : 'surah');
  const [surah, setSurah] = useState<number | null>(parsedSeed ? parsedSeed.surah : null);
  const [ayah, setAyah] = useState<number | null>(parsedSeed ? parsedSeed.ayah : null);
  const [rangeFromAyah, setRangeFromAyah] = useState<number>(1);
  const [rangeToAyah, setRangeToAyah] = useState<number>(7);
  const [pageStart, setPageStart] = useState<number | null>(null);
  const [pageEnd, setPageEnd] = useState<number | null>(null);

  // Audio source: '' = unselected, 'custom:<id>' = saved upload, '__session_upload__' = session file, else reciterId
  const [reciterId, setReciterId] = useState<string>(
    initialCustomAudioId ? `custom:${initialCustomAudioId}` : ''
  );
  const [divisionMethod, setDivisionMethod] = useState<DivisionMethod>(
    parsedSeed ? 'word-split' : 'custom-parts'
  );

  // Single Ayah data
  const [ayahData, setAyahData] = useState<AyahLinguisticsResponse | null>(null);
  const [loadingAyah, setLoadingAyah] = useState(false);
  const [wordSegments, setWordSegments] = useState<WordTimingSegment[]>([]);
  const [hasExactWordTimings, setHasExactWordTimings] = useState(false);
  const [manualBoundaryOverrides, setManualBoundaryOverrides] = useState<Record<number, number>>({});
  const [splitPoints, setSplitPoints] = useState<number[]>([]);

  // Whole Surah / Ayah Range / Page Verses data
  const [scopeVerses, setScopeVerses] = useState<QuranVerse[]>([]);
  const [loadingScopeVerses, setLoadingScopeVerses] = useState(false);
  const scopeVersesCacheRef = useRef<Map<string, QuranVerse[]>>(new Map());

  // Divided Parts (shared across custom-parts, ayah-by-ayah, and word-split)
  const [parts, setParts] = useState<DividedAyahPart[]>([]);
  const [orderMode, setOrderMode] = useState<'sequential' | 'cumulative' | 'single'>('sequential');
  const [loopCount, setLoopCount] = useState<RepeatChoice>(1);
  const [focusedPartIdx, setFocusedPartIdx] = useState<number>(0);

  // Ayah-by-Ayah Chopper state (tracks which Ayah index in scopeVerses we are marking right now)
  const [markingAyahIdx, setMarkingAyahIdx] = useState<number>(0);

  // Playback & Source state
  const [audioDuration, setAudioDuration] = useState<number>(0);
  const [ayahStartOffset, setAyahStartOffset] = useState<number>(0);
  const [currentPlaySec, setCurrentPlaySec] = useState<number>(0);
  const [activeSpokenWordIndex, setActiveSpokenWordIndex] = useState<number | null>(null);
  const [sourceAudioUrl, setSourceAudioUrl] = useState<string | null>(null);
  const [uploadedAudioName, setUploadedAudioName] = useState<string | null>(null);
  const [isPlayingSeq, setIsPlayingSeq] = useState(false);
  const [isPausedSeq, setIsPausedSeq] = useState(false);
  const [activePlaybackTarget, setActivePlaybackTarget] = useState<'track' | 'queue' | 'single' | null>(null);
  const [activeSinglePartIdx, setActiveSinglePartIdx] = useState<number | null>(null);
  const [playStatus, setPlayStatus] = useState<string | null>(null);

  // Upload Guided Prompt Draft
  const [pendingUpload, setPendingUpload] = useState<PendingUploadDraft | null>(null);

  const [savedPresets, setSavedPresets] = useState<DividedAyahPreset[]>(() =>
    loadDividedAyahPresets()
  );
  const [presetName, setPresetName] = useState('');
  const [isMaximized, setIsMaximized] = useState(false);

  // Unified 3-Tab Studio State & Tactile Feedback
  const [studioTab, setStudioTab] = useState<'divide' | 'voice' | 'builder'>(initialStudioTab);
  const [isSetupOpen, setIsSetupOpen] = useState<boolean>(
    !(initialCustomAudioId || (initialAyahKey && initialAyahKey.includes(':')))
  );
  const [showScopeText, setShowScopeText] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [isTrackCachedOffline, setIsTrackCachedOffline] = useState<boolean>(false);
  const [offlineSizeBytes, setOfflineSizeBytes] = useState<number>(0);
  const [savingOffline, setSavingOffline] = useState<boolean>(false);
  const [isExportingWav, setIsExportingWav] = useState<boolean>(false);
  const [exportStage, setExportStage] = useState<string | null>(null);
  const [showPresetDrawer, setShowPresetDrawer] = useState<boolean>(false);
  const [cutFlash, setCutFlash] = useState<{
    nonce: number;
    label: string;
    tone: 'success' | 'warn';
    partId?: string;
  } | null>(null);
  const [highlightedPartId, setHighlightedPartId] = useState<string | null>(null);
  const [presetSavedFlash, setPresetSavedFlash] = useState(false);
  const [resetFlash, setResetFlash] = useState(false);
  const [nowFlashKey, setNowFlashKey] = useState<string | null>(null);
  const [voiceSavedId, setVoiceSavedId] = useState<string | null>(null);

  // Personal Voice Recording Studio state
  const [voiceTargetAyahNum, setVoiceTargetAyahNum] = useState<number>(parsedSeed?.ayah || 1);
  const [voiceScope, setVoiceScope] = useState<'ayah' | 'words'>('ayah');
  const [voiceWordStart, setVoiceWordStart] = useState<number>(1);
  const [voiceWordEnd, setVoiceWordEnd] = useState<number>(1);
  const [voiceLabel, setVoiceLabel] = useState('');
  const [preserveMaddRawMic, setPreserveMaddRawMic] = useState(true);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedPreviewUrl, setRecordedPreviewUrl] = useState<string | null>(null);
  const [voiceStatusMsg, setVoiceStatusMsg] = useState<string | null>(null);

  const playerAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeSrcUrlRef = useRef<string | null>(null);
  const activeSliceHandleRef = useRef<DividedSliceHandle | null>(null);
  const activeDecodedBufferRef = useRef<{ url: string; key: string; buffer: AudioBuffer } | null>(null);
  const justUploadedUrlRef = useRef<{ reciterId: string; url: string } | null>(null);
  const preservingLoadedPartsRef = useRef<DividedAyahPart[] | null>(null);
  const currentPlaySecRef = useRef<number>(0);
  currentPlaySecRef.current = currentPlaySec;
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const backupIntervalRef = useRef<number | null>(null);
  const playRunIdRef = useRef<number>(0);
  const pausedGateRef = useRef<boolean>(false);
  const inDividedGapRef = useRef<boolean>(false);
  const resumeWatcherRef = useRef<(() => void) | null>(null);

  const partsRef = useRef<DividedAyahPart[]>(parts);
  partsRef.current = parts;
  const partCardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const feedbackTimersRef = useRef<number[]>([]);

  const uploadAudioInputRef = useRef<HTMLInputElement | null>(null);
  const uploadVoiceRef = useRef<HTMLInputElement | null>(null);
  const sessionUploadFileRef = useRef<File | null>(null);
  const promotingPromiseRef = useRef<Promise<string | null> | null>(null);
  const activeWorkPresetIdRef = useRef<string | null>(null);
  const lastAutoSyncedSigRef = useRef<string>('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (initialTabNonce > 0) {
      setStudioTab(initialStudioTab);
    }
  }, [initialStudioTab, initialTabNonce]);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    feedbackTimersRef.current.push(id);
    return id;
  }, []);

  const triggerCutFlash = useCallback(
    (label: string, tone: 'success' | 'warn', partId?: string) => {
      const nonce = Date.now();
      setCutFlash({ nonce, label, tone, partId });
      if (partId) {
        setHighlightedPartId(partId);
        scheduleTimer(() => {
          setHighlightedPartId((cur) => (cur === partId ? null : cur));
        }, 1450);
      }
      scheduleTimer(() => {
        setCutFlash((cur) => (cur?.nonce === nonce ? null : cur));
      }, 1250);
    },
    [scheduleTimer]
  );

  useEffect(() => {
    return () => {
      feedbackTimersRef.current.forEach((id) => window.clearTimeout(id));
      feedbackTimersRef.current = [];
    };
  }, []);

  // Scroll the newly created/marked part into view inside the internal parts scroll container
  useEffect(() => {
    if (!highlightedPartId) return;
    const el = partCardRefs.current.get(highlightedPartId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [highlightedPartId, parts.length]);

  useEffect(() => {
    if (externalDividedPresets) {
      setSavedPresets(externalDividedPresets);
    }
  }, [externalDividedPresets]);

  const currentChapter = surah ? chapters.find((c) => c.id === surah) || null : null;
  const maxAyahs = currentChapter?.verses_count || 286;

  // Apply seed props when navigating explicitly from Mushaf or RecitationBuilder
  useEffect(() => {
    if (initialCustomAudioId) {
      const found = customAudioSources.find((s) => s.id === initialCustomAudioId);
      if (found) {
        setReciterId(`custom:${found.id}`);
        if (found.scopeType === 'page') {
          setScopeType('page');
          setPageStart(found.pageStart || 1);
          setPageEnd(found.pageEnd || found.pageStart || 1);
          setSurah(found.surah || null);
        } else if (found.scopeType === 'ayah-range') {
          setScopeType('ayah-range');
          setSurah(found.surah || null);
          setRangeFromAyah(found.startAyah || 1);
          setRangeToAyah(found.endAyah || 7);
        } else {
          setScopeType('surah');
          setSurah(found.surah || null);
        }
        setDivisionMethod('custom-parts');
      }
    } else if (parsedSeed) {
      setScopeType('ayah');
      setSurah(parsedSeed.surah);
      setAyah(parsedSeed.ayah);
      setVoiceTargetAyahNum(parsedSeed.ayah);
      setDivisionMethod('word-split');
    }
  }, [initialCustomAudioId, parsedSeed, customAudioSources]);

  // Keep voice target ayah synced with active Ayah when in Ayah scope
  useEffect(() => {
    if (scopeType === 'ayah' && ayah) {
      setVoiceTargetAyahNum(ayah);
    } else if (scopeVerses.length > 0 && scopeVerses[markingAyahIdx]) {
      setVoiceTargetAyahNum(scopeVerses[markingAyahIdx].verse_number);
    }
  }, [scopeType, ayah, scopeVerses, markingAyahIdx]);

  // Load Single Ayah Linguistics when scopeType === 'ayah' and both surah & ayah are explicitly chosen
  useEffect(() => {
    if (scopeType !== 'ayah' || !surah || !ayah) {
      setAyahData(null);
      return;
    }
    let cancelled = false;
    setLoadingAyah(true);
    setManualBoundaryOverrides({});
    setActiveSpokenWordIndex(null);

    fetchJsonWithOfflineCache<AyahLinguisticsResponse>(
      `/api/linguistics/ayah/${surah}/${ayah}`,
      `linguistics-ayah:${surah}:${ayah}`
    )
      .then((json) => {
        if (cancelled) return;
        if (json) {
          setAyahData(json);
          const wLen = json.words?.length || 0;
          if (!preservingLoadedPartsRef.current) {
            setSplitPoints([]);
          }
          setVoiceWordStart(1);
          setVoiceWordEnd(Math.max(1, wLen));
        }
        setLoadingAyah(false);
      })
      .catch(() => {
        if (!cancelled) setLoadingAyah(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scopeType, surah, ayah]);

  // Load Scope Verses when scopeType is 'surah', 'ayah-range', or 'page'
  useEffect(() => {
    if (scopeType === 'ayah') {
      setScopeVerses([]);
      return;
    }

    let cancelled = false;

    const loadSurahOrRange = async (sId: number, fromA?: number, toA?: number) => {
      const cacheKey = `surah:${sId}`;
      const cached = scopeVersesCacheRef.current.get(cacheKey);
      let all: QuranVerse[];
      if (cached) {
        all = cached;
      } else {
        setLoadingScopeVerses(true);
        try {
          const d = await fetchJsonWithOfflineCache<{ verses?: QuranVerse[] }>(
            `/api/surah/${sId}/verses`,
            `surah-verses:${sId}`
          );
          all = Array.isArray(d?.verses) ? d.verses : [];
          if (all.length > 0) {
            scopeVersesCacheRef.current.set(cacheKey, all);
          }
        } catch {
          all = [];
        }
      }
      if (cancelled) return;
      const filtered =
        fromA && toA
          ? all.filter((v) => v.verse_number >= fromA && v.verse_number <= toA)
          : all;
      setScopeVerses(filtered);
      setMarkingAyahIdx(0);
      setLoadingScopeVerses(false);
    };

    const loadPages = async (pStart: number, pEnd: number) => {
      const cacheKey = `pages:${pStart}-${pEnd}`;
      const cached = scopeVersesCacheRef.current.get(cacheKey);
      if (cached) {
        setScopeVerses(cached);
        setMarkingAyahIdx(0);
        return;
      }
      setLoadingScopeVerses(true);
      try {
        const collected: QuranVerse[] = [];
        const seenKeys = new Set<string>();
        const safeEnd = Math.min(pEnd, pStart + 15); // safety cap
        for (let pg = pStart; pg <= safeEnd; pg++) {
          const d = await fetchJsonWithOfflineCache<{ verses?: QuranVerse[] }>(
            `/api/mushaf/page/${pg}?v=v2-15line`,
            `mushaf-page:${pg}`
          );
          const list: QuranVerse[] = Array.isArray(d?.verses) ? d.verses : [];
          for (const v of list) {
            if (!seenKeys.has(v.verse_key)) {
              seenKeys.add(v.verse_key);
              collected.push(v);
            }
          }
        }
        if (!cancelled) {
          if (collected.length > 0) {
            scopeVersesCacheRef.current.set(cacheKey, collected);
          }
          setScopeVerses(collected);
          setMarkingAyahIdx(0);
        }
      } finally {
        if (!cancelled) setLoadingScopeVerses(false);
      }
    };

    if (scopeType === 'surah' && surah) {
      loadSurahOrRange(surah);
    } else if (scopeType === 'ayah-range' && surah) {
      loadSurahOrRange(surah, Math.min(rangeFromAyah, rangeToAyah), Math.max(rangeFromAyah, rangeToAyah));
    } else if (scopeType === 'page' && pageStart) {
      const pS = Math.max(1, Math.min(604, pageStart));
      const pE = Math.max(pS, Math.min(604, pageEnd || pS));
      loadPages(pS, pE);
    } else {
      setScopeVerses([]);
    }

    return () => {
      cancelled = true;
    };
  }, [scopeType, surah, rangeFromAyah, rangeToAyah, pageStart, pageEnd]);

  // Resolve Audio Source URL & Duration ONLY when explicitly selected (never auto-guess reciter!)
  useEffect(() => {
    if (!reciterId || reciterId === '__session_upload__') return;

    let cancelled = false;

    const probeUrlDuration = (url: string) => {
      const probe = new Audio(url);
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        if (!cancelled && Number.isFinite(probe.duration) && probe.duration > 0) {
          setAudioDuration(Number(probe.duration.toFixed(2)));
        }
      };
    };

    // Case 1: Saved Custom Audio Source (`custom:<id>`)
    if (reciterId.startsWith('custom:')) {
      const cid = reciterId.slice('custom:'.length);
      const src =
        customAudioSources.find((s) => s.id === cid) ||
        loadCustomAudioMeta().find((s) => s.id === cid);
      (async () => {
        const uploadedCached =
          justUploadedUrlRef.current?.reciterId === reciterId
            ? justUploadedUrlRef.current.url
            : null;
        const resolvedUrl =
          uploadedCached ||
          (src && !src.isLocalUpload ? src.url || null : await getAudioBlobUrl(cid));
        if (cancelled || !resolvedUrl) return;
        if (src?.label) setUploadedAudioName(src.label);
        setSourceAudioUrl(resolvedUrl);
        setAyahStartOffset(0);
        probeUrlDuration(resolvedUrl);
      })();
      return () => {
        cancelled = true;
      };
    }

    // Case 2: Catalog Reciter — requires at least Surah (and Ayah if in ayah mode)
    const targetSurah = surah || (scopeVerses[0] ? Number(scopeVerses[0].verse_key.split(':')[0]) : null);
    if (!targetSurah) {
      setSourceAudioUrl(null);
      setAudioDuration(0);
      return;
    }
    const reciter = reciters.find((r) => r.id === reciterId);
    if (!reciter) return;

    const sPad = String(targetSurah).padStart(3, '0');

    const loadReciterSource = async () => {
      if (scopeType === 'ayah' && ayah) {
        const aPad = String(ayah).padStart(3, '0');
        const wordData = await fetchJsonWithOfflineCache<any>(
          `/api/recitations/word-timings/${targetSurah}/${ayah}?reciterId=${encodeURIComponent(reciter.id)}`,
          `word-timings:${targetSurah}:${ayah}:${reciter.id}`
        );

        if (cancelled) return;
        const qdcSegs: WordTimingSegment[] = Array.isArray(wordData?.wordSegments)
          ? wordData.wordSegments
          : [];
        setWordSegments(qdcSegs);
        setHasExactWordTimings(qdcSegs.length > 0);

        let url = '';
        let startSec = 0;
        let durSec = 0;

        if (wordData?.qdcAudioUrl && qdcSegs.length > 0 && wordData.durationSec > 0 && reciter.id === 'mp3q-123') {
          url = wordData.qdcAudioUrl;
          startSec = Number(wordData.qdcAyahStartSec || 0);
          durSec = Number(wordData.durationSec || 0);
        } else if (reciter.ayahAudioBaseUrl) {
          url = `${reciter.ayahAudioBaseUrl.replace(/\/+$/, '')}/${sPad}${aPad}.mp3`;
        } else {
          url = `${reciter.serverUrl.replace(/\/+$/, '')}/${sPad}.mp3`;
          if (reciter.hasExactAyahTiming && reciter.timingReadId) {
            try {
              const tJson = await fetchJsonWithOfflineCache<{ timings?: any[] }>(
                `/api/recitations/timing/${reciter.timingReadId}/${targetSurah}`,
                `reciter-timings:${reciter.timingReadId}:${targetSurah}`
              );
              const entry = (tJson?.timings || []).find((t: any) => t.ayah === ayah);
              if (entry) {
                startSec = entry.startTimeMs / 1000;
                durSec = Math.max(0.5, (entry.endTimeMs - entry.startTimeMs) / 1000);
              }
            } catch {
              // ignore
            }
          }
        }

        if (cancelled) return;
        const offlineBlobUrl = url
          ? await getOfflineAudioBlobUrl(url, `${reciter.id}:${targetSurah}:${ayah}`)
          : null;
        if (cancelled) return;
        const finalUrl = offlineBlobUrl || url;
        setSourceAudioUrl(finalUrl);
        setAyahStartOffset(startSec);
        if (durSec > 0) {
          setAudioDuration(Number(durSec.toFixed(2)));
        } else {
          probeUrlDuration(finalUrl);
        }
      } else {
        // Surah / Ayah Range / Page scope with full-surah reciter MP3
        setWordSegments([]);
        setHasExactWordTimings(false);
        const url = `${reciter.serverUrl.replace(/\/+$/, '')}/${sPad}.mp3`;
        const offlineBlobUrl = await getOfflineAudioBlobUrl(url, `${reciter.id}:${targetSurah}:surah`);
        if (cancelled) return;
        const finalUrl = offlineBlobUrl || url;
        setSourceAudioUrl(finalUrl);
        setAyahStartOffset(0);
        probeUrlDuration(finalUrl);
      }
    };

    loadReciterSource();
    return () => {
      cancelled = true;
    };
  }, [reciterId, scopeType, surah, ayah, reciters, customAudioSources, scopeVerses]);

  // Check whether current audio track is already stored locally / offline in IndexedDB
  useEffect(() => {
    let cancelled = false;
    if (!sourceAudioUrl) {
      setIsTrackCachedOffline(false);
      setOfflineSizeBytes(0);
      return;
    }
    if (reciterId.startsWith('custom:') || reciterId === '__session_upload__' || sourceAudioUrl.startsWith('blob:')) {
      setIsTrackCachedOffline(true);
      setOfflineSizeBytes(0);
      return;
    }
    getOfflineAudioRecord(sourceAudioUrl, reciterId)
      .then((rec) => {
        if (cancelled) return;
        setIsTrackCachedOffline(Boolean(rec));
        setOfflineSizeBytes(rec?.sizeBytes || 0);
      })
      .catch(() => {
        if (!cancelled) {
          setIsTrackCachedOffline(false);
          setOfflineSizeBytes(0);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [sourceAudioUrl, reciterId]);

  // Pre-decode current source AudioBuffer so sample-accurate cutting & exact duration work everywhere
  useEffect(() => {
    if (!sourceAudioUrl) {
      activeDecodedBufferRef.current = null;
      return;
    }
    let cancelled = false;
    const sourceCacheKey = reciterId.startsWith('custom:') ? reciterId : sourceAudioUrl;
    decodeAudioBufferForUrl(sourceAudioUrl, sourceCacheKey)
      .then((buf) => {
        if (cancelled || !buf) return;
        activeDecodedBufferRef.current = { url: sourceAudioUrl, key: sourceCacheKey, buffer: buf };
        if (buf.duration > 0) {
          const relDur = Number(Math.max(0, buf.duration - ayahStartOffset).toFixed(2));
          if (relDur > 0) {
            setAudioDuration((prev) =>
              prev <= 0 || Math.abs(prev - relDur) > 0.25 ? relDur : prev
            );
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sourceAudioUrl, reciterId, ayahStartOffset]);

  // Build initial single/split parts in Single-Ayah word mode
  useEffect(() => {
    if (scopeType !== 'ayah') return;
    const words = ayahData?.words || [];
    if (words.length === 0) {
      if (!preservingLoadedPartsRef.current) {
        setParts([]);
      }
      return;
    }
    if (preservingLoadedPartsRef.current && splitPoints.length === 0) {
      setParts(preservingLoadedPartsRef.current);
      return;
    }
    setParts((prev) =>
      buildInitialPartsFromWords(
        words,
        splitPoints,
        audioDuration,
        wordSegments,
        manualBoundaryOverrides,
        prev
      )
    );
  }, [scopeType, ayahData, splitPoints, audioDuration, wordSegments, manualBoundaryOverrides]);

  // Keep parts empty on Surah/Range/Page selection until user explicitly creates a cut!

  useEffect(() => {
    return () => {
      playRunIdRef.current++;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (backupIntervalRef.current) window.clearInterval(backupIntervalRef.current);
      activeSliceHandleRef.current?.stop();
      activeSliceHandleRef.current = null;
      playerAudioRef.current?.pause();
      voiceAudioRef.current?.pause();
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (recordedPreviewUrl) URL.revokeObjectURL(recordedPreviewUrl);
    };
  }, [recordedPreviewUrl]);

  const resolveActiveWordAtTime = useCallback(
    (relSec: number) => {
      const words = ayahData?.words || [];
      if (words.length === 0) return null;
      if (wordSegments.length > 0) {
        const rawMax = Math.max(...wordSegments.map((s) => s.endSec), 0.1);
        const scale = audioDuration > 0.2 ? audioDuration / rawMax : 1;
        for (const seg of wordSegments) {
          if (relSec >= seg.startSec * scale - 0.05 && relSec <= seg.endSec * scale + 0.08) {
            return seg.wordIndex;
          }
        }
      }
      const dur = Math.max(0.5, audioDuration || words.length * 1.1);
      const frac = Math.min(0.999, Math.max(0, relSec / dur));
      return words[Math.floor(frac * words.length)]?.wordIndex || null;
    },
    [ayahData, wordSegments, audioDuration]
  );

  const stopPlayback = useCallback(
    (resetCursor = false) => {
      playRunIdRef.current += 1;
      pausedGateRef.current = false;
      inDividedGapRef.current = false;
      resumeWatcherRef.current = null;
      activeSliceHandleRef.current?.stop();
      activeSliceHandleRef.current = null;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (backupIntervalRef.current) {
        window.clearInterval(backupIntervalRef.current);
        backupIntervalRef.current = null;
      }
      if (playerAudioRef.current) {
        playerAudioRef.current.pause();
        if (resetCursor && playerAudioRef.current.readyState >= 1) {
          try {
            playerAudioRef.current.currentTime = ayahStartOffset;
          } catch {
            // ignore
          }
        }
      }
      if (voiceAudioRef.current) {
        voiceAudioRef.current.pause();
        if (resetCursor && voiceAudioRef.current.readyState >= 1) {
          try {
            voiceAudioRef.current.currentTime = 0;
          } catch {
            // ignore
          }
        }
      }
      if (resetCursor) {
        currentPlaySecRef.current = 0;
        setCurrentPlaySec(0);
      }
      setIsPlayingSeq(false);
      setIsPausedSeq(false);
      setActivePlaybackTarget(null);
      setActiveSinglePartIdx(null);
      setPlayStatus(null);
      setActiveSpokenWordIndex(null);
    },
    [ayahStartOffset]
  );

  const pausePlayback = useCallback(() => {
    pausedGateRef.current = true;
    activeSliceHandleRef.current?.pause();
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (playerAudioRef.current) {
      playerAudioRef.current.pause();
    }
    if (voiceAudioRef.current) {
      voiceAudioRef.current.pause();
    }
    setIsPlayingSeq(false);
    setIsPausedSeq(true);
    setPlayStatus('Paused — tap Resume to continue or Stop to reset');
  }, []);

  const resumePlayback = useCallback(() => {
    void unlockAudioContext();
    if (!pausedGateRef.current) return;
    pausedGateRef.current = false;
    setIsPausedSeq(false);
    setIsPlayingSeq(true);
    setPlayStatus(null);
    if (inDividedGapRef.current) {
      // Gap loop wakes automatically on pausedGateRef.current = false
    } else if (activeSliceHandleRef.current) {
      activeSliceHandleRef.current.resume();
    } else if (voiceAudioRef.current && voiceAudioRef.current.src && !voiceAudioRef.current.ended) {
      voiceAudioRef.current.play().catch(() => {});
    } else if (playerAudioRef.current && !playerAudioRef.current.ended) {
      playerAudioRef.current
        .play()
        .then(() => {
          resumeWatcherRef.current?.();
        })
        .catch(() => {
          pausedGateRef.current = true;
          setIsPlayingSeq(false);
          setIsPausedSeq(true);
          setPlayStatus('Tap Resume to allow audio playback');
        });
    }
    resumeWatcherRef.current?.();
  }, []);

  const waitDividedGap = useCallback(async (ms: number, runId: number): Promise<void> => {
    inDividedGapRef.current = true;
    try {
      let remaining = ms;
      while (playRunIdRef.current === runId && (pausedGateRef.current || remaining > 0)) {
        const step = pausedGateRef.current ? 90 : Math.min(80, remaining);
        await new Promise<void>((resolve) => window.setTimeout(resolve, step));
        if (!pausedGateRef.current) {
          remaining -= step;
        }
      }
    } finally {
      inDividedGapRef.current = false;
    }
  }, []);

  // Sample-accurate playback engine (AudioBufferSourceNode primary + hardened HTMLAudioElement fallback)
  const playTimeWindowOnce = useCallback(
    async (
      startRelSec: number,
      endRelSec: number,
      runId: number,
      voiceMappingId?: string
    ): Promise<void> => {
      if (playRunIdRef.current !== runId) return;

      if (voiceMappingId) {
        const vm = voiceMappings.find((v) => v.id === voiceMappingId);
        if (vm) {
          const blobUrl = await getVoiceMappingAudioUrl(vm);
          if (blobUrl && playRunIdRef.current === runId) {
            await new Promise<void>((resolve) => {
              const audio = new Audio(blobUrl);
              voiceAudioRef.current = audio;
              const done = () => {
                audio.pause();
                URL.revokeObjectURL(blobUrl);
                resolve();
              };
              audio.onended = done;
              audio.onerror = done;
              audio.play().catch(done);
            });
            return;
          }
        }
      }

      if (!sourceAudioUrl) return;

      const sourceCacheKey = reciterId.startsWith('custom:') ? reciterId : sourceAudioUrl;

      // 1. Primary path: Sample-accurate Web Audio AudioBufferSourceNode slice playback
      let decodedBuffer =
        activeDecodedBufferRef.current?.url === sourceAudioUrl ||
        activeDecodedBufferRef.current?.key === sourceCacheKey
          ? activeDecodedBufferRef.current.buffer
          : null;
      if (!decodedBuffer) {
        decodedBuffer = await decodeAudioBufferForUrl(sourceAudioUrl, sourceCacheKey);
        if (playRunIdRef.current !== runId) return;
        if (decodedBuffer) {
          activeDecodedBufferRef.current = {
            url: sourceAudioUrl,
            key: sourceCacheKey,
            buffer: decodedBuffer,
          };
        }
      }

      if (decodedBuffer && decodedBuffer.duration > 0.05) {
        const relDur = Number(Math.max(0, decodedBuffer.duration - ayahStartOffset).toFixed(2));
        if (relDur > 0) {
          setAudioDuration((prev) => (prev <= 0 || Math.abs(prev - relDur) > 0.25 ? relDur : prev));
        }
        const absStart = Math.max(
          0,
          Math.min(decodedBuffer.duration - 0.08, ayahStartOffset + Math.max(0, startRelSec))
        );
        const absEnd = Math.max(
          absStart + 0.1,
          Math.min(decodedBuffer.duration, ayahStartOffset + Math.max(startRelSec + 0.12, endRelSec))
        );
        if (absEnd <= absStart + 0.03) return;

        const handle = await playBufferSlice(
          decodedBuffer,
          absStart,
          absEnd,
          () => playRunIdRef.current !== runId,
          () => pausedGateRef.current,
          {
            onProgress: (absPos) => {
              const rel = Number(Math.max(0, absPos - ayahStartOffset).toFixed(2));
              currentPlaySecRef.current = rel;
              setCurrentPlaySec(rel);
              if (scopeType === 'ayah') {
                setActiveSpokenWordIndex(resolveActiveWordAtTime(rel));
              }
            },
          }
        );
        activeSliceHandleRef.current = handle;
        const startedOk = await handle.started;
        if (playRunIdRef.current !== runId) {
          if (activeSliceHandleRef.current === handle) {
            activeSliceHandleRef.current = null;
          }
          return;
        }
        if (startedOk) {
          await handle.done;
          if (activeSliceHandleRef.current === handle) {
            activeSliceHandleRef.current = null;
          }
          return;
        }
        if (activeSliceHandleRef.current === handle) {
          activeSliceHandleRef.current = null;
        }
      }

      // 2. Fallback path: Hardened HTMLAudioElement with post-play() re-seek check
      const loadAudioElement = async (forceRecreate = false): Promise<HTMLAudioElement | null> => {
        if (
          forceRecreate ||
          !playerAudioRef.current ||
          activeSrcUrlRef.current !== sourceAudioUrl ||
          Boolean(playerAudioRef.current.error)
        ) {
          if (playerAudioRef.current) {
            playerAudioRef.current.pause();
          }
          const el = new Audio(sourceAudioUrl);
          el.preload = 'auto';
          playerAudioRef.current = el;
          activeSrcUrlRef.current = sourceAudioUrl;
        }
        const el = playerAudioRef.current;

        if (el.readyState < 2) {
          const loadedOk = await new Promise<boolean>((resolve) => {
            let settled = false;
            let metaTimer = 0;
            const finishWait = (ok: boolean) => {
              if (settled) return;
              settled = true;
              window.clearTimeout(metaTimer);
              window.clearTimeout(hardTimer);
              el.removeEventListener('loadeddata', onReady);
              el.removeEventListener('canplay', onReady);
              el.removeEventListener('loadedmetadata', onMeta);
              el.removeEventListener('error', onErr);
              resolve(ok);
            };
            const onReady = () => finishWait(true);
            const onMeta = () => {
              if (el.readyState >= 2) {
                finishWait(true);
              } else {
                metaTimer = window.setTimeout(() => finishWait(el.readyState >= 1), 1600);
              }
            };
            const onErr = () => finishWait(false);
            const hardTimer = window.setTimeout(() => finishWait(el.readyState >= 1), 7500);

            el.addEventListener('loadeddata', onReady);
            el.addEventListener('canplay', onReady);
            el.addEventListener('loadedmetadata', onMeta);
            el.addEventListener('error', onErr);
            if (el.readyState >= 2) finishWait(true);
          });
          if (!loadedOk || playRunIdRef.current !== runId) return null;
        }
        return el;
      };

      let audio = await loadAudioElement(false);
      if (!audio || playRunIdRef.current !== runId) return;

      const rawDur =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Number.POSITIVE_INFINITY;
      if (Number.isFinite(rawDur)) {
        const relDur = Number(Math.max(0, rawDur - ayahStartOffset).toFixed(2));
        if (relDur > 0) {
          setAudioDuration((prev) => (Math.abs(prev - relDur) > 0.2 ? relDur : prev));
        }
      }
      const totalKnownDur = rawDur;

      const absStart = Math.max(0, Math.min(totalKnownDur - 0.08, ayahStartOffset + Math.max(0, startRelSec)));
      const rawAbsEnd = ayahStartOffset + Math.max(startRelSec + 0.15, endRelSec);
      const absEnd = Math.max(absStart + 0.12, Math.min(totalKnownDur, rawAbsEnd));

      if (absEnd <= absStart + 0.04) return;

      const seekToStart = async (el: HTMLAudioElement, targetSec: number, timeoutMs: number) => {
        if (!el.paused) {
          el.pause();
        }
        await new Promise<void>((resolve) => {
          let settled = false;
          const finishSeek = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(safetyTimer);
            el.removeEventListener('seeked', onSeeked);
            resolve();
          };
          const onSeeked = () => finishSeek();
          const safetyTimer = window.setTimeout(finishSeek, timeoutMs);
          el.addEventListener('seeked', onSeeked);
          try {
            el.currentTime = targetSec;
          } catch {
            finishSeek();
          }
        });
      };

      // Always seek & VERIFY position is well before absEnd so repeat loops NEVER skip in 0ms!
      const needsSeek =
        Math.abs(audio.currentTime - absStart) > 0.06 ||
        audio.ended ||
        audio.currentTime >= absEnd - 0.08;

      if (needsSeek) {
        await seekToStart(audio, absStart, 2000);
        if (playRunIdRef.current !== runId) return;

        if (audio.currentTime >= absEnd - 0.08 || Math.abs(audio.currentTime - absStart) > 0.4) {
          await seekToStart(audio, absStart, 1200);
          if (playRunIdRef.current !== runId) return;
        }

        // If browser decoder refused backwards seek on existing element, recreate fresh element from memory/cache
        if (audio.currentTime >= absEnd - 0.08) {
          const fresh = await loadAudioElement(true);
          if (!fresh || playRunIdRef.current !== runId) return;
          audio = fresh;
          if (absStart > 0.05) {
            await seekToStart(audio, absStart, 2000);
            if (playRunIdRef.current !== runId) return;
          }
        }
      }

      if (playRunIdRef.current !== runId) return;

      // 3. Play window & attach watchers ONLY after audio.play() resolves!
      await new Promise<void>((resolve) => {
        let finished = false;
        let playStartedAt = 0;
        let sawInsideWindow = false;
        const activeAudio = audio!;
        const sliceDurMs = Math.max(180, (absEnd - absStart) * 1000);

        const finish = () => {
          if (finished) return;
          finished = true;
          activeAudio.pause();
          resumeWatcherRef.current = null;
          if (rafRef.current) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
          if (backupIntervalRef.current) {
            window.clearInterval(backupIntervalRef.current);
            backupIntervalRef.current = null;
          }
          activeAudio.removeEventListener('ended', onEnded);
          activeAudio.removeEventListener('error', onEnded);
          resolve();
        };

        const onEnded = () => {
          if (pausedGateRef.current) return;
          finish();
        };
        activeAudio.addEventListener('ended', onEnded);
        activeAudio.addEventListener('error', onEnded);

        const checkProgress = () => {
          if (finished) return;
          if (playRunIdRef.current !== runId) {
            finish();
            return;
          }
          if (pausedGateRef.current) {
            return;
          }
          const cur = activeAudio.currentTime;
          const rel = Math.max(0, cur - ayahStartOffset);
          setCurrentPlaySec(Number(rel.toFixed(2)));
          if (scopeType === 'ayah') {
            setActiveSpokenWordIndex(resolveActiveWordAtTime(rel));
          }
          if (cur < absEnd - 0.12 && cur >= Math.max(0, absStart - 0.5)) {
            sawInsideWindow = true;
          }

          const elapsedMs = performance.now() - playStartedAt;
          const pastInitialSettle =
            sawInsideWindow || elapsedMs >= Math.min(2000, sliceDurMs * 0.65);
          if (activeAudio.ended || (cur >= absEnd - 0.03 && pastInitialSettle)) {
            finish();
          }
        };

        const rafLoop = () => {
          if (finished || pausedGateRef.current) return;
          checkProgress();
          if (!finished && !pausedGateRef.current) {
            rafRef.current = requestAnimationFrame(rafLoop);
          }
        };

        const attachWatchers = () => {
          if (!playStartedAt) playStartedAt = performance.now();
          if (!pausedGateRef.current && !rafRef.current) {
            rafRef.current = requestAnimationFrame(rafLoop);
          }
          if (!backupIntervalRef.current) {
            backupIntervalRef.current = window.setInterval(checkProgress, 50);
          }
        };

        resumeWatcherRef.current = () => {
          if (!finished && !pausedGateRef.current) {
            attachWatchers();
          }
        };

        // Respect pause if user tapped Pause right before play() was invoked
        const startPlay = async () => {
          while (pausedGateRef.current && playRunIdRef.current === runId) {
            await new Promise<void>((r) => window.setTimeout(r, 90));
          }
          if (finished || playRunIdRef.current !== runId) {
            finish();
            return;
          }
          activeAudio
            .play()
            .then(() => {
              if (finished || playRunIdRef.current !== runId) {
                finish();
                return;
              }
              playStartedAt = performance.now();
              // Re-seek right after play() starts for WebKit/Android devices that snap to 0:00 while paused
              if (absStart > 0.25 && Math.abs(activeAudio.currentTime - absStart) > 0.6) {
                try {
                  activeAudio.currentTime = absStart;
                } catch {
                  // ignore
                }
              }
              attachWatchers();
            })
            .catch(() => {
              if (finished || playRunIdRef.current !== runId) {
                finish();
                return;
              }
              pausedGateRef.current = true;
              setIsPlayingSeq(false);
              setIsPausedSeq(true);
              setPlayStatus('Tap Resume to allow audio playback');
            });
        };

        void startPlay();
      });
    },
    [sourceAudioUrl, reciterId, ayahStartOffset, voiceMappings, scopeType, resolveActiveWordAtTime]
  );

  // Playback Actions
  const handlePlayFullTrackWithCursor = async (fromSec = 0) => {
    void unlockAudioContext();
    stopPlayback();
    const runId = playRunIdRef.current;
    const startAt = Math.max(0, Math.min(Math.max(0, (audioDuration || 3600) - 0.2), fromSec));
    currentPlaySecRef.current = startAt;
    setCurrentPlaySec(Number(startAt.toFixed(2)));
    setActivePlaybackTarget('track');
    setActiveSinglePartIdx(null);
    setIsPausedSeq(false);
    setIsPlayingSeq(true);
    setPlayStatus('Playing audio — tap Cut Here while listening');
    await playTimeWindowOnce(startAt, Math.max(startAt + 1, audioDuration || 3600), runId);
    if (playRunIdRef.current === runId) {
      playerAudioRef.current?.pause();
      setIsPlayingSeq(false);
      setIsPausedSeq(false);
      setActivePlaybackTarget(null);
      setPlayStatus(null);
      setActiveSpokenWordIndex(null);
    }
  };

  const handleScrubPlayhead = (sec: number) => {
    const clamped = Math.max(0, Math.min(audioDuration || 3600, sec));
    const rounded = Number(clamped.toFixed(2));
    currentPlaySecRef.current = rounded;
    setCurrentPlaySec(rounded);
    if (isPlayingSeq && activePlaybackTarget === 'track' && activeSliceHandleRef.current) {
      void handlePlayFullTrackWithCursor(rounded);
      return;
    }
    if (playerAudioRef.current && playerAudioRef.current.readyState >= 1) {
      try {
        playerAudioRef.current.currentTime = ayahStartOffset + clamped;
      } catch {
        // ignore
      }
    }
  };

  const toggleSplitAfterWord = (wordArrayIdx: number, customCutSec?: number) => {
    preservingLoadedPartsRef.current = null;
    const splitBoundary = wordArrayIdx + 1;
    const currentlySplit = splitPoints.includes(splitBoundary);
    setSplitPoints((prev) => {
      const exists = prev.includes(splitBoundary);
      if (exists && customCutSec === undefined) {
        return prev.filter((x) => x !== splitBoundary);
      }
      return Array.from(new Set([...prev, splitBoundary])).sort((a, b) => a - b);
    });
    if (customCutSec !== undefined) {
      setManualBoundaryOverrides((prev) => ({
        ...prev,
        [splitBoundary]: Number(customCutSec.toFixed(2)),
      }));
    }
    if (customCutSec === undefined) {
      triggerCutFlash(
        currentlySplit ? `Removed cut #${splitBoundary}` : `✓ Split at word ${splitBoundary}`,
        currentlySplit ? 'warn' : 'success'
      );
    }
  };

  // Cut right where playback currently sits! Uses live Web Audio playhead ref for exact accuracy
  const handleLiveCutAtPlayhead = async () => {
    const liveAudio = playerAudioRef.current;
    const bufDur =
      activeDecodedBufferRef.current?.url === sourceAudioUrl
        ? Number(Math.max(0, activeDecodedBufferRef.current.buffer.duration - ayahStartOffset).toFixed(2))
        : 0;
    const liveRel =
      activeSliceHandleRef.current
        ? currentPlaySecRef.current
        : liveAudio && Number.isFinite(liveAudio.currentTime) && liveAudio.currentTime > ayahStartOffset
        ? Math.max(0, liveAudio.currentTime - ayahStartOffset)
        : currentPlaySecRef.current;
    const liveDur =
      bufDur > 0
        ? bufDur
        : liveAudio && Number.isFinite(liveAudio.duration) && liveAudio.duration > ayahStartOffset
        ? Number((liveAudio.duration - ayahStartOffset).toFixed(2))
        : audioDuration;

    if (liveDur > 0 && Math.abs(liveDur - audioDuration) > 0.2) {
      setAudioDuration(liveDur);
    }

    const effectiveDur = liveDur > 0 ? liveDur : Math.max(liveRel + 2, 3600);
    const cutSec = Number(Math.max(0.25, Math.min(effectiveDur - 0.15, liveRel)).toFixed(2));

    // 1. Ayah-by-Ayah Chopper Mode: stamps end of current Ayah and advances to Next Ayah!
    if (scopeType !== 'ayah' && divisionMethod === 'ayah-by-ayah' && scopeVerses.length > 0) {
      const activeVerse = scopeVerses[markingAyahIdx];
      if (!activeVerse) return;

      const prevVerse = markingAyahIdx > 0 ? scopeVerses[markingAyahIdx - 1] : undefined;
      const currentParts = partsRef.current;
      const prevPart = prevVerse
        ? currentParts.find(
            (p) =>
              p.id === `ayah-part-${prevVerse.verse_key}` ||
              (p.surahNumber === Number(prevVerse.verse_key.split(':')[0]) &&
                p.ayahNumber === prevVerse.verse_number)
          )
        : undefined;
      const startSec = prevPart ? prevPart.endSec : 0;
      const safeEnd = Number(Math.max(startSec + 0.25, cutSec).toFixed(2));
      const arabicSnippet = activeVerse.words
        .filter((w) => w.char_type_name !== 'end')
        .map((w) => w.text_uthmani)
        .join(' ');

      const newPart: DividedAyahPart = {
        id: `ayah-part-${activeVerse.verse_key}`,
        label: `Ayah ${activeVerse.verse_key}`,
        surahNumber: Number(activeVerse.verse_key.split(':')[0]) || surah || 1,
        ayahNumber: activeVerse.verse_number,
        wordStart: 1,
        wordEnd: Math.max(1, activeVerse.words.length),
        arabicSnippet,
        startSec,
        endSec: safeEnd,
        repeatCount: 1,
      };

      const nextParts = [...currentParts.filter((p) => p.id !== newPart.id), newPart].sort(
        (a, b) => a.startSec - b.startSec
      );
      const createdIdx = Math.max(
        0,
        nextParts.findIndex((p) => p.id === newPart.id)
      );
      setParts(nextParts);
      setFocusedPartIdx(createdIdx);

      const nextIdx = Math.min(scopeVerses.length - 1, markingAyahIdx + 1);
      setMarkingAyahIdx(nextIdx);
      setPlayStatus(`Marked ${activeVerse.verse_key} (${startSec}s → ${safeEnd}s)`);
      triggerCutFlash(`✓ Marked ${activeVerse.verse_key} (${safeEnd}s)`, 'success', newPart.id);
      return;
    }

    // 2. Whole Surah / Ayah-Range / Page Custom Parts Mode
    // Strictly ONE cut = ONE part created (never auto-spawn trailing Part 2 or merge parts!)
    if (scopeType !== 'ayah' && divisionMethod === 'custom-parts') {
      const prev = partsRef.current;

      if (prev.length === 0) {
        const p1Id = `part-1-${Date.now()}`;
        const part1: DividedAyahPart = {
          id: p1Id,
          label: 'Part 1',
          wordStart: 1,
          wordEnd: 1,
          arabicSnippet: `Segment (0s – ${cutSec}s)`,
          startSec: 0,
          endSec: cutSec,
          repeatCount: 1,
        };
        setParts([part1]);
        setFocusedPartIdx(0);
        setPlayStatus(`Created Part 1 (0s → ${cutSec}s)`);
        triggerCutFlash(`✓ Part 1 (${cutSec}s)`, 'success', p1Id);
        return;
      }

      const sorted = [...prev].sort((a, b) => a.startSec - b.startSec);
      const last = sorted[sorted.length - 1];

      // Primary path: playhead moved past last part's end -> append ONE new part (last.endSec -> cutSec)
      if (cutSec >= last.endSec + 0.15) {
        const nextId = `part-${Date.now()}-${sorted.length + 1}`;
        const nextPart: DividedAyahPart = {
          id: nextId,
          label: `Part ${sorted.length + 1}`,
          wordStart: 1,
          wordEnd: 1,
          arabicSnippet: `Segment (${last.endSec}s – ${cutSec}s)`,
          startSec: last.endSec,
          endSec: cutSec,
          repeatCount: 1,
        };
        const nextParts = [...sorted, nextPart].map((p, idx) => ({
          ...p,
          label: p.label.startsWith('Part ') ? `Part ${idx + 1}` : p.label,
        }));
        setParts(nextParts);
        setFocusedPartIdx(nextParts.length - 1);
        setPlayStatus(`Created Part ${nextParts.length} (${last.endSec}s → ${cutSec}s)`);
        triggerCutFlash(`✓ Part ${nextParts.length} (${cutSec}s)`, 'success', nextId);
        return;
      }

      // Secondary path: user deliberately scrubbed strictly inside an existing part to split it into two
      const insideIdx = sorted.findIndex(
        (p) => cutSec > p.startSec + 0.25 && cutSec < p.endSec - 0.25
      );
      if (insideIdx >= 0) {
        const target = sorted[insideIdx];
        const firstHalf: DividedAyahPart = {
          ...target,
          endSec: cutSec,
          arabicSnippet:
            target.arabicSnippet.includes('Complete Track') || target.arabicSnippet.startsWith('Segment (')
              ? `Segment (${target.startSec}s – ${cutSec}s)`
              : target.arabicSnippet,
        };
        const secondHalfId = `part-${Date.now()}-${sorted.length + 1}`;
        const secondHalf: DividedAyahPart = {
          id: secondHalfId,
          label: `Part ${insideIdx + 2}`,
          wordStart: 1,
          wordEnd: 1,
          arabicSnippet: `Segment (${cutSec}s – ${target.endSec}s)`,
          startSec: cutSec,
          endSec: target.endSec,
          repeatCount: 1,
        };

        const rawNext = [...sorted];
        rawNext.splice(insideIdx, 1, firstHalf, secondHalf);
        const nextParts = rawNext.map((p, idx) => ({
          ...p,
          label: p.label.startsWith('Part ') ? `Part ${idx + 1}` : p.label,
        }));
        setParts(nextParts);
        setFocusedPartIdx(insideIdx + 1);
        setPlayStatus(`Split at ${cutSec}s (${nextParts.length} parts)`);
        triggerCutFlash(
          `✓ Split at ${cutSec}s (${nextParts.length})`,
          'success',
          secondHalfId
        );
        return;
      }

      setPlayStatus(`Play or scrub past ${last.endSec}s to add Part ${sorted.length + 1}`);
      triggerCutFlash(`Move past ${last.endSec}s`, 'warn');
      return;
    }

    // 3. Single Ayah Word-Level Splitter
    const words = ayahData?.words || [];
    if (words.length < 2) return;
    const activeW = activeSpokenWordIndex || resolveActiveWordAtTime(cutSec) || words[0].wordIndex;
    const arrIdx = words.findIndex((w) => w.wordIndex === activeW);
    let splitAfterIdx = Math.max(0, Math.min(words.length - 2, arrIdx >= 0 ? arrIdx : 0));

    // If that boundary is already split, advance to the next unsplit boundary so repeated cuts always add new parts
    if (splitPoints.includes(splitAfterIdx + 1)) {
      let foundAlt: number | null = null;
      for (let i = splitAfterIdx + 1; i <= words.length - 2; i++) {
        if (!splitPoints.includes(i + 1)) {
          foundAlt = i;
          break;
        }
      }
      if (foundAlt === null) {
        for (let i = splitAfterIdx - 1; i >= 0; i--) {
          if (!splitPoints.includes(i + 1)) {
            foundAlt = i;
            break;
          }
        }
      }
      if (foundAlt === null) {
        setPlayStatus('All word boundaries in this Ayah are already split');
        triggerCutFlash('All words already split', 'warn');
        return;
      }
      splitAfterIdx = foundAlt;
    }

    toggleSplitAfterWord(splitAfterIdx, cutSec);
    setPlayStatus(`Split after Word ${splitAfterIdx + 1} at ${cutSec}s`);
    triggerCutFlash(`✓ Cut after Word ${splitAfterIdx + 1} (${cutSec}s)`, 'success');
  };

  const handlePlaySinglePart = async (partIdx: number) => {
    void unlockAudioContext();
    const part = parts[partIdx];
    if (!part) return;
    stopPlayback();
    const runId = playRunIdRef.current;
    setFocusedPartIdx(partIdx);
    setActivePlaybackTarget('single');
    setActiveSinglePartIdx(partIdx);
    setIsPausedSeq(false);
    setIsPlayingSeq(true);

    const reps = part.repeatCount === 'inf' ? 999 : Math.max(1, Number(part.repeatCount) || 1);
    for (let r = 1; r <= reps; r++) {
      if (playRunIdRef.current !== runId) break;
      if (r > 1) {
        playerAudioRef.current?.pause();
        setPlayStatus(`${part.label} · Repeat ${r}/${part.repeatCount === 'inf' ? '∞' : reps}…`);
        await waitDividedGap(320, runId);
        if (playRunIdRef.current !== runId) break;
      }
      setPlayStatus(
        `${part.label} (${r}/${part.repeatCount === 'inf' ? '∞' : reps})`
      );
      await playTimeWindowOnce(part.startSec, part.endSec, runId, part.useVoiceMappingId);
    }

    if (playRunIdRef.current === runId) {
      playerAudioRef.current?.pause();
      setIsPlayingSeq(false);
      setIsPausedSeq(false);
      setActivePlaybackTarget(null);
      setActiveSinglePartIdx(null);
      setPlayStatus(null);
      setActiveSpokenWordIndex(null);
    }
  };

  const handlePlayAllParts = async () => {
    void unlockAudioContext();
    if (parts.length === 0) return;
    if (orderMode === 'single') {
      await handlePlaySinglePart(Math.min(focusedPartIdx, parts.length - 1));
      return;
    }

    const queue = [...parts];
    stopPlayback();
    const runId = playRunIdRef.current;
    setActivePlaybackTarget('queue');
    setActiveSinglePartIdx(null);
    setIsPausedSeq(false);
    setIsPlayingSeq(true);

    const outerLoops = loopCount === 'inf' ? 999 : Math.max(1, Number(loopCount) || 1);
    for (let loop = 1; loop <= outerLoops; loop++) {
      if (playRunIdRef.current !== runId) break;

      for (let pIdx = 0; pIdx < queue.length; pIdx++) {
        if (playRunIdRef.current !== runId) break;
        const part = queue[pIdx];
        if (pIdx > 0 || loop > 1) {
          playerAudioRef.current?.pause();
          setPlayStatus(`Next: ${part.label}…`);
          await waitDividedGap(380, runId);
          if (playRunIdRef.current !== runId) break;
        }
        setFocusedPartIdx(pIdx);
        const reps = part.repeatCount === 'inf' ? 999 : Math.max(1, Number(part.repeatCount) || 1);

        for (let r = 1; r <= reps; r++) {
          if (playRunIdRef.current !== runId) break;
          if (r > 1) {
            playerAudioRef.current?.pause();
            setPlayStatus(
              `${part.label} (${pIdx + 1}/${queue.length}) · Repeat ${r}/${
                part.repeatCount === 'inf' ? '∞' : reps
              }…`
            );
            await waitDividedGap(320, runId);
            if (playRunIdRef.current !== runId) break;
          }
          setPlayStatus(
            `${part.label} (${pIdx + 1}/${queue.length}) · ${r}/${
              part.repeatCount === 'inf' ? '∞' : reps
            }`
          );
          await playTimeWindowOnce(part.startSec, part.endSec, runId, part.useVoiceMappingId);
        }

        if (orderMode === 'cumulative' && pIdx >= 1 && playRunIdRef.current === runId) {
          playerAudioRef.current?.pause();
          setPlayStatus(`Connecting Parts 1–${pIdx + 1}…`);
          await waitDividedGap(360, runId);
          if (playRunIdRef.current !== runId) break;
          const cumSlice = queue.slice(0, pIdx + 1);
          const cumStart = Math.min(...cumSlice.map((p) => p.startSec));
          const cumEnd = Math.max(...cumSlice.map((p) => p.endSec));
          await playTimeWindowOnce(cumStart, cumEnd, runId);
        }
      }
    }

    if (playRunIdRef.current === runId) {
      playerAudioRef.current?.pause();
      setIsPlayingSeq(false);
      setIsPausedSeq(false);
      setActivePlaybackTarget(null);
      setActiveSinglePartIdx(null);
      setPlayStatus(null);
      setActiveSpokenWordIndex(null);
    }
  };

  const updatePart = (idx: number, patch: Partial<DividedAyahPart>) => {
    setParts((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const removePart = (idx: number) => {
    setParts((prev) => {
      const remaining = prev.filter((_, i) => i !== idx);
      return remaining.map((p, newIdx) => ({
        ...p,
        label: p.label.startsWith('Part ') ? `Part ${newIdx + 1}` : p.label,
      }));
    });
    setFocusedPartIdx((cur) => Math.max(0, Math.min(cur, partsRef.current.length - 2)));
  };

  const handleAddTailPart = () => {
    if (audioDuration <= 0 || parts.length === 0) return;
    const sorted = [...parts].sort((a, b) => a.startSec - b.startSec);
    const last = sorted[sorted.length - 1];
    const tailEnd = Number(audioDuration.toFixed(2));
    if (tailEnd <= last.endSec + 0.2) return;
    const newId = `part-${Date.now()}-${sorted.length + 1}`;
    const tailPart: DividedAyahPart = {
      id: newId,
      label: `Part ${sorted.length + 1}`,
      wordStart: 1,
      wordEnd: 1,
      arabicSnippet: `Segment (${last.endSec}s – ${tailEnd}s)`,
      startSec: last.endSec,
      endSec: tailEnd,
      repeatCount: 1,
    };
    const nextParts = [...sorted, tailPart].map((p, i) => ({
      ...p,
      label: p.label.startsWith('Part ') ? `Part ${i + 1}` : p.label,
    }));
    setParts(nextParts);
    setFocusedPartIdx(nextParts.length - 1);
    setPlayStatus(`Added Part ${nextParts.length} (${last.endSec}s → ${tailEnd}s)`);
    triggerCutFlash(`✓ Added Tail Part ${nextParts.length}`, 'success', newId);
  };

  const handleDownloadDividedWav = async () => {
    if (parts.length === 0 || !sourceAudioUrl || isExportingWav) return;
    setIsExportingWav(true);
    setExportStage('Preparing…');
    try {
      const sourceCacheKey = reciterId.startsWith('custom:') ? reciterId : sourceAudioUrl;
      const result = await renderDividedPartsToWavBlob({
        sourceUrl: sourceAudioUrl,
        sourceCacheKey,
        ayahStartOffset,
        parts,
        orderMode,
        focusedPartIdx,
        loopCount,
        titleHint: `${activeScopeLabel}-${selectedSourceLabel}`,
        resolveVoiceUrl: async (vmId) => {
          const vm = voiceMappings.find((v) => v.id === vmId);
          return vm ? getVoiceMappingAudioUrl(vm) : null;
        },
        onProgress: (_pct, stage) => setExportStage(stage),
      });

      const downloadUrl = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = downloadUrl;
      a.download = result.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000);

      setPlayStatus(
        `Downloaded ${result.fileName} (${formatSec(result.durationSec)})${
          result.cappedInf ? ' · ∞ capped' : ''
        }`
      );
    } catch (err: any) {
      setPlayStatus(err?.message || 'Could not export divided audio');
    } finally {
      setIsExportingWav(false);
      setExportStage(null);
    }
  };

  const handleSaveTrackOffline = async () => {
    if (!sourceAudioUrl || savingOffline) return;
    setSavingOffline(true);
    try {
      // Cache chapters & reciters catalog too so offline reload has full metadata
      if (chapters.length > 0) {
        await saveOfflineJson('chapters-v2', { chapters });
      }
      if (reciters.length > 0) {
        await saveOfflineJson('reciters-catalog', { reciters });
      }
      // Cache active Quran text
      if (scopeType === 'ayah' && surah && ayah && ayahData) {
        await saveOfflineJson(`linguistics-ayah:${surah}:${ayah}`, ayahData);
      } else if (scopeType !== 'ayah' && scopeVerses.length > 0 && surah) {
        await saveOfflineJson(`surah-verses:${surah}`, { surah, verses: scopeVerses });
      }

      if (
        !reciterId.startsWith('custom:') &&
        reciterId !== '__session_upload__' &&
        !sourceAudioUrl.startsWith('blob:')
      ) {
        const res = await fetchAndCacheAudioForOffline(sourceAudioUrl, reciterId || sourceAudioUrl);
        setOfflineSizeBytes(res.sizeBytes);
      }
      setIsTrackCachedOffline(true);
      setPlayStatus('Saved Offline — ready without internet ✓');
    } catch (err: any) {
      setPlayStatus(err?.message || 'Could not cache audio offline');
    } finally {
      setSavingOffline(false);
    }
  };

  // Triggered when user picks a local file via "Upload My Own Audio"
  // Always asks which Surah / Ayah Range / Page + How to Divide — NEVER guesses Al-Fatihah!
  const handleSelectUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const blobUrl = URL.createObjectURL(file);
    const draft: PendingUploadDraft = {
      file,
      blobUrl,
      durationSec: 0,
      scopeType: scopeType,
      surah: surah,
      ayah: ayah,
      rangeFromAyah,
      rangeToAyah,
      pageStart: pageStart || 1,
      pageEnd: pageEnd || pageStart || 1,
      divisionMethod: scopeType === 'ayah' ? 'word-split' : 'custom-parts',
      trackLabel: file.name.replace(/\.[^.]+$/, ''),
      saveToLibrary: true,
    };
    setPendingUpload(draft);

    const probe = new Audio(blobUrl);
    probe.onloadedmetadata = () => {
      if (Number.isFinite(probe.duration) && probe.duration > 0) {
        const dur = Number(probe.duration.toFixed(2));
        setPendingUpload((cur) => (cur && cur.blobUrl === blobUrl ? { ...cur, durationSec: dur } : cur));
      }
    };
  };

  const handleConfirmPendingUpload = async () => {
    if (!pendingUpload) return;

    // Validate required selections explicitly
    if (pendingUpload.scopeType !== 'page' && !pendingUpload.surah) return;
    if (pendingUpload.scopeType === 'ayah' && !pendingUpload.ayah) return;

    stopPlayback();

    const chosenScope = pendingUpload.scopeType;
    const chosenSurah = pendingUpload.surah;
    const chosenAyah = pendingUpload.ayah;
    const ch = chosenSurah ? chapters.find((c) => c.id === chosenSurah) : undefined;

    setScopeType(chosenScope);
    setSurah(chosenSurah);
    if (chosenScope === 'ayah') {
      setAyah(chosenAyah);
    } else if (chosenScope === 'ayah-range') {
      setRangeFromAyah(pendingUpload.rangeFromAyah);
      setRangeToAyah(pendingUpload.rangeToAyah);
    } else if (chosenScope === 'page') {
      setPageStart(pendingUpload.pageStart);
      setPageEnd(Math.max(pendingUpload.pageStart, pendingUpload.pageEnd));
    }

    setDivisionMethod(pendingUpload.divisionMethod);
    setParts([]);
    setSplitPoints([]);
    setManualBoundaryOverrides({});
    activeWorkPresetIdRef.current = null;
    lastAutoSyncedSigRef.current = '';
    setMarkingAyahIdx(0);
    setCurrentPlaySec(0);
    setAyahStartOffset(0);
    setAudioDuration(pendingUpload.durationSec);
    setUploadedAudioName(pendingUpload.trackLabel || pendingUpload.file.name);
    setSourceAudioUrl(pendingUpload.blobUrl);

    if (pendingUpload.saveToLibrary) {
      const id = `custom-${Date.now()}`;
      await saveAudioBlob(id, pendingUpload.file).catch(() => {});
      const matchedPageCh =
        chosenScope === 'page'
          ? chapters.find(
              (c) => pendingUpload.pageStart >= c.pages[0] && pendingUpload.pageStart <= c.pages[1]
            )
          : undefined;

      const meta: CustomAudioSource = {
        id,
        label: pendingUpload.trackLabel.trim() || pendingUpload.file.name,
        fileName: pendingUpload.file.name,
        isLocalUpload: true,
        scopeType: chosenScope === 'ayah' ? 'ayah-range' : chosenScope,
        surah: chosenSurah || matchedPageCh?.id,
        startAyah:
          chosenScope === 'ayah'
            ? chosenAyah || 1
            : chosenScope === 'ayah-range'
            ? pendingUpload.rangeFromAyah
            : 1,
        endAyah:
          chosenScope === 'ayah'
            ? chosenAyah || 1
            : chosenScope === 'ayah-range'
            ? pendingUpload.rangeToAyah
            : ch?.verses_count || 1,
        pageStart:
          chosenScope === 'page' ? pendingUpload.pageStart : ch?.pages[0],
        pageEnd:
          chosenScope === 'page'
            ? Math.max(pendingUpload.pageStart, pendingUpload.pageEnd)
            : ch?.pages[1] || ch?.pages[0],
      };
      const baseList = customAudioSources.length > 0 ? customAudioSources : loadCustomAudioMeta();
      const updated = [meta, ...baseList.filter((c) => c.id !== id)];
      saveCustomAudioMeta(updated);
      onUpdateCustomAudioSources?.(updated);
      sessionUploadFileRef.current = null;
      justUploadedUrlRef.current = { reciterId: `custom:${id}`, url: pendingUpload.blobUrl };
      setReciterId(`custom:${id}`);
    } else {
      sessionUploadFileRef.current = pendingUpload.file;
      justUploadedUrlRef.current = null;
      setReciterId('__session_upload__');
    }

    setPendingUpload(null);
    setIsSetupOpen(false);
    setStudioTab('divide');
  };

  const promoteSessionUploadToLibrary = useCallback(async (): Promise<string | null> => {
    if (promotingPromiseRef.current) {
      return promotingPromiseRef.current;
    }
    const file = sessionUploadFileRef.current;
    if (!file) {
      return reciterId.startsWith('custom:') ? reciterId.slice('custom:'.length) : null;
    }
    const runPromotion = (async (): Promise<string | null> => {
      try {
        const id = `custom-${Date.now()}`;
        await saveAudioBlob(id, file);
        const ch = surah ? chapters.find((c) => c.id === surah) : undefined;
        const matchedPageCh =
          scopeType === 'page' && pageStart
            ? chapters.find((c) => pageStart >= c.pages[0] && pageStart <= c.pages[1])
            : undefined;

        const meta: CustomAudioSource = {
          id,
          label: uploadedAudioName || file.name.replace(/\.[^.]+$/, ''),
          fileName: file.name,
          isLocalUpload: true,
          scopeType: scopeType === 'ayah' ? 'ayah-range' : scopeType,
          surah: surah || matchedPageCh?.id,
          startAyah:
            scopeType === 'ayah'
              ? ayah || 1
              : scopeType === 'ayah-range'
              ? rangeFromAyah
              : 1,
          endAyah:
            scopeType === 'ayah'
              ? ayah || 1
              : scopeType === 'ayah-range'
              ? rangeToAyah
              : ch?.verses_count || 1,
          pageStart: scopeType === 'page' ? pageStart || 1 : ch?.pages[0],
          pageEnd:
            scopeType === 'page'
              ? Math.max(pageStart || 1, pageEnd || pageStart || 1)
              : ch?.pages[1] || ch?.pages[0],
        };
        const baseList = customAudioSources.length > 0 ? customAudioSources : loadCustomAudioMeta();
        const updated = [meta, ...baseList.filter((c) => c.id !== id)];
        saveCustomAudioMeta(updated);
        onUpdateCustomAudioSources?.(updated);
        sessionUploadFileRef.current = null;
        setReciterId(`custom:${id}`);
        return id;
      } catch {
        return null;
      } finally {
        promotingPromiseRef.current = null;
      }
    })();
    promotingPromiseRef.current = runPromotion;
    return runPromotion;
  }, [
    reciterId,
    surah,
    ayah,
    scopeType,
    pageStart,
    pageEnd,
    rangeFromAyah,
    rangeToAyah,
    uploadedAudioName,
    chapters,
    customAudioSources,
    onUpdateCustomAudioSources,
  ]);

  const buildCurrentPresetPayload = useCallback(
    (presetId: string, customIdOverride?: string): DividedAyahPreset => {
      const effectiveReciterId = customIdOverride
        ? `custom:${customIdOverride}`
        : reciterId || '__custom__';
      const customAudioId =
        customIdOverride ||
        (effectiveReciterId.startsWith('custom:')
          ? effectiveReciterId.slice('custom:'.length)
          : undefined);
      const customMeta = customAudioId
        ? customAudioSources.find((c) => c.id === customAudioId) ||
          loadCustomAudioMeta().find((c) => c.id === customAudioId)
        : undefined;
      const reciterMeta = reciters.find((r) => r.id === effectiveReciterId);
      const sourceLabel =
        customMeta?.label ||
        uploadedAudioName ||
        reciterMeta?.arabicName ||
        reciterMeta?.name ||
        'Divided Recitation';

      const scopeBadge =
        scopeType === 'page' && pageStart
          ? `p.${pageStart}${pageEnd && pageEnd > pageStart ? `–${pageEnd}` : ''}`
          : scopeType === 'ayah-range' && surah
          ? `${surah}:${rangeFromAyah}–${rangeToAyah}`
          : scopeType === 'ayah' && surah && ayah
          ? `${surah}:${ayah}`
          : currentChapter
          ? currentChapter.name_arabic
          : '';

      const firstSurah =
        surah ||
        customMeta?.surah ||
        parts.find((p) => p.surahNumber)?.surahNumber ||
        Number(scopeVerses[0]?.verse_key?.split(':')[0]) ||
        1;
      const firstAyah =
        ayah ||
        parts.find((p) => p.ayahNumber)?.ayahNumber ||
        scopeVerses[0]?.verse_number ||
        1;

      const defaultName = `${[sourceLabel, scopeBadge].filter(Boolean).join(' · ')} (${parts.length} ${
        divisionMethod === 'ayah-by-ayah' ? 'Ayahs' : 'Parts'
      })`;

      return {
        id: presetId,
        name: presetName.trim() || defaultName,
        scope: scopeType === 'ayah' ? 'ayah' : 'surah',
        scopeType,
        surah: firstSurah,
        ayah: firstAyah,
        startAyah:
          scopeType === 'ayah-range'
            ? rangeFromAyah
            : scopeVerses[0]?.verse_number || ayah || 1,
        endAyah:
          scopeType === 'ayah-range'
            ? rangeToAyah
            : scopeVerses[scopeVerses.length - 1]?.verse_number || ayah || 1,
        pageStart:
          scopeType === 'page' && pageStart
            ? pageStart
            : customMeta?.pageStart || currentChapter?.pages[0],
        pageEnd:
          scopeType === 'page' && (pageEnd || pageStart)
            ? Math.max(pageStart || 1, pageEnd || pageStart || 1)
            : customMeta?.pageEnd || currentChapter?.pages[1] || currentChapter?.pages[0],
        reciterId: effectiveReciterId,
        customAudioId,
        audioUrl:
          sourceAudioUrl && !sourceAudioUrl.startsWith('blob:') ? sourceAudioUrl : undefined,
        startOffsetSec: ayahStartOffset || 0,
        orderMode,
        loopCount,
        parts,
        updatedAt: new Date().toISOString(),
      };
    },
    [
      reciterId,
      customAudioSources,
      uploadedAudioName,
      reciters,
      scopeType,
      pageStart,
      pageEnd,
      surah,
      ayah,
      rangeFromAyah,
      rangeToAyah,
      currentChapter,
      parts,
      divisionMethod,
      presetName,
      scopeVerses,
      sourceAudioUrl,
      ayahStartOffset,
      orderMode,
      loopCount,
    ]
  );

  // Auto-save working divisions immediately so switching back to Mushaf NEVER loses them!
  useEffect(() => {
    const hasMeaningfulSplit =
      (scopeType !== 'ayah' && parts.length >= 1) ||
      (scopeType === 'ayah' &&
        (parts.length > 1 ||
          splitPoints.length > 0 ||
          Object.keys(manualBoundaryOverrides).length > 0 ||
          parts.some((p) => p.repeatCount !== 1 || Boolean(p.useVoiceMappingId))));

    if (!hasMeaningfulSplit || !sourceAudioUrl) return;

    if (reciterId === '__session_upload__' && sessionUploadFileRef.current) {
      promoteSessionUploadToLibrary().catch(() => {});
      return;
    }

    const sig = JSON.stringify({
      reciterId,
      scopeType,
      surah,
      ayah,
      rangeFromAyah,
      rangeToAyah,
      pageStart,
      pageEnd,
      orderMode,
      loopCount,
      parts,
    });
    if (sig === lastAutoSyncedSigRef.current) return;
    lastAutoSyncedSigRef.current = sig;

    const cleanSourceKey = (reciterId || 'audio').replace(/[^a-zA-Z0-9_-]/g, '_');
    const autoId =
      activeWorkPresetIdRef.current ||
      `work-${cleanSourceKey}-${scopeType}-${surah || pageStart || 0}-${ayah || 0}`;
    activeWorkPresetIdRef.current = autoId;
    const preset = buildCurrentPresetPayload(autoId);
    const next = saveDividedAyahPreset(preset);
    setSavedPresets(next);
    onDividedPresetsChange?.(next, preset.id);
  }, [
    parts,
    splitPoints.length,
    manualBoundaryOverrides,
    scopeType,
    sourceAudioUrl,
    reciterId,
    surah,
    ayah,
    rangeFromAyah,
    rangeToAyah,
    pageStart,
    pageEnd,
    orderMode,
    loopCount,
    buildCurrentPresetPayload,
    promoteSessionUploadToLibrary,
    onDividedPresetsChange,
  ]);

  const handleSavePreset = async () => {
    if (parts.length === 0) return;
    let promotedId: string | undefined;
    if (reciterId === '__session_upload__' || sessionUploadFileRef.current || promotingPromiseRef.current) {
      promotedId = (await promoteSessionUploadToLibrary()) || undefined;
    }
    const prevWorkId = activeWorkPresetIdRef.current;
    if (prevWorkId && prevWorkId.startsWith('work-')) {
      deleteDividedAyahPreset(prevWorkId);
    }
    const newId = `div-${surah || pageStart || 'custom'}-${Date.now()}`;
    const preset = buildCurrentPresetPayload(newId, promotedId);
    activeWorkPresetIdRef.current = preset.id;
    const next = saveDividedAyahPreset(preset);
    setSavedPresets(next);
    onDividedPresetsChange?.(next, preset.id);
    setPresetName('');
    setPlayStatus('Saved & synced to Mushaf Reciter bar ✓');
    setPresetSavedFlash(true);
    scheduleTimer(() => setPresetSavedFlash(false), 1600);
    if (firebaseUser) {
      syncDivisionPresetToCloud(firebaseUser, preset).catch(() => {});
    }
  };

  const handleUseInMushafNow = async () => {
    void unlockAudioContext();
    if (parts.length === 0) return;
    stopPlayback();
    let promotedId: string | undefined;
    if (reciterId === '__session_upload__' || sessionUploadFileRef.current || promotingPromiseRef.current) {
      promotedId = (await promoteSessionUploadToLibrary()) || undefined;
    }
    const cleanSourceKey = (
      (promotedId ? `custom:${promotedId}` : reciterId) || 'audio'
    ).replace(/[^a-zA-Z0-9_-]/g, '_');
    const targetId =
      activeWorkPresetIdRef.current ||
      `work-${cleanSourceKey}-${scopeType}-${surah || pageStart || 0}-${ayah || 0}`;
    activeWorkPresetIdRef.current = targetId;
    const preset = buildCurrentPresetPayload(targetId, promotedId);
    const next = saveDividedAyahPreset(preset);
    setSavedPresets(next);
    onDividedPresetsChange?.(next, preset.id);
    onUsePresetInMushaf?.(preset, true);
  };

  const handleSelectCustomAudioInDivide = useCallback(
    (srcId: string) => {
      const found =
        customAudioSources.find((s) => s.id === srcId) ||
        loadCustomAudioMeta().find((s) => s.id === srcId);
      stopPlayback(true);
      preservingLoadedPartsRef.current = null;
      setParts([]);
      setSplitPoints([]);
      setManualBoundaryOverrides({});
      activeWorkPresetIdRef.current = null;
      lastAutoSyncedSigRef.current = '';
      setReciterId(`custom:${srcId}`);
      if (found) {
        setUploadedAudioName(found.label);
        if (found.scopeType === 'page') {
          setScopeType('page');
          setPageStart(found.pageStart || 1);
          setPageEnd(found.pageEnd || found.pageStart || 1);
          setSurah(found.surah || null);
        } else if (found.scopeType === 'ayah-range') {
          setScopeType('ayah-range');
          setSurah(found.surah || null);
          setRangeFromAyah(found.startAyah || 1);
          setRangeToAyah(found.endAyah || 7);
        } else {
          setScopeType('surah');
          setSurah(found.surah || null);
        }
      }
      setDivisionMethod('custom-parts');
      setIsSetupOpen(false);
      setStudioTab('divide');
    },
    [customAudioSources, stopPlayback]
  );

  const handleLoadPreset = (preset: DividedAyahPreset) => {
    stopPlayback();
    activeWorkPresetIdRef.current = preset.id;
    const nextScope = preset.scopeType || (preset.scope === 'surah' ? 'surah' : 'ayah');
    preservingLoadedPartsRef.current = nextScope === 'ayah' ? preset.parts : null;
    setSplitPoints([]);
    setManualBoundaryOverrides({});
    setScopeType(nextScope);
    setDivisionMethod(
      nextScope === 'ayah'
        ? 'word-split'
        : preset.parts.some((p) => typeof p.ayahNumber === 'number')
        ? 'ayah-by-ayah'
        : 'custom-parts'
    );
    setSurah(preset.surah);
    setAyah(preset.ayah);
    if (preset.startAyah) setRangeFromAyah(preset.startAyah);
    if (preset.endAyah) setRangeToAyah(preset.endAyah);
    if (preset.pageStart) setPageStart(preset.pageStart);
    if (preset.pageEnd) setPageEnd(preset.pageEnd);
    setReciterId(preset.customAudioId ? `custom:${preset.customAudioId}` : preset.reciterId);
    setOrderMode(preset.orderMode);
    setLoopCount(preset.loopCount);
    setParts(preset.parts);
    setIsSetupOpen(false);
    setStudioTab('divide');
  };

  // Previous / Next Ayah Quick Stepper (for both Ayah mode and Voice Recording without scrolling!)
  const handleStepAyah = (delta: number) => {
    if (scopeType === 'ayah') {
      const targetS = surah || 1;
      const maxA = chapters.find((c) => c.id === targetS)?.verses_count || 7;
      const curA = ayah || 1;
      const nextA = Math.max(1, Math.min(maxA, curA + delta));
      if (!surah) setSurah(targetS);
      setAyah(nextA);
      setVoiceTargetAyahNum(nextA);
      setRecordedBlob(null);
      if (recordedPreviewUrl) {
        URL.revokeObjectURL(recordedPreviewUrl);
        setRecordedPreviewUrl(null);
      }
      setVoiceStatusMsg(null);
    } else if (scopeVerses.length > 0) {
      const nextIdx = Math.max(0, Math.min(scopeVerses.length - 1, markingAyahIdx + delta));
      setMarkingAyahIdx(nextIdx);
      setVoiceTargetAyahNum(scopeVerses[nextIdx].verse_number);
      setRecordedBlob(null);
      if (recordedPreviewUrl) {
        URL.revokeObjectURL(recordedPreviewUrl);
        setRecordedPreviewUrl(null);
      }
      setVoiceStatusMsg(null);
    }
  };

  // Studio Voice Recording (Madd/Ghunnah preserved raw mic constraints)
  const startOrStopRecordingVoice = async () => {
    if (isRecordingVoice && mediaRecorderRef.current) {
      try {
        mediaRecorderRef.current.requestData();
      } catch {
        // ignore
      }
      mediaRecorderRef.current.stop();
      setIsRecordingVoice(false);
      if (recordTimerRef.current) {
        window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
      }
      return;
    }

    setVoiceStatusMsg(null);
    try {
      const audioConstraints: MediaTrackConstraints | boolean = preserveMaddRawMic
        ? {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 1,
            sampleRate: 48000,
          }
        : true;

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenMime = preferredTypes.find(
        (t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(t)
      );

      const rec = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime, audioBitsPerSecond: 128000 })
        : new MediaRecorder(stream);

      recordChunksRef.current = [];
      setRecordSeconds(0);

      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordChunksRef.current, {
          type: rec.mimeType || chosenMime || 'audio/webm',
        });
        setRecordedBlob(blob);
        if (recordedPreviewUrl) URL.revokeObjectURL(recordedPreviewUrl);
        setRecordedPreviewUrl(URL.createObjectURL(blob));
      };

      mediaRecorderRef.current = rec;
      rec.start(200);
      setIsRecordingVoice(true);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setVoiceStatusMsg('Microphone permission denied or unavailable.');
    }
  };

  const handleUploadVoiceFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRecordedBlob(file);
    if (recordedPreviewUrl) URL.revokeObjectURL(recordedPreviewUrl);
    setRecordedPreviewUrl(URL.createObjectURL(file));
    setVoiceStatusMsg(`Loaded "${file.name}". Click Save Recording to store.`);
  };

  const handleSaveVoiceMapping = async () => {
    if (!recordedBlob) return;
    const effectiveSurah = surah || (scopeVerses[markingAyahIdx] ? Number(scopeVerses[markingAyahIdx].verse_key.split(':')[0]) : 1);
    const effectiveAyah =
      scopeType === 'ayah'
        ? ayah || voiceTargetAyahNum
        : scopeVerses[markingAyahIdx]?.verse_number || voiceTargetAyahNum;

    const words = ayahData?.words || [];
    const scopeVerseMatch = scopeVerses.find((v) => v.verse_number === effectiveAyah);

    const wStart =
      scopeType === 'ayah' && voiceScope === 'words'
        ? Math.min(voiceWordStart, voiceWordEnd)
        : null;
    const wEnd =
      scopeType === 'ayah' && voiceScope === 'words'
        ? Math.max(voiceWordStart, voiceWordEnd)
        : null;

    const snippet =
      scopeType === 'ayah'
        ? wStart !== null && wEnd !== null
          ? words
              .filter((w) => w.wordIndex >= wStart && w.wordIndex <= wEnd)
              .map((w) => w.arabicFull)
              .join(' ')
          : words.map((w) => w.arabicFull).join(' ')
        : scopeVerseMatch?.words
            .filter((w) => w.char_type_name !== 'end')
            .map((w) => w.text_uthmani)
            .join(' ') || `Surah ${effectiveSurah}:${effectiveAyah}`;

    const { mapping: created, all } = await saveVoiceMappingWithBlob(
      {
        label:
          voiceLabel.trim() ||
          (wStart !== null
            ? `${effectiveSurah}:${effectiveAyah} (Words ${wStart}–${wEnd})`
            : `${effectiveSurah}:${effectiveAyah}`),
        surah: effectiveSurah,
        ayah: effectiveAyah,
        wordStart: wStart,
        wordEnd: wEnd,
        arabicSnippet: snippet,
        durationSec: recordSeconds,
      },
      recordedBlob
    );

    let extraCloudNote = '';
    if (firebaseUser) {
      try {
        const res = await syncVoiceRecordingToCloud(firebaseUser, created, recordedBlob);
        extraCloudNote = res.synced ? ' + Synced' : '';
      } catch {
        extraCloudNote = '';
      }
    }

    onVoiceMappingsChange(all);
    setRecordedBlob(null);
    if (recordedPreviewUrl) {
      URL.revokeObjectURL(recordedPreviewUrl);
      setRecordedPreviewUrl(null);
    }
    setVoiceLabel('');
    setVoiceStatusMsg(`Saved for ${effectiveSurah}:${effectiveAyah}${extraCloudNote}!`);
    setVoiceSavedId(created.id);
    scheduleTimer(() => {
      setVoiceSavedId((cur) => (cur === created.id ? null : cur));
    }, 1800);
  };

  const handlePlayVoiceMapping = async (m: CustomVoiceMapping) => {
    const url = await getVoiceMappingAudioUrl(m);
    if (!url) return;
    if (voiceAudioRef.current) voiceAudioRef.current.pause();
    const audio = new Audio(url);
    voiceAudioRef.current = audio;
    audio.onended = () => URL.revokeObjectURL(url);
    audio.play().catch(() => {});
  };

  const words = ayahData?.words || [];
  const activeScopeLabel =
    scopeType === 'page' && pageStart
      ? `Page ${pageStart}${pageEnd && pageEnd > pageStart ? `–${pageEnd}` : ''}`
      : scopeType === 'ayah-range' && surah
      ? `${currentChapter?.name_arabic || surah} (${rangeFromAyah}–${rangeToAyah})`
      : scopeType === 'surah' && surah
      ? `سورة ${currentChapter?.name_arabic || surah}`
      : scopeType === 'ayah' && surah && ayah
      ? `${surah}:${ayah}`
      : 'Not selected yet';

  const activeAyahLabel =
    scopeType === 'ayah' && surah && ayah
      ? `${surah}:${ayah}`
      : scopeVerses[markingAyahIdx]?.verse_key || (surah ? `${surah}:1` : '—');

  const readyToWork =
    (scopeType === 'page' && pageStart !== null) ||
    (scopeType === 'surah' && surah !== null) ||
    (scopeType === 'ayah-range' && surah !== null) ||
    (scopeType === 'ayah' && surah !== null && ayah !== null);

  const selectedSourceLabel = useMemo(() => {
    if (uploadedAudioName) return uploadedAudioName;
    if (!reciterId) return 'No audio selected';
    if (reciterId.startsWith('custom:')) {
      const cid = reciterId.slice('custom:'.length);
      return customAudioSources.find((s) => s.id === cid)?.label || 'Uploaded Audio';
    }
    const r = reciters.find((item) => item.id === reciterId);
    return r ? r.arabicName || r.name : 'Reciter';
  }, [uploadedAudioName, reciterId, customAudioSources, reciters]);

  const showCollapsedSetupBar = !isSetupOpen && readyToWork && Boolean(sourceAudioUrl || reciterId);

  return (
    <div
      className={`${
        isMaximized
          ? 'fixed inset-1.5 sm:inset-3 z-[80]'
          : 'w-full flex-1 min-h-0 h-full relative z-10'
      } rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 shadow-2xl p-2 sm:p-3 flex flex-col gap-2 overflow-hidden`}
    >
      {/* Hidden upload input */}
      <input
        ref={uploadAudioInputRef}
        type="file"
        accept="audio/*"
        onChange={handleSelectUploadFile}
        className="hidden"
      />

      {/* Upload Scope & Division Prompt Modal (Appears whenever user uploads an audio!) */}
      {pendingUpload && (
        <div className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="w-full max-w-lg rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 shadow-2xl p-4 sm:p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 pb-2 border-b border-[#B6CDA2]/60">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-stone-900">
                  Configure Uploaded Audio · إعداد الملف الصوتي
                </h3>
                <p className="text-[11px] text-emerald-900 font-medium truncate max-w-[320px]">
                  {pendingUpload.file.name}
                  {pendingUpload.durationSec > 0 ? ` · ${formatSec(pendingUpload.durationSec)}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingUpload(null)}
                className="p-1.5 rounded-lg hover:bg-[#B6CDA2]/30 text-stone-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Question 1: Which Surah, Ayah Range, Page, or Ayah is this? */}
            <div className="space-y-2 bg-white p-3 rounded-xl border border-[#B6CDA2]/70 text-xs">
              <div className="font-bold text-stone-900">
                1. Which Quran portion is this audio?
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'surah', label: 'Entire Surah' },
                    { id: 'ayah-range', label: 'Ayah Range' },
                    { id: 'page', label: 'Page / Pages' },
                    { id: 'ayah', label: 'Single Ayah' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setPendingUpload((p) =>
                        p
                          ? {
                              ...p,
                              scopeType: opt.id,
                              divisionMethod:
                                opt.id === 'ayah'
                                  ? 'word-split'
                                  : p.divisionMethod === 'word-split'
                                  ? 'custom-parts'
                                  : p.divisionMethod,
                            }
                          : p
                      )
                    }
                    className={`min-h-[38px] px-2 py-1.5 rounded-lg border text-[11px] font-bold transition-colors ${
                      pendingUpload.scopeType === opt.id
                        ? 'bg-emerald-800 border-emerald-900 text-white'
                        : 'bg-[#FCF9F0] border-[#B6CDA2] text-stone-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {pendingUpload.scopeType !== 'page' ? (
                <div className="space-y-2 pt-1">
                  <select
                    value={pendingUpload.surah ?? ''}
                    onChange={(e) => {
                      const val = e.target.value ? Number(e.target.value) : null;
                      const ch = val ? chapters.find((c) => c.id === val) : undefined;
                      setPendingUpload((p) =>
                        p
                          ? {
                              ...p,
                              surah: val,
                              ayah: val && p.scopeType === 'ayah' ? null : p.ayah,
                              rangeFromAyah: 1,
                              rangeToAyah: ch?.verses_count || 7,
                            }
                          : p
                      );
                    }}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-bold text-xs"
                  >
                    <option value="">— Select Surah · اختر السورة —</option>
                    {chapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.id}. {c.name_simple} ({c.name_arabic})
                      </option>
                    ))}
                  </select>

                  {pendingUpload.scopeType === 'ayah' && pendingUpload.surah && (
                    <select
                      value={pendingUpload.ayah ?? ''}
                      onChange={(e) =>
                        setPendingUpload((p) =>
                          p ? { ...p, ayah: e.target.value ? Number(e.target.value) : null } : p
                        )
                      }
                      className="w-full px-2.5 py-2 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-bold text-xs"
                    >
                      <option value="">— Select Ayah · اختر الآية —</option>
                      {Array.from(
                        {
                          length:
                            chapters.find((c) => c.id === pendingUpload.surah)?.verses_count || 286,
                        },
                        (_, i) => i + 1
                      ).map((aNum) => (
                        <option key={aNum} value={aNum}>
                          Ayah {pendingUpload.surah}:{aNum}
                        </option>
                      ))}
                    </select>
                  )}

                  {pendingUpload.scopeType === 'ayah-range' && pendingUpload.surah && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-stone-600 mb-0.5">
                          From Ayah
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={chapters.find((c) => c.id === pendingUpload.surah)?.verses_count || 286}
                          value={pendingUpload.rangeFromAyah}
                          onChange={(e) =>
                            setPendingUpload((p) =>
                              p ? { ...p, rangeFromAyah: Math.max(1, Number(e.target.value) || 1) } : p
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-stone-600 mb-0.5">
                          To Ayah
                        </label>
                        <input
                          type="number"
                          min={pendingUpload.rangeFromAyah}
                          max={chapters.find((c) => c.id === pendingUpload.surah)?.verses_count || 286}
                          value={pendingUpload.rangeToAyah}
                          onChange={(e) =>
                            setPendingUpload((p) =>
                              p
                                ? {
                                    ...p,
                                    rangeToAyah: Math.max(
                                      p.rangeFromAyah,
                                      Number(e.target.value) || p.rangeFromAyah
                                    ),
                                  }
                                : p
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular"
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="block text-[10px] font-bold text-stone-600 mb-0.5">
                      From Page (1–604)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={604}
                      value={pendingUpload.pageStart}
                      onChange={(e) => {
                        const v = Math.max(1, Math.min(604, Number(e.target.value) || 1));
                        setPendingUpload((p) =>
                          p ? { ...p, pageStart: v, pageEnd: Math.max(v, p.pageEnd) } : p
                        );
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-stone-600 mb-0.5">
                      To Page (1–604)
                    </label>
                    <input
                      type="number"
                      min={pendingUpload.pageStart}
                      max={604}
                      value={pendingUpload.pageEnd}
                      onChange={(e) => {
                        const v = Math.max(
                          pendingUpload.pageStart,
                          Math.min(604, Number(e.target.value) || pendingUpload.pageStart)
                        );
                        setPendingUpload((p) => (p ? { ...p, pageEnd: v } : p));
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Question 2: Do you want to split Ayah by Ayah or Divide by Custom Memorization Parts? */}
            <div className="space-y-2 bg-white p-3 rounded-xl border border-[#B6CDA2]/70 text-xs">
              <div className="font-bold text-stone-900">
                2. How do you want to divide this recording?
              </div>

              {pendingUpload.scopeType === 'ayah' ? (
                <button
                  type="button"
                  onClick={() =>
                    setPendingUpload((p) => (p ? { ...p, divisionMethod: 'word-split' } : p))
                  }
                  className="w-full text-left p-2.5 rounded-xl border border-emerald-800 bg-[#EEF4DF]"
                >
                  <div className="font-bold text-emerald-950">
                    Divide Single Ayah Myself (Whole track until I click Split / Cut)
                  </div>
                  <div className="text-[11px] text-stone-600 mt-0.5">
                    Shows all words without forced cuts so you can mark exact splits yourself.
                  </div>
                </button>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() =>
                      setPendingUpload((p) => (p ? { ...p, divisionMethod: 'custom-parts' } : p))
                    }
                    className={`w-full text-left p-2.5 rounded-xl border transition-colors ${
                      pendingUpload.divisionMethod === 'custom-parts'
                        ? 'border-emerald-800 bg-[#EEF4DF]'
                        : 'border-[#B6CDA2] bg-[#FCF9F0]'
                    }`}
                  >
                    <div className="font-bold text-stone-900">
                      Divide Myself into Custom Memorization Parts (e.g. 3 Parts)
                    </div>
                    <div className="text-[11px] text-stone-600 mt-0.5">
                      Shows the full text without auto-guessing. Play and tap “Cut Here” wherever you want for Hifz.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setPendingUpload((p) => (p ? { ...p, divisionMethod: 'ayah-by-ayah' } : p))
                    }
                    className={`w-full text-left p-2.5 rounded-xl border transition-colors ${
                      pendingUpload.divisionMethod === 'ayah-by-ayah'
                        ? 'border-emerald-800 bg-[#EEF4DF]'
                        : 'border-[#B6CDA2] bg-[#FCF9F0]'
                    }`}
                  >
                    <div className="font-bold text-stone-900">
                      Divide Ayah by Ayah (Chop Recording Into Each Ayah)
                    </div>
                    <div className="text-[11px] text-stone-600 mt-0.5">
                      Listen and tap “Mark End of Ayah &amp; Next” to stamp where each Ayah starts and ends in your audio.
                    </div>
                  </button>
                </div>
              )}
            </div>

            <div className="space-y-2 text-xs">
              <input
                type="text"
                value={pendingUpload.trackLabel}
                onChange={(e) =>
                  setPendingUpload((p) => (p ? { ...p, trackLabel: e.target.value } : p))
                }
                placeholder="Track name (optional)"
                className="w-full px-2.5 py-2 rounded-lg border border-[#B6CDA2] bg-white"
              />
              <label className="flex items-center gap-2 cursor-pointer text-[11px] font-semibold text-stone-800">
                <input
                  type="checkbox"
                  checked={pendingUpload.saveToLibrary}
                  onChange={(e) =>
                    setPendingUpload((p) => (p ? { ...p, saveToLibrary: e.target.checked } : p))
                  }
                  className="rounded border-[#B6CDA2] text-emerald-800"
                />
                <span>Also save to My Uploaded Recitations library</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#B6CDA2]/50">
              <button
                type="button"
                onClick={() => setPendingUpload(null)}
                className="px-3.5 py-2 rounded-xl border border-[#B6CDA2] bg-white text-xs font-bold text-stone-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmPendingUpload}
                disabled={
                  (pendingUpload.scopeType !== 'page' && !pendingUpload.surah) ||
                  (pendingUpload.scopeType === 'ayah' && !pendingUpload.ayah)
                }
                className="px-4 py-2 rounded-xl bg-emerald-800 text-white text-xs font-bold hover:bg-emerald-900 disabled:opacity-40"
              >
                Open in Studio
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Studio Header */}
      <div className="shrink-0 flex items-center justify-between gap-2 pb-1.5 border-b border-[#B6CDA2]/60">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          {onBackToMushaf && !isMaximized && (
            <button
              type="button"
              onClick={onBackToMushaf}
              className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[#B6CDA2] bg-white text-xs font-bold text-stone-900 hover:bg-[#B6CDA2]/25 active:scale-95 transition-all shrink-0 whitespace-nowrap"
              title="العودة للمصحف"
            >
              <ArrowLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">المصحف</span>
            </button>
          )}
          <Scissors className="w-4 h-4 text-emerald-800 shrink-0 hidden sm:block" />
          <h2 className="text-sm sm:text-base font-bold text-stone-900 truncate">
            تقسيم الصوت
          </h2>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {studioTab === 'divide' && (
            <>
              <button
                type="button"
                onClick={() => uploadAudioInputRef.current?.click()}
                className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[#B6CDA2] bg-white text-[11px] font-bold text-stone-900 hover:bg-[#EEF4DF] active:scale-95 transition-all whitespace-nowrap shrink-0"
                title="Upload your own audio recording"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-800" />
                <span>Upload</span>
              </button>
              {sourceAudioUrl && (
                <button
                  type="button"
                  onClick={handleSaveTrackOffline}
                  disabled={savingOffline}
                  title={
                    isTrackCachedOffline
                      ? 'Audio & Quran text stored locally for offline use'
                      : 'Download & save this track + verses for offline use'
                  }
                  className={`min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-[11px] font-bold active:scale-95 transition-all whitespace-nowrap shrink-0 ${
                    isTrackCachedOffline
                      ? 'border-emerald-700 bg-emerald-800 text-white'
                      : 'border-[#B6CDA2] bg-[#FCF9F0] text-emerald-950 hover:bg-[#EEF4DF]'
                  }`}
                >
                  {savingOffline ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : isTrackCachedOffline ? (
                    <Check className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <HardDrive className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="hidden xs:inline sm:inline">
                    {savingOffline
                      ? 'Saving…'
                      : isTrackCachedOffline
                      ? 'Offline ✓'
                      : 'Save Offline'}
                  </span>
                </button>
              )}
              {readyToWork && Boolean(sourceAudioUrl || reciterId) && (
                <button
                  type="button"
                  onClick={() => setIsSetupOpen((v) => !v)}
                  className="min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-[#B6CDA2] bg-[#EEF4DF] text-[11px] font-bold text-emerald-950 hover:bg-[#B6CDA2]/60 active:scale-95 transition-all whitespace-nowrap shrink-0"
                >
                  {isSetupOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>{isSetupOpen ? 'Done' : 'Setup'}</span>
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => setIsMaximized((m) => !m)}
            className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 min-h-[34px] rounded-xl border border-[#B6CDA2] bg-white text-[11px] font-bold text-stone-800 hover:bg-[#B6CDA2]/25 active:scale-95 transition-all whitespace-nowrap shrink-0"
          >
            {isMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{isMaximized ? 'Restore' : 'Maximize'}</span>
          </button>
        </div>
      </div>

      {/* Unified 3-Tab Switcher (All Screens: Divide & Cut | My Voice | Build Recitation) */}
      <div className="shrink-0 grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#EEF4DF] border border-[#B6CDA2]">
        <button
          type="button"
          onClick={() => setStudioTab('divide')}
          className={`min-h-[42px] sm:min-h-[36px] px-2 py-1 rounded-lg text-xs font-bold whitespace-nowrap active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 ${
            studioTab === 'divide'
              ? 'bg-emerald-800 text-white shadow-xs'
              : 'text-stone-800 hover:bg-white/70'
          }`}
        >
          <Scissors className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            تقسيم الصوت{parts.length > 0 ? ` (${parts.length})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStudioTab('voice')}
          className={`min-h-[42px] sm:min-h-[36px] px-2 py-1 rounded-lg text-xs font-bold whitespace-nowrap active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 ${
            studioTab === 'voice'
              ? 'bg-emerald-800 text-white shadow-xs'
              : 'text-stone-800 hover:bg-white/70'
          }`}
        >
          <Mic className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            صوتي{voiceMappings.length > 0 ? ` (${voiceMappings.length})` : ''}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStudioTab('builder')}
          className={`min-h-[42px] sm:min-h-[36px] px-2 py-1 rounded-lg text-xs font-bold whitespace-nowrap active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 ${
            studioTab === 'builder'
              ? 'bg-emerald-800 text-white shadow-xs'
              : 'text-stone-800 hover:bg-white/70'
          }`}
        >
          <Music2 className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            إنشاء تلاوة{savedPlaylists.length > 0 ? ` (${savedPlaylists.length})` : ''}
          </span>
        </button>
      </div>

      {/* Setup Panel (Only inside Tab 1 when open or incomplete) */}
      {studioTab === 'divide' && !showCollapsedSetupBar && (
        <div className="shrink-0 max-h-[54dvh] sm:max-h-[42dvh] overflow-y-auto custom-scrollbar rounded-xl border border-[#B6CDA2] bg-white p-2.5 sm:p-3 space-y-2.5 text-xs">
          {/* Scope Tabs + Division Method */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-bold text-stone-700 mr-1">Scope:</span>
              {(
                [
                  { id: 'surah', label: 'Surah' },
                  { id: 'ayah-range', label: 'Ayah Range' },
                  { id: 'page', label: 'Page(s)' },
                  { id: 'ayah', label: 'Single Ayah' },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    stopPlayback();
                    preservingLoadedPartsRef.current = null;
                    setScopeType(s.id);
                    setParts([]);
                    setDivisionMethod(
                      s.id === 'ayah'
                        ? 'word-split'
                        : divisionMethod === 'word-split'
                        ? 'custom-parts'
                        : divisionMethod
                    );
                  }}
                  className={`min-h-[38px] sm:min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold active:scale-95 transition-all ${
                    scopeType === s.id
                      ? 'bg-emerald-800 border-emerald-900 text-white'
                      : 'bg-[#FCF9F0] border-[#B6CDA2] text-stone-800 hover:bg-[#B6CDA2]/25'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {scopeType !== 'ayah' && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-stone-700 mr-1">Method:</span>
                <button
                  type="button"
                  onClick={() => {
                    stopPlayback();
                    preservingLoadedPartsRef.current = null;
                    setParts([]);
                    setDivisionMethod('custom-parts');
                  }}
                  className={`inline-flex items-center gap-1 min-h-[38px] sm:min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold active:scale-95 transition-all ${
                    divisionMethod === 'custom-parts'
                      ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                      : 'bg-white border-[#B6CDA2] text-stone-700'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Custom Parts</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopPlayback();
                    preservingLoadedPartsRef.current = null;
                    setParts([]);
                    setMarkingAyahIdx(0);
                    setDivisionMethod('ayah-by-ayah');
                  }}
                  className={`inline-flex items-center gap-1 min-h-[38px] sm:min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold active:scale-95 transition-all ${
                    divisionMethod === 'ayah-by-ayah'
                      ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                      : 'bg-white border-[#B6CDA2] text-stone-700'
                  }`}
                >
                  <ListChecks className="w-3.5 h-3.5" />
                  <span>Ayah by Ayah</span>
                </button>
              </div>
            )}
          </div>

          {/* Selectors Row: Surah / Ayah or Range or Pages + Reciter / Upload */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 items-end">
            {scopeType !== 'page' ? (
              <div>
                <label className="block text-[11px] font-bold text-stone-600 mb-1">
                  Surah · السورة
                </label>
                <select
                  value={surah ?? ''}
                  onChange={(e) => {
                    stopPlayback();
                    preservingLoadedPartsRef.current = null;
                    const val = e.target.value ? Number(e.target.value) : null;
                    setSurah(val);
                    setAyah(null);
                    setParts([]);
                    if (val) {
                      const ch = chapters.find((c) => c.id === val);
                      setRangeFromAyah(1);
                      setRangeToAyah(ch?.verses_count || 7);
                    }
                  }}
                  className="w-full min-h-[42px] sm:min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-semibold"
                >
                  <option value="">— Select Surah —</option>
                  {chapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.id}. {c.name_simple} ({c.name_arabic})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 mb-1">
                    From Page
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={604}
                    placeholder="1–604"
                    value={pageStart ?? ''}
                    onChange={(e) => {
                      const v = e.target.value
                        ? Math.max(1, Math.min(604, Number(e.target.value)))
                        : null;
                      setPageStart(v);
                      if (v && (!pageEnd || pageEnd < v)) setPageEnd(v);
                      setParts([]);
                    }}
                    className="w-full min-h-[42px] sm:min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 mb-1">
                    To Page
                  </label>
                  <input
                    type="number"
                    min={pageStart || 1}
                    max={604}
                    placeholder="1–604"
                    value={pageEnd ?? ''}
                    onChange={(e) => {
                      const v = e.target.value
                        ? Math.max(pageStart || 1, Math.min(604, Number(e.target.value)))
                        : null;
                      setPageEnd(v);
                      setParts([]);
                    }}
                    className="w-full min-h-[42px] sm:min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular font-semibold"
                  />
                </div>
              </div>
            )}

            {scopeType === 'ayah' && (
              <div>
                <label className="block text-[11px] font-bold text-stone-600 mb-1">
                  Ayah {surah ? `(1–${maxAyahs})` : ''} · الآية
                </label>
                <select
                  value={ayah ?? ''}
                  disabled={!surah}
                  onChange={(e) => {
                    stopPlayback();
                    preservingLoadedPartsRef.current = null;
                    const v = e.target.value ? Number(e.target.value) : null;
                    setAyah(v);
                    setParts([]);
                  }}
                  className="w-full min-h-[42px] sm:min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-semibold disabled:opacity-50"
                >
                  <option value="">{surah ? '— Select Ayah —' : 'Choose Surah first'}</option>
                  {surah &&
                    Array.from({ length: maxAyahs }, (_, i) => i + 1).map((aNum) => (
                      <option key={aNum} value={aNum}>
                        Ayah {surah}:{aNum}
                      </option>
                    ))}
                </select>
              </div>
            )}

            {scopeType === 'ayah-range' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 mb-1">
                    From Ayah
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={maxAyahs}
                    disabled={!surah}
                    value={rangeFromAyah}
                    onChange={(e) => {
                      const v = Math.max(1, Math.min(maxAyahs, Number(e.target.value) || 1));
                      setRangeFromAyah(v);
                      if (rangeToAyah < v) setRangeToAyah(v);
                      setParts([]);
                    }}
                    className="w-full min-h-[42px] sm:min-h-[38px] px-2 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-stone-600 mb-1">
                    To Ayah
                  </label>
                  <input
                    type="number"
                    min={rangeFromAyah}
                    max={maxAyahs}
                    disabled={!surah}
                    value={rangeToAyah}
                    onChange={(e) => {
                      const v = Math.max(
                        rangeFromAyah,
                        Math.min(maxAyahs, Number(e.target.value) || rangeFromAyah)
                      );
                      setRangeToAyah(v);
                      setParts([]);
                    }}
                    className="w-full min-h-[42px] sm:min-h-[38px] px-2 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular disabled:opacity-50"
                  />
                </div>
              </div>
            )}

            {/* Reciter OR Custom Audio Dropdown (Zero Alafasy Default!) */}
            <div className={scopeType === 'surah' ? 'sm:col-span-2 lg:col-span-2' : ''}>
              <label className="block text-[11px] font-bold text-stone-600 mb-1">
                Reciter or Uploaded Audio · القارئ أو ملفك الصوتي
              </label>
              <select
                value={reciterId}
                onChange={(e) => {
                  stopPlayback();
                  setUploadedAudioName(null);
                  const val = e.target.value;
                  setReciterId(val);
                  if (val && readyToWork) {
                    setIsSetupOpen(false);
                  }
                }}
                className="w-full min-h-[42px] sm:min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-semibold"
              >
                <option value="">— Select Reciter —</option>
                {reciterId === '__session_upload__' && (
                  <option value="__session_upload__">
                    📁 Uploaded File: {uploadedAudioName || 'Custom Audio'}
                  </option>
                )}
                {customAudioSources.length > 0 && (
                  <optgroup label="📁 My Uploaded Recitations">
                    {customAudioSources.map((src) => (
                      <option key={src.id} value={`custom:${src.id}`}>
                        📁 {src.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Reciters · القراء">
                  {reciters.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.arabicName || r.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => uploadAudioInputRef.current?.click()}
                className="flex-1 min-h-[42px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#EEF4DF] font-bold text-stone-900 hover:bg-[#B6CDA2]/50 active:scale-95 transition-all"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {uploadedAudioName ? `Uploaded: ${uploadedAudioName}` : 'Upload Audio'}
                </span>
              </button>
              <span className="font-mono-tabular text-[11px] px-2.5 min-h-[42px] sm:min-h-[38px] inline-flex items-center rounded-lg bg-[#FCF9F0] border border-[#B6CDA2] shrink-0">
                {audioDuration > 0 ? formatSec(audioDuration) : '—'}
              </span>
              {readyToWork && Boolean(sourceAudioUrl || reciterId) && (
                <button
                  type="button"
                  onClick={() => setIsSetupOpen(false)}
                  className="min-h-[42px] sm:min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-800 text-white font-bold text-[11px] hover:bg-emerald-900 active:scale-95 transition-all shrink-0"
                >
                  Done
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: تقسيم الصوت (Mobile-First Responsive Viewport Workspace) */}
      {studioTab === 'divide' && (
        <div
          className={`flex-1 min-h-0 overflow-hidden flex flex-col gap-2 sm:gap-2.5 ${
            showScopeText
              ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.22fr)] lg:items-stretch'
              : ''
          }`}
        >
          {!readyToWork || (!sourceAudioUrl && !reciterId) ? (
            <div className="lg:col-span-2 flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center rounded-xl border border-dashed border-[#B6CDA2] bg-white p-5 text-center space-y-3">
              <div className="text-sm font-bold text-stone-900">
                Choose a Surah, Ayah Range, Page, or Upload Your Own Audio
              </div>
              <p className="text-xs text-stone-600 max-w-md mx-auto">
                Each tap of Cut Here creates one clean part starting right where the previous part ended. Saved uploads &amp; cached tracks work offline too.
              </p>
              <button
                type="button"
                onClick={() => uploadAudioInputRef.current?.click()}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-800 text-white text-xs font-bold hover:bg-emerald-900 active:scale-95 transition-all"
              >
                <Upload className="w-4 h-4" />
                <span>Upload Audio &amp; Choose Scope</span>
              </button>
            </div>
          ) : (
            <>
              {/* PANE A (Mobile Top Deck / Desktop Left Pane): Transport + Cut Here + Scrubber + Collapsible Text */}
              <div
                className={`shrink-0 flex flex-col overflow-hidden rounded-xl border border-[#B6CDA2] bg-white p-2.5 space-y-2 ${
                  showScopeText ? 'lg:h-full lg:min-h-0' : ''
                }`}
              >
                {/* Row 1: Metadata strip (zero pill clutter) + Text Toggle */}
                <div className="shrink-0 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-emerald-950 truncate">
                      {activeScopeLabel} · {selectedSourceLabel}
                      {isTrackCachedOffline
                        ? ` · Offline${offlineSizeBytes > 0 ? ` (${(offlineSizeBytes / (1024 * 1024)).toFixed(1)} MB)` : ''}`
                        : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowScopeText((v) => !v)}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#B6CDA2]/70 bg-[#FCF9F0] text-[11px] font-bold text-emerald-900 hover:bg-[#EEF4DF] active:scale-95 transition-all whitespace-nowrap shrink-0"
                  >
                    {showScopeText ? 'Hide Verses ▴' : 'Show Verses ▾'}
                  </button>
                </div>

                {/* Row 2: Thumb-Friendly Transport & Cut Here Bar (Fixed widths prevent shift when digits grow) */}
                <div className="shrink-0 flex items-center gap-1.5 flex-nowrap">
                  <button
                    type="button"
                    onClick={() => {
                      if (isPlayingSeq && activePlaybackTarget === 'track') {
                        pausePlayback();
                      } else if (isPausedSeq && activePlaybackTarget === 'track') {
                        resumePlayback();
                      } else {
                        void handlePlayFullTrackWithCursor(0);
                      }
                    }}
                    disabled={!sourceAudioUrl}
                    className={`flex-1 min-w-[104px] sm:flex-none sm:w-[132px] min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold disabled:opacity-40 active:scale-95 transition-all whitespace-nowrap ${
                      isPlayingSeq && activePlaybackTarget === 'track'
                        ? 'bg-amber-700 hover:bg-amber-800 text-white'
                        : parts.length > 0 && !(isPausedSeq && activePlaybackTarget === 'track')
                        ? 'border border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 hover:bg-[#EEF4DF]'
                        : 'bg-emerald-800 hover:bg-emerald-900 text-white'
                    }`}
                  >
                    {isPlayingSeq && activePlaybackTarget === 'track' ? (
                      <Pause className="w-4 h-4 shrink-0" />
                    ) : (
                      <Play className="w-4 h-4 shrink-0" />
                    )}
                    <span className="truncate">
                      {isPlayingSeq && activePlaybackTarget === 'track'
                        ? 'Pause'
                        : isPausedSeq && activePlaybackTarget === 'track'
                        ? 'Resume'
                        : parts.length > 0
                        ? 'Preview'
                        : 'Play Track'}
                    </span>
                  </button>

                  {(isPlayingSeq || isPausedSeq) && activePlaybackTarget === 'track' && (
                    <button
                      type="button"
                      onClick={() => stopPlayback(true)}
                      className="min-h-[44px] sm:min-h-[38px] w-[66px] inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl border border-red-300 bg-white text-red-700 text-xs font-bold hover:bg-red-50 active:scale-95 transition-all shrink-0 whitespace-nowrap"
                      title="Stop and reset to start"
                    >
                      <Square className="w-3.5 h-3.5 shrink-0" />
                      <span>Stop</span>
                    </button>
                  )}

                  {(scopeType === 'ayah' || divisionMethod !== 'ayah-by-ayah') && (
                    <button
                      type="button"
                      onClick={handleLiveCutAtPlayhead}
                      disabled={!sourceAudioUrl}
                      className={`flex-[1.2] min-w-[120px] sm:flex-none sm:w-[152px] min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold disabled:opacity-40 active:scale-95 transition-colors duration-150 whitespace-nowrap ${
                        cutFlash
                          ? cutFlash.tone === 'warn'
                            ? 'bg-amber-600 border-amber-700 text-white ring-2 ring-amber-400/50'
                            : 'bg-emerald-600 border-emerald-700 text-white ring-2 ring-emerald-400/60'
                          : 'border-emerald-800 bg-[#EEF4DF] text-emerald-950 hover:bg-[#B6CDA2]'
                      }`}
                    >
                      {cutFlash ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <Scissors className="w-4 h-4 shrink-0" />
                      )}
                      <span className="truncate">
                        {cutFlash ? cutFlash.label : `Cut Part ${parts.length + 1}`}
                      </span>
                    </button>
                  )}

                  <span className="w-[4.25rem] min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center px-1.5 rounded-xl border border-[#B6CDA2]/80 bg-[#FCF9F0] font-mono-tabular text-xs font-extrabold text-emerald-950 shrink-0 tabular-nums">
                    {formatSec(currentPlaySec)}
                  </span>
                </div>

                {/* Live Seek Scrubber */}
                {audioDuration > 0 && (
                  <div className="flex items-center gap-2 text-[11px] font-mono-tabular">
                    <span className="text-emerald-900 font-bold w-11 text-right tabular-nums">
                      {formatSec(currentPlaySec)}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={audioDuration}
                      step={0.1}
                      value={Math.min(audioDuration, currentPlaySec)}
                      onChange={(e) => handleScrubPlayhead(Number(e.target.value))}
                      className="flex-1 h-6 accent-emerald-800 cursor-pointer"
                    />
                    <span className="text-stone-500 w-11 tabular-nums">{formatSec(audioDuration)}</span>
                  </div>
                )}

                {/* VIEW A: Whole Surah / Ayah Range / Page -> AYAH-BY-AYAH CHOPPER */}
                {showScopeText && scopeType !== 'ayah' && divisionMethod === 'ayah-by-ayah' && (
                  <div className="space-y-2 pt-0.5 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col">
                    {loadingScopeVerses ? (
                      <div className="py-3 flex items-center justify-center gap-2 text-xs text-stone-500">
                        <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                        <span>Loading Ayahs…</span>
                      </div>
                    ) : scopeVerses.length === 0 ? (
                      <div className="text-xs text-stone-500 py-2">
                        {typeof navigator !== 'undefined' && !navigator.onLine ? (
                          <span className="inline-flex items-center gap-1.5 text-amber-800">
                            <WifiOff className="w-3.5 h-3.5" /> Verses not cached offline yet.
                          </span>
                        ) : (
                          'Select Surah or Page(s) in Setup.'
                        )}
                      </div>
                    ) : (
                      <>
                        {scopeVerses[markingAyahIdx] && (
                          <div className="p-2.5 rounded-xl border-2 border-emerald-700 bg-[#EEF4DF] space-y-1.5 shrink-0">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-emerald-950">
                                Ayah {markingAyahIdx + 1}/{scopeVerses.length} (
                                {scopeVerses[markingAyahIdx].verse_key})
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setMarkingAyahIdx((i) => Math.max(0, i - 1))}
                                  disabled={markingAyahIdx <= 0}
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#B6CDA2] bg-white text-[11px] font-bold active:scale-95 transition-all disabled:opacity-40"
                                >
                                  ‹ Prev
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setMarkingAyahIdx((i) => Math.min(scopeVerses.length - 1, i + 1))
                                  }
                                  disabled={markingAyahIdx >= scopeVerses.length - 1}
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#B6CDA2] bg-white text-[11px] font-bold active:scale-95 transition-all disabled:opacity-40"
                                >
                                  Next ›
                                </button>
                              </div>
                            </div>

                            <div
                              dir="rtl"
                              className="font-quran text-xl sm:text-2xl text-stone-900 leading-relaxed max-h-[68px] overflow-y-auto custom-scrollbar"
                            >
                              {scopeVerses[markingAyahIdx].words
                                .filter((w) => w.char_type_name !== 'end')
                                .map((w) => w.text_uthmani)
                                .join(' ')}{' '}
                              <span className="text-[#8E651C]">
                                ۝{scopeVerses[markingAyahIdx].verse_number}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={handleLiveCutAtPlayhead}
                              className={`w-full min-h-[44px] py-1.5 rounded-xl text-white text-xs font-bold flex items-center justify-center gap-2 active:scale-95 transition-all duration-150 ${
                                cutFlash
                                  ? cutFlash.tone === 'warn'
                                    ? 'bg-amber-600 ring-4 ring-amber-400/50 scale-[1.01]'
                                    : 'bg-emerald-600 ring-4 ring-emerald-400/60 scale-[1.01]'
                                  : 'bg-emerald-800 hover:bg-emerald-900'
                              }`}
                            >
                              {cutFlash ? (
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                              ) : (
                                <Scissors className="w-4 h-4 shrink-0" />
                              )}
                              <span>
                                {cutFlash
                                  ? cutFlash.label
                                  : `Mark End of ${scopeVerses[markingAyahIdx].verse_key} (${formatSec(currentPlaySec)}) & Next`}
                              </span>
                            </button>
                          </div>
                        )}

                        <div className="max-h-[88px] lg:flex-1 lg:max-h-none overflow-y-auto custom-scrollbar divide-y divide-stone-200 border border-[#B6CDA2]/60 rounded-xl bg-[#FCF9F0]">
                          {scopeVerses.map((v, vIdx) => {
                            const vSurah = Number(v.verse_key.split(':')[0]);
                            const stamped = parts.find(
                              (p) =>
                                p.id === `ayah-part-${v.verse_key}` ||
                                (p.surahNumber === vSurah && p.ayahNumber === v.verse_number)
                            );
                            const isCurrent = vIdx === markingAyahIdx;
                            return (
                              <div
                                key={v.verse_key}
                                onClick={() => setMarkingAyahIdx(vIdx)}
                                className={`px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer ${
                                  isCurrent ? 'bg-[#B6CDA2]/40' : 'hover:bg-white'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                  <span className="font-mono-tabular text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-white border border-[#B6CDA2] shrink-0">
                                    {v.verse_key}
                                  </span>
                                  <span
                                    dir="rtl"
                                    className="font-quran text-base text-stone-900 truncate"
                                  >
                                    {v.words
                                      .filter((w) => w.char_type_name !== 'end')
                                      .map((w) => w.text_uthmani)
                                      .join(' ')}
                                  </span>
                                </div>

                                <div className="text-[10.5px] font-mono-tabular shrink-0">
                                  {stamped ? (
                                    <span className="px-2 py-0.5 rounded bg-emerald-800 text-white font-bold">
                                      {stamped.startSec}s → {stamped.endSec}s
                                    </span>
                                  ) : (
                                    <span className="text-stone-400">Not marked</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* VIEW B: Whole Surah / Ayah Range / Page -> CUSTOM MEMORIZATION PARTS */}
                {showScopeText && scopeType !== 'ayah' && divisionMethod === 'custom-parts' && (
                  <div className="pt-0.5 lg:flex-1 lg:min-h-0 flex flex-col">
                    {loadingScopeVerses ? (
                      <div className="py-4 lg:flex-1 flex items-center justify-center gap-2 text-xs text-stone-500 rounded-xl bg-[#FCF9F0] border border-[#B6CDA2]/60">
                        <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                        <span>Loading Arabic verses…</span>
                      </div>
                    ) : scopeVerses.length > 0 ? (
                      <div
                        dir="rtl"
                        className="p-2.5 sm:p-3 rounded-xl bg-[#FCF9F0] border border-[#B6CDA2]/60 max-h-[125px] lg:max-h-none lg:flex-1 lg:min-h-0 overflow-y-auto custom-scrollbar leading-[2.05] font-quran text-lg sm:text-xl text-stone-900"
                      >
                        {scopeVerses.map((v, vIdx) => (
                          <React.Fragment key={v.verse_key}>
                            <span
                              onClick={() => setMarkingAyahIdx(vIdx)}
                              className={`cursor-pointer rounded px-0.5 ${
                                markingAyahIdx === vIdx ? 'bg-[#B6CDA2]/40' : 'hover:bg-[#EFE6CE]'
                              }`}
                            >
                              {v.words
                                .filter((w) => w.char_type_name !== 'end')
                                .map((w) => w.text_uthmani)
                                .join(' ')}{' '}
                              <span className="text-[#8E651C] text-base">۝{v.verse_number}</span>
                            </span>{' '}
                          </React.Fragment>
                        ))}
                      </div>
                    ) : (
                      <div className="py-4 lg:flex-1 flex items-center justify-center text-xs text-stone-500 rounded-xl bg-[#FCF9F0] border border-[#B6CDA2]/60">
                        Select a Surah or Page in Setup to display verses.
                      </div>
                    )}
                  </div>
                )}

                {/* VIEW C: Single Ayah Word-Level Splitter */}
                {showScopeText && scopeType === 'ayah' && (
                  <div className="pt-0.5 lg:flex-1 lg:min-h-0 flex flex-col">
                    {loadingAyah ? (
                      <div className="py-3 flex items-center justify-center gap-2 text-xs text-stone-500">
                        <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                        <span>Loading Ayah words…</span>
                      </div>
                    ) : (
                      <div
                        dir="rtl"
                        className="p-2.5 rounded-xl bg-[#FCF9F0] border border-[#B6CDA2]/60 max-h-[120px] lg:max-h-none lg:flex-1 overflow-y-auto custom-scrollbar flex flex-wrap items-center gap-y-1.5 gap-x-1 leading-loose content-start"
                      >
                        {words.map((w, idx) => {
                          const splitHere = splitPoints.includes(idx + 1);
                          const isSpokenNow = activeSpokenWordIndex === w.wordIndex;
                          return (
                            <React.Fragment key={w.location}>
                              <button
                                type="button"
                                onClick={() => {
                                  void unlockAudioContext();
                                  const seg = wordSegments.find((s) => s.wordIndex === w.wordIndex);
                                  if (seg && audioDuration > 0) {
                                    stopPlayback();
                                    const runId = playRunIdRef.current;
                                    setIsPlayingSeq(true);
                                    const rawMax = Math.max(...wordSegments.map((x) => x.endSec), 0.1);
                                    const scale = audioDuration / rawMax;
                                    playTimeWindowOnce(
                                      seg.startSec * scale,
                                      seg.endSec * scale,
                                      runId
                                    ).finally(() => {
                                      if (playRunIdRef.current === runId) {
                                        playerAudioRef.current?.pause();
                                        setIsPlayingSeq(false);
                                        setActiveSpokenWordIndex(null);
                                      }
                                    });
                                  }
                                }}
                                className={`font-quran text-lg sm:text-xl px-1.5 py-0.5 rounded-lg border active:scale-95 transition-all ${
                                  isSpokenNow
                                    ? 'bg-amber-200 border-amber-700'
                                    : 'bg-white border-[#B6CDA2]/50 text-stone-900 hover:bg-[#EEF4DF]'
                                }`}
                              >
                                {w.arabicFull}
                              </button>
                              {idx < words.length - 1 && (
                                <button
                                  type="button"
                                  onClick={() => toggleSplitAfterWord(idx)}
                                  title={splitHere ? 'Remove split' : 'Split here'}
                                  className={`p-1.5 rounded-full border self-center active:scale-90 transition-all ${
                                    splitHere
                                      ? 'bg-emerald-800 border-emerald-900 text-white'
                                      : 'bg-white border-[#B6CDA2]/60 text-stone-500 hover:bg-[#B6CDA2]'
                                  }`}
                                >
                                  {splitHere ? <Merge className="w-3 h-3" /> : <Scissors className="w-3 h-3" />}
                                </button>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* PANE B (Mobile Main Scrollable Area / Desktop Right Pane): Parts Sequence, Play All, Download WAV & Mushaf */}
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden rounded-xl border border-[#B6CDA2] bg-white p-2.5 sm:p-3 gap-2">
                {/* Order + Cycles Row */}
                <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-stone-200 text-xs">
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    <span className="font-bold text-stone-700 shrink-0 mr-0.5">Order:</span>
                    {(
                      [
                        { id: 'sequential', label: 'Sequential' },
                        { id: 'cumulative', label: 'Cumulative' },
                        { id: 'single', label: 'Single' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setOrderMode(mode.id)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold active:scale-95 transition-all whitespace-nowrap shrink-0 ${
                          orderMode === mode.id
                            ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                            : 'bg-[#FCF9F0] border-[#B6CDA2]/60 text-stone-700'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    <span className="font-bold text-stone-700 shrink-0 mr-0.5">Cycles:</span>
                    {([1, 3, 5, 10, 'inf'] as RepeatChoice[]).map((c) => (
                      <button
                        key={String(c)}
                        type="button"
                        onClick={() => setLoopCount(c)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold active:scale-95 transition-all shrink-0 ${
                          loopCount === c
                            ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                            : 'bg-white border-[#B6CDA2]/60 text-stone-700'
                        }`}
                      >
                        {c === 'inf' ? '∞' : `${c}×`}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Primary Playback, Offline WAV Download & Mushaf Action Bar */}
                <div className="shrink-0 flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={() => {
                        if (isPlayingSeq && activePlaybackTarget === 'queue') {
                          pausePlayback();
                        } else if (isPausedSeq && activePlaybackTarget === 'queue') {
                          resumePlayback();
                        } else {
                          handlePlayAllParts();
                        }
                      }}
                      disabled={parts.length === 0 || !sourceAudioUrl}
                      className={`flex-1 sm:flex-none min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold text-white shadow-xs disabled:opacity-40 active:scale-95 transition-all whitespace-nowrap ${
                        isPlayingSeq && activePlaybackTarget === 'queue'
                          ? 'bg-amber-700 hover:bg-amber-800'
                          : 'bg-emerald-800 hover:bg-emerald-900'
                      }`}
                    >
                      {isPlayingSeq && activePlaybackTarget === 'queue' ? (
                        <Pause className="w-4 h-4 shrink-0" />
                      ) : (
                        <Play className="w-4 h-4 shrink-0" />
                      )}
                      <span>
                        {isPlayingSeq && activePlaybackTarget === 'queue'
                          ? 'Pause'
                          : isPausedSeq && activePlaybackTarget === 'queue'
                          ? 'Resume'
                          : `Play All (${parts.length})`}
                      </span>
                    </button>

                    {(isPlayingSeq || isPausedSeq) && activePlaybackTarget === 'queue' && (
                      <button
                        type="button"
                        onClick={() => stopPlayback(true)}
                        className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold border border-red-300 bg-white text-red-700 hover:bg-red-50 active:scale-95 transition-all whitespace-nowrap"
                        title="Stop and reset queue to Part 1"
                      >
                        <Square className="w-3.5 h-3.5" />
                        <span>Stop</span>
                      </button>
                    )}

                    {parts.length > 0 && (
                      <button
                        type="button"
                        onClick={handleDownloadDividedWav}
                        disabled={isExportingWav || !sourceAudioUrl}
                        title="Export your divided & repeated sequence as an offline WAV audio file"
                        className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-[#B6CDA2] bg-[#FCF9F0] hover:bg-[#EEF4DF] text-emerald-950 disabled:opacity-50 active:scale-95 transition-all whitespace-nowrap"
                      >
                        {isExportingWav ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <Download className="w-3.5 h-3.5 text-emerald-800 shrink-0" />
                        )}
                        <span>{isExportingWav ? exportStage || 'Exporting…' : 'Download WAV'}</span>
                      </button>
                    )}

                    {parts.length > 0 && onUsePresetInMushaf && (
                      <button
                        type="button"
                        onClick={handleUseInMushafNow}
                        className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border-2 border-emerald-800 bg-[#EEF4DF] hover:bg-[#B6CDA2] text-emerald-950 active:scale-95 transition-all whitespace-nowrap"
                        title="Save and play this divided audio inside the Mushaf Reciter player"
                      >
                        <BookOpen className="w-3.5 h-3.5 shrink-0" />
                        <span>Mushaf</span>
                      </button>
                    )}

                    {(parts.length > 0 || savedPresets.length > 0) && (
                      <button
                        type="button"
                        onClick={() => setShowPresetDrawer((v) => !v)}
                        className={`min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border active:scale-95 transition-all whitespace-nowrap ${
                          showPresetDrawer
                            ? 'border-emerald-800 bg-[#EEF4DF] text-emerald-950'
                            : 'border-[#B6CDA2] bg-white text-stone-800 hover:bg-[#FCF9F0]'
                        }`}
                        title="Save or load division presets"
                      >
                        <BookmarkCheck className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Presets</span>
                        {savedPresets.length > 0 && (
                          <span className="text-[10px] font-mono-tabular">({savedPresets.length})</span>
                        )}
                      </button>
                    )}

                    {(parts.length > 0 || resetFlash) && (
                      <button
                        type="button"
                        onClick={() => {
                          stopPlayback(true);
                          preservingLoadedPartsRef.current = null;
                          setSplitPoints([]);
                          setManualBoundaryOverrides({});
                          setParts([]);
                          activeWorkPresetIdRef.current = null;
                          setMarkingAyahIdx(0);
                          setFocusedPartIdx(0);
                          setResetFlash(true);
                          scheduleTimer(() => setResetFlash(false), 900);
                        }}
                        className={`min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border active:scale-95 transition-all whitespace-nowrap ${
                          resetFlash
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                            : 'border-stone-300 bg-[#FCF9F0] hover:bg-stone-100 text-stone-700'
                        }`}
                        title="Clear all cuts and start fresh"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">{resetFlash ? 'Cleared' : 'Reset'}</span>
                      </button>
                    )}
                  </div>

                  {playStatus && (
                    <div className="text-[11px] font-semibold text-emerald-900 bg-[#EEF4DF] px-2.5 py-1 rounded-lg border border-[#B6CDA2] font-mono-tabular truncate max-w-full sm:max-w-[280px]">
                      {playStatus}
                    </div>
                  )}
                </div>

                {/* Collapsible Save / Load Presets Strip */}
                {showPresetDrawer && (
                  <div className="shrink-0 p-2 rounded-xl border border-[#B6CDA2] bg-[#FCF9F0] space-y-2">
                    {parts.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          value={presetName}
                          onChange={(e) => setPresetName(e.target.value)}
                          placeholder="Preset name (e.g. Al-Kahf 3 Parts)"
                          className="flex-1 min-w-[140px] min-h-[38px] px-2.5 py-1 rounded-lg border border-[#B6CDA2] bg-white text-xs"
                        />
                        <button
                          type="button"
                          onClick={handleSavePreset}
                          className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold active:scale-95 transition-all ${
                            presetSavedFlash
                              ? 'bg-emerald-700 text-white ring-2 ring-emerald-400'
                              : 'bg-[#B6CDA2] text-black hover:bg-[#a3be8c]'
                          }`}
                        >
                          {presetSavedFlash ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <BookmarkCheck className="w-3.5 h-3.5" />
                          )}
                          <span>{presetSavedFlash ? 'Saved!' : 'Save Preset'}</span>
                        </button>
                      </div>
                    )}

                    {savedPresets.length > 0 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar pb-0.5">
                        <span className="text-[10.5px] font-bold text-stone-600 shrink-0">Saved:</span>
                        {savedPresets.slice(0, 10).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleLoadPreset(p)}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-[#B6CDA2]/80 bg-white hover:bg-[#EEF4DF] text-[11px] font-bold text-stone-800 whitespace-nowrap shrink-0"
                            title={`Load ${p.name} (${p.parts.length} parts · ${p.orderMode})`}
                          >
                            {p.name} ({p.parts.length})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Scrollable Parts Container (Main Vertical Workspace) */}
                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-0.5 space-y-2">
                  {parts.length === 0 ? (
                    <div className="h-full min-h-[100px] flex items-center justify-center text-xs text-stone-500 py-4 text-center px-4">
                      {divisionMethod === 'ayah-by-ayah'
                        ? 'No cuts yet — tap “Mark End of Ayah” while listening to create Ayah parts.'
                        : scopeType === 'ayah'
                        ? 'No cuts yet — tap scissors between words or “Cut Part 1” while playing.'
                        : 'Play the audio above and tap “Cut Part 1” where you want Part 1 to end.'}
                    </div>
                  ) : (
                    <>
                      {parts.map((part, idx) => {
                        const isFocused = focusedPartIdx === idx;
                        const isJustCut = highlightedPartId === part.id;
                        const isThisPartActive =
                          (activePlaybackTarget === 'single' && activeSinglePartIdx === idx) ||
                          (activePlaybackTarget === 'queue' && focusedPartIdx === idx);
                        const isThisPartPlaying = isPlayingSeq && isThisPartActive;
                        const isThisPartPaused = isPausedSeq && isThisPartActive;
                        return (
                          <div
                            key={part.id}
                            ref={(el) => {
                              if (el) {
                                partCardRefs.current.set(part.id, el);
                              } else {
                                partCardRefs.current.delete(part.id);
                              }
                            }}
                            onClick={() => setFocusedPartIdx(idx)}
                            className={`rounded-xl border p-2.5 space-y-2 transition-all duration-200 ${
                              isJustCut
                                ? 'bg-emerald-50 border-emerald-600 ring-2 ring-emerald-500/70 shadow-sm'
                                : isFocused
                                ? 'bg-[#FCF9F0] border-emerald-700 shadow-xs'
                                : 'bg-[#FCF9F0]/60 border-[#B6CDA2]/60'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="px-2.5 py-0.5 rounded-lg bg-[#B6CDA2] text-black text-xs font-bold shrink-0">
                                  {part.label}
                                </span>
                                <span className="text-xs text-stone-700 font-mono-tabular whitespace-nowrap tabular-nums">
                                  {part.startSec}s – {part.endSec}s
                                </span>
                                {isJustCut && (
                                  <span className="text-[11px] font-bold text-emerald-700 whitespace-nowrap">
                                    ✓ Cut
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (isThisPartPlaying) {
                                      pausePlayback();
                                    } else if (isThisPartPaused) {
                                      resumePlayback();
                                    } else {
                                      handlePlaySinglePart(idx);
                                    }
                                  }}
                                  className={`min-h-[40px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-white text-xs font-bold active:scale-95 transition-all ${
                                    isThisPartPlaying
                                      ? 'bg-amber-700 hover:bg-amber-800'
                                      : 'bg-emerald-800 hover:bg-emerald-900'
                                  }`}
                                >
                                  {isThisPartPlaying ? (
                                    <Pause className="w-3.5 h-3.5" />
                                  ) : (
                                    <Play className="w-3.5 h-3.5" />
                                  )}
                                  <span>
                                    {isThisPartPlaying
                                      ? 'Pause'
                                      : isThisPartPaused
                                      ? 'Resume'
                                      : 'Play Part'}
                                  </span>
                                </button>
                                {(isThisPartPlaying || isThisPartPaused) && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      stopPlayback(true);
                                    }}
                                    className="min-h-[40px] min-w-[40px] sm:min-h-[34px] sm:min-w-[34px] flex items-center justify-center rounded-xl border border-red-300 bg-white text-red-700 hover:bg-red-50 active:scale-95 transition-all"
                                    title="Stop"
                                  >
                                    <Square className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removePart(idx);
                                  }}
                                  className="min-h-[40px] min-w-[40px] sm:min-h-[34px] sm:min-w-[34px] flex items-center justify-center rounded-xl border border-red-200 bg-white text-red-700 hover:bg-red-50 active:scale-95 transition-all"
                                  title="Delete part"
                                >
                                  <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                                </button>
                              </div>
                            </div>

                            {part.arabicSnippet &&
                              !part.arabicSnippet.startsWith('Segment (') &&
                              !part.arabicSnippet.startsWith('Complete Track') && (
                                <div
                                  dir="rtl"
                                  className="font-quran text-lg sm:text-xl text-stone-900 leading-relaxed bg-white px-2.5 py-1.5 rounded-lg border border-[#B6CDA2]/40 text-right"
                                >
                                  {part.arabicSnippet}
                                </div>
                              )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                              <div className="flex items-center gap-2 flex-wrap bg-white p-2 rounded-lg border border-[#B6CDA2]/50">
                                <Clock className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                  <span className="font-semibold text-stone-600">Start</span>
                                  <PartTimeInput
                                    value={part.startSec}
                                    minVal={0}
                                    onCommit={(val) => updatePart(idx, { startSec: val })}
                                    className={`w-14 min-h-[32px] px-1 py-0.5 border rounded-lg text-center font-mono-tabular transition-all ${
                                      nowFlashKey === `${idx}-start`
                                        ? 'border-emerald-600 ring-2 ring-emerald-400/60 bg-emerald-50'
                                        : 'border-[#B6CDA2]'
                                    }`}
                                  />
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      updatePart(idx, {
                                        startSec: Number(Math.max(0, currentPlaySec).toFixed(2)),
                                      });
                                      setNowFlashKey(`${idx}-start`);
                                      scheduleTimer(() => setNowFlashKey(null), 700);
                                    }}
                                    className={`min-h-[32px] px-2 py-0.5 rounded-lg border font-bold active:scale-95 transition-all ${
                                      nowFlashKey === `${idx}-start`
                                        ? 'bg-emerald-700 border-emerald-800 text-white'
                                        : 'bg-[#EEF4DF] border-[#B6CDA2] hover:bg-[#B6CDA2]/60'
                                    }`}
                                  >
                                    {nowFlashKey === `${idx}-start` ? '✓' : 'Now'}
                                  </button>
                                </span>
                                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                                  <span className="font-semibold text-stone-600">End</span>
                                  <PartTimeInput
                                    value={part.endSec}
                                    minVal={0}
                                    onCommit={(val) => updatePart(idx, { endSec: val })}
                                    className={`w-14 min-h-[32px] px-1 py-0.5 border rounded-lg text-center font-mono-tabular transition-all ${
                                      nowFlashKey === `${idx}-end`
                                        ? 'border-emerald-600 ring-2 ring-emerald-400/60 bg-emerald-50'
                                        : 'border-[#B6CDA2]'
                                    }`}
                                  />
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      updatePart(idx, {
                                        endSec: Number(
                                          Math.max(part.startSec + 0.25, currentPlaySec).toFixed(2)
                                        ),
                                      });
                                      setNowFlashKey(`${idx}-end`);
                                      scheduleTimer(() => setNowFlashKey(null), 700);
                                    }}
                                    className={`min-h-[32px] px-2 py-0.5 rounded-lg border font-bold active:scale-95 transition-all ${
                                      nowFlashKey === `${idx}-end`
                                        ? 'bg-emerald-700 border-emerald-800 text-white'
                                        : 'bg-[#EEF4DF] border-[#B6CDA2] hover:bg-[#B6CDA2]/60'
                                    }`}
                                  >
                                    {nowFlashKey === `${idx}-end` ? '✓' : 'Now'}
                                  </button>
                                </span>
                              </div>

                              <div className="flex items-center gap-1 flex-wrap bg-white p-2 rounded-lg border border-[#B6CDA2]/50">
                                <Repeat className="w-3.5 h-3.5 text-emerald-800 shrink-0 mr-0.5" />
                                {PART_REPEAT_PRESETS.map((rc) => (
                                  <button
                                    key={String(rc)}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      updatePart(idx, { repeatCount: rc });
                                    }}
                                    className={`min-h-[32px] min-w-[30px] px-1.5 py-0.5 rounded-lg border font-bold active:scale-95 transition-all ${
                                      part.repeatCount === rc
                                        ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                                        : 'bg-[#FCF9F0] border-[#B6CDA2]/50 text-stone-700'
                                    }`}
                                  >
                                    {rc === 'inf' ? '∞' : `${rc}×`}
                                  </button>
                                ))}
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={part.repeatCount === 'inf' ? '' : String(part.repeatCount)}
                                  placeholder="#"
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => {
                                    const digits = e.target.value.replace(/\D/g, '');
                                    if (!digits) return;
                                    updatePart(idx, {
                                      repeatCount: Math.max(1, Math.min(500, Number(digits))),
                                    });
                                  }}
                                  className="w-11 min-h-[32px] px-1 py-0.5 border border-[#B6CDA2] rounded-lg text-center font-mono-tabular"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}

                      {scopeType !== 'ayah' &&
                        divisionMethod === 'custom-parts' &&
                        audioDuration > 0 &&
                        (() => {
                          const maxEnd = Math.max(...parts.map((p) => p.endSec));
                          if (audioDuration - maxEnd > 0.5) {
                            return (
                              <button
                                type="button"
                                onClick={handleAddTailPart}
                                className="w-full min-h-[42px] py-2 px-3 rounded-xl border border-dashed border-emerald-700 bg-[#EEF4DF]/60 hover:bg-[#EEF4DF] text-emerald-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 active:scale-[0.99] transition-all"
                              >
                                <Plus className="w-4 h-4 shrink-0" />
                                <span>
                                  Add Remaining Track ({maxEnd.toFixed(1)}s – {audioDuration.toFixed(1)}s) as Part {parts.length + 1}
                                </span>
                              </button>
                            );
                          }
                          return null;
                        })()}
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: صوتي (Personal Voice Recording Studio + Saved Presets) */}
      {studioTab === 'voice' && (
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar grid grid-cols-1 lg:grid-cols-2 gap-2.5 pr-0.5 items-start">
          <div className="rounded-xl border border-[#B6CDA2] bg-white p-3 space-y-2.5 text-xs shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200">
              <h3 className="text-sm font-bold text-stone-900 flex items-center gap-1.5">
                <Mic className="w-4 h-4 text-emerald-800" />
                <span>My Voice · تسجيل صوتي</span>
              </h3>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleStepAyah(-1)}
                  className="min-h-[34px] px-2 py-1 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-bold hover:bg-[#B6CDA2]/30 active:scale-95 transition-all inline-flex items-center gap-0.5"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <span className="font-mono-tabular font-bold px-2 text-emerald-950">
                  {activeAyahLabel}
                </span>
                <button
                  type="button"
                  onClick={() => handleStepAyah(1)}
                  className="min-h-[34px] px-2 py-1 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-bold hover:bg-[#B6CDA2]/30 active:scale-95 transition-all inline-flex items-center gap-0.5"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#EEF4DF] border border-[#B6CDA2]/70 cursor-pointer text-[11px]">
              <input
                type="checkbox"
                checked={preserveMaddRawMic}
                onChange={(e) => setPreserveMaddRawMic(e.target.checked)}
                className="rounded border-[#B6CDA2] text-emerald-800"
              />
              <span className="font-semibold text-emerald-950">
                Preserve Madd &amp; Ghunnah (Raw Studio Mic)
              </span>
            </label>

            {scopeType === 'ayah' && words.length > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setVoiceScope('ayah')}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold active:scale-95 transition-all ${
                    voiceScope === 'ayah'
                      ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                      : 'bg-[#FCF9F0] border-[#B6CDA2]/60 text-stone-700'
                  }`}
                >
                  Full Ayah ({activeAyahLabel})
                </button>
                <button
                  type="button"
                  onClick={() => setVoiceScope('words')}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold active:scale-95 transition-all ${
                    voiceScope === 'words'
                      ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                      : 'bg-[#FCF9F0] border-[#B6CDA2]/60 text-stone-700'
                  }`}
                >
                  Words ({voiceWordStart}–{voiceWordEnd})
                </button>
              </div>
            )}

            <input
              type="text"
              value={voiceLabel}
              onChange={(e) => setVoiceLabel(e.target.value)}
              placeholder={`Label (optional, e.g. My ${activeAyahLabel})`}
              className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0]"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={startOrStopRecordingVoice}
                className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-bold text-white active:scale-95 transition-all ${
                  isRecordingVoice
                    ? 'bg-red-700 hover:bg-red-800 animate-pulse'
                    : 'bg-emerald-800 hover:bg-emerald-900'
                }`}
              >
                {isRecordingVoice ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>
                  {isRecordingVoice ? `Stop (${recordSeconds}s)` : 'Record My Voice'}
                </span>
              </button>

              <input
                ref={uploadVoiceRef}
                type="file"
                accept="audio/*"
                onChange={handleUploadVoiceFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => uploadVoiceRef.current?.click()}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#B6CDA2] bg-[#FCF9F0] font-bold hover:bg-[#B6CDA2]/25 active:scale-95 transition-all"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Clip</span>
              </button>
            </div>

            {recordedPreviewUrl && (
              <div className="p-2.5 rounded-xl bg-[#EEF4DF] border border-[#B6CDA2] space-y-2">
                <audio controls src={recordedPreviewUrl} className="w-full h-8" />
                <button
                  type="button"
                  onClick={handleSaveVoiceMapping}
                  className="w-full min-h-[38px] py-1.5 px-3 rounded-lg bg-emerald-800 text-white font-bold hover:bg-emerald-900 active:scale-95 transition-all inline-flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Save for {activeAyahLabel}</span>
                </button>
              </div>
            )}

            {voiceStatusMsg && (
              <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-950 font-medium">
                {voiceStatusMsg}
              </div>
            )}

            <div className="pt-2 border-t border-stone-200 space-y-1.5 max-h-[190px] overflow-y-auto custom-scrollbar">
              <div className="text-[11px] font-bold text-stone-700">
                Saved Voice Recordings ({voiceMappings.length})
              </div>
              {voiceMappings.length === 0 ? (
                <div className="text-[11px] text-stone-500">
                  No personal recordings yet.
                </div>
              ) : (
                voiceMappings.map((vm) => (
                  <div
                    key={vm.id}
                    className={`p-2 rounded-lg border flex items-center justify-between gap-2 transition-all ${
                      voiceSavedId === vm.id
                        ? 'bg-emerald-50 border-emerald-600 ring-2 ring-emerald-400/70'
                        : 'bg-[#FCF9F0] border-[#B6CDA2]/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-stone-900 truncate">
                        {vm.label}
                      </div>
                      <div dir="rtl" className="font-quran text-sm text-emerald-950 truncate">
                        {vm.arabicSnippet}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePlayVoiceMapping(vm)}
                        className="p-1.5 rounded-lg bg-emerald-800 text-white hover:bg-emerald-900 active:scale-95 transition-all"
                        title="Play"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = await deleteVoiceMapping(vm.id);
                          onVoiceMappingsChange(next);
                          if (firebaseUser) {
                            deleteVoiceRecordingFromCloud(firebaseUser, vm.id).catch(() => {});
                          }
                        }}
                        className="p-1.5 rounded-lg bg-white border border-red-200 text-red-700 hover:bg-red-50 active:scale-95 transition-all"
                        title="Delete"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {savedPresets.length > 0 && (
            <div className="rounded-xl border border-[#B6CDA2] bg-white p-3 space-y-2 text-xs shrink-0">
              <div className="font-bold text-stone-900">Saved Division Presets</div>
              <div className="space-y-1.5 max-h-[180px] overflow-y-auto custom-scrollbar">
                {savedPresets.map((p) => (
                  <div
                    key={p.id}
                    className="p-2 rounded-lg bg-[#FCF9F0] border border-[#B6CDA2]/60 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => handleLoadPreset(p)}
                      className="text-left min-w-0 flex-1 active:scale-[0.98] transition-all"
                    >
                      <div className="font-bold text-stone-900 truncate">{p.name}</div>
                      <div className="text-[10.5px] text-stone-600">
                        {p.parts.length} parts · {p.orderMode}
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {onUsePresetInMushaf && (
                        <button
                          type="button"
                          onClick={() => {
                            void unlockAudioContext();
                            stopPlayback();
                            if (p.id === activeWorkPresetIdRef.current && parts.length > 0) {
                              const live = buildCurrentPresetPayload(p.id);
                              const next = saveDividedAyahPreset(live);
                              setSavedPresets(next);
                              onDividedPresetsChange?.(next, live.id);
                              onUsePresetInMushaf(live, true);
                              return;
                            }
                            const fresh =
                              loadDividedAyahPresets().find((item) => item.id === p.id) || p;
                            onUsePresetInMushaf(fresh, true);
                          }}
                          className="px-2 py-1 rounded border border-emerald-700 bg-[#EEF4DF] text-emerald-950 font-bold text-[10.5px] hover:bg-[#B6CDA2] active:scale-95 transition-all"
                          title="Open and play this divided audio in Mushaf"
                        >
                          Mushaf ↗
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const next = deleteDividedAyahPreset(p.id);
                          setSavedPresets(next);
                          onDividedPresetsChange?.(next);
                        }}
                        className="p-1 rounded border border-red-200 bg-white text-red-700 hover:bg-red-50 active:scale-95 transition-all"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: إنشاء تلاوة (Build Custom Recitation + Upload & Send Directly to Divide Tab) */}
      {studioTab === 'builder' && (
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-0.5">
          <RecitationBuilder
            chapters={chapters}
            reciters={reciters}
            customAudioSources={customAudioSources}
            onUpdateCustomAudioSources={onUpdateCustomAudioSources || NOOP}
            savedPlaylists={savedPlaylists}
            onSavePlaylist={onSavePlaylist}
            onDeletePlaylist={onDeletePlaylist}
            onStartPlayback={onStartPlaylistPlayback}
            activeConfigId={activePlaylistConfigId}
            onDivideCustomAudio={handleSelectCustomAudioInDivide}
          />
        </div>
      )}
    </div>
  );
};
