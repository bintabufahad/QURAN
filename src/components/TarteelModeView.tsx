import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  Square,
  Eye,
  EyeOff,
  RotateCcw,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Link2,
  ExternalLink,
} from 'lucide-react';
import { QuranVerse, TarteelVerifyResponse } from '../types/quran';

// Paste Tarteel's official browser embed URL here in the future if they release one:
export const DEFAULT_TARTEEL_EMBED_URL = '';
const TARTEEL_EMBED_STORAGE_KEY = 'bayan_tarteel_embed_url_v1';

interface TarteelModeViewProps {
  verses: QuranVerse[];
  selectedAyahKey: string;
  onSelectAyahKey: (key: string) => void;
  quranFontSize?: number;
}

function normalizeArabicForMatch(raw: string): string {
  return raw
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0621-\u063A\u0641-\u064A\s]/g, '')
    .trim();
}

function wordsRoughlyMatch(expectedNorm: string, spokenNorm: string): boolean {
  if (!expectedNorm || !spokenNorm) return false;
  if (expectedNorm === spokenNorm) return true;
  if (expectedNorm.length >= 3 && (spokenNorm.includes(expectedNorm) || expectedNorm.includes(spokenNorm))) {
    return true;
  }
  // Allow 1-character small difference on longer Quranic words (e.g. Uthmani alif khanjariyah)
  const cleanExp = expectedNorm.replace(/ا/g, '');
  const cleanSpk = spokenNorm.replace(/ا/g, '');
  return cleanExp.length >= 2 && cleanExp === cleanSpk;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export const TarteelModeView: React.FC<TarteelModeViewProps> = ({
  verses,
  selectedAyahKey,
  onSelectAyahKey,
  quranFontSize = 26,
}) => {
  const [veilEnabled, setVeilEnabled] = useState(true);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [matchedIds, setMatchedIds] = useState<Set<string>>(new Set());
  const [missedIds, setMissedIds] = useState<Set<string>>(new Set());

  const [isListeningLive, setIsListeningLive] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [liveError, setLiveError] = useState<string | null>(null);

  const [isRecordingVerify, setIsRecordingVerify] = useState(false);
  const [verifyingAi, setVerifyingAi] = useState(false);
  const [verifyResult, setVerifyResult] = useState<TarteelVerifyResponse | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const [embedUrl, setEmbedUrl] = useState<string>(() => {
    if (DEFAULT_TARTEEL_EMBED_URL) return DEFAULT_TARTEEL_EMBED_URL;
    if (typeof window !== 'undefined') {
      try {
        return localStorage.getItem(TARTEEL_EMBED_STORAGE_KEY) || '';
      } catch {
        return '';
      }
    }
    return '';
  });
  const [embedDraft, setEmbedDraft] = useState(embedUrl);
  const [showEmbedConfig, setShowEmbedConfig] = useState(false);

  const recognitionRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cursorWordIdxRef = useRef(0);

  // Flatten all spoken words on current page in reading order
  const flatWords = useMemo(() => {
    const out: Array<{
      id: string;
      ayahKey: string;
      verseWordIndex: number;
      text: string;
      norm: string;
      isEnd: boolean;
      verseNumber: number;
    }> = [];

    for (const v of verses) {
      let wIdx = 0;
      for (const w of v.words) {
        if (w.char_type_name === 'word') {
          wIdx++;
          out.push({
            id: `${v.verse_key}:${wIdx}`,
            ayahKey: v.verse_key,
            verseWordIndex: wIdx,
            text: w.text_uthmani,
            norm: normalizeArabicForMatch(w.text_uthmani),
            isEnd: false,
            verseNumber: v.verse_number,
          });
        } else if (w.char_type_name === 'end') {
          out.push({
            id: `${v.verse_key}:end`,
            ayahKey: v.verse_key,
            verseWordIndex: 0,
            text: `۝${v.verse_number}`,
            norm: '',
            isEnd: true,
            verseNumber: v.verse_number,
          });
        }
      }
    }
    return out;
  }, [verses]);

  const spokenOnlyWords = useMemo(() => flatWords.filter((w) => !w.isEnd), [flatWords]);

  useEffect(() => {
    // Reset tracking cursor when page changes
    cursorWordIdxRef.current = 0;
    setMatchedIds(new Set());
    setMissedIds(new Set());
    setRevealedIds(new Set());
    setVerifyResult(null);
    setVerifyError(null);
  }, [verses]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const toggleLiveFollow = () => {
    if (isListeningLive) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListeningLive(false);
      return;
    }

    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setLiveError(
        'Live streaming speech recognition is unavailable in this browser. Use "Record & Verify Ayah" below.'
      );
      return;
    }

    setLiveError(null);
    const rec = new SpeechRec();
    rec.lang = 'ar-SA';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event: any) => {
      let fullText = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        fullText += ' ' + (event.results[i][0]?.transcript || '');
      }
      setLiveTranscript(fullText.trim());

      const spokenTokens = normalizeArabicForMatch(fullText)
        .split(/\s+/)
        .filter(Boolean);
      if (spokenTokens.length === 0) return;

      const latestToken = spokenTokens[spokenTokens.length - 1];
      const cursor = cursorWordIdxRef.current;
      // Search forward up to 5 words ahead so minor skipped word gets flagged cleanly
      for (let offset = 0; offset <= 5 && cursor + offset < spokenOnlyWords.length; offset++) {
        const candidate = spokenOnlyWords[cursor + offset];
        if (wordsRoughlyMatch(candidate.norm, latestToken)) {
          setMatchedIds((prev) => {
            const next = new Set(prev);
            next.add(candidate.id);
            return next;
          });
          setRevealedIds((prev) => {
            const next = new Set(prev);
            next.add(candidate.id);
            return next;
          });
          if (offset > 0) {
            setMissedIds((prev) => {
              const next = new Set(prev);
              for (let skip = 0; skip < offset; skip++) {
                const skipped = spokenOnlyWords[cursor + skip];
                if (skipped && !matchedIds.has(skipped.id)) {
                  next.add(skipped.id);
                  setRevealedIds((r) => new Set(r).add(skipped.id));
                }
              }
              return next;
            });
          }
          cursorWordIdxRef.current = cursor + offset + 1;
          onSelectAyahKey(candidate.ayahKey);
          break;
        }
      }
    };

    rec.onerror = (ev: any) => {
      setLiveError(
        ev?.error === 'not-allowed'
          ? 'Microphone permission denied — allow mic access to use Live Follow.'
          : `Speech recognition stopped (${ev?.error || 'error'}).`
      );
      setIsListeningLive(false);
    };

    rec.onend = () => {
      setIsListeningLive(false);
    };

    recognitionRef.current = rec;
    try {
      rec.start();
      setIsListeningLive(true);
    } catch {
      setLiveError('Could not start Arabic speech recognition.');
      setIsListeningLive(false);
    }
  };

  const toggleRecordAndVerifyAyah = async () => {
    if (isRecordingVerify && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecordingVerify(false);
      return;
    }

    setVerifyError(null);
    setVerifyResult(null);

    const activeVerse =
      verses.find((v) => v.verse_key === selectedAyahKey) || verses[0];
    if (!activeVerse) return;

    const expectedWords = activeVerse.words
      .filter((w) => w.char_type_name === 'word')
      .map((w) => w.text_uthmani);

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
            channelCount: 1,
          },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setVerifyingAi(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const res = await fetch('/api/tarteel/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64,
              mimeType: blob.type || 'audio/webm',
              expectedWords,
              ayahKey: activeVerse.verse_key,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data?.error || `HTTP ${res.status}`);
          }
          const result = data as TarteelVerifyResponse;
          setVerifyResult(result);

          setMatchedIds((prev) => {
            const next = new Set(prev);
            for (const wi of result.matchedWordIndices || []) {
              next.add(`${activeVerse.verse_key}:${wi}`);
            }
            return next;
          });
          setMissedIds((prev) => {
            const next = new Set(prev);
            for (const wi of result.missedWordIndices || []) {
              next.add(`${activeVerse.verse_key}:${wi}`);
            }
            return next;
          });
          setRevealedIds((prev) => {
            const next = new Set(prev);
            for (let i = 1; i <= expectedWords.length; i++) {
              next.add(`${activeVerse.verse_key}:${i}`);
            }
            return next;
          });
        } catch (err: any) {
          setVerifyError(err?.message || 'Verification failed');
        } finally {
          setVerifyingAi(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVerify(true);
    } catch {
      setVerifyError('Microphone access was denied or unavailable.');
    }
  };

  const resetProgress = () => {
    cursorWordIdxRef.current = 0;
    setMatchedIds(new Set());
    setMissedIds(new Set());
    setRevealedIds(new Set());
    setLiveTranscript('');
    setVerifyResult(null);
    setVerifyError(null);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
      {/* Control & Transparency Bar */}
      <div className="shrink-0 rounded-xl border border-[#B6CDA2] bg-[#EEF4DF] px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={toggleLiveFollow}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold transition-colors ${
              isListeningLive
                ? 'bg-red-700 text-white animate-pulse'
                : 'bg-emerald-800 text-white hover:bg-emerald-900'
            }`}
          >
            {isListeningLive ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            <span>{isListeningLive ? 'Stop Live Follow' : 'Live Follow (Mic)'}</span>
          </button>

          <button
            type="button"
            onClick={toggleRecordAndVerifyAyah}
            disabled={verifyingAi}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-bold border transition-colors ${
              isRecordingVerify
                ? 'bg-red-600 border-red-700 text-white animate-pulse'
                : 'bg-white border-[#B6CDA2] text-emerald-950 hover:bg-[#B6CDA2]/30'
            }`}
          >
            {verifyingAi ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isRecordingVerify ? (
              <Square className="w-3.5 h-3.5" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
            )}
            <span>
              {verifyingAi
                ? 'Checking…'
                : isRecordingVerify
                ? `Stop & Check ${selectedAyahKey}`
                : `Verify Ayah ${selectedAyahKey}`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setVeilEnabled((v) => !v)}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border font-bold text-[11px] ${
              veilEnabled
                ? 'bg-stone-900 border-stone-900 text-white'
                : 'bg-white border-[#B6CDA2] text-stone-800'
            }`}
          >
            {veilEnabled ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            <span>{veilEnabled ? 'Hifz Veil ON' : 'Veil OFF'}</span>
          </button>

          <button
            type="button"
            onClick={resetProgress}
            title="Reset revealed words"
            className="p-1.5 rounded-lg border border-[#B6CDA2] bg-white text-stone-700 hover:bg-[#B6CDA2]/20"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setShowEmbedConfig((v) => !v)}
            title="Configure future Tarteel browser embed link"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border font-bold text-[11px] ${
              embedUrl || showEmbedConfig
                ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                : 'bg-white border-[#B6CDA2] text-stone-800'
            }`}
          >
            <Link2 className="w-3 h-3" />
            <span>Embed Link</span>
          </button>
        </div>
      </div>

      {showEmbedConfig && (
        <div className="shrink-0 rounded-xl border border-[#B6CDA2] bg-white p-2.5 space-y-2 text-xs">
          <div className="text-[11px] text-stone-600">
            Paste a browser embed URL here if Tarteel releases web embedding (also configurable via <code className="font-mono text-[10px]">DEFAULT_TARTEEL_EMBED_URL</code> in code). Works responsively on mobile & tablet.
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="url"
              value={embedDraft}
              onChange={(e) => setEmbedDraft(e.target.value)}
              placeholder="https://app.tarteel.ai/..."
              className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-xs"
            />
            <button
              type="button"
              onClick={() => {
                const trimmed = embedDraft.trim();
                setEmbedUrl(trimmed);
                try {
                  localStorage.setItem(TARTEEL_EMBED_STORAGE_KEY, trimmed);
                } catch {
                  // ignore
                }
                setShowEmbedConfig(false);
              }}
              className="px-3 py-1.5 rounded-lg bg-emerald-800 text-white font-bold hover:bg-emerald-900"
            >
              Save Embed
            </button>
            {embedUrl && (
              <button
                type="button"
                onClick={() => {
                  setEmbedUrl('');
                  setEmbedDraft('');
                  try {
                    localStorage.removeItem(TARTEEL_EMBED_STORAGE_KEY);
                  } catch {
                    // ignore
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {embedUrl ? (
        <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-[#B6CDA2] bg-white overflow-hidden">
          <div className="shrink-0 px-3 py-1.5 bg-[#EEF4DF] border-b border-[#B6CDA2]/60 flex items-center justify-between gap-2 text-[11px]">
            <span className="font-bold text-emerald-950 truncate">Embedded Browser View: {embedUrl}</span>
            <a
              href={embedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-emerald-800 font-bold hover:underline shrink-0"
            >
              <span>Open</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
          <iframe
            src={embedUrl}
            title="Embedded Tasmee / Tarteel Browser View"
            allow="microphone; autoplay; fullscreen; clipboard-read; clipboard-write"
            className="w-full flex-1 min-h-[340px] border-0 touch-auto"
          />
        </div>
      ) : (
        <>
          {(liveError || verifyError) && (
            <div className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-[11px] text-amber-950 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
              <span>{liveError || verifyError}</span>
            </div>
          )}

          {liveTranscript && (
            <div
              dir="rtl"
              className="shrink-0 px-3 py-1 rounded-lg bg-white border border-[#B6CDA2] text-xs font-corpus-label text-emerald-950 truncate"
            >
              المقروء: {liveTranscript}
            </div>
          )}

          {verifyResult && (
            <div className="shrink-0 px-3 py-2 rounded-xl bg-white border border-[#B6CDA2] text-xs space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-emerald-900 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Ayah {selectedAyahKey} Accuracy: {Math.round(verifyResult.accuracyPct || 0)}%
                </span>
                <span dir="rtl" className="text-stone-600 text-[11px] truncate">
                  {verifyResult.transcript}
                </span>
              </div>
              {verifyResult.feedback && (
                <p className="text-[11px] text-stone-700">{verifyResult.feedback}</p>
              )}
            </div>
          )}

          {/* Veiled / Live-Tracked Mushaf Page */}
          <div
            dir="rtl"
            className="flex-1 min-h-0 overflow-y-auto custom-scrollbar rounded-xl border border-[#B6CDA2]/60 bg-[#FCF9F0] p-3 sm:p-4"
          >
        <div className="space-y-3">
          {verses.map((v) => {
            const isSelected = v.verse_key === selectedAyahKey;
            let wIdx = 0;
            return (
              <div
                key={v.verse_key}
                onClick={() => onSelectAyahKey(v.verse_key)}
                className={`p-2.5 rounded-xl border transition-colors ${
                  isSelected
                    ? 'bg-white border-emerald-700 shadow-xs'
                    : 'bg-white/65 border-[#B6CDA2]/45 hover:bg-white'
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-2 leading-loose">
                  {v.words.map((w) => {
                    if (w.char_type_name === 'end') {
                      return (
                        <span
                          key={w.id}
                          style={{ fontSize: `${Math.max(16, quranFontSize - 4)}px` }}
                          className="font-quran text-[#8E651C] px-1"
                        >
                          ۝{v.verse_number}
                        </span>
                      );
                    }
                    wIdx++;
                    const wid = `${v.verse_key}:${wIdx}`;
                    const isMatched = matchedIds.has(wid);
                    const isMissed = missedIds.has(wid);
                    const isVisible = !veilEnabled || revealedIds.has(wid);

                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectAyahKey(v.verse_key);
                          setRevealedIds((prev) => new Set(prev).add(wid));
                        }}
                        style={{ fontSize: `${quranFontSize}px` }}
                        className={`font-quran px-1.5 py-0.5 rounded-lg border transition-all ${
                          isMatched
                            ? 'bg-emerald-100 border-emerald-500 text-emerald-950'
                            : isMissed
                            ? 'bg-amber-100 border-amber-500 text-amber-950'
                            : isVisible
                            ? 'bg-transparent border-transparent text-stone-900 hover:bg-[#B6CDA2]/25'
                            : 'bg-[#EEF4DF] border-[#B6CDA2] text-transparent select-none hover:text-stone-500'
                        }`}
                        title={isVisible ? w.translation?.text : 'Tap to peek word'}
                      >
                        {w.text_uthmani}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
        </>
      )}
    </div>
  );
};
