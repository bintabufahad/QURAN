import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Scissors,
  Play,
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
  ListChecks,
  Layers,
  RotateCcw,
  BookOpen,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  AyahLinguisticsResponse,
  Chapter,
  CustomAudioSource,
  CustomVoiceMapping,
  DividedAyahPart,
  DividedAyahPreset,
  QuranVerse,
  ReciterProfile,
  WordMorphology,
} from '../types/quran';
import {
  deleteDividedAyahPreset,
  deleteVoiceMapping,
  getVoiceMappingAudioUrl,
  loadDividedAyahPresets,
  saveDividedAyahPreset,
  saveVoiceMappingWithBlob,
} from '../utils/audioDivisionStore';
import { getAudioBlobUrl, saveAudioBlob, saveCustomAudioMeta } from '../utils/customAudioStore';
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
  customAudioSources?: CustomAudioSource[];
  onUpdateCustomAudioSources?: (sources: CustomAudioSource[]) => void;
  voiceMappings: CustomVoiceMapping[];
  onVoiceMappingsChange: (next: CustomVoiceMapping[]) => void;
  dividedPresets?: DividedAyahPreset[];
  onDividedPresetsChange?: (next: DividedAyahPreset[], activePresetId?: string) => void;
  onUsePresetInMushaf?: (preset: DividedAyahPreset) => void;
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

function formatSec(sec: number): string {
  const safe = Math.max(0, Number(sec) || 0);
  if (safe < 60) return `${safe.toFixed(1)}s`;
  const m = Math.floor(safe / 60);
  const s = (safe % 60).toFixed(1).padStart(4, '0');
  return `${m}:${s}`;
}

