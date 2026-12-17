import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Play,
  Pause,
  RotateCcw,
  Flag,
  Award,
  BookOpen,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  Plus,
  Undo2,
  Loader2,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  countOnesInMask,
  QuarterMaskMap,
  saveLocalRevisionMasks,
  syncRevisionQuarterToCloud,
} from '../utils/cloudSyncStore';

interface HizbRevisionViewProps {
  revisionMasks: QuarterMaskMap;
  onChangeRevisionMasks: (next: QuarterMaskMap) => void;
  firebaseUser: User | null;
  onJumpToMushafPage: (pageNumber: number, ayahKey?: string) => void;
}

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'] as const;
const ROWS = [0, 1, 2, 3, 4] as const;

interface QuarterMeta {
  quarterNumber: number;
  juz: number;
  hizb: number;
  quarterInHizb: number;
  verseKey: string;
  surah: number;
  ayah: number;
  pageNumber: number;
}

function playGentleChime(kind: 'tap' | 'row' | 'mastered') {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs =
      kind === 'mastered'
        ? [523.25, 659.25, 783.99, 1046.5]
        : kind === 'row'
        ? [523.25, 659.25, 783.99]
        : [587.33];

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.06);
      gain.gain.setValueAtTime(0.06, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.24);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 600);
  } catch {
    // ignore Web Audio blocks
  }
}

