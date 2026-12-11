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
  Check,
  RotateCcw,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  AyahLinguisticsResponse,
  Chapter,
  CustomVoiceMapping,
  DividedAyahPart,
  DividedAyahPreset,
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
import {
  deleteVoiceRecordingFromCloud,
  syncDivisionPresetToCloud,
  syncVoiceRecordingToCloud,
} from '../utils/cloudSyncStore';

interface AudioDivisionViewProps {
  chapters: Chapter[];
  reciters: ReciterProfile[];
  initialAyahKey?: string;
  voiceMappings: CustomVoiceMapping[];
  onVoiceMappingsChange: (next: CustomVoiceMapping[]) => void;
  firebaseUser?: User | null;
}

type RepeatChoice = number | 'inf';

interface WordTimingSegment {
  wordIndex: number;
  startSec: number;
  endSec: number;
}

const PART_REPEAT_PRESETS: RepeatChoice[] = [1, 3, 5, 10, 20, 50, 'inf'];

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

  // Build lookup of exact per-word [startSec, endSec] scaled to totalDurationSec when available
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

  // Fallback cumulative boundaries by Arabic letter weights if no word segments exist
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
      // Midpoint between end of word k and start of word k+1 avoids cutting syllables
      return Number((((prevSeg.endSec + nextSeg.startSec) / 2)).toFixed(2));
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
      repeatCount: matchPrev?.repeatCount ?? 5,
      useVoiceMappingId: matchPrev?.useVoiceMappingId,
    });
  }
  return parts;
}