function buildInitialPartsFromWords(
  words: WordMorphology[],
  splitPoints: number[],
  totalDurationSec: number,
  wordSegments: WordTimingSegment[],
  manualBoundaryOverrides: Record<number, number>,
  previousParts?: DividedAyahPart[]
): DividedAyahPart[] {
  if (words.length === 0) return [];
  const boundaries = [0, ...splitPoints.filter((n) => n > 0 && n < words.length), words.length];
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
  customAudioSources = EMPTY_CUSTOM_SOURCES,
  onUpdateCustomAudioSources,
  voiceMappings,
  onVoiceMappingsChange,
  dividedPresets: externalDividedPresets,
  onDividedPresetsChange,
  onUsePresetInMushaf,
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
  const [playStatus, setPlayStatus] = useState<string | null>(null);

  // Upload Guided Prompt Draft
  const [pendingUpload, setPendingUpload] = useState<PendingUploadDraft | null>(null);

  const [savedPresets, setSavedPresets] = useState<DividedAyahPreset[]>(() =>
    loadDividedAyahPresets()
  );
  const [presetName, setPresetName] = useState('');
  const [isMaximized, setIsMaximized] = useState(false);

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
  const voiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const backupIntervalRef = useRef<number | null>(null);
  const playRunIdRef = useRef<number>(0);

  const uploadAudioInputRef = useRef<HTMLInputElement | null>(null);
  const uploadVoiceRef = useRef<HTMLInputElement | null>(null);
  const sessionUploadFileRef = useRef<File | null>(null);
  const promotingSessionUploadRef = useRef<boolean>(false);
  const lastAutoSyncedSigRef = useRef<string>('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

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

    fetch(`/api/linguistics/ayah/${surah}/${ayah}`)
      .then((r) => r.json())
      .then((json: AyahLinguisticsResponse) => {
        if (cancelled) return;
        setAyahData(json);
        const wLen = json.words?.length || 0;
        // Start clean unsplit until user clicks Split / Cut Here!
        setSplitPoints([]);
        setVoiceWordStart(1);
        setVoiceWordEnd(Math.max(1, wLen));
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
          const r = await fetch(`/api/surah/${sId}/verses`);
          const d = await r.json();
          all = Array.isArray(d.verses) ? d.verses : [];
          scopeVersesCacheRef.current.set(cacheKey, all);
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
          const r = await fetch(`/api/mushaf/page/${pg}?v=v2-15line`);
          const d = await r.json();
          const list: QuranVerse[] = Array.isArray(d.verses) ? d.verses : [];
          for (const v of list) {
            if (!seenKeys.has(v.verse_key)) {
              seenKeys.add(v.verse_key);
              collected.push(v);
            }
          }
        }
        if (!cancelled) {
          scopeVersesCacheRef.current.set(cacheKey, collected);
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
      const src = customAudioSources.find((s) => s.id === cid);
      if (!src) return;
      (async () => {
        const resolvedUrl = src.isLocalUpload ? await getAudioBlobUrl(src.id) : src.url || null;
        if (cancelled || !resolvedUrl) return;
        setUploadedAudioName(src.label);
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
        const wordData = await fetch(
          `/api/recitations/word-timings/${targetSurah}/${ayah}?reciterId=${encodeURIComponent(reciter.id)}`
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);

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
              const tRes = await fetch(`/api/recitations/timing/${reciter.timingReadId}/${targetSurah}`);
              const tJson = await tRes.json();
              const entry = (tJson.timings || []).find((t: any) => t.ayah === ayah);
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
        setSourceAudioUrl(url);
        setAyahStartOffset(startSec);
        if (durSec > 0) {
          setAudioDuration(Number(durSec.toFixed(2)));
        } else {
          probeUrlDuration(url);
        }
      } else {
        // Surah / Ayah Range / Page scope with full-surah reciter MP3
        setWordSegments([]);
        setHasExactWordTimings(false);
        const url = `${reciter.serverUrl.replace(/\/+$/, '')}/${sPad}.mp3`;
        setSourceAudioUrl(url);
        setAyahStartOffset(0);
        probeUrlDuration(url);
      }
    };

    loadReciterSource();
    return () => {
      cancelled = true;
    };
  }, [reciterId, scopeType, surah, ayah, reciters, customAudioSources, scopeVerses]);

  // Build initial single/split parts in Single-Ayah word mode
  useEffect(() => {
    if (scopeType !== 'ayah') return;
    const words = ayahData?.words || [];
    if (words.length === 0) {
      setParts([]);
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

  // Ensure Whole-Surah / Ayah-Range / Page scope initializes with 1 clean full track in Custom Parts mode (ZERO guessed divisions!)
  useEffect(() => {
    if (scopeType === 'ayah') return;
    if (divisionMethod === 'custom-parts' && sourceAudioUrl && audioDuration > 0 && parts.length === 0) {
      const labelTitle =
        scopeType === 'page' && pageStart
          ? pageEnd && pageEnd > pageStart
            ? `Pages ${pageStart}–${pageEnd}`
            : `Page ${pageStart}`
          : scopeType === 'ayah-range' && surah
          ? `Surah ${surah} (${rangeFromAyah}–${rangeToAyah})`
          : currentChapter
          ? `Surah ${currentChapter.name_arabic}`
          : 'Full Recording';

      setParts([
        {
          id: `part-whole-${Date.now()}`,
          label: 'Part 1',
          wordStart: 1,
          wordEnd: 1,
          arabicSnippet: `${labelTitle} · Complete Track`,
          startSec: 0,
          endSec: Number(audioDuration.toFixed(2)),
          repeatCount: 1,
        },
      ]);
    }
  }, [
    scopeType,
    divisionMethod,
    sourceAudioUrl,
    audioDuration,
    parts.length,
    pageStart,
    pageEnd,
    surah,
    rangeFromAyah,
    rangeToAyah,
    currentChapter,
  ]);

  useEffect(() => {
    return () => {
      playRunIdRef.current++;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (backupIntervalRef.current) window.clearInterval(backupIntervalRef.current);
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

  const stopPlayback = useCallback(() => {
    playRunIdRef.current += 1;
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
    }
    if (voiceAudioRef.current) {
      voiceAudioRef.current.pause();
    }
    setIsPlayingSeq(false);
    setPlayStatus(null);
    setActiveSpokenWordIndex(null);
  }, []);

  // Bulletproof playback engine for playing single parts, sequential multi-part queues, cumulative loops, and custom uploaded blobs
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

      if (!playerAudioRef.current || activeSrcUrlRef.current !== sourceAudioUrl) {
        if (playerAudioRef.current) {
          playerAudioRef.current.pause();
        }
        const el = new Audio(sourceAudioUrl);
        el.preload = 'auto';
        playerAudioRef.current = el;
        activeSrcUrlRef.current = sourceAudioUrl;
      }

      const audio = playerAudioRef.current;

      // 1. Wait for metadata if needed
      if (audio.readyState < 1) {
        const loadedOk = await new Promise<boolean>((resolve) => {
          let settled = false;
          const timer = window.setTimeout(() => {
            if (!settled) {
              settled = true;
              resolve(audio.readyState >= 1);
            }
          }, 8000);

          const onReady = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            audio.removeEventListener('loadedmetadata', onReady);
            audio.removeEventListener('canplay', onReady);
            audio.removeEventListener('error', onErr);
            resolve(true);
          };
          const onErr = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            audio.removeEventListener('loadedmetadata', onReady);
            audio.removeEventListener('canplay', onReady);
            audio.removeEventListener('error', onErr);
            resolve(false);
          };

          audio.addEventListener('loadedmetadata', onReady);
          audio.addEventListener('canplay', onReady);
          audio.addEventListener('error', onErr);
          if (audio.readyState >= 1) onReady();
        });

        if (!loadedOk || playRunIdRef.current !== runId) return;
      }

      const totalKnownDur =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Number.POSITIVE_INFINITY;

      const absStart = Math.max(0, Math.min(totalKnownDur - 0.08, ayahStartOffset + Math.max(0, startRelSec)));
      const rawAbsEnd = ayahStartOffset + Math.max(startRelSec + 0.15, endRelSec);
      const absEnd = Math.min(totalKnownDur, rawAbsEnd);

      if (absEnd <= absStart + 0.04) return;

      // 2. Seek safely if not already at start position (with timeout guard so onseeked NEVER hangs!)
      if (Math.abs(audio.currentTime - absStart) > 0.06 || audio.ended) {
        await new Promise<void>((resolve) => {
          let settled = false;
          const cleanup = () => {
            audio.removeEventListener('seeked', onSeeked);
          };
          const finishSeek = () => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve();
          };
          const onSeeked = () => finishSeek();
          const safetyTimer = window.setTimeout(finishSeek, 380);

          audio.addEventListener('seeked', () => {
            window.clearTimeout(safetyTimer);
            onSeeked();
          });

          try {
            audio.currentTime = absStart;
          } catch {
            window.clearTimeout(safetyTimer);
            finishSeek();
          }
        });
      }

      if (playRunIdRef.current !== runId) return;

      // 3. Play window & monitor both RAF + interval until absEnd or ended
      await new Promise<void>((resolve) => {
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          if (rafRef.current) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
          if (backupIntervalRef.current) {
            window.clearInterval(backupIntervalRef.current);
            backupIntervalRef.current = null;
          }
          audio.removeEventListener('ended', onEnded);
          audio.removeEventListener('error', onEnded);
          resolve();
        };

        const onEnded = () => finish();
        audio.addEventListener('ended', onEnded);
        audio.addEventListener('error', onEnded);

        const checkProgress = () => {
          if (finished) return;
          if (playRunIdRef.current !== runId) {
            audio.pause();
            finish();
            return;
          }
          const rel = Math.max(0, audio.currentTime - ayahStartOffset);
          setCurrentPlaySec(Number(rel.toFixed(2)));
          if (scopeType === 'ayah') {
            setActiveSpokenWordIndex(resolveActiveWordAtTime(rel));
          }

          if (audio.currentTime >= absEnd - 0.03 || audio.ended) {
            finish();
            return;
          }
        };

        const rafLoop = () => {
          if (finished) return;
          checkProgress();
          if (!finished) {
            rafRef.current = requestAnimationFrame(rafLoop);
          }
        };

        audio
          .play()
          .then(() => {
            if (finished || playRunIdRef.current !== runId) {
              audio.pause();
              finish();
              return;
            }
            rafRef.current = requestAnimationFrame(rafLoop);
            backupIntervalRef.current = window.setInterval(checkProgress, 100);
          })
          .catch(() => {
            finish();
          });
      });
    },
    [sourceAudioUrl, ayahStartOffset, voiceMappings, scopeType, resolveActiveWordAtTime]
  );

  // Playback Actions
  const handlePlayFullTrackWithCursor = async () => {
    stopPlayback();
    const runId = playRunIdRef.current;
    setIsPlayingSeq(true);
    setPlayStatus('Playing audio — tap ✂️ Cut Here while listening');
    await playTimeWindowOnce(0, Math.max(1, audioDuration || 3600), runId);
    if (playRunIdRef.current === runId) {
      playerAudioRef.current?.pause();
      setIsPlayingSeq(false);
      setPlayStatus(null);
      setActiveSpokenWordIndex(null);
    }
  };

  const handleScrubPlayhead = (sec: number) => {
    const clamped = Math.max(0, Math.min(audioDuration || 3600, sec));
    setCurrentPlaySec(Number(clamped.toFixed(2)));
    if (playerAudioRef.current && playerAudioRef.current.readyState >= 1) {
      try {
        playerAudioRef.current.currentTime = ayahStartOffset + clamped;
      } catch {
        // ignore
      }
    }
  };

  const toggleSplitAfterWord = (wordArrayIdx: number, customCutSec?: number) => {
    const splitBoundary = wordArrayIdx + 1;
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
  };

  // Cut right where playback currently sits! Works in ALL modes (Surah/Page/Range custom parts, Ayah-by-Ayah, Single Ayah words)
  const handleLiveCutAtPlayhead = async () => {
    const cutSec = Number(
      Math.max(0.25, Math.min((audioDuration || 3600) - 0.15, currentPlaySec)).toFixed(2)
    );

    // 1. Ayah-by-Ayah Chopper Mode: stamps end of current Ayah and advances to Next Ayah!
    if (scopeType !== 'ayah' && divisionMethod === 'ayah-by-ayah' && scopeVerses.length > 0) {
      const activeVerse = scopeVerses[markingAyahIdx];
      if (!activeVerse) return;

      const prevPart = markingAyahIdx > 0 ? parts.find((p) => p.ayahNumber === scopeVerses[markingAyahIdx - 1].verse_number) : undefined;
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

      setParts((prev) => {
        const filtered = prev.filter((p) => p.ayahNumber !== activeVerse.verse_number);
        const merged = [...filtered, newPart].sort((a, b) => a.startSec - b.startSec);
        return merged;
      });

      const nextIdx = Math.min(scopeVerses.length - 1, markingAyahIdx + 1);
      setMarkingAyahIdx(nextIdx);
      setPlayStatus(`Marked ${activeVerse.verse_key} (${startSec}s → ${safeEnd}s)`);
      return;
    }

    // 2. Whole Surah / Ayah-Range / Page Custom Parts Mode (e.g., 3 parts for Hifz)
    if (scopeType !== 'ayah' && divisionMethod === 'custom-parts') {
      setParts((prev) => {
        const dur = Math.max(cutSec + 0.5, audioDuration || cutSec + 1);
        if (prev.length === 0) {
          return [
            {
              id: `part-1-${Date.now()}`,
              label: 'Part 1',
              wordStart: 1,
              wordEnd: 1,
              arabicSnippet: `Segment (0s – ${cutSec}s)`,
              startSec: 0,
              endSec: cutSec,
              repeatCount: 1,
            },
            {
              id: `part-2-${Date.now() + 1}`,
              label: 'Part 2',
              wordStart: 1,
              wordEnd: 1,
              arabicSnippet: `Segment (${cutSec}s – ${dur.toFixed(1)}s)`,
              startSec: cutSec,
              endSec: Number(dur.toFixed(2)),
              repeatCount: 1,
            },
          ];
        }

        // Find the part containing cutSec (or fallback to last part)
        let targetIdx = prev.findIndex((p) => cutSec > p.startSec + 0.2 && cutSec < p.endSec - 0.2);
        if (targetIdx < 0) targetIdx = prev.length - 1;
        const target = prev[targetIdx];
        if (cutSec <= target.startSec + 0.2 || cutSec >= target.endSec - 0.15) {
          return prev;
        }

        const firstHalf: DividedAyahPart = {
          ...target,
          endSec: cutSec,
          arabicSnippet: target.arabicSnippet.includes('Complete Track')
            ? `Segment (${target.startSec}s – ${cutSec}s)`
            : target.arabicSnippet,
        };
        const secondHalf: DividedAyahPart = {
          id: `part-${Date.now()}`,
          label: `Part ${targetIdx + 2}`,
          wordStart: 1,
          wordEnd: 1,
          arabicSnippet: `Segment (${cutSec}s – ${target.endSec}s)`,
          startSec: cutSec,
          endSec: target.endSec,
          repeatCount: 1,
        };

        const next = [...prev];
        next.splice(targetIdx, 1, firstHalf, secondHalf);
        return next.map((p, idx) => ({ ...p, label: `Part ${idx + 1}` }));
      });
      setPlayStatus(`Split added at ${cutSec}s!`);
      return;
    }

    // 3. Single Ayah Word-Level Splitter
    const words = ayahData?.words || [];
    if (words.length < 2) return;
    const activeW = activeSpokenWordIndex || resolveActiveWordAtTime(cutSec) || words[0].wordIndex;
    const arrIdx = words.findIndex((w) => w.wordIndex === activeW);
    const splitAfterIdx = Math.max(0, Math.min(words.length - 2, arrIdx >= 0 ? arrIdx : 0));
    toggleSplitAfterWord(splitAfterIdx, cutSec);
    setPlayStatus(`Split after Word ${splitAfterIdx + 1} at ${cutSec}s`);
  };

  const handlePlaySinglePart = async (partIdx: number) => {
    const part = parts[partIdx];
    if (!part) return;
    stopPlayback();
    const runId = playRunIdRef.current;
    setFocusedPartIdx(partIdx);
    setIsPlayingSeq(true);

    const reps = part.repeatCount === 'inf' ? 999 : Math.max(1, Number(part.repeatCount) || 1);
    for (let r = 1; r <= reps; r++) {
      if (playRunIdRef.current !== runId) break;
      setPlayStatus(
        `${part.label} (${r}/${part.repeatCount === 'inf' ? '∞' : reps})`
      );
      await playTimeWindowOnce(part.startSec, part.endSec, runId, part.useVoiceMappingId);
    }

    if (playRunIdRef.current === runId) {
      playerAudioRef.current?.pause();
      setIsPlayingSeq(false);
      setPlayStatus(null);
      setActiveSpokenWordIndex(null);
    }
  };

  const handlePlayAllParts = async () => {
    if (parts.length === 0) return;
    if (orderMode === 'single') {
      await handlePlaySinglePart(Math.min(focusedPartIdx, parts.length - 1));
      return;
    }

    const queue = [...parts];
    stopPlayback();
    const runId = playRunIdRef.current;
    setIsPlayingSeq(true);

    const outerLoops = loopCount === 'inf' ? 999 : Math.max(1, Number(loopCount) || 1);
    for (let loop = 1; loop <= outerLoops; loop++) {
      if (playRunIdRef.current !== runId) break;

      for (let pIdx = 0; pIdx < queue.length; pIdx++) {
        if (playRunIdRef.current !== runId) break;
        const part = queue[pIdx];
        setFocusedPartIdx(pIdx);
        const reps = part.repeatCount === 'inf' ? 999 : Math.max(1, Number(part.repeatCount) || 1);

        for (let r = 1; r <= reps; r++) {
          if (playRunIdRef.current !== runId) break;
          setPlayStatus(
            `${part.label} (${pIdx + 1}/${queue.length}) · ${r}/${
              part.repeatCount === 'inf' ? '∞' : reps
            }`
          );
          await playTimeWindowOnce(part.startSec, part.endSec, runId, part.useVoiceMappingId);
        }

        if (orderMode === 'cumulative' && pIdx >= 1 && playRunIdRef.current === runId) {
          setPlayStatus(`Connecting Parts 1–${pIdx + 1}…`);
          await playTimeWindowOnce(queue[0].startSec, part.endSec, runId);
        }
      }
    }

    if (playRunIdRef.current === runId) {
      playerAudioRef.current?.pause();
      setIsPlayingSeq(false);
      setPlayStatus(null);
      setActiveSpokenWordIndex(null);
    }
  };

  const updatePart = (idx: number, patch: Partial<DividedAyahPart>) => {
    setParts((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const removePart = (idx: number) => {
    setParts((prev) => prev.filter((_, i) => i !== idx));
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
      const updated = [meta, ...customAudioSources];
      saveCustomAudioMeta(updated);
      onUpdateCustomAudioSources?.(updated);
      sessionUploadFileRef.current = null;
      setReciterId(`custom:${id}`);
    } else {
      sessionUploadFileRef.current = pendingUpload.file;
      setReciterId('__session_upload__');
    }

    setPendingUpload(null);
  };

  const promoteSessionUploadToLibrary = useCallback(async (): Promise<string | null> => {
    const file = sessionUploadFileRef.current;
    if (!file || promotingSessionUploadRef.current) return null;
    promotingSessionUploadRef.current = true;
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
      const updated = [meta, ...customAudioSources];
      saveCustomAudioMeta(updated);
      onUpdateCustomAudioSources?.(updated);
      sessionUploadFileRef.current = null;
      setReciterId(`custom:${id}`);
      return id;
    } catch {
      return null;
    } finally {
      promotingSessionUploadRef.current = false;
    }
  }, [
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
      const effectiveReciterId = customIdOverride ? `custom:${customIdOverride}` : reciterId || '__custom__';
      const customAudioId =
        customIdOverride ||
        (effectiveReciterId.startsWith('custom:')
          ? effectiveReciterId.slice('custom:'.length)
          : undefined);
      const customMeta = customAudioId
        ? customAudioSources.find((c) => c.id === customAudioId)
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
      (scopeType !== 'ayah' && divisionMethod === 'ayah-by-ayah' && parts.length >= 1) ||
      (scopeType !== 'ayah' && divisionMethod === 'custom-parts' && parts.length > 1) ||
      (scopeType === 'ayah' && parts.length > 1);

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
    const autoId = `work-${cleanSourceKey}-${scopeType}-${surah || pageStart || 0}-${ayah || 0}`;
    const preset = buildCurrentPresetPayload(autoId);
    const next = saveDividedAyahPreset(preset);
    setSavedPresets(next);
    onDividedPresetsChange?.(next, preset.id);
  }, [
    parts,
    scopeType,
    divisionMethod,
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
    if (reciterId === '__session_upload__' && sessionUploadFileRef.current) {
      promotedId = (await promoteSessionUploadToLibrary()) || undefined;
    }
    const preset = buildCurrentPresetPayload(
      `div-${surah || pageStart || 'custom'}-${Date.now()}`,
      promotedId
    );
    const next = saveDividedAyahPreset(preset);
    setSavedPresets(next);
    onDividedPresetsChange?.(next, preset.id);
    setPresetName('');
    setPlayStatus('Saved & synced to Mushaf Reciter bar ✓');
    if (firebaseUser) {
      syncDivisionPresetToCloud(firebaseUser, preset).catch(() => {});
    }
  };

  const handleUseInMushafNow = async () => {
    if (parts.length === 0) return;
    stopPlayback();
    let promotedId: string | undefined;
    if (reciterId === '__session_upload__' && sessionUploadFileRef.current) {
      promotedId = (await promoteSessionUploadToLibrary()) || undefined;
    }
    const cleanSourceKey = (
      (promotedId ? `custom:${promotedId}` : reciterId) || 'audio'
    ).replace(/[^a-zA-Z0-9_-]/g, '_');
    const autoId = `work-${cleanSourceKey}-${scopeType}-${surah || pageStart || 0}-${ayah || 0}`;
    const preset = buildCurrentPresetPayload(autoId, promotedId);
    const next = saveDividedAyahPreset(preset);
    setSavedPresets(next);
    onDividedPresetsChange?.(next, preset.id);
    onUsePresetInMushaf?.(preset);
  };

  const handleLoadPreset = (preset: DividedAyahPreset) => {
    stopPlayback();
    setScopeType(preset.scopeType || (preset.scope === 'surah' ? 'surah' : 'ayah'));
    setSurah(preset.surah);
    setAyah(preset.ayah);
    if (preset.startAyah) setRangeFromAyah(preset.startAyah);
    if (preset.endAyah) setRangeToAyah(preset.endAyah);
    if (preset.pageStart) setPageStart(preset.pageStart);
    if (preset.pageEnd) setPageEnd(preset.pageEnd);
    setReciterId(preset.customAudioId ? `custom:${preset.customAudioId}` : preset.reciterId);
    setOrderMode(preset.orderMode);
    setLoopCount(preset.loopCount);
    window.setTimeout(() => {
      setParts(preset.parts);
    }, 250);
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

  return (
    <div
      className={`${
        isMaximized
          ? 'fixed inset-2 sm:inset-4 z-[80] overflow-y-auto'
          : 'w-full relative z-10'
      } rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 shadow-2xl p-3 sm:p-4 space-y-3.5 pb-16`}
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
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#B6CDA2]/60">
        <div className="flex items-center gap-2">
          <Scissors className="w-5 h-5 text-emerald-800 shrink-0" />
          <h2 className="text-base sm:text-lg font-bold text-stone-900">
            تقسيم الصوت وتسجيل صوتي · Audio Division
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setIsMaximized((m) => !m)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-xl border border-[#B6CDA2] bg-white text-xs font-bold text-stone-800 hover:bg-[#B6CDA2]/25"
        >
          {isMaximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          <span>{isMaximized ? 'Restore' : 'Maximize'}</span>
        </button>
      </div>

      {/* Explicit Setup Bar (Zero Defaults — Ask Surah / Scope / Reciter or Upload) */}
      <div className="rounded-xl border border-[#B6CDA2] bg-white p-3 space-y-3 text-xs">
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
                  setScopeType(s.id);
                  setParts([]);
                  setDivisionMethod(s.id === 'ayah' ? 'word-split' : divisionMethod === 'word-split' ? 'custom-parts' : divisionMethod);
                }}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-colors ${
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
                  setParts([]);
                  setDivisionMethod('custom-parts');
                }}
                className={`inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                  divisionMethod === 'custom-parts'
                    ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                    : 'bg-white border-[#B6CDA2] text-stone-700'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Custom Parts (Hifz)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  stopPlayback();
                  setParts([]);
                  setMarkingAyahIdx(0);
                  setDivisionMethod('ayah-by-ayah');
                }}
                className={`inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                  divisionMethod === 'ayah-by-ayah'
                    ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                    : 'bg-white border-[#B6CDA2] text-stone-700'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>Divide Ayah by Ayah</span>
              </button>
            </div>
          )}
        </div>

        {/* Selectors Row: Surah / Ayah or Range or Pages + Reciter / Upload */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
          {scopeType !== 'page' ? (
            <div>
              <label className="block text-[11px] font-bold text-stone-600 mb-1">
                Surah · السورة
              </label>
              <select
                value={surah ?? ''}
                onChange={(e) => {
                  stopPlayback();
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
                className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-semibold"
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
                    const v = e.target.value ? Math.max(1, Math.min(604, Number(e.target.value))) : null;
                    setPageStart(v);
                    if (v && (!pageEnd || pageEnd < v)) setPageEnd(v);
                    setParts([]);
                  }}
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular font-semibold"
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
                  className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular font-semibold"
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
                  const v = e.target.value ? Number(e.target.value) : null;
                  setAyah(v);
                  setParts([]);
                }}
                className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-semibold disabled:opacity-50"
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
                  className="w-full min-h-[40px] px-2 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular disabled:opacity-50"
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
                    const v = Math.max(rangeFromAyah, Math.min(maxAyahs, Number(e.target.value) || rangeFromAyah));
                    setRangeToAyah(v);
                    setParts([]);
                  }}
                  className="w-full min-h-[40px] px-2 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular disabled:opacity-50"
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
                const val = e.target.value;
                if (val === '__upload_trigger__') {
                  uploadAudioInputRef.current?.click();
                  return;
                }
                setUploadedAudioName(null);
                setReciterId(val);
              }}
              className="w-full min-h-[40px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-semibold"
            >
              <option value="">— Select Reciter or Upload Audio —</option>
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
              <option value="__upload_trigger__">⬆️ Upload My Own Audio File…</option>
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
              className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#EEF4DF] font-bold text-stone-900 hover:bg-[#B6CDA2]/50"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {uploadedAudioName ? `Uploaded: ${uploadedAudioName}` : 'Upload My Audio'}
              </span>
            </button>
            <span className="font-mono-tabular text-[11px] px-2.5 min-h-[40px] inline-flex items-center rounded-lg bg-[#FCF9F0] border border-[#B6CDA2] shrink-0">
              {audioDuration > 0 ? formatSec(audioDuration) : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Main 2-Column Responsive Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.9fr)] gap-3.5 items-start">
        {/* LEFT COLUMN: Audio Scrubber + Quran Scope Text / Ayah-by-Ayah Chopper / Word Splitter + Divided Parts */}
        <div className="space-y-3 min-w-0">
          {!readyToWork || (!sourceAudioUrl && !reciterId) ? (
            <div className="rounded-xl border border-dashed border-[#B6CDA2] bg-white p-6 text-center space-y-3">
              <div className="text-sm font-bold text-stone-900">
                Choose a Surah, Ayah Range, Page, or Upload Your Own Audio
              </div>
              <p className="text-xs text-stone-600 max-w-md mx-auto">
                Nothing is pre-selected or assumed. Pick your scope &amp; reciter above, or click Upload My Audio to choose whether to divide Ayah by Ayah or into custom memorization parts.
              </p>
              <button
                type="button"
                onClick={() => uploadAudioInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-800 text-white text-xs font-bold hover:bg-emerald-900"
              >
                <Upload className="w-4 h-4" />
                <span>Upload Audio &amp; Choose Scope</span>
              </button>
            </div>
          ) : (
            <>
              {/* Live Transport + Scrubber Card */}
              <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-emerald-950 truncate">
                      {activeScopeLabel}
                      {uploadedAudioName ? ` · ${uploadedAudioName}` : ''}
                    </div>
                    <div className="text-[11px] text-stone-500">
                      {scopeType === 'ayah'
                        ? hasExactWordTimings
                          ? 'Exact word timings loaded · Tap scissors or Cut Here'
                          : 'Play & tap Cut Here to mark exact stops'
                        : divisionMethod === 'ayah-by-ayah'
                        ? 'Ayah-by-Ayah Chopper: tap Mark End of Ayah as each verse finishes'
                        : 'Play and tap Cut Here wherever you want to split your parts'}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={isPlayingSeq ? stopPlayback : handlePlayFullTrackWithCursor}
                      disabled={!sourceAudioUrl}
                      className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white disabled:opacity-40 ${
                        isPlayingSeq ? 'bg-red-700 hover:bg-red-800' : 'bg-emerald-800 hover:bg-emerald-900'
                      }`}
                    >
                      {isPlayingSeq ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{isPlayingSeq ? `Stop (${formatSec(currentPlaySec)})` : 'Play Track'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleLiveCutAtPlayhead}
                      disabled={!sourceAudioUrl}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-800 bg-[#EEF4DF] text-emerald-950 text-xs font-bold hover:bg-[#B6CDA2] disabled:opacity-40"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                      <span>
                        {scopeType !== 'ayah' && divisionMethod === 'ayah-by-ayah'
                          ? `Mark Ayah End (${formatSec(currentPlaySec)})`
                          : `Cut Here (${formatSec(currentPlaySec)})`}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Live Seek Scrubber */}
                {audioDuration > 0 && (
                  <div className="flex items-center gap-2 text-[11px] font-mono-tabular">
                    <span className="text-emerald-900 font-bold w-12 text-right">
                      {formatSec(currentPlaySec)}
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={audioDuration}
                      step={0.1}
                      value={Math.min(audioDuration, currentPlaySec)}
                      onChange={(e) => handleScrubPlayhead(Number(e.target.value))}
                      className="flex-1 accent-emerald-800"
                    />
                    <span className="text-stone-500 w-12">{formatSec(audioDuration)}</span>
                  </div>
                )}

                {/* VIEW A: Whole Surah / Ayah Range / Page -> AYAH-BY-AYAH CHOPPER */}
                {scopeType !== 'ayah' && divisionMethod === 'ayah-by-ayah' && (
                  <div className="space-y-2.5 pt-1">
                    {loadingScopeVerses ? (
                      <div className="py-5 flex items-center justify-center gap-2 text-xs text-stone-500">
                        <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                        <span>Loading Ayahs…</span>
                      </div>
                    ) : scopeVerses.length === 0 ? (
                      <div className="text-xs text-stone-500 py-3">Select Surah or Page(s) above.</div>
                    ) : (
                      <>
                        {/* Highlighted Current Ayah Being Marked */}
                        {scopeVerses[markingAyahIdx] && (
                          <div className="p-3 rounded-xl border-2 border-emerald-700 bg-[#EEF4DF] space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-bold text-emerald-950">
                                Marking Ayah {markingAyahIdx + 1} of {scopeVerses.length} (
                                {scopeVerses[markingAyahIdx].verse_key})
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setMarkingAyahIdx((i) => Math.max(0, i - 1))}
                                  disabled={markingAyahIdx <= 0}
                                  className="px-2 py-1 rounded-lg border border-[#B6CDA2] bg-white text-[11px] font-bold disabled:opacity-40"
                                >
                                  ‹ Prev Ayah
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setMarkingAyahIdx((i) => Math.min(scopeVerses.length - 1, i + 1))
                                  }
                                  disabled={markingAyahIdx >= scopeVerses.length - 1}
                                  className="px-2 py-1 rounded-lg border border-[#B6CDA2] bg-white text-[11px] font-bold disabled:opacity-40"
                                >
                                  Next Ayah ›
                                </button>
                              </div>
                            </div>

                            <div dir="rtl" className="font-quran text-2xl sm:text-3xl text-stone-900 leading-loose">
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
                              className="w-full min-h-[44px] py-2 rounded-xl bg-emerald-800 text-white text-xs font-bold hover:bg-emerald-900 flex items-center justify-center gap-2"
                            >
                              <Scissors className="w-4 h-4" />
                              <span>
                                Mark End of Ayah {scopeVerses[markingAyahIdx].verse_key} at{' '}
                                {formatSec(currentPlaySec)} &amp; Advance
                              </span>
                            </button>
                          </div>
                        )}

                        {/* Interactive Verse List showing stamped timestamps */}
                        <div className="max-h-[260px] overflow-y-auto custom-scrollbar divide-y divide-stone-200 border border-[#B6CDA2]/60 rounded-xl bg-[#FCF9F0]">
                          {scopeVerses.map((v, vIdx) => {
                            const stamped = parts.find((p) => p.ayahNumber === v.verse_number);
                            const isCurrent = vIdx === markingAyahIdx;
                            return (
                              <div
                                key={v.verse_key}
                                onClick={() => setMarkingAyahIdx(vIdx)}
                                className={`p-2.5 flex flex-wrap items-center justify-between gap-2 cursor-pointer ${
                                  isCurrent ? 'bg-[#B6CDA2]/40' : 'hover:bg-white'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                  <span className="font-mono-tabular text-[11px] font-bold px-1.5 py-0.5 rounded bg-white border border-[#B6CDA2] shrink-0">
                                    {v.verse_key}
                                  </span>
                                  <span
                                    dir="rtl"
                                    className="font-quran text-lg text-stone-900 truncate"
                                  >
                                    {v.words
                                      .filter((w) => w.char_type_name !== 'end')
                                      .map((w) => w.text_uthmani)
                                      .join(' ')}
                                  </span>
                                </div>

                                <div className="text-[11px] font-mono-tabular shrink-0">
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

                {/* VIEW B: Whole Surah / Ayah Range / Page -> CUSTOM MEMORIZATION PARTS (Full Text Displayed!) */}
                {scopeType !== 'ayah' && divisionMethod === 'custom-parts' && (
                  <div className="space-y-2 pt-1">
                    {loadingScopeVerses ? (
                      <div className="py-5 flex items-center justify-center gap-2 text-xs text-stone-500">
                        <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                        <span>Loading Arabic verses for this section…</span>
                      </div>
                    ) : scopeVerses.length > 0 ? (
                      <div
                        dir="rtl"
                        className="p-3 rounded-xl bg-[#FCF9F0] border border-[#B6CDA2]/60 max-h-[260px] overflow-y-auto custom-scrollbar leading-[2.2] font-quran text-xl sm:text-2xl text-stone-900"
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
                              <span className="text-[#8E651C] text-lg">۝{v.verse_number}</span>
                            </span>{' '}
                          </React.Fragment>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )}

                {/* VIEW C: Single Ayah Word-Level Splitter */}
                {scopeType === 'ayah' && (
                  <div className="pt-1">
                    {loadingAyah ? (
                      <div className="py-5 flex items-center justify-center gap-2 text-xs text-stone-500">
                        <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                        <span>Loading Ayah words…</span>
                      </div>
                    ) : (
                      <div
                        dir="rtl"
                        className="p-3 rounded-xl bg-[#FCF9F0] border border-[#B6CDA2]/60 flex flex-wrap items-center gap-y-2 gap-x-1 leading-loose"
                      >
                        {words.map((w, idx) => {
                          const splitHere = splitPoints.includes(idx + 1);
                          const isSpokenNow = activeSpokenWordIndex === w.wordIndex;
                          return (
                            <React.Fragment key={w.location}>
                              <button
                                type="button"
                                onClick={() => {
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
                                className={`font-quran text-xl sm:text-2xl px-1.5 py-0.5 rounded-lg border transition-colors ${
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
                                  className={`p-1 rounded-full border self-center ${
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

              {/* Divided Parts List & Sequential Playback Controls */}
              <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-stone-700">Order:</span>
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
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                          orderMode === mode.id
                            ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                            : 'bg-[#FCF9F0] border-[#B6CDA2]/60 text-stone-700'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1">
                    <span className="font-bold text-stone-700">Cycles:</span>
                    {([1, 3, 5, 10, 'inf'] as RepeatChoice[]).map((c) => (
                      <button
                        key={String(c)}
                        type="button"
                        onClick={() => setLoopCount(c)}
                        className={`px-2 py-0.5 rounded border text-[11px] font-bold ${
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

                {/* Play All Parts Button */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={isPlayingSeq ? stopPlayback : handlePlayAllParts}
                      disabled={parts.length === 0 || !sourceAudioUrl}
                      className={`min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white shadow-xs disabled:opacity-40 ${
                        isPlayingSeq
                          ? 'bg-red-700 hover:bg-red-800'
                          : 'bg-emerald-800 hover:bg-emerald-900'
                      }`}
                    >
                      {isPlayingSeq ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>
                        {isPlayingSeq ? 'Stop Playback' : `Play All ${parts.length} Part(s)`}
                      </span>
                    </button>

                    {parts.length > 0 && onUsePresetInMushaf && (
                      <button
                        type="button"
                        onClick={handleUseInMushafNow}
                        className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border-2 border-emerald-800 bg-[#EEF4DF] hover:bg-[#B6CDA2] text-emerald-950"
                        title="Save and immediately use this divided audio inside the Mushaf Reciter player"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Use in Mushaf</span>
                      </button>
                    )}

                    {(parts.length > 1 || (divisionMethod === 'ayah-by-ayah' && parts.length > 0)) && (
                      <button
                        type="button"
                        onClick={() => {
                          stopPlayback();
                          setSplitPoints([]);
                          setManualBoundaryOverrides({});
                          setParts([]);
                          setMarkingAyahIdx(0);
                          setFocusedPartIdx(0);
                        }}
                        className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-stone-300 bg-[#FCF9F0] hover:bg-stone-100 text-stone-700"
                        title="Clear all cuts and start fresh"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset Cuts</span>
                      </button>
                    )}
                  </div>

                  {playStatus && (
                    <span className="text-xs font-semibold text-emerald-900 bg-[#EEF4DF] px-2.5 py-1 rounded-lg border border-[#B6CDA2] font-mono-tabular">
                      {playStatus} ({formatSec(currentPlaySec)})
                    </span>
                  )}
                </div>

                {parts.length === 0 ? (
                  <div className="text-xs text-stone-500 py-3 text-center">
                    {divisionMethod === 'ayah-by-ayah'
                      ? 'Tap “Mark End of Ayah” while listening to create Ayah parts.'
                      : 'Play the audio and tap “Cut Here” to split into custom parts.'}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {parts.map((part, idx) => {
                      const isFocused = focusedPartIdx === idx;
                      return (
                        <div
                          key={part.id}
                          onClick={() => setFocusedPartIdx(idx)}
                          className={`rounded-xl border p-3 space-y-2 transition-colors ${
                            isFocused
                              ? 'bg-[#FCF9F0] border-emerald-700 shadow-xs'
                              : 'bg-[#FCF9F0]/60 border-[#B6CDA2]/60'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-[#B6CDA2] text-black text-[11px] font-bold">
                                {part.label}
                              </span>
                              <span className="text-[11px] text-stone-600 font-mono-tabular">
                                {part.startSec}s – {part.endSec}s
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handlePlaySinglePart(idx);
                                }}
                                className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-800 text-white text-[11px] font-bold hover:bg-emerald-900"
                              >
                                <Play className="w-3 h-3" />
                                <span>Play Part</span>
                              </button>
                              {parts.length > 1 && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removePart(idx);
                                  }}
                                  className="p-1.5 rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50"
                                  title="Delete part"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          <div
                            dir="rtl"
                            className="font-quran text-lg sm:text-xl text-stone-900 leading-relaxed bg-white px-3 py-1.5 rounded-lg border border-[#B6CDA2]/40"
                          >
                            {part.arabicSnippet}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                            <div className="flex items-center gap-1.5 flex-wrap bg-white p-1.5 rounded-lg border border-[#B6CDA2]/50">
                              <Clock className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                              <span className="font-semibold text-stone-600">Start:</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={part.startSec}
                                onChange={(e) =>
                                  updatePart(idx, { startSec: Math.max(0, Number(e.target.value) || 0) })
                                }
                                className="w-12 px-1 py-0.5 border border-[#B6CDA2] rounded text-center font-mono-tabular"
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updatePart(idx, {
                                    startSec: Number(Math.max(0, currentPlaySec).toFixed(2)),
                                  });
                                }}
                                className="px-1.5 py-0.5 rounded bg-[#EEF4DF] border border-[#B6CDA2] font-bold hover:bg-[#B6CDA2]/60"
                              >
                                Now
                              </button>
                              <span className="font-semibold text-stone-600 ml-1">End:</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={part.endSec}
                                onChange={(e) =>
                                  updatePart(idx, { endSec: Math.max(0, Number(e.target.value) || 0) })
                                }
                                className="w-12 px-1 py-0.5 border border-[#B6CDA2] rounded text-center font-mono-tabular"
                              />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updatePart(idx, {
                                    endSec: Number(Math.max(part.startSec + 0.25, currentPlaySec).toFixed(2)),
                                  });
                                }}
                                className="px-1.5 py-0.5 rounded bg-[#EEF4DF] border border-[#B6CDA2] font-bold hover:bg-[#B6CDA2]/60"
                              >
                                Now
                              </button>
                            </div>

                            <div className="flex items-center gap-1 flex-wrap bg-white p-1.5 rounded-lg border border-[#B6CDA2]/50">
                              <Repeat className="w-3.5 h-3.5 text-emerald-800 shrink-0" />
                              {PART_REPEAT_PRESETS.map((rc) => (
                                <button
                                  key={String(rc)}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updatePart(idx, { repeatCount: rc });
                                  }}
                                  className={`px-1.5 py-0.5 rounded border font-bold ${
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
                                className="w-10 px-1 py-0.5 border border-[#B6CDA2] rounded text-center font-mono-tabular"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {parts.length > 0 && (
                  <div className="pt-2 border-t border-stone-200 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      placeholder="Preset name (e.g. Surah Al-Kahf 3 Parts)"
                      className="flex-1 min-w-[160px] min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleSavePreset}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#B6CDA2] text-black text-xs font-bold hover:bg-[#a3be8c]"
                    >
                      <BookmarkCheck className="w-3.5 h-3.5" />
                      <span>Save Preset</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* RIGHT COLUMN: Personal My Voice Recording (with Direct Prev/Next Ayah right inside!) + Presets */}
        <div className="space-y-3 min-w-0">
          <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200">
              <h3 className="text-sm font-bold text-stone-900 flex items-center gap-1.5">
                <Mic className="w-4 h-4 text-emerald-800" />
                <span>My Voice · تسجيل صوتي</span>
              </h3>

              {/* Direct Prev / Next Ayah right inside Voice Recorder (Zero scroll up!) */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleStepAyah(-1)}
                  className="min-h-[36px] px-2 py-1 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-bold hover:bg-[#B6CDA2]/30 inline-flex items-center gap-0.5"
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
                  className="min-h-[36px] px-2 py-1 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-bold hover:bg-[#B6CDA2]/30 inline-flex items-center gap-0.5"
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
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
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
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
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
              className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0]"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={startOrStopRecordingVoice}
                className={`min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-bold text-white ${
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
                className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#B6CDA2] bg-[#FCF9F0] font-bold hover:bg-[#B6CDA2]/25"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Clip</span>
              </button>
            </div>

            {recordedPreviewUrl && (
              <div className="p-2.5 rounded-xl bg-[#EEF4DF] border border-[#B6CDA2] space-y-2">
                <audio controls src={recordedPreviewUrl} className="w-full h-8" />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveVoiceMapping}
                    className="flex-1 min-h-[40px] py-1.5 px-3 rounded-lg bg-emerald-800 text-white font-bold hover:bg-emerald-900 inline-flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Save for {activeAyahLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStepAyah(1)}
                    className="min-h-[40px] px-3 py-1.5 rounded-lg border border-emerald-800 bg-white text-emerald-950 font-bold hover:bg-[#B6CDA2]/40"
                  >
                    Next Ayah ›
                  </button>
                </div>
              </div>
            )}

            {voiceStatusMsg && (
              <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-950 font-medium flex items-center justify-between gap-2">
                <span>{voiceStatusMsg}</span>
                <button
                  type="button"
                  onClick={() => handleStepAyah(1)}
                  className="px-2 py-0.5 rounded bg-emerald-800 text-white font-bold shrink-0"
                >
                  Next Ayah ›
                </button>
              </div>
            )}

            <div className="pt-2 border-t border-stone-200 space-y-1.5 max-h-[210px] overflow-y-auto custom-scrollbar">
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
                    className="p-2 rounded-lg bg-[#FCF9F0] border border-[#B6CDA2]/60 flex items-center justify-between gap-2"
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
                        className="p-1.5 rounded-lg bg-emerald-800 text-white hover:bg-emerald-900"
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
                        className="p-1.5 rounded-lg bg-white border border-red-200 text-red-700 hover:bg-red-50"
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
            <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-2 text-xs">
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
                      className="text-left min-w-0 flex-1"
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
                            stopPlayback();
                            onUsePresetInMushaf(p);
                          }}
                          className="px-2 py-1 rounded border border-emerald-700 bg-[#EEF4DF] text-emerald-950 font-bold text-[10.5px] hover:bg-[#B6CDA2]"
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
                        className="p-1 rounded border border-red-200 bg-white text-red-700 hover:bg-red-50"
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
      </div>

      {/* Compact Sticky Docked Studio Control Bar (Zero Scrolling Back Up Needed!) */}
      <div className="sticky bottom-2 z-30 rounded-2xl border-2 border-emerald-800 bg-[#FCF9F0]/95 backdrop-blur-md shadow-2xl px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={isPlayingSeq ? stopPlayback : handlePlayFullTrackWithCursor}
            disabled={!sourceAudioUrl}
            className={`min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-white disabled:opacity-40 ${
              isPlayingSeq ? 'bg-red-700 hover:bg-red-800' : 'bg-emerald-800 hover:bg-emerald-900'
            }`}
          >
            {isPlayingSeq ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlayingSeq ? `Stop (${formatSec(currentPlaySec)})` : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={handleLiveCutAtPlayhead}
            disabled={!sourceAudioUrl}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-800 bg-[#EEF4DF] text-emerald-950 font-bold hover:bg-[#B6CDA2] disabled:opacity-40"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span>
              {scopeType !== 'ayah' && divisionMethod === 'ayah-by-ayah'
                ? 'Mark Ayah End'
                : 'Cut Here'}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleStepAyah(-1)}
            className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-[#B6CDA2] bg-white font-bold text-stone-800 hover:bg-[#B6CDA2]/30 inline-flex items-center gap-1"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Prev Ayah</span>
          </button>
          <span className="font-mono-tabular font-bold px-2 text-emerald-950 text-[11px]">
            {activeAyahLabel}
          </span>
          <button
            type="button"
            onClick={() => handleStepAyah(1)}
            className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-[#B6CDA2] bg-white font-bold text-stone-800 hover:bg-[#B6CDA2]/30 inline-flex items-center gap-1"
          >
            <span>Next Ayah</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          {parts.length > 0 && onUsePresetInMushaf && (
            <button
              type="button"
              onClick={handleUseInMushafNow}
              className="min-h-[40px] px-2.5 py-1.5 rounded-xl border-2 border-emerald-800 bg-[#EEF4DF] font-bold text-emerald-950 hover:bg-[#B6CDA2] inline-flex items-center gap-1"
              title="Open and use these divided parts in the Mushaf Reciter player"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Use in Mushaf</span>
              <span className="sm:hidden">Mushaf</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