function formatStopwatch(ms: number): string {
  const totalTenths = Math.floor(ms / 100);
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const secs = totalSec % 60;
  const mins = Math.floor(totalSec / 60) % 60;
  const hrs = Math.floor(totalSec / 3600);
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${mm}:${ss}.${tenths}` : `${mm}:${ss}.${tenths}`;
}

function getQuarterBadgeArabic(qInHizb: number): string {
  if (qInHizb === 1) return 'بداية الحزب · ١/٤';
  if (qInHizb === 2) return 'ربع الحزب · ٢/٤';
  if (qInHizb === 3) return 'نصف الحزب · ٣/٤';
  return 'ثلاثة أرباع الحزب · ٤/٤';
}

export const HizbRevisionView: React.FC<HizbRevisionViewProps> = ({
  revisionMasks,
  onChangeRevisionMasks,
  firebaseUser,
  onJumpToMushafPage,
}) => {
  // Live Clock state (top of workspace)
  const [nowDate, setNowDate] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNowDate(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Precision Stopwatch state
  const [swRunning, setSwRunning] = useState(false);
  const [swElapsedMs, setSwElapsedMs] = useState(0);
  const [swLaps, setSwLaps] = useState<number[]>([]);
  const swStartEpochRef = useRef<number>(0);

  useEffect(() => {
    if (!swRunning) return;
    swStartEpochRef.current = performance.now() - swElapsedMs;
    const id = window.setInterval(() => {
      setSwElapsedMs(performance.now() - swStartEpochRef.current);
    }, 80);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swRunning]);

  // Quarter-Hizb selection & filters (1..240)
  const [selectedJuzFilter, setSelectedJuzFilter] = useState<number | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'IN_PROGRESS' | 'MASTERED'>('ALL');
  const [activeQuarter, setActiveQuarter] = useState<number>(1);
  const [showDirectoryAndFilters, setShowDirectoryAndFilters] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('bayan_revision_show_filters_v1') === '1';
    } catch {
      return false;
    }
  });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [celebrationBanner, setCelebrationBanner] = useState<string | null>(null);
  const [isMaximized, setIsMaximized] = useState(false);
  const [quarterMeta, setQuarterMeta] = useState<QuarterMeta | null>(null);
  const [loadingQuarterMeta, setLoadingQuarterMeta] = useState(false);

  const toggleDirectoryAndFilters = () => {
    setShowDirectoryAndFilters((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('bayan_revision_show_filters_v1', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  // Fetch exact Quran page/ayah coordinate for the active 1/4 Hizb
  useEffect(() => {
    let cancelled = false;
    setLoadingQuarterMeta(true);
    fetch(`/api/hizb-quarters/${activeQuarter}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: QuarterMeta | null) => {
        if (!cancelled) {
          setQuarterMeta(d);
          setLoadingQuarterMeta(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadingQuarterMeta(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeQuarter]);

  // Precompute all 240 Quarter-Hizb summaries
  const allQuarters = useMemo(() => {
    return Array.from({ length: 240 }, (_, i) => {
      const q = i + 1;
      const juz = Math.ceil(q / 8);
      const hizb = Math.ceil(q / 4);
      const qInHizb = ((q - 1) % 4) + 1;
      const mask = revisionMasks[q] || '0'.repeat(50);
      const doneCount = countOnesInMask(mask);
      return { q, juz, hizb, qInHizb, mask, doneCount };
    });
  }, [revisionMasks]);

  const filteredQuarters = useMemo(() => {
    return allQuarters.filter((item) => {
      if (selectedJuzFilter !== 'ALL' && item.juz !== selectedJuzFilter) return false;
      if (statusFilter === 'MASTERED' && item.doneCount < 50) return false;
      if (statusFilter === 'IN_PROGRESS' && (item.doneCount === 0 || item.doneCount >= 50)) return false;
      return true;
    });
  }, [allQuarters, selectedJuzFilter, statusFilter]);

  const globalStats = useMemo(() => {
    let totalReps = 0;
    let masteredCount = 0;
    let startedCount = 0;
    for (const item of allQuarters) {
      totalReps += item.doneCount;
      if (item.doneCount >= 50) masteredCount++;
      if (item.doneCount > 0) startedCount++;
    }
    return { totalReps, masteredCount, startedCount };
  }, [allQuarters]);

  const activeMask = useMemo(() => {
    const raw = revisionMasks[activeQuarter];
    return raw && /^[01]{50}$/.test(raw) ? raw : '0'.repeat(50);
  }, [revisionMasks, activeQuarter]);

  const activeDoneCount = useMemo(() => countOnesInMask(activeMask), [activeMask]);

  const commitMaskChange = (qNum: number, nextMask: string) => {
    const nextMap: QuarterMaskMap = { ...revisionMasks, [qNum]: nextMask };
    onChangeRevisionMasks(nextMap);
    saveLocalRevisionMasks(nextMap);
    if (firebaseUser) {
      syncRevisionQuarterToCloud(firebaseUser, qNum, nextMask).catch(() => {});
    }
  };

  const toggleBox = (idx: number) => {
    const chars = activeMask.split('');
    const turningOn = chars[idx] !== '1';
    chars[idx] = turningOn ? '1' : '0';
    const nextMask = chars.join('');
    commitMaskChange(activeQuarter, nextMask);

    if (turningOn) {
      const nextDone = countOnesInMask(nextMask);
      const rowStart = Math.floor(idx / 10) * 10;
      const rowComplete = chars.slice(rowStart, rowStart + 10).every((c) => c === '1');
      if (nextDone === 50) {
        if (soundEnabled) playGentleChime('mastered');
        setCelebrationBanner(`1/4 Hizb #${activeQuarter} Complete (50/50)! حِفظٌ مُتقن`);
      } else if (rowComplete) {
        if (soundEnabled) playGentleChime('row');
        setCelebrationBanner(`Row ${Math.floor(idx / 10) + 1} (10×) Done! Keep going!`);
      } else {
        if (soundEnabled) playGentleChime('tap');
        setCelebrationBanner(null);
      }
    } else {
      setCelebrationBanner(null);
    }
  };

  const markNextBox = () => {
    const firstZero = activeMask.indexOf('0');
    if (firstZero >= 0) {
      toggleBox(firstZero);
    }
  };

  const undoLastBox = () => {
    const lastOne = activeMask.lastIndexOf('1');
    if (lastOne >= 0) {
      toggleBox(lastOne);
    }
  };

  const markRowComplete = (rowIdx: number) => {
    const chars = activeMask.split('');
    const start = rowIdx * 10;
    const allAlreadyOn = chars.slice(start, start + 10).every((c) => c === '1');
    for (let c = start; c < start + 10; c++) {
      chars[c] = allAlreadyOn ? '0' : '1';
    }
    const nextMask = chars.join('');
    commitMaskChange(activeQuarter, nextMask);
    if (!allAlreadyOn) {
      const nextDone = countOnesInMask(nextMask);
      if (soundEnabled) playGentleChime(nextDone === 50 ? 'mastered' : 'row');
      setCelebrationBanner(
        nextDone === 50
          ? `1/4 Hizb #${activeQuarter} Complete (50/50)! حِفظٌ مُتقن`
          : `Row ${rowIdx + 1} (10×) Marked Done!`
      );
    }
  };

  const activeJuz = Math.ceil(activeQuarter / 8);
  const activeHizb = Math.ceil(activeQuarter / 4);
  const activeQInHizb = ((activeQuarter - 1) % 4) + 1;

  return (
    <div
      className={`${
        isMaximized ? 'fixed inset-2 sm:inset-4 z-[80] overflow-y-auto' : 'w-full relative z-10'
      } rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 shadow-2xl p-2.5 sm:p-4 space-y-2.5`}
    >
      {/* Top Clock & Stopwatch Strip (Directly Above 5x10 Table) */}
      <div className="rounded-xl border-2 border-[#B6CDA2] bg-white p-2.5 sm:p-3 flex flex-wrap items-center justify-between gap-2.5">
        {/* Current Time */}
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#EEF4DF] border border-[#B6CDA2] flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4 text-emerald-800" />
          </div>
          <div>
            <div className="font-mono-tabular text-lg sm:text-xl font-bold text-stone-900 leading-none">
              {nowDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
            <div className="text-[10.5px] text-stone-600 mt-0.5">
              {nowDate.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
            </div>
          </div>
        </div>

        {/* Stopwatch Controls */}
        <div className="flex flex-wrap items-center gap-1.5 bg-[#FCF9F0] border border-[#B6CDA2] rounded-xl px-2.5 py-1.5">
          <div className="mr-1">
            <span className="block text-[9px] font-bold uppercase tracking-wider text-stone-500">
              Timer
            </span>
            <span className="font-mono-tabular text-base sm:text-lg font-bold text-emerald-950">
              {formatStopwatch(swElapsedMs)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setSwRunning((r) => !r)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold text-white transition-colors ${
              swRunning ? 'bg-amber-700 hover:bg-amber-800' : 'bg-emerald-800 hover:bg-emerald-900'
            }`}
          >
            {swRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{swRunning ? 'Stop' : swElapsedMs > 0 ? 'Resume' : 'Start'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (swElapsedMs > 0) setSwLaps((prev) => [swElapsedMs, ...prev.slice(0, 4)]);
            }}
            disabled={swElapsedMs <= 0}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-[#B6CDA2] bg-white text-xs font-bold text-stone-800 hover:bg-[#B6CDA2]/25 disabled:opacity-40"
          >
            <Flag className="w-3.5 h-3.5" />
            <span>Lap</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSwRunning(false);
              setSwElapsedMs(0);
              setSwLaps([]);
            }}
            className="p-1.5 rounded-lg border border-[#B6CDA2] bg-white text-stone-700 hover:bg-red-50 hover:text-red-700"
            title="Reset stopwatch"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {swLaps.length > 0 && (
            <div className="flex items-center gap-1.5 pl-1.5 border-l border-[#B6CDA2]/50 text-[10.5px] font-mono-tabular text-stone-600">
              {swLaps.slice(0, 3).map((lap, i) => (
                <span key={i}>#{swLaps.length - i} {formatStopwatch(lap)}</span>
              ))}
            </div>
          )}
        </div>

        {/* Filters Toggle, Sound & Maximize */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleDirectoryAndFilters}
            title={showDirectoryAndFilters ? 'Hide Juz filters & quarter list' : 'Show Juz filters & 240 quarters'}
            className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-bold transition-colors ${
              showDirectoryAndFilters
                ? 'bg-[#B6CDA2] border-emerald-800 text-stone-900'
                : 'bg-[#FCF9F0] border-[#B6CDA2] text-stone-800 hover:bg-[#B6CDA2]/25'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{showDirectoryAndFilters ? 'Hide Filters' : 'Filters'}</span>
          </button>
          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            title={soundEnabled ? 'Mute chime' : 'Enable chime'}
            className="p-2 rounded-xl border border-[#B6CDA2] bg-[#FCF9F0] text-stone-700 hover:bg-[#B6CDA2]/25"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-800" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setIsMaximized((m) => !m)}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl border border-[#B6CDA2] bg-[#FCF9F0] text-xs font-bold hover:bg-[#B6CDA2]/25"
          >
            {isMaximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span className="hidden sm:inline">{isMaximized ? 'Restore' : 'Maximize'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Summary Banner (Hidden by default so Timer sits directly above Table) */}
      {showDirectoryAndFilters && (
        <div className="rounded-xl border border-[#B6CDA2] bg-[#EEF4DF] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold text-emerald-950 flex items-center gap-1.5">
              <Award className="w-4 h-4 text-amber-700" />
              <span>1/4 Hizb 50× Tracker</span>
            </span>
            <span className="font-mono-tabular text-stone-700">
              Mastered: <strong>{globalStats.masteredCount}/240</strong>
            </span>
            <span className="font-mono-tabular text-stone-700">
              Reps: <strong>{globalStats.totalReps.toLocaleString()}</strong> / 12,000
            </span>
          </div>

          <div className="text-[11px] text-stone-700">
            {firebaseUser ? 'Cloud Sync Active' : 'Saved Locally'}
          </div>
        </div>
      )}

      {/* Main Split: Collapsible Directory (Left) | 5x10 Roman Numerals Table (Full-width when hidden) */}
      <div
        className={`grid gap-3 items-start ${
          showDirectoryAndFilters
            ? 'grid-cols-1 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)]'
            : 'grid-cols-1'
        }`}
      >
        {/* Collapsible 240 Quarter-Hizb Directory & Filters */}
        {showDirectoryAndFilters && (
          <div className="rounded-2xl border border-[#B6CDA2] bg-white p-2.5 space-y-2">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="block text-[10px] font-bold text-stone-500 mb-0.5">Filter by Juz</label>
                <select
                  value={selectedJuzFilter}
                  onChange={(e) =>
                    setSelectedJuzFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
                  }
                  className="w-full px-2 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-semibold"
                >
                  <option value="ALL">All 30 Juz (240)</option>
                  {Array.from({ length: 30 }, (_, i) => i + 1).map((j) => (
                    <option key={j} value={j}>
                      Juz {j} (Q{(j - 1) * 8 + 1}–{j * 8})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-stone-500 mb-0.5">Filter Status</label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'IN_PROGRESS' | 'MASTERED')}
                  className="w-full px-2 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-semibold"
                >
                  <option value="ALL">All Quarters</option>
                  <option value="IN_PROGRESS">In Progress</option>
                  <option value="MASTERED">50/50 Mastered</option>
                </select>
              </div>
            </div>

            <div className="max-h-[340px] overflow-y-auto custom-scrollbar space-y-1.5 pr-1">
              {filteredQuarters.map((item) => {
                const isSelected = item.q === activeQuarter;
                const isDone = item.doneCount >= 50;
                return (
                  <button
                    key={item.q}
                    type="button"
                    onClick={() => {
                      setActiveQuarter(item.q);
                      setCelebrationBanner(null);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-xl border transition-all flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'bg-[#B6CDA2]/45 border-emerald-800 shadow-xs'
                        : isDone
                        ? 'bg-emerald-50/70 border-emerald-300 hover:bg-emerald-50'
                        : 'bg-[#FCF9F0] border-[#B6CDA2]/50 hover:bg-[#B6CDA2]/20'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-stone-900 flex items-center gap-1.5">
                        <span className="font-mono-tabular">#{item.q}</span>
                        <span>·</span>
                        <span>Hizb {item.hizb} (Q{item.qInHizb}/4)</span>
                      </div>
                      <div className="text-[10.5px] text-stone-600">
                        Juz {item.juz} · {getQuarterBadgeArabic(item.qInHizb)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`font-mono-tabular text-xs font-bold ${
                          isDone ? 'text-emerald-800' : 'text-stone-700'
                        }`}
                      >
                        {item.doneCount}/50
                      </span>
                      <div className="w-14 h-1.5 rounded-full bg-stone-200 overflow-hidden mt-0.5">
                        <div
                          className={`h-full transition-all ${isDone ? 'bg-emerald-700' : 'bg-[#7EA364]'}`}
                          style={{ width: `${(item.doneCount / 50) * 100}%` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* RIGHT / FULL-WIDTH: Gamified 5 x 10 Roman Numerals Table Directly Below Timer */}
        <div className="rounded-2xl border-2 border-[#B6CDA2] bg-white p-3 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-[#B6CDA2]/50">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] overflow-hidden shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveQuarter((q) => Math.max(1, q - 1));
                      setCelebrationBanner(null);
                    }}
                    disabled={activeQuarter <= 1}
                    className="p-1.5 hover:bg-[#B6CDA2]/30 disabled:opacity-40"
                    title="Previous 1/4 Hizb"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2 text-xs font-mono-tabular font-bold text-emerald-950">
                    Q #{activeQuarter}/240
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveQuarter((q) => Math.min(240, q + 1));
                      setCelebrationBanner(null);
                    }}
                    disabled={activeQuarter >= 240}
                    className="p-1.5 hover:bg-[#B6CDA2]/30 disabled:opacity-40"
                    title="Next 1/4 Hizb"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="text-sm sm:text-base font-bold text-stone-900">
                  Hizb {activeHizb} ({activeQInHizb}/4) · Juz {activeJuz}
                </div>
              </div>
              <div className="text-xs text-stone-600 flex flex-wrap items-center gap-2 mt-0.5">
                <span>{getQuarterBadgeArabic(activeQInHizb)}</span>
                {loadingQuarterMeta ? (
                  <span className="inline-flex items-center gap-1 text-stone-500">
                    <Loader2 className="w-3 h-3 animate-spin" /> Loading coordinate…
                  </span>
                ) : quarterMeta ? (
                  <span className="font-mono-tabular text-emerald-900 font-semibold">
                    Starts at {quarterMeta.verseKey} (Page {quarterMeta.pageNumber})
                  </span>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {quarterMeta && (
                <button
                  type="button"
                  onClick={() => onJumpToMushafPage(quarterMeta.pageNumber, quarterMeta.verseKey)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#B6CDA2] bg-[#FCF9F0] text-xs font-bold text-emerald-950 hover:bg-[#B6CDA2]/30"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Open Page {quarterMeta.pageNumber}</span>
                </button>
              )}

              <button
                type="button"
                onClick={markNextBox}
                disabled={activeDoneCount >= 50}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-800 text-white text-xs font-bold hover:bg-emerald-900 disabled:opacity-40 active:scale-[0.98] transition-transform"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+1 Mark Next</span>
              </button>

              <button
                type="button"
                onClick={undoLastBox}
                disabled={activeDoneCount <= 0}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[#B6CDA2] bg-white text-xs font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-40"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>Undo</span>
              </button>
            </div>
          </div>

          {/* Progress Bar + Gamified Feedback Banner */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-emerald-950">
                Repetition Progress: <span className="font-mono-tabular">{activeDoneCount} / 50</span>
              </span>
              <span className="font-mono-tabular text-emerald-800">
                {Math.round((activeDoneCount / 50) * 100)}%
              </span>
            </div>
            <div className="w-full h-3 rounded-full bg-[#FCF9F0] border border-[#B6CDA2] overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  activeDoneCount === 50
                    ? 'bg-gradient-to-r from-emerald-700 via-emerald-600 to-amber-500'
                    : 'bg-[#7EA364]'
                }`}
                style={{ width: `${(activeDoneCount / 50) * 100}%` }}
              />
            </div>

            {celebrationBanner && (
              <div className="px-3 py-2 rounded-xl bg-[#EEF4DF] border border-emerald-600 text-xs font-bold text-emerald-950 flex items-center justify-between gap-2 animate-pulse">
                <span className="flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-amber-600" />
                  {celebrationBanner}
                </span>
                <button
                  type="button"
                  onClick={() => setCelebrationBanner(null)}
                  className="text-[11px] underline text-stone-600"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>

          {/* THE 5 × 10 ROMAN NUMERALS (I to X) REVISION TABLE */}
          <div className="overflow-x-auto pb-1">
            <div className="min-w-[540px] space-y-2">
              {ROWS.map((rowIdx) => {
                const rowStart = rowIdx * 10;
                const rowDoneCount = Array.from({ length: 10 }, (_, c) =>
                  activeMask[rowStart + c] === '1' ? 1 : 0
                ).reduce<number>((a, b) => a + b, 0);
                const rowFull = rowDoneCount === 10;

                return (
                  <div
                    key={rowIdx}
                    className={`grid grid-cols-[64px_repeat(10,minmax(0,1fr))] gap-1.5 items-center p-1.5 rounded-xl border transition-colors ${
                      rowFull
                        ? 'bg-emerald-50/90 border-emerald-400'
                        : 'bg-[#FCF9F0] border-[#B6CDA2]/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => markRowComplete(rowIdx)}
                      title="Tap to toggle entire row of 10"
                      className={`h-11 rounded-lg border text-[11px] font-bold font-mono-tabular flex flex-col items-center justify-center transition-colors ${
                        rowFull
                          ? 'bg-emerald-800 border-emerald-900 text-white'
                          : 'bg-white border-[#B6CDA2] text-stone-700 hover:bg-[#B6CDA2]/30'
                      }`}
                    >
                      <span>Row {rowIdx + 1}</span>
                      <span className="text-[9.5px] opacity-80">{rowDoneCount}/10</span>
                    </button>

                    {ROMAN_NUMERALS.map((roman, colIdx) => {
                      const flatIdx = rowStart + colIdx;
                      const isChecked = activeMask[flatIdx] === '1';

                      return (
                        <button
                          key={`${rowIdx}-${roman}`}
                          type="button"
                          onClick={() => toggleBox(flatIdx)}
                          title={`Repeat #${flatIdx + 1} (Row ${rowIdx + 1} · ${roman})`}
                          className={`relative h-11 rounded-lg border-2 font-display font-bold text-sm transition-all active:scale-95 flex items-center justify-center ${
                            isChecked
                              ? 'bg-[#B6CDA2] border-emerald-800 text-emerald-950 shadow-sm scale-[1.01]'
                              : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:border-emerald-700 hover:bg-[#EEF4DF]/60'
                          }`}
                        >
                          <span>{roman}</span>
                          {isChecked && (
                            <span className="absolute top-0.5 right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-800 text-white flex items-center justify-center">
                              <Check className="w-2.5 h-2.5" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-200 text-xs">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveQuarter((q) => Math.max(1, q - 1))}
                disabled={activeQuarter <= 1}
                className="px-3 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-bold hover:bg-[#B6CDA2]/25 disabled:opacity-40"
              >
                ← Prev 1/4 Hizb
              </button>
              <button
                type="button"
                onClick={() => setActiveQuarter((q) => Math.min(240, q + 1))}
                disabled={activeQuarter >= 240}
                className="px-3 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-bold hover:bg-[#B6CDA2]/25 disabled:opacity-40"
              >
                Next 1/4 Hizb →
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setCelebrationBanner(null);
                commitMaskChange(activeQuarter, '0'.repeat(50));
              }}
              className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold text-[11px]"
            >
              Reset 50 Boxes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
