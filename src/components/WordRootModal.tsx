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
  Bookmark,
  BookmarkCheck,
  FolderOpen,
  Check,
} from 'lucide-react';
import { Chapter, SavedLearningWord, WordRootConcordanceResponse } from '../types/quran';
import { buildLearningWordId } from '../utils/cloudSyncStore';

interface WordRootModalProps {
  surah: number;
  ayah: number;
  wordIndex: number;
  chapters: Chapter[];
  isSaved?: boolean;
  savedNote?: string;
  onSaveWord?: (word: SavedLearningWord) => void;
  onRemoveWord?: (wordId: string) => void;
  onOpenLearningFolder?: () => void;
  onClose: () => void;
  onJumpToOccurrence: (surah: number, ayah: number, wordIndex: number) => void;
}

export const WordRootModal: React.FC<WordRootModalProps> = ({
  surah,
  ayah,
  wordIndex,
  chapters,
  isSaved = false,
  savedNote = '',
  onSaveWord,
  onRemoveWord,
  onOpenLearningFolder,
  onClose,
  onJumpToOccurrence,
}) => {
  const [data, setData] = useState<WordRootConcordanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedFormFilter, setSelectedFormFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isMaximized, setIsMaximized] = useState(false);
  const [noteDraft, setNoteDraft] = useState(savedNote);
  const [noteSavedFeedback, setNoteSavedFeedback] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setNoteDraft(savedNote);
  }, [savedNote, surah, ayah, wordIndex]);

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

  const currentChapter = chapterNameMap.get(surah);
  const wordId = buildLearningWordId(surah, ayah, wordIndex);

  const buildSavedPayload = (overrideNote?: string): SavedLearningWord | null => {
    if (!data) return null;
    const sPad = String(surah).padStart(3, '0');
    const aPad = String(ayah).padStart(3, '0');
    const wPad = String(wordIndex).padStart(3, '0');
    return {
      id: wordId,
      surah,
      ayah,
      wordIndex,
      location: data.location || `${surah}:${ayah}:${wordIndex}`,
      pageNumber: data.pageNumber || currentChapter?.pages?.[0],
      surahNameAr: currentChapter?.name_arabic,
      surahNameEn: currentChapter?.name_simple,
      arabicWord: data.arabicWord,
      wbwTranslation: data.wbwTranslation || '',
      transliteration: data.transliteration,
      rootArabic: data.rootArabic || null,
      lemmaArabic: data.lemmaArabic || null,
      posLabel: data.posLabel,
      posArabic: data.posArabic,
      verbForm: data.verbForm || null,
      grammarSummaryEn: data.grammarSummaryEn,
      grammarSummaryAr: data.grammarSummaryAr,
      ayahTextUthmani: data.ayahTextUthmani,
      ayahTranslation: data.ayahTranslation,
      wordAudioUrl: data.wordAudioUrl || `https://audio.qurancdn.com/wbw/${sPad}_${aPad}_${wPad}.mp3`,
      note: (overrideNote ?? noteDraft).trim() || undefined,
      savedAt: new Date().toISOString(),
    };
  };

  const handleToggleSave = () => {
    if (!data) return;
    if (isSaved) {
      onRemoveWord?.(wordId);
    } else {
      const payload = buildSavedPayload();
      if (payload) onSaveWord?.(payload);
    }
  };

  const handleSaveNoteUpdate = () => {
    const payload = buildSavedPayload(noteDraft);
    if (payload) {
      onSaveWord?.(payload);
      setNoteSavedFeedback(true);
      window.setTimeout(() => setNoteSavedFeedback(false), 1800);
    }
  };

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
      className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-5"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`${
          isMaximized
            ? 'w-full h-full rounded-2xl'
            : 'w-full max-w-3xl max-h-[90vh] rounded-2xl'
        } border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 shadow-2xl flex flex-col overflow-hidden`}
      >
        {/* Top Modal Header */}
        <div className="shrink-0 px-4 py-3 border-b border-[#B6CDA2]/60 bg-[#EEF4DF] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookOpen className="w-4 h-4 text-emerald-800 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-stone-900 truncate">
                تحليل الكلمة والجذر ومواضعها · Word Root &amp; Morphology
              </h3>
              <p className="text-[11px] text-stone-600 font-mono-tabular truncate">
                {currentChapter ? `${currentChapter.name_simple} (${currentChapter.name_arabic})` : `Surah ${surah}`}
                {' · '}
                {surah}:{ayah}:{wordIndex}
                {data?.pageNumber ? ` · Page ${data.pageNumber}` : ''}
                {data?.source === 'corpus-dictionary' ? ' · Quranic Arabic Corpus' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onSaveWord && (
              <button
                type="button"
                onClick={handleToggleSave}
                disabled={loading || !data}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                  isSaved
                    ? 'bg-emerald-800 text-white hover:bg-emerald-900'
                    : 'bg-white border border-[#B6CDA2] text-emerald-950 hover:bg-[#B6CDA2]/35'
                }`}
              >
                {isSaved ? (
                  <>
                    <BookmarkCheck className="w-3.5 h-3.5" />
                    <span>Saved · Remove</span>
                  </>
                ) : (
                  <>
                    <Bookmark className="w-3.5 h-3.5" />
                    <span>Save to Folder</span>
                  </>
                )}
              </button>
            )}

            {onOpenLearningFolder && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenLearningFolder();
                }}
                title="Open Learning Folder"
                className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-white text-xs font-semibold text-stone-800 hover:bg-[#B6CDA2]/25 whitespace-nowrap shrink-0"
              >
                <FolderOpen className="w-3.5 h-3.5 text-emerald-800" />
                <span>Folder</span>
              </button>
            )}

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
                Loading Arabic root, derived forms &amp; verified Quranic occurrences…
              </span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          ) : data ? (
            <>
              {/* Hero Word + Verified Details */}
              <div className="rounded-xl border border-[#B6CDA2] bg-white p-4 grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-4 items-center">
                <div className="space-y-2.5 order-2 sm:order-1">
                  {/* Unboxed structured lexical metadata */}
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-stone-700">
                    {data.posLabel && (
                      <span className="font-bold text-emerald-950">
                        {data.posLabel}
                        {data.posArabic ? ` (${data.posArabic})` : ''}
                      </span>
                    )}
                    {data.verbForm && (
                      <>
                        <span aria-hidden="true" className="text-stone-300">·</span>
                        <span className="font-semibold text-stone-800">{data.verbForm}</span>
                      </>
                    )}
                    {spacedRoot && (
                      <>
                        <span aria-hidden="true" className="text-stone-300">·</span>
                        <span dir="rtl" className="font-bold text-amber-900 font-corpus-ar text-sm">
                          الجذر: {spacedRoot}
                        </span>
                      </>
                    )}
                    {data.lemmaArabic && (
                      <>
                        <span aria-hidden="true" className="text-stone-300">·</span>
                        <span dir="rtl" className="font-semibold text-stone-800 font-corpus-ar text-sm">
                          الأصل: {data.lemmaArabic}
                        </span>
                      </>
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
                    <div className="text-xs text-stone-700 space-y-1 pt-2 border-t border-stone-100">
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

                  {/* Segment-by-Segment Morphology for complete accuracy on compound words */}
                  {data.segments && data.segments.length > 0 && (
                    <div className="pt-2 border-t border-stone-100 space-y-1">
                      <div className="text-[11px] font-semibold text-stone-500">
                        Morphological Segments · أجزاء الكلمة
                      </div>
                      <div className="divide-y divide-stone-100">
                        {data.segments.map((seg, i) => (
                          <div
                            key={i}
                            className="py-1 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <span dir="rtl" className="font-corpus-ar text-lg text-stone-900">
                                {seg.arabic}
                              </span>
                              <span className="font-mono text-[11px] font-semibold text-emerald-900">
                                {seg.pos}
                              </span>
                              <span className="text-stone-600">{seg.posArabic}</span>
                            </div>
                            <span className="text-stone-700 capitalize">
                              {seg.englishDescription}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="order-1 sm:order-2 flex flex-col items-center justify-center px-5 py-3.5 rounded-xl bg-[#FCF9F0] border border-[#B6CDA2]/80">
                  <span dir="rtl" className="font-quran text-4xl sm:text-5xl text-stone-900 leading-tight">
                    {data.arabicWord}
                  </span>
                  <button
                    type="button"
                    onClick={playWordAudio}
                    className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-bold hover:bg-emerald-900 transition-colors"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Pronounce</span>
                  </button>
                </div>
              </div>

              {/* Learning Note & Quick Save Bar */}
              {onSaveWord && (
                <div className="rounded-xl border border-[#B6CDA2] bg-white px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2">
                  <input
                    type="text"
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    maxLength={500}
                    placeholder="Optional study note for your Learning Folder (e.g., Form IV root difference, mutashabihat)…"
                    className="flex-1 px-3 py-1.5 rounded-lg border border-stone-300 bg-[#FCF9F0] text-xs text-stone-900 focus:outline-none focus:border-emerald-700"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    {isSaved ? (
                      <>
                        <button
                          type="button"
                          onClick={handleSaveNoteUpdate}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#EEF4DF] text-xs font-bold text-emerald-950 hover:bg-[#B6CDA2]/45"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{noteSavedFeedback ? 'Note Saved' : 'Update Note'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveWord?.(wordId)}
                          className="px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-xs font-bold text-red-800 hover:bg-red-100"
                        >
                          Remove
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={handleToggleSave}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-bold hover:bg-emerald-900"
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                        <span>حفظ في مجلد التعلم · Save Word</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Verified Verse Context */}
              {(data.ayahTextUthmani || data.ayahTranslation) && (
                <div className="rounded-xl border border-[#B6CDA2]/80 bg-white px-4 py-3 space-y-1.5">
                  <div className="text-[11px] font-semibold text-stone-500">
                    Verse Context · الآية {surah}:{ayah}
                  </div>
                  {data.ayahTextUthmani && (
                    <p dir="rtl" className="font-quran text-xl text-stone-900 leading-loose">
                      {data.ayahTextUthmani}
                    </p>
                  )}
                  {data.ayahTranslation && (
                    <p className="text-xs text-stone-700 leading-relaxed">
                      {data.ayahTranslation}
                    </p>
                  )}
                </div>
              )}

              {/* Root or Particle Overview & Derived Forms */}
              <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                    <Layers className="w-3.5 h-3.5 text-emerald-800" />
                    <span>
                      {data.rootArabic
                        ? 'Root Overview & Derived Forms · نظرة عامة على الجذر والمشتقات'
                        : 'Particle Usage & General Meaning · معاني الحرف وتكراره في القرآن'}
                    </span>
                  </div>
                  {data.totalOccurrences > 0 && (
                    <span className="font-mono-tabular text-xs font-extrabold text-emerald-900 bg-[#EEF4DF] border border-[#B6CDA2] px-2.5 py-0.5 rounded-md">
                      {data.totalOccurrences.toLocaleString()}× in Quran
                    </span>
                  )}
                </div>

                {(data.particleMeaningAr || data.particleMeaningEn) && (
                  <div className="rounded-lg border border-[#B6CDA2]/70 bg-[#FCF9F0] p-3 space-y-1.5">
                    {data.particleMeaningAr && (
                      <p dir="rtl" className="text-sm font-bold text-emerald-950 leading-relaxed">
                        {data.particleMeaningAr}
                      </p>
                    )}
                    {data.particleMeaningEn && (
                      <p className="text-xs text-stone-700 leading-relaxed">
                        {data.particleMeaningEn}
                      </p>
                    )}
                  </div>
                )}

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
                        {data.rootArabic ? 'All Forms' : 'All Usages'} ({data.totalOccurrences.toLocaleString()})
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
                                <div className="flex items-center gap-2 flex-wrap text-[11px] text-stone-700">
                                  <span className="font-mono-tabular font-bold text-emerald-950">
                                    {occ.surah}:{occ.ayah}
                                  </span>
                                  {ch && (
                                    <span className="font-semibold">{ch.name_simple}</span>
                                  )}
                                  {occ.transliteration && (
                                    <span className="font-mono text-sky-800">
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