export const AudioDivisionView: React.FC<AudioDivisionViewProps> = ({
  chapters,
  reciters,
  initialAyahKey = '1:1',
  voiceMappings,
  onVoiceMappingsChange,
  firebaseUser = null,
}) => {
  const [initS, initA] = initialAyahKey.split(':').map(Number);
  const [surah, setSurah] = useState<number>(initS || 1);
  const [ayah, setAyah] = useState<number>(initA || 1);
  const [reciterId, setReciterId] = useState<string>('mp3q-123');

  const [ayahData, setAyahData] = useState<AyahLinguisticsResponse | null>(null);
  const [loadingAyah, setLoadingAyah] = useState(false);

  const [wordSegments, setWordSegments] = useState<WordTimingSegment[]>([]);
  const [hasExactWordTimings, setHasExactWordTimings] = useState(false);
  const [manualBoundaryOverrides, setManualBoundaryOverrides] = useState<Record<number, number>>({});

  const [splitPoints, setSplitPoints] = useState<number[]>([]);
  const [parts, setParts] = useState<DividedAyahPart[]>([]);
  const [orderMode, setOrderMode] = useState<'sequential' | 'cumulative' | 'single'>('sequential');
  const [loopCount, setLoopCount] = useState<RepeatChoice>(1);
  const [focusedPartIdx, setFocusedPartIdx] = useState<number>(0);

  // Checked Word Boxes for Backtrack / Repeat Certain Words
  const [checkedWordIndices, setCheckedWordIndices] = useState<number[]>([]);
  const [checkedWordsRepeatCount, setCheckedWordsRepeatCount] = useState<number>(2);
  const [checkedWordsTimingMode, setCheckedWordsTimingMode] = useState<'after-parts' | 'end-of-ayah'>('after-parts');

  const [audioDuration, setAudioDuration] = useState<number>(0);
  const [ayahStartOffset, setAyahStartOffset] = useState<number>(0);
  const [currentPlaySec, setCurrentPlaySec] = useState<number>(0);
  const [activeSpokenWordIndex, setActiveSpokenWordIndex] = useState<number | null>(null);
  const [sourceAudioUrl, setSourceAudioUrl] = useState<string | null>(null);
  const sourceAudioUrlRef = useRef<string | null>(null);
  sourceAudioUrlRef.current = sourceAudioUrl;
  const [uploadedAudioName, setUploadedAudioName] = useState<string | null>(null);
  const [isPlayingSeq, setIsPlayingSeq] = useState(false);
  const [playStatus, setPlayStatus] = useState<string | null>(null);

  const [savedPresets, setSavedPresets] = useState<DividedAyahPreset[]>(() =>
    loadDividedAyahPresets()
  );
  const [presetName, setPresetName] = useState('');
  const [isMaximized, setIsMaximized] = useState(false);

  // My Voice Recording Studio state (Madd/Ghunnah preserved raw mic constraints)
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

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const voicePreviewAudioRef = useRef<HTMLAudioElement | null>(null);
  const uploadPartAudioRef = useRef<HTMLInputElement | null>(null);
  const uploadVoiceRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const seqAbortRef = useRef<boolean>(false);

  const currentChapter = chapters.find((c) => c.id === surah) || chapters[0];
  const maxAyahs = currentChapter?.verses_count || 286;

  useEffect(() => {
    if (reciters.length > 0 && !reciters.some((r) => r.id === reciterId)) {
      const preferred =
        reciters.find((r) => r.ayahAudioBaseUrl) || reciters.find((r) => r.id === 'mp3q-123') || reciters[0];
      if (preferred) setReciterId(preferred.id);
    }
  }, [reciters, reciterId]);

  useEffect(() => {
    let cancelled = false;
    setLoadingAyah(true);
    setManualBoundaryOverrides({});
    setCheckedWordIndices([]);
    setActiveSpokenWordIndex(null);

    fetch(`/api/linguistics/ayah/${surah}/${ayah}`)
      .then((r) => r.json())
      .then((json: AyahLinguisticsResponse) => {
        if (cancelled) return;
        setAyahData(json);
        const wLen = json.words?.length || 0;
        const defaultSplits = wLen >= 10 ? [Math.floor(wLen / 2)] : [];
        setSplitPoints(defaultSplits);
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
  }, [surah, ayah]);

  // Resolve synced audio URL + word-by-word QDC segment timestamps whenever surah/ayah/reciter changes
  useEffect(() => {
    if (uploadedAudioName && sourceAudioUrlRef.current?.startsWith('blob:')) return;
    let cancelled = false;
    const reciter = reciters.find((r) => r.id === reciterId) || reciters[0];
    if (!reciter) return;

    const sPad = String(surah).padStart(3, '0');
    const aPad = String(ayah).padStart(3, '0');

    const loadSourceAndWordTimings = async () => {
      const wordTimingPromise = fetch(
        `/api/recitations/word-timings/${surah}/${ayah}?reciterId=${encodeURIComponent(reciter.id)}`
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);

      let url = '';
      let startSec = 0;
      let durSec = 0;

      const wordData = await wordTimingPromise;
      if (cancelled) return;

      const qdcSegs: WordTimingSegment[] = Array.isArray(wordData?.wordSegments)
        ? wordData.wordSegments
        : [];
      setWordSegments(qdcSegs);
      setHasExactWordTimings(qdcSegs.length > 0);

      // Prefer QDC audio when reciter matches QDC segment timings directly so cut points match millisecond-for-millisecond!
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
            const tRes = await fetch(`/api/recitations/timing/${reciter.timingReadId}/${surah}`);
            const tJson = await tRes.json();
            const entry = (tJson.timings || []).find((t: any) => t.ayah === ayah);
            if (entry) {
              startSec = entry.startTimeMs / 1000;
              durSec = Math.max(0.5, (entry.endTimeMs - entry.startTimeMs) / 1000);
            }
          } catch {
            // fallback handled on metadata load
          }
        }
      }

      if (cancelled) return;
      setSourceAudioUrl(url);
      setAyahStartOffset(startSec);

      if (durSec > 0) {
        setAudioDuration(Number(durSec.toFixed(2)));
      } else {
        const probe = new Audio(url);
        probe.preload = 'metadata';
        probe.onloadedmetadata = () => {
          if (cancelled) return;
          setAudioDuration(Number((probe.duration || 0).toFixed(2)));
        };
      }
    };

    loadSourceAndWordTimings();
    return () => {
      cancelled = true;
    };
  }, [surah, ayah, reciterId, reciters, uploadedAudioName]);

  // Rebuild parts whenever words, split points, manual cuts, wordSegments, or duration updates
  useEffect(() => {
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
  }, [ayahData, splitPoints, audioDuration, wordSegments, manualBoundaryOverrides]);

  useEffect(() => {
    return () => {
      seqAbortRef.current = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      audioRef.current?.pause();
      voicePreviewAudioRef.current?.pause();
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (recordedPreviewUrl) URL.revokeObjectURL(recordedPreviewUrl);
    };
  }, [recordedPreviewUrl]);

  // Helper: map current playhead seconds to active wordIndex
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

  const stopPlayback = useCallback(() => {
    seqAbortRef.current = true;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onseeked = null;
      audioRef.current.onended = null;
    }
    setIsPlayingSeq(false);
    setPlayStatus(null);
    setActiveSpokenWordIndex(null);
  }, []);

  // Precision seeked + 16ms requestAnimationFrame playback loop (eliminates premature/late stops!)
  const playTimeWindowOnce = useCallback(
    async (startRelSec: number, endRelSec: number, voiceMappingId?: string): Promise<void> => {
      if (seqAbortRef.current) return;

      if (voiceMappingId) {
        const vm = voiceMappings.find((v) => v.id === voiceMappingId);
        if (vm) {
          const blobUrl = await getVoiceMappingAudioUrl(vm);
          if (blobUrl) {
            return new Promise<void>((resolve) => {
              const audio = new Audio(blobUrl);
              audioRef.current = audio;
              audio.onended = () => {
                URL.revokeObjectURL(blobUrl);
                resolve();
              };
              audio.onerror = () => {
                URL.revokeObjectURL(blobUrl);
                resolve();
              };
              audio.play().catch(() => resolve());
            });
          }
        }
      }

      if (!sourceAudioUrl) return;
      const absStart = ayahStartOffset + Math.max(0, startRelSec);
      const absEnd = ayahStartOffset + Math.max(startRelSec + 0.18, endRelSec);

      return new Promise<void>((resolve) => {
        let audio = audioRef.current;
        if (!audio || audio.src !== sourceAudioUrl) {
          audio = new Audio(sourceAudioUrl);
          audio.preload = 'auto';
          audioRef.current = audio;
        }

        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          if (rafRef.current) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
          if (audio) {
            audio.onseeked = null;
            audio.onended = null;
            audio.onerror = null;
            audio.onloadedmetadata = null;
          }
          resolve();
        };

        const startRafMonitor = () => {
          const tick = () => {
            if (!audio || finished) return;
            if (seqAbortRef.current) {
              audio.pause();
              finish();
              return;
            }
            const rel = Math.max(0, audio.currentTime - ayahStartOffset);
            setCurrentPlaySec(Number(rel.toFixed(2)));
            setActiveSpokenWordIndex(resolveActiveWordAtTime(rel));

            if (audio.currentTime >= absEnd - 0.025) {
              audio.pause();
              finish();
              return;
            }
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        };

        const beginAfterMetadata = () => {
          if (seqAbortRef.current || !audio || finished) {
            finish();
            return;
          }
          audio.onended = () => finish();
          audio.onerror = () => finish();

          const startPlayingAtSeek = () => {
            if (seqAbortRef.current || !audio || finished) {
              finish();
              return;
            }
            audio
              .play()
              .then(() => {
                if (!finished) startRafMonitor();
              })
              .catch(() => finish());
          };

          const needsSeek = Math.abs(audio.currentTime - absStart) > 0.06;
          if (needsSeek) {
            audio.onseeked = () => {
              if (!audio) return;
              audio.onseeked = null;
              startPlayingAtSeek();
            };
            audio.currentTime = absStart;
          } else {
            startPlayingAtSeek();
          }
        };

        if (audio.readyState >= 1) {
          beginAfterMetadata();
        } else {
          audio.onloadedmetadata = beginAfterMetadata;
        }
      });
    },
    [sourceAudioUrl, ayahStartOffset, voiceMappings, resolveActiveWordAtTime]
  );

  // Checked word boxes time window
  const checkedWordsWindow = useMemo(() => {
    const words = ayahData?.words || [];
    if (checkedWordIndices.length === 0 || words.length === 0) return null;
    const sorted = [...checkedWordIndices].sort((a, b) => a - b);
    const minW = sorted[0];
    const maxW = sorted[sorted.length - 1];
    const startIdx = words.findIndex((w) => w.wordIndex === minW);
    const endIdx = words.findIndex((w) => w.wordIndex === maxW);
    if (startIdx < 0 || endIdx < 0) return null;

    const rawParts = buildInitialPartsFromWords(
      words,
      [startIdx, endIdx + 1].filter((n) => n > 0 && n < words.length),
      audioDuration,
      wordSegments,
      manualBoundaryOverrides
    );
    const matched = rawParts.find((p) => p.wordStart <= minW && p.wordEnd >= maxW) || rawParts[0];
    if (!matched) return null;

    return {
      minW,
      maxW,
      startSec: matched.startSec,
      endSec: matched.endSec,
      arabicSnippet: words
        .slice(startIdx, endIdx + 1)
        .map((w) => w.arabicFull)
        .join(' '),
    };
  }, [checkedWordIndices, ayahData, audioDuration, wordSegments, manualBoundaryOverrides]);

  const handlePlayFullAyahWithLiveCursor = async () => {
    stopPlayback();
    seqAbortRef.current = false;
    setIsPlayingSeq(true);
    setPlayStatus('Playing full Ayah — click ✂️ Cut Here at exact stop point!');
    await playTimeWindowOnce(0, Math.max(1, audioDuration || 12));
    if (!seqAbortRef.current) {
      if (checkedWordsWindow && checkedWordsRepeatCount > 0) {
        for (let r = 1; r <= checkedWordsRepeatCount; r++) {
          if (seqAbortRef.current) break;
          setPlayStatus(
            `Repeating Checked Words ${checkedWordsWindow.minW}–${checkedWordsWindow.maxW} (${r}/${checkedWordsRepeatCount})`
          );
          await playTimeWindowOnce(checkedWordsWindow.startSec, checkedWordsWindow.endSec);
        }
      }
      setIsPlayingSeq(false);
      setPlayStatus(null);
      setActiveSpokenWordIndex(null);
    }
  };

  // Cut right where playback currently is (or right after the active word) & replay up to cut point!
  const handleLiveCutAtPlayhead = async () => {
    const words = ayahData?.words || [];
    if (words.length < 2) return;
    const cutSec = Math.max(0.25, currentPlaySec);
    const activeW = activeSpokenWordIndex || resolveActiveWordAtTime(cutSec) || words[0].wordIndex;
    const arrIdx = words.findIndex((w) => w.wordIndex === activeW);
    const splitAfterIdx = Math.max(0, Math.min(words.length - 2, arrIdx >= 0 ? arrIdx : 0));

    const prevBoundarySec = splitAfterIdx > 0 ? manualBoundaryOverrides[splitAfterIdx] ?? 0 : 0;
    toggleSplitAfterWord(splitAfterIdx, cutSec);
    setPlayStatus(`Split after Word ${splitAfterIdx + 1} at ${cutSec}s!`);

    // Replay the newly cut portion so user immediately hears the exact stop boundary!
    stopPlayback();
    seqAbortRef.current = false;
    setIsPlayingSeq(true);
    setPlayStatus(`Verifying cut segment (${prevBoundarySec}s → ${cutSec}s)`);
    await playTimeWindowOnce(prevBoundarySec, cutSec);
    if (!seqAbortRef.current) {
      setIsPlayingSeq(false);
      setPlayStatus(null);
    }
  };

  const handlePlayCheckedWords = async () => {
    if (!checkedWordsWindow) return;
    stopPlayback();
    seqAbortRef.current = false;
    setIsPlayingSeq(true);
    for (let r = 1; r <= checkedWordsRepeatCount; r++) {
      if (seqAbortRef.current) break;
      setPlayStatus(
        `Words ${checkedWordsWindow.minW}–${checkedWordsWindow.maxW} (${r}/${checkedWordsRepeatCount})`
      );
      await playTimeWindowOnce(checkedWordsWindow.startSec, checkedWordsWindow.endSec);
    }
    if (!seqAbortRef.current) {
      setIsPlayingSeq(false);
      setPlayStatus(null);
    }
  };

  const handlePlaySinglePart = async (partIdx: number) => {
    const part = parts[partIdx];
    if (!part) return;
    stopPlayback();
    seqAbortRef.current = false;
    setFocusedPartIdx(partIdx);
    setIsPlayingSeq(true);

    const reps = part.repeatCount === 'inf' ? 999 : part.repeatCount;
    for (let r = 1; r <= reps; r++) {
      if (seqAbortRef.current) break;
      setPlayStatus(
        `Playing ${part.label} (${r}/${part.repeatCount === 'inf' ? '∞' : part.repeatCount})`
      );
      await playTimeWindowOnce(part.startSec, part.endSec, part.useVoiceMappingId);
    }

    if (!seqAbortRef.current) {
      setIsPlayingSeq(false);
      setPlayStatus(null);
      setActiveSpokenWordIndex(null);
    }
  };

  const handlePlayAllParts = async () => {
    if (parts.length === 0) return;
    if (orderMode === 'single') {
      await handlePlaySinglePart(focusedPartIdx);
      return;
    }

    stopPlayback();
    seqAbortRef.current = false;
    setIsPlayingSeq(true);

    const outerLoops = loopCount === 'inf' ? 999 : loopCount;
    for (let loop = 1; loop <= outerLoops; loop++) {
      if (seqAbortRef.current) break;

      for (let pIdx = 0; pIdx < parts.length; pIdx++) {
        if (seqAbortRef.current) break;
        const part = parts[pIdx];
        setFocusedPartIdx(pIdx);
        const reps = part.repeatCount === 'inf' ? 999 : part.repeatCount;

        for (let r = 1; r <= reps; r++) {
          if (seqAbortRef.current) break;
          setPlayStatus(
            `${part.label} · ${r}/${part.repeatCount === 'inf' ? '∞' : part.repeatCount} (Cycle ${loop}/${
              loopCount === 'inf' ? '∞' : loopCount
            })`
          );
          await playTimeWindowOnce(part.startSec, part.endSec, part.useVoiceMappingId);
        }

        if (orderMode === 'cumulative' && pIdx >= 1 && !seqAbortRef.current) {
          setPlayStatus(`Connecting Parts 1–${pIdx + 1} together…`);
          await playTimeWindowOnce(parts[0].startSec, part.endSec);
        }

        if (
          checkedWordsWindow &&
          checkedWordsTimingMode === 'after-parts' &&
          !seqAbortRef.current
        ) {
          for (let wr = 1; wr <= checkedWordsRepeatCount; wr++) {
            if (seqAbortRef.current) break;
            setPlayStatus(
              `Reconnect Checked Words ${checkedWordsWindow.minW}–${checkedWordsWindow.maxW} (${wr}/${checkedWordsRepeatCount})`
            );
            await playTimeWindowOnce(checkedWordsWindow.startSec, checkedWordsWindow.endSec);
          }
        }
      }

      if (
        checkedWordsWindow &&
        checkedWordsTimingMode === 'end-of-ayah' &&
        !seqAbortRef.current
      ) {
        for (let wr = 1; wr <= checkedWordsRepeatCount; wr++) {
          if (seqAbortRef.current) break;
          setPlayStatus(
            `Replay Checked Words ${checkedWordsWindow.minW}–${checkedWordsWindow.maxW} (${wr}/${checkedWordsRepeatCount})`
          );
          await playTimeWindowOnce(checkedWordsWindow.startSec, checkedWordsWindow.endSec);
        }
      }
    }

    if (!seqAbortRef.current) {
      setIsPlayingSeq(false);
      setPlayStatus(null);
      setActiveSpokenWordIndex(null);
    }
  };

  const updatePart = (idx: number, patch: Partial<DividedAyahPart>) => {
    setParts((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const handleUploadCustomAyahAudio = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    setUploadedAudioName(file.name);
    setSourceAudioUrl(url);
    setAyahStartOffset(0);
    const probe = new Audio(url);
    probe.onloadedmetadata = () => {
      if (probe.duration) setAudioDuration(Number(probe.duration.toFixed(2)));
    };
  };

  const handleSavePreset = () => {
    if (parts.length === 0) return;
    const preset: DividedAyahPreset = {
      id: `div-${surah}-${ayah}-${Date.now()}`,
      name: presetName.trim() || `${currentChapter?.name_simple || 'Surah'} ${surah}:${ayah} (${parts.length} parts)`,
      surah,
      ayah,
      reciterId,
      orderMode,
      loopCount,
      parts,
      updatedAt: new Date().toISOString(),
    };
    const next = saveDividedAyahPreset(preset);
    setSavedPresets(next);
    setPresetName('');
    if (firebaseUser) {
      syncDivisionPresetToCloud(firebaseUser, preset).catch(() => {});
    }
  };

  const handleLoadPreset = (preset: DividedAyahPreset) => {
    stopPlayback();
    setSurah(preset.surah);
    setAyah(preset.ayah);
    setReciterId(preset.reciterId);
    setOrderMode(preset.orderMode);
    setLoopCount(preset.loopCount);
    window.setTimeout(() => {
      setParts(preset.parts);
    }, 300);
  };

  // Studio Voice Recording (Disables WebRTC noiseSuppression/autoGainControl/echoCancellation so Madd & Ghunnah NEVER gate/cutoff!)
  const startOrStopRecordingVoice = async () => {
    if (isRecordingVoice && mediaRecorderRef.current) {
      try {
        mediaRecorderRef.current.requestData();
      } catch {
        // ignore if unsupported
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
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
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
      // 200ms chunk timeslice prevents browser encoder stalling on long sustained Madd vowels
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
    setVoiceStatusMsg(`Loaded "${file.name}". Click Save Recording to bind it to text.`);
  };

  const handleSaveVoiceMapping = async () => {
    if (!recordedBlob) return;
    const words = ayahData?.words || [];
    const wStart = voiceScope === 'ayah' ? null : Math.min(voiceWordStart, voiceWordEnd);
    const wEnd = voiceScope === 'ayah' ? null : Math.max(voiceWordStart, voiceWordEnd);
    const snippet =
      wStart !== null && wEnd !== null
        ? words
            .filter((w) => w.wordIndex >= wStart && w.wordIndex <= wEnd)
            .map((w) => w.arabicFull)
            .join(' ')
        : words.map((w) => w.arabicFull).join(' ');

    const { mapping: created, all } = await saveVoiceMappingWithBlob(
      {
        label:
          voiceLabel.trim() ||
          (wStart !== null
            ? `${surah}:${ayah} (Words ${wStart}–${wEnd})`
            : `${surah}:${ayah} (Full Ayah)`),
        surah,
        ayah,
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
        extraCloudNote = res.synced ? ' + Synced to Cloud!' : ` (${res.reason})`;
      } catch {
        extraCloudNote = ' (Saved locally)';
      }
    }

    onVoiceMappingsChange(all);
    setRecordedBlob(null);
    if (recordedPreviewUrl) {
      URL.revokeObjectURL(recordedPreviewUrl);
      setRecordedPreviewUrl(null);
    }
    setVoiceLabel('');
    setVoiceStatusMsg(
      `Saved to My Voice Memory${extraCloudNote}! Select "My Voice" on Home to replay.`
    );
  };

  const handlePlayVoiceMapping = async (m: CustomVoiceMapping) => {
    const url = await getVoiceMappingAudioUrl(m);
    if (!url) return;
    if (voicePreviewAudioRef.current) voicePreviewAudioRef.current.pause();
    const audio = new Audio(url);
    voicePreviewAudioRef.current = audio;
    audio.onended = () => URL.revokeObjectURL(url);
    audio.play().catch(() => {});
  };

  const words = ayahData?.words || [];

  return (
    <div
      className={`${
        isMaximized
          ? 'fixed inset-2 sm:inset-4 z-[80] overflow-y-auto'
          : 'w-full relative z-10'
      } rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 shadow-2xl p-3 sm:p-5 space-y-4`}
    >
      {/* Top Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#B6CDA2]/60">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-stone-900 flex items-center gap-2">
            <Scissors className="w-5 h-5 text-emerald-800" />
            <span>استوديو تقسيم وتكرار الصوت · Audio Division & My Voice Replay</span>
          </h2>
          <p className="text-xs text-stone-600 mt-0.5">
            Synced word-level cuts, word repeat checkboxes for Waqf/backtracking, up to 50× part loops & Madd-safe studio recording.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsMaximized((m) => !m)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#B6CDA2] bg-white text-xs font-bold text-stone-800 hover:bg-[#B6CDA2]/25"
        >
          {isMaximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          <span>{isMaximized ? 'Restore' : 'Maximize'}</span>
        </button>
      </div>

      {/* Ayah & Audio Source Selector Row */}
      <div className="rounded-xl border border-[#B6CDA2] bg-white p-3 grid grid-cols-1 md:grid-cols-4 gap-2.5 items-end text-xs">
        <div>
          <label className="block text-[11px] font-bold text-stone-600 mb-1">Surah · السورة</label>
          <select
            value={surah}
            onChange={(e) => {
              setSurah(Number(e.target.value));
              setAyah(1);
              setUploadedAudioName(null);
            }}
            className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-semibold"
          >
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id}. {c.name_simple} ({c.name_arabic})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-stone-600 mb-1">
            Ayah (1–{maxAyahs}) · الآية
          </label>
          <select
            value={ayah}
            onChange={(e) => {
              setAyah(Number(e.target.value));
              setUploadedAudioName(null);
            }}
            className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-semibold"
          >
            {Array.from({ length: maxAyahs }, (_, i) => i + 1).map((aNum) => (
              <option key={aNum} value={aNum}>
                Ayah {surah}:{aNum}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-bold text-stone-600 mb-1">Reciter Audio Source</label>
          <select
            value={reciterId}
            onChange={(e) => {
              setUploadedAudioName(null);
              setReciterId(e.target.value);
            }}
            className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-semibold"
          >
            {reciters.map((r) => (
              <option key={r.id} value={r.id}>
                {r.arabicName || r.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={uploadPartAudioRef}
            type="file"
            accept="audio/*"
            onChange={handleUploadCustomAyahAudio}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => uploadPartAudioRef.current?.click()}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#EEF4DF] font-bold text-stone-900 hover:bg-[#B6CDA2]/50"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="truncate">{uploadedAudioName || 'Custom Audio File'}</span>
          </button>
          <span className="font-mono-tabular text-[11px] px-2 py-1.5 rounded-lg bg-[#FCF9F0] border border-[#B6CDA2] shrink-0">
            {audioDuration > 0 ? `${audioDuration}s` : '…'}
          </span>
        </div>
      </div>

      {/* Main 2-Column Studio Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,0.9fr)] gap-4">
        {/* LEFT COLUMN: Word Splitter + Word Repeat Boxes + Divided Parts Queue */}
        <div className="space-y-3">
          {/* Interactive Synced Word Splitter + Checked Word Repeat Boxes */}
          <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-emerald-950">
                  1. Split (<Scissors className="w-3.5 h-3.5 inline text-emerald-800" />) or Check Word Boxes (<Check className="w-3 h-3 inline text-emerald-800" />) to Repeat
                </div>
                <div className="text-[10.5px] text-stone-500">
                  {hasExactWordTimings
                    ? 'Exact Word-by-Word Recitation Timestamps Synced'
                    : 'Calibrated Timing — play & tap "Cut Here Now" for exact stop marks'}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={isPlayingSeq ? stopPlayback : handlePlayFullAyahWithLiveCursor}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-white ${
                    isPlayingSeq ? 'bg-red-700 hover:bg-red-800' : 'bg-emerald-800 hover:bg-emerald-900'
                  }`}
                >
                  {isPlayingSeq ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{isPlayingSeq ? `Stop (${currentPlaySec}s)` : 'Listen & Sync'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleLiveCutAtPlayhead}
                  disabled={!isPlayingSeq && currentPlaySec <= 0}
                  title="Split at exact live audio stop position & replay up to cut"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-800 bg-[#EEF4DF] text-emerald-950 text-[11px] font-bold hover:bg-[#B6CDA2] disabled:opacity-40"
                >
                  <Scissors className="w-3 h-3" />
                  <span>Cut Here Now</span>
                </button>

                {splitPoints.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSplitPoints([]);
                      setManualBoundaryOverrides({});
                    }}
                    className="text-[11px] font-semibold text-stone-600 hover:text-stone-900 underline"
                  >
                    Clear Splits
                  </button>
                )}
              </div>
            </div>

            {loadingAyah ? (
              <div className="py-6 flex items-center justify-center gap-2 text-xs text-stone-500">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                <span>Loading Ayah words & timestamps…</span>
              </div>
            ) : (
              <div
                dir="rtl"
                className="p-3 rounded-xl bg-[#FCF9F0] border border-[#B6CDA2]/60 flex flex-wrap items-center gap-y-2.5 gap-x-1 leading-loose"
              >
                {words.map((w, idx) => {
                  const splitHere = splitPoints.includes(idx + 1);
                  const isSpokenNow = activeSpokenWordIndex === w.wordIndex;
                  const isBoxChecked = checkedWordIndices.includes(w.wordIndex);

                  return (
                    <React.Fragment key={w.location}>
                      <div
                        className={`inline-flex flex-col items-center rounded-xl px-1.5 py-1 border transition-all ${
                          isSpokenNow
                            ? 'bg-amber-200 border-amber-700 ring-2 ring-amber-500 scale-[1.03]'
                            : isBoxChecked
                            ? 'bg-[#B6CDA2]/45 border-emerald-800'
                            : 'bg-white border-[#B6CDA2]/50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const seg = wordSegments.find((s) => s.wordIndex === w.wordIndex);
                            if (seg && audioDuration > 0) {
                              stopPlayback();
                              seqAbortRef.current = false;
                              setIsPlayingSeq(true);
                              const rawMax = Math.max(...wordSegments.map((x) => x.endSec), 0.1);
                              const scale = audioDuration / rawMax;
                              playTimeWindowOnce(seg.startSec * scale, seg.endSec * scale).finally(() => {
                                setIsPlayingSeq(false);
                                setActiveSpokenWordIndex(null);
                              });
                            }
                          }}
                          title="Tap word to hear this exact word slice"
                          className="font-quran text-xl sm:text-2xl text-stone-900 leading-snug"
                        >
                          {w.arabicFull}
                        </button>

                        {/* Per-word Checkbox Box for Repeat/Backtrack */}
                        <button
                          type="button"
                          onClick={() =>
                            setCheckedWordIndices((prev) =>
                              prev.includes(w.wordIndex)
                                ? prev.filter((x) => x !== w.wordIndex)
                                : [...prev, w.wordIndex]
                            )
                          }
                          title="Check word box to repeat/backtrack these words during playback"
                          className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                            isBoxChecked
                              ? 'bg-emerald-800 border-emerald-900 text-white'
                              : 'bg-[#FCF9F0] border-stone-400 text-transparent hover:border-emerald-700'
                          }`}
                        >
                          <Check className="w-2.5 h-2.5" />
                        </button>
                      </div>

                      {idx < words.length - 1 && (
                        <button
                          type="button"
                          onClick={() => toggleSplitAfterWord(idx)}
                          title={splitHere ? 'Remove split here' : 'Split Ayah right after this word'}
                          className={`p-1 rounded-full border transition-all self-center ${
                            splitHere
                              ? 'bg-emerald-800 border-emerald-900 text-white scale-110 shadow-xs'
                              : 'bg-white/70 border-[#B6CDA2]/60 text-stone-500 hover:bg-[#B6CDA2] hover:text-black'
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

            {/* Checked Word Boxes Backtrack & Repeat Controls */}
            {checkedWordsWindow && (
              <div className="rounded-xl border border-emerald-700/60 bg-[#EEF4DF] p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <div className="font-bold text-emerald-950 flex items-center gap-1.5">
                    <Repeat className="w-3.5 h-3.5" />
                    <span>
                      Checked Word Loop (Words {checkedWordsWindow.minW}–{checkedWordsWindow.maxW} · {checkedWordsWindow.startSec}s–{checkedWordsWindow.endSec}s)
                    </span>
                  </div>
                  <div dir="rtl" className="font-quran text-base text-stone-900 truncate">
                    {checkedWordsWindow.arabicSnippet}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={checkedWordsRepeatCount}
                    onChange={(e) => setCheckedWordsRepeatCount(Number(e.target.value))}
                    className="px-2 py-1 rounded-lg border border-[#B6CDA2] bg-white font-bold text-[11px]"
                  >
                    {[1, 2, 3, 5, 10].map((n) => (
                      <option key={n} value={n}>
                        Repeat {n}×
                      </option>
                    ))}
                  </select>

                  <select
                    value={checkedWordsTimingMode}
                    onChange={(e) =>
                      setCheckedWordsTimingMode(e.target.value as 'after-parts' | 'end-of-ayah')
                    }
                    className="px-2 py-1 rounded-lg border border-[#B6CDA2] bg-white font-semibold text-[11px]"
                  >
                    <option value="after-parts">Replay after each Part</option>
                    <option value="end-of-ayah">Replay at end of Ayah</option>
                  </select>

                  <button
                    type="button"
                    onClick={handlePlayCheckedWords}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-800 text-white text-[11px] font-bold hover:bg-emerald-900"
                  >
                    <Play className="w-3 h-3" />
                    <span>Play Checked</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCheckedWordIndices([])}
                    className="p-1 rounded-lg border border-[#B6CDA2] bg-white text-stone-600 hover:text-red-700"
                    title="Clear checked words"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Playback Controls & Divided Parts List */}
          <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-200 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-stone-700">Order:</span>
                {(
                  [
                    { id: 'sequential', label: 'Sequential' },
                    { id: 'cumulative', label: 'Hifz Cumulative (1, 2, 1-2…)' },
                    { id: 'single', label: 'Single Part Only' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setOrderMode(mode.id)}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-bold ${
                      orderMode === mode.id
                        ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                        : 'bg-[#FCF9F0] border-[#B6CDA2]/60 text-stone-700'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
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

            {/* Play Full Division Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={isPlayingSeq ? stopPlayback : handlePlayAllParts}
                disabled={parts.length === 0}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white shadow-xs transition-colors ${
                  isPlayingSeq
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-emerald-800 hover:bg-emerald-900'
                }`}
              >
                {isPlayingSeq ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>
                  {isPlayingSeq ? 'Stop Division Playback' : `Play All ${parts.length} Part(s)`}
                </span>
              </button>

              {playStatus && (
                <span className="text-xs font-semibold text-emerald-900 bg-[#EEF4DF] px-2.5 py-1 rounded-lg border border-[#B6CDA2] font-mono-tabular">
                  {playStatus} ({currentPlaySec}s)
                </span>
              )}
            </div>

            {/* Individual Parts Cards */}
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto custom-scrollbar pr-1">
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
                          Words {part.wordStart}–{part.wordEnd}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlaySinglePart(idx);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-800 text-white text-[11px] font-bold hover:bg-emerald-900"
                        >
                          <Play className="w-3 h-3" />
                          <span>Play Part</span>
                        </button>
                      </div>
                    </div>

                    <div
                      dir="rtl"
                      className="font-quran text-xl text-stone-900 leading-relaxed bg-white px-3 py-1.5 rounded-lg border border-[#B6CDA2]/40"
                    >
                      {part.arabicSnippet}
                    </div>

                    {/* Timing + Personal Voice + Up to 50x Repeat Row */}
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
                          onClick={() =>
                            updatePart(idx, {
                              startSec: Number(Math.max(0, currentPlaySec).toFixed(2)),
                            })
                          }
                          title="Capture current playing time as Start"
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
                          onClick={() =>
                            updatePart(idx, {
                              endSec: Number(Math.max(part.startSec + 0.25, currentPlaySec).toFixed(2)),
                            })
                          }
                          title="Capture current playing time as End"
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
                            onClick={() => updatePart(idx, { repeatCount: rc })}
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

                    {voiceMappings.length > 0 && (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="font-semibold text-stone-600 shrink-0">Voice override:</span>
                        <select
                          value={part.useVoiceMappingId || ''}
                          onChange={(e) =>
                            updatePart(idx, { useVoiceMappingId: e.target.value || undefined })
                          }
                          className="flex-1 px-2 py-1 rounded border border-[#B6CDA2] bg-white"
                        >
                          <option value="">Use Selected Reciter Timing</option>
                          {voiceMappings.map((vm) => (
                            <option key={vm.id} value={vm.id}>
                              🎙️ {vm.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Save Division Preset Bar */}
            <div className="pt-2 border-t border-stone-200 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Preset name (e.g. Ayah Al-Kursi 3 Parts × 20)"
                className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-xs"
              />
              <button
                type="button"
                onClick={handleSavePreset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#B6CDA2] text-black text-xs font-bold hover:bg-[#a3be8c]"
              >
                <BookmarkCheck className="w-3.5 h-3.5" />
                <span>Save Division Preset</span>
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Personal "My Voice Memory" + Saved Division Presets */}
        <div className="space-y-3">
          {/* Record / Upload Voice Linked to Selected Words / Ayah */}
          <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-3 text-xs">
            <div>
              <h3 className="text-sm font-bold text-stone-900 flex items-center gap-1.5">
                <Mic className="w-4 h-4 text-emerald-800" />
                <span>سجّل صوتك واحفظه للنص · My Voice Memory</span>
              </h3>
              <p className="text-[11px] text-stone-600 mt-0.5">
                Studio mic mode preserves stretched Madd vowels &amp; Ghunnah without browser noise-gate cutoffs.
              </p>
            </div>

            {/* Madd/Ghunnah Raw Audio Preservation Toggle */}
            <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#EEF4DF] border border-[#B6CDA2]/70 cursor-pointer text-[11px]">
              <input
                type="checkbox"
                checked={preserveMaddRawMic}
                onChange={(e) => setPreserveMaddRawMic(e.target.checked)}
                className="rounded border-[#B6CDA2] text-emerald-800"
              />
              <span className="font-semibold text-emerald-950">
                Preserve Madd &amp; Ghunnah (Raw Studio Mic — Disables Noise Gate)
              </span>
            </label>

            {/* Target Scope: Full Ayah vs Selected Words */}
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
                Full Ayah ({surah}:{ayah})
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
                Selected Words ({voiceWordStart}–{voiceWordEnd})
              </button>
            </div>

            {voiceScope === 'words' && words.length > 0 && (
              <div className="p-2.5 rounded-xl bg-[#FCF9F0] border border-[#B6CDA2]/60 space-y-1.5">
                <div className="text-[10.5px] font-semibold text-stone-600">
                  Tap words to set highlighted phrase span:
                </div>
                <div dir="rtl" className="flex flex-wrap gap-1">
                  {words.map((w) => {
                    const lo = Math.min(voiceWordStart, voiceWordEnd);
                    const hi = Math.max(voiceWordStart, voiceWordEnd);
                    const inSpan = w.wordIndex >= lo && w.wordIndex <= hi;
                    return (
                      <button
                        key={w.location}
                        type="button"
                        onClick={() => {
                          if (w.wordIndex < voiceWordStart) {
                            setVoiceWordStart(w.wordIndex);
                          } else if (w.wordIndex > voiceWordEnd) {
                            setVoiceWordEnd(w.wordIndex);
                          } else {
                            setVoiceWordStart(w.wordIndex);
                            setVoiceWordEnd(w.wordIndex);
                          }
                        }}
                        className={`font-quran text-lg px-2 py-0.5 rounded-lg border ${
                          inSpan
                            ? 'bg-[#B6CDA2] border-emerald-800 text-stone-900 font-bold'
                            : 'bg-white border-[#B6CDA2]/50 text-stone-700'
                        }`}
                      >
                        {w.arabicFull}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <input
              type="text"
              value={voiceLabel}
              onChange={(e) => setVoiceLabel(e.target.value)}
              placeholder={`Label (optional, e.g. My ${surah}:${ayah} slow tajweed)`}
              className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0]"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={startOrStopRecordingVoice}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-white ${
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#B6CDA2] bg-[#FCF9F0] font-bold hover:bg-[#B6CDA2]/25"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Audio</span>
              </button>
            </div>

            {recordedPreviewUrl && (
              <div className="p-2.5 rounded-xl bg-[#EEF4DF] border border-[#B6CDA2] space-y-2">
                <audio controls src={recordedPreviewUrl} className="w-full h-8" />
                <button
                  type="button"
                  onClick={handleSaveVoiceMapping}
                  className="w-full py-1.5 rounded-lg bg-emerald-800 text-white font-bold hover:bg-emerald-900 inline-flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Save Recording for {surah}:{ayah}</span>
                </button>
              </div>
            )}

            {voiceStatusMsg && (
              <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-950 font-medium">
                {voiceStatusMsg}
              </div>
            )}

            {/* Saved Voice Mappings List */}
            <div className="pt-2 border-t border-stone-200 space-y-1.5 max-h-[210px] overflow-y-auto custom-scrollbar">
              <div className="text-[11px] font-bold text-stone-700">
                Saved Voice Recordings ({voiceMappings.length})
              </div>
              {voiceMappings.length === 0 ? (
                <div className="text-[11px] text-stone-500">
                  No personal recordings yet. Record above to link your voice to any Ayah or words.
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
                        title="Play your voice recording"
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
                        title="Delete recording"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Saved Division Presets */}
          {savedPresets.length > 0 && (
            <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-2 text-xs">
              <div className="font-bold text-stone-900">Saved Ayah Division Presets</div>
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
                    <button
                      type="button"
                      onClick={() => setSavedPresets(deleteDividedAyahPreset(p.id))}
                      className="p-1 rounded border border-red-200 bg-white text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
