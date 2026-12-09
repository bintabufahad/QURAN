import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Volume2,
  BookOpen,
  Search,
  Loader2,
  Maximize2,
  Minimize2,
  ArrowUpRight,
  Layers,
} from 'lucide-react';
import { Chapter, WordRootConcordanceResponse } from '../types/quran';

interface WordRootModalProps {
  surah: number;
  ayah: number;
  wordIndex: number;
  chapters: Chapter[];
  onClose: () => void;
  onJumpToOccurrence: (surah: number, ayah: number, wordIndex: number) => void;
}

export const WordRootModal: React.FC<WordRootModalProps> = ({
  surah,
  ayah,
  wordIndex,
  chapters,
  onClose,
  onJumpToOccurrence,
}) => {
  const [data, setData] = useState<WordRootConcordanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedFormFilter, setSelectedFormFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isMaximized, setIsMaximized] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSelectedFormFilter('ALL');
    setSearchQuery('');

    fetch(`/api/linguistics/word-root?surah=${surah}&ayah=${ayah}&word=${wordIndex}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((json: WordRootConcordanceResponse) => {
        if (!cancelled) {
          setData(json);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || 'Failed to load root morphology & occurrences');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [surah, ayah, wordIndex]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const playWordAudio = () => {
    const sPad = String(surah).padStart(3, '0');
    const aPad = String(ayah).padStart(3, '0');
    const wPad = String(wordIndex).padStart(3, '0');
    const url = data?.wordAudioUrl || `https://audio.qurancdn.com/wbw/${sPad}_${aPad}_${wPad}.mp3`;
    if (audioRef.current) audioRef.current.pause();
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.play().catch(() => {});
  };

  const chapterNameMap = useMemo(() => {
    const m = new Map<number, Chapter>();
    for (const c of chapters) m.set(c.id, c);
    return m;
  }, [chapters]);

  const formFilterOptions = useMemo(() => {
    if (!data?.sections) return [];
    const counts = new Map<string, number>();
    for (const sec of data.sections) {
      counts.set(sec.formLabel, (counts.get(sec.formLabel) || 0) + sec.occurrences.length);
    }
    return Array.from(counts.entries()).map(([formLabel, count]) => ({ formLabel, count }));
  }, [data]);

  const filteredSections = useMemo(() => {
    if (!data?.sections) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.sections
      .filter((sec) => selectedFormFilter === 'ALL' || sec.formLabel === selectedFormFilter)
      .map((sec) => {
        if (!q) return sec;
        const filteredOcc = sec.occurrences.filter(
          (occ) =>
            occ.translation.toLowerCase().includes(q) ||
            occ.location.includes(q) ||
            occ.targetArabic.includes(q) ||
            occ.beforeArabic.includes(q) ||
            occ.afterArabic.includes(q) ||
            (chapterNameMap.get(occ.surah)?.name_simple.toLowerCase().includes(q) ?? false)
        );
        return { ...sec, occurrences: filteredOcc };
      })
      .filter((sec) => sec.occurrences.length > 0);
  }, [data, selectedFormFilter, searchQuery, chapterNameMap]);

  const spacedRoot = data?.rootArabic ? data.rootArabic.split('').join(' ') : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${
          isMaximized
            ? 'w-full h-full rounded-2xl'
            : 'w-full max-w-3xl max-h-[88vh] rounded-2xl'
        } border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 shadow-2xl flex flex-col overflow-hidden`}
      >
        {/* Top Modal Header */}
        <div className="shrink-0 px-4 py-3 border-b border-[#B6CDA2]/60 bg-[#EEF4DF] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookOpen className="w-4 h-4 text-emerald-800 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-stone-900 truncate">
                تحليل الكلمة والجذر ومواضعها · Word Root & Quran Concordance
              </h3>
              <p className="text-[10.5px] text-stone-600 font-mono-tabular">
                Location {surah}:{ayah}:{wordIndex}
                {data?.source === 'corpus-dictionary'
                  ? ' · Quranic Arabic Corpus Dictionary'
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsMaximized((m) => !m)}
              title={isMaximized ? 'Restore modal size' : 'Maximize modal'}
              className="p-1.5 rounded-lg border border-[#B6CDA2] bg-white text-stone-700 hover:bg-[#B6CDA2]/25"
            >
              {isMaximized ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close word root modal"
              className="p-1.5 rounded-lg border border-[#B6CDA2] bg-white text-stone-700 hover:bg-red-50 hover:text-red-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3.5 sm:p-5 space-y-4">
          {loading ? (
            <div className="py-14 flex flex-col items-center justify-center gap-2 text-stone-600">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-700" />
              <span className="text-xs font-medium">
                Loading Arabic root, derived forms & all Quranic occurrences…
              </span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          ) : data ? (
            <>
              {/* Hero Word + Root + Form + Meaning Card (Al-Quran App Green-Sage Style) */}
              <div className="rounded-2xl border-2 border-[#B6CDA2] bg-white p-4 shadow-xs grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-4 items-center">
                <div className="space-y-2 order-2 sm:order-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {data.posLabel && (
                      <span className="px-2.5 py-0.5 rounded-md bg-[#EEF4DF] border border-[#B6CDA2] text-emerald-950 text-[11px] font-bold">
                        {data.posLabel}
                        {data.posArabic ? ` · ${data.posArabic}` : ''}
                      </span>
                    )}
                    {spacedRoot && (
                      <span
                        dir="rtl"
                        className="px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-300 text-amber-900 text-xs font-bold font-corpus-ar"
                      >
                        الجذر: {spacedRoot}
                      </span>
                    )}
                    {data.lemmaArabic && (
                      <span
                        dir="rtl"
                        className="px-2.5 py-0.5 rounded-md bg-stone-100 border border-stone-300 text-stone-800 text-xs font-corpus-ar"
                      >
                        الأصل: {data.lemmaArabic}
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="text-base sm:text-lg font-bold text-emerald-950">
                      {data.wbwTranslation || '—'}
                    </div>
                    {data.transliteration && (
                      <div className="text-xs font-mono text-sky-800">{data.transliteration}</div>
                    )}
                  </div>

                  {(data.grammarSummaryEn || data.grammarSummaryAr) && (
                    <div className="text-xs text-stone-700 space-y-0.5 pt-1 border-t border-stone-100">
                      {data.grammarSummaryEn && (
                        <div className="capitalize font-medium">{data.grammarSummaryEn}</div>
                      )}
                      {data.grammarSummaryAr && (
                        <div dir="rtl" className="font-corpus-label text-sm text-emerald-900">
                          {data.grammarSummaryAr}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="order-1 sm:order-2 flex flex-col items-center justify-center px-5 py-3 rounded-xl bg-[#FCF9F0] border border-[#B6CDA2]">
                  <span dir="rtl" className="font-corpus-ar text-4xl sm:text-5xl text-stone-900 leading-tight">
                    {data.arabicWord}
                  </span>
                  <button
                    type="button"
                    onClick={playWordAudio}
                    className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-800 text-white text-[11px] font-bold hover:bg-emerald-900 transition-colors"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Pronounce</span>
                  </button>
                </div>
              </div>

              {/* Root Overview & Derived Forms */}
              <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                    <Layers className="w-3.5 h-3.5 text-emerald-800" />
                    <span>Root Overview & Derived Forms</span>
                  </div>
                  {data.totalOccurrences > 0 && (
                    <span className="font-mono-tabular text-[11px] font-bold px-2 py-0.5 rounded bg-[#B6CDA2]/50 text-black">
                      {data.totalOccurrences} occurrences in Quran
                    </span>
                  )}
                </div>

                <p className="text-xs text-stone-700 leading-relaxed">{data.summary}</p>

                {data.derivedForms.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                    {data.derivedForms.map((df, i) => (
                      <div
                        key={i}
                        className="px-2.5 py-1.5 rounded-lg bg-[#FCF9F0] border border-[#B6CDA2]/50 text-[11.5px] text-stone-800"
                      >
                        {df}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* All Quranic Occurrences Browser */}
              {data.sections.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSelectedFormFilter('ALL')}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                          selectedFormFilter === 'ALL'
                            ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                            : 'bg-white border-[#B6CDA2]/60 text-stone-700 hover:bg-[#B6CDA2]/20'
                        }`}
                      >
                        All Forms ({data.totalOccurrences})
                      </button>
                      {formFilterOptions.map((opt) => (
                        <button
                          key={opt.formLabel}
                          type="button"
                          onClick={() => setSelectedFormFilter(opt.formLabel)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                            selectedFormFilter === opt.formLabel
                              ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                              : 'bg-white border-[#B6CDA2]/60 text-stone-700 hover:bg-[#B6CDA2]/20'
                          }`}
                        >
                          {opt.formLabel} ({opt.count})
                        </button>
                      ))}
                    </div>

                    <div className="relative w-full sm:w-56">
                      <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter meaning, surah, 2:255..."
                        className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-white text-xs text-stone-900 focus:outline-none"
                      />
                    </div>
                  </div>

                  {filteredSections.map((sec, secIdx) => (
                    <div
                      key={`${sec.heading}-${secIdx}`}
                      className="rounded-xl border border-[#B6CDA2]/80 bg-white overflow-hidden"
                    >
                      <div className="px-3.5 py-2 bg-[#EEF4DF] border-b border-[#B6CDA2]/60 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-emerald-950">{sec.formLabel}</span>
                          {sec.meaning && (
                            <span className="text-xs font-medium text-stone-700">
                              — “{sec.meaning}”
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono-tabular text-stone-600">
                          {sec.occurrences.length}×
                        </span>
                      </div>

                      <div className="divide-y divide-stone-100">
                        {sec.occurrences.map((occ, occIdx) => {
                          const ch = chapterNameMap.get(occ.surah);
                          const isCurrent =
                            occ.surah === surah && occ.ayah === ayah && occ.wordIndex === wordIndex;
                          return (
                            <button
                              key={`${secIdx}-${occ.location}-${occIdx}`}
                              type="button"
                              onClick={() => {
                                onJumpToOccurrence(occ.surah, occ.ayah, occ.wordIndex);
                                onClose();
                              }}
                              className={`w-full text-left px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                                isCurrent
                                  ? 'bg-[#B6CDA2]/30'
                                  : 'hover:bg-[#FCF9F0]'
                              }`}
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-mono-tabular text-[11px] font-bold px-1.5 py-0.5 rounded bg-[#FCF9F0] border border-[#B6CDA2] text-emerald-950">
                                    {occ.surah}:{occ.ayah}
                                  </span>
                                  {ch && (
                                    <span className="text-[11px] font-semibold text-stone-700">
                                      {ch.name_simple}
                                    </span>
                                  )}
                                  {occ.transliteration && (
                                    <span className="text-[11px] font-mono text-sky-800">
                                      {occ.transliteration}
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs font-medium text-stone-900">
                                  {occ.translation}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                                <div
                                  dir="rtl"
                                  className="font-corpus-ar text-lg sm:text-xl text-stone-800 leading-relaxed text-right"
                                >
                                  {occ.beforeArabic && (
                                    <span className="text-stone-500">{occ.beforeArabic} </span>
                                  )}
                                  <span className="text-emerald-900 font-bold underline decoration-[#B6CDA2] decoration-2 underline-offset-4">
                                    {occ.targetArabic}
                                  </span>
                                  {occ.afterArabic && (
                                    <span className="text-stone-500"> {occ.afterArabic}</span>
                                  )}
                                </div>
                                <ArrowUpRight className="w-3.5 h-3.5 text-emerald-800 shrink-0" />
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
