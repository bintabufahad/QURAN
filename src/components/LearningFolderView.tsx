import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Edit3,
  FolderOpen,
  MapPin,
  Search,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { Chapter, SavedLearningWord } from '../types/quran';
import { buildLearningWordId } from '../utils/cloudSyncStore';
import { TranslationWithFootnotes } from './TranslationWithFootnotes';
import { WordRootModal } from './WordRootModal';

interface LearningFolderViewProps {
  words: SavedLearningWord[];
  chapters: Chapter[];
  onSaveOrUpdateWord: (word: SavedLearningWord) => void;
  onRemoveWord: (wordId: string) => void;
  onJumpToMushafWord: (surah: number, ayah: number, wordIndex: number, pageNumber?: number) => void;
}

type PosFilter = 'ALL' | 'NOUN' | 'VERB' | 'OTHER';

export const LearningFolderView: React.FC<LearningFolderViewProps> = ({
  words,
  chapters,
  onSaveOrUpdateWord,
  onRemoveWord,
  onJumpToMushafWord,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [surahFilter, setSurahFilter] = useState<number | 'ALL'>('ALL');
  const [posFilter, setPosFilter] = useState<PosFilter>('ALL');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [inspectWord, setInspectWord] = useState<{
    surah: number;
    ayah: number;
    wordIndex: number;
  } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const chapterMap = useMemo(() => {
    const map = new Map<number, Chapter>();
    for (const c of chapters) map.set(c.id, c);
    return map;
  }, [chapters]);

  const savedSurahOptions = useMemo(() => {
    const ids = Array.from(new Set(words.map((w) => w.surah))).sort((a, b) => a - b);
    return ids.map((id) => ({
      id,
      name: chapterMap.get(id)?.name_simple || `Surah ${id}`,
      arabic: chapterMap.get(id)?.name_arabic || '',
    }));
  }, [words, chapterMap]);

  const filteredWords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return words.filter((w) => {
      if (surahFilter !== 'ALL' && w.surah !== surahFilter) return false;
      const posLower = (w.posLabel || '').toLowerCase();
      if (posFilter === 'NOUN' && !posLower.includes('noun') && !posLower.includes('adjective')) {
        return false;
      }
      if (posFilter === 'VERB' && !posLower.includes('verb')) {
        return false;
      }
      if (
        posFilter === 'OTHER' &&
        (posLower.includes('noun') || posLower.includes('adjective') || posLower.includes('verb'))
      ) {
        return false;
      }
      if (!q) return true;
      return (
        w.arabicWord.includes(q) ||
        w.wbwTranslation.toLowerCase().includes(q) ||
        (w.transliteration?.toLowerCase().includes(q) ?? false) ||
        (w.rootArabic?.includes(q) ?? false) ||
        (w.lemmaArabic?.includes(q) ?? false) ||
        w.location.includes(q) ||
        (w.note?.toLowerCase().includes(q) ?? false) ||
        (w.surahNameEn?.toLowerCase().includes(q) ?? false) ||
        (chapterMap.get(w.surah)?.name_simple.toLowerCase().includes(q) ?? false)
      );
    });
  }, [words, searchQuery, surahFilter, posFilter, chapterMap]);

  const playWordPronunciation = (w: SavedLearningWord) => {
    const sPad = String(w.surah).padStart(3, '0');
    const aPad = String(w.ayah).padStart(3, '0');
    const wPad = String(w.wordIndex).padStart(3, '0');
    const url = w.wordAudioUrl || `https://audio.qurancdn.com/wbw/${sPad}_${aPad}_${wPad}.mp3`;
    if (audioRef.current) audioRef.current.pause();
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.play().catch(() => {});
  };

  const commitNoteEdit = (word: SavedLearningWord) => {
    onSaveOrUpdateWord({
      ...word,
      note: noteDraft.trim() || undefined,
    });
    setEditingNoteId(null);
    setNoteDraft('');
  };

  const savedIdsSet = useMemo(() => new Set(words.map((w) => w.id)), [words]);

  return (
    <div className="space-y-4">
      {/* Header & Controls Card */}
      <div className="rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] p-4 sm:p-5 shadow-2xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-stone-900 flex items-center gap-2">
              <FolderOpen className="w-5 h-5 text-emerald-800 shrink-0" />
              <span>مجلد التعلم · Quran Vocabulary Learning Folder</span>
            </h1>
            <p className="text-xs text-stone-600 mt-0.5">
              Review words you saved from the Mushaf, study their verified root, morphology, and verse context, and remove each word once mastered.
            </p>
          </div>
          <div className="text-xs font-mono-tabular font-bold text-emerald-950 shrink-0">
            {words.length} saved word{words.length === 1 ? '' : 's'}
          </div>
        </div>

        {/* Search & Filter Row */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pt-2 border-t border-[#B6CDA2]/50">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Arabic word, root, meaning, surah, or note…"
              className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#B6CDA2] bg-white text-xs text-stone-900 focus:outline-none focus:border-emerald-800"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={surahFilter}
              onChange={(e) =>
                setSurahFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))
              }
              className="px-2.5 py-2 rounded-lg border border-[#B6CDA2] bg-white text-xs font-medium text-stone-800 focus:outline-none"
            >
              <option value="ALL">All Surahs ({words.length})</option>
              {savedSurahOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id}. {s.name} {s.arabic}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#EEF4DF] border border-[#B6CDA2]/70">
              {(['ALL', 'NOUN', 'VERB', 'OTHER'] as PosFilter[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPosFilter(mode)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    posFilter === mode
                      ? 'bg-white text-emerald-950 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {mode === 'ALL'
                    ? 'All'
                    : mode === 'NOUN'
                    ? 'Nouns'
                    : mode === 'VERB'
                    ? 'Verbs'
                    : 'Particles'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Saved Words Grid */}
      {words.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-[#B6CDA2] bg-[#FCF9F0] p-10 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-emerald-800 mx-auto" />
          <h2 className="text-base font-bold text-stone-900">
            مجلد التعلم فارغ حالياً · Your Learning Folder is empty
          </h2>
          <p className="text-xs text-stone-600 max-w-md mx-auto leading-relaxed">
            Click any word while reading in the Mushaf, Nas view, or Corpus I&apos;rab table, verify its root and meaning, and click <strong>Save to Folder</strong> to build your personal study list.
          </p>
        </div>
      ) : filteredWords.length === 0 ? (
        <div className="rounded-2xl border border-[#B6CDA2] bg-[#FCF9F0] p-8 text-center text-xs text-stone-600">
          No saved words match your current filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredWords.map((w) => {
            const ch = chapterMap.get(w.surah);
            const spacedRoot = w.rootArabic ? w.rootArabic.split('').join(' ') : null;
            const isEditingNote = editingNoteId === w.id;

            return (
              <article
                key={w.id}
                className="rounded-xl border border-[#B6CDA2] bg-[#FCF9F0] p-4 shadow-sm flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  {/* Top Row: Location & Audio + Arabic Word */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="text-[11px] font-mono-tabular text-stone-600 flex flex-wrap items-center gap-x-1.5">
                        <span className="font-bold text-emerald-950">{w.location}</span>
                        <span aria-hidden="true">·</span>
                        <span>{w.surahNameEn || ch?.name_simple || `Surah ${w.surah}`}</span>
                        {w.pageNumber ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Page {w.pageNumber}</span>
                          </>
                        ) : null}
                      </div>

                      <div className="text-base font-bold text-emerald-950">
                        {w.wbwTranslation || '—'}
                      </div>
                      {w.transliteration && (
                        <div className="text-xs font-mono text-sky-800">{w.transliteration}</div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => playWordPronunciation(w)}
                        title="Pronounce word"
                        className="p-2 rounded-lg border border-[#B6CDA2] bg-white text-emerald-900 hover:bg-[#B6CDA2]/25"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setInspectWord({
                            surah: w.surah,
                            ayah: w.ayah,
                            wordIndex: w.wordIndex,
                          })
                        }
                        dir="rtl"
                        className="font-quran text-3xl text-stone-900 hover:text-emerald-900 px-1"
                      >
                        {w.arabicWord}
                      </button>
                    </div>
                  </div>

                  {/* Verified Morphology Metadata */}
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-stone-700 pt-2 border-t border-[#B6CDA2]/40">
                    {w.posLabel && (
                      <span className="font-bold text-stone-900">
                        {w.posLabel}
                        {w.posArabic ? ` (${w.posArabic})` : ''}
                      </span>
                    )}
                    {w.verbForm && (
                      <>
                        <span aria-hidden="true" className="text-stone-300">·</span>
                        <span>{w.verbForm}</span>
                      </>
                    )}
                    {spacedRoot && (
                      <>
                        <span aria-hidden="true" className="text-stone-300">·</span>
                        <span dir="rtl" className="font-corpus-ar text-sm font-bold text-amber-900">
                          الجذر: {spacedRoot}
                        </span>
                      </>
                    )}
                    {w.lemmaArabic && (
                      <>
                        <span aria-hidden="true" className="text-stone-300">·</span>
                        <span dir="rtl" className="font-corpus-ar text-sm text-stone-800">
                          الأصل: {w.lemmaArabic}
                        </span>
                      </>
                    )}
                  </div>

                  {(w.grammarSummaryEn || w.grammarSummaryAr) && (
                    <div className="text-xs text-stone-700 space-y-0.5">
                      {w.grammarSummaryEn && (
                        <div className="capitalize">{w.grammarSummaryEn}</div>
                      )}
                      {w.grammarSummaryAr && (
                        <div dir="rtl" className="font-corpus-label text-sm text-emerald-900">
                          {w.grammarSummaryAr}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Ayah Context */}
                  {(w.ayahTextUthmani || w.ayahTranslation) && (
                    <div className="pt-2 border-t border-stone-200/70 space-y-1">
                      {w.ayahTextUthmani && (
                        <p dir="rtl" className="font-quran text-base text-stone-800 leading-relaxed">
                          {w.ayahTextUthmani}
                        </p>
                      )}
                      {w.ayahTranslation && (
                        <TranslationWithFootnotes
                          text={w.ayahTranslation}
                          className="text-[11.5px] text-stone-600 leading-relaxed"
                        />
                      )}
                    </div>
                  )}

                  {/* Editable Personal Study Note */}
                  {isEditingNote ? (
                    <div className="pt-2 flex items-center gap-1.5">
                      <input
                        type="text"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        maxLength={500}
                        placeholder="Add personal study note…"
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-white text-xs text-stone-900 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => commitNoteEdit(w)}
                        className="p-1.5 rounded-lg bg-emerald-800 text-white hover:bg-emerald-900"
                        title="Save note"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteId(null);
                          setNoteDraft('');
                        }}
                        className="p-1.5 rounded-lg border border-stone-300 bg-white text-stone-600 hover:bg-stone-100"
                        title="Cancel"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : w.note ? (
                    <div className="pt-1 flex items-start justify-between gap-2 text-xs text-stone-700 bg-white rounded-lg border border-[#B6CDA2]/50 px-2.5 py-1.5">
                      <span>{w.note}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteId(w.id);
                          setNoteDraft(w.note || '');
                        }}
                        className="text-stone-400 hover:text-emerald-800 shrink-0"
                        title="Edit note"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Action Footer */}
                <div className="pt-2.5 border-t border-[#B6CDA2]/50 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onJumpToMushafWord(
                          w.surah,
                          w.ayah,
                          w.wordIndex,
                          w.pageNumber || ch?.pages?.[0]
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#B6CDA2] text-xs font-semibold text-stone-800 hover:bg-[#B6CDA2]/25 whitespace-nowrap shrink-0"
                    >
                      <MapPin className="w-3.5 h-3.5 text-emerald-800" />
                      <span>Open in Mushaf</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setInspectWord({
                          surah: w.surah,
                          ayah: w.ayah,
                          wordIndex: w.wordIndex,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#B6CDA2] text-xs font-semibold text-stone-800 hover:bg-[#B6CDA2]/25 whitespace-nowrap shrink-0"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-emerald-800" />
                      <span>Root &amp; Forms</span>
                    </button>
                    {!isEditingNote && !w.note && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNoteId(w.id);
                          setNoteDraft('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-stone-600 hover:text-stone-900 whitespace-nowrap shrink-0"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Add Note</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onRemoveWord(w.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-xs font-bold text-red-800 hover:bg-red-100 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Done · Remove</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {inspectWord && (
        <WordRootModal
          surah={inspectWord.surah}
          ayah={inspectWord.ayah}
          wordIndex={inspectWord.wordIndex}
          chapters={chapters}
          isSaved={savedIdsSet.has(
            buildLearningWordId(inspectWord.surah, inspectWord.ayah, inspectWord.wordIndex)
          )}
          savedNote={
            words.find(
              (item) =>
                item.id ===
                buildLearningWordId(inspectWord.surah, inspectWord.ayah, inspectWord.wordIndex)
            )?.note || ''
          }
          onSaveWord={onSaveOrUpdateWord}
          onRemoveWord={onRemoveWord}
          onClose={() => setInspectWord(null)}
          onJumpToOccurrence={(s, a, wi) => {
            setInspectWord(null);
            onJumpToMushafWord(s, a, wi);
          }}
        />
      )}
    </div>
  );
};
