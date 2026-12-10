import React, { useRef } from 'react';
import { Volume2, Bookmark, BookmarkCheck, BookOpen } from 'lucide-react';
import { AyahLinguisticsResponse, WordMorphology } from '../types/quran';
import { CORPUS_POS_COLOR } from './DependencyGraphCanvas';
import { buildLearningWordId } from '../utils/cloudSyncStore';

interface WordGrammarInspectorProps {
  data: AyahLinguisticsResponse;
  selectedWordIndex: number | null;
  onSelectWord: (wordIndex: number) => void;
  compact?: boolean;
  savedWordIds?: Set<string>;
  onToggleSaveWord?: (word: WordMorphology, ayahLing: AyahLinguisticsResponse) => void;
  onInspectWordRoot?: (surah: number, ayah: number, wordIndex: number) => void;
}

function buildSequentialWbwAudioUrl(surah: number, ayah: number, wordIdx: number): string {
  const sPad = String(surah).padStart(3, '0');
  const aPad = String(ayah).padStart(3, '0');
  const wPad = String(wordIdx).padStart(3, '0');
  return `https://audio.qurancdn.com/wbw/${sPad}_${aPad}_${wPad}.mp3`;
}

export const WordGrammarInspector: React.FC<WordGrammarInspectorProps> = ({
  data,
  selectedWordIndex,
  onSelectWord,
  compact = false,
  savedWordIds,
  onToggleSaveWord,
  onInspectWordRoot,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const playWordPronunciation = (
    surah: number,
    ayah: number,
    spokenIdx: number,
    fallbackUrl: string | null | undefined,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    const url =
      surah > 0 && ayah > 0 && spokenIdx > 0
        ? buildSequentialWbwAudioUrl(surah, ayah, spokenIdx)
        : fallbackUrl;
    if (!url) return;
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.play().catch(() => {});
  };

  return (
    <div className="space-y-4">
      {/* Classic Quran Corpus 3-Column Word Grammar Breakdown Table */}
      <div className="rounded-xl border border-[#B6CDA2]/70 bg-white overflow-hidden">
        {/* Section Banner */}
        <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-[#FCF9F0] border-b border-[#B6CDA2]/40">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-stone-900">
              التفصيل النحوي والصرفي لكلمات الآية (مدونة القرآن)
            </h3>
            <div className="text-[10px] text-stone-600">
              Quran Corpus Word-by-Word Syntax &amp; Morphology Breakdown ({data.words.length} words)
            </div>
          </div>
          <span className="text-[10px] text-stone-500">
            Click a word row to highlight in Dependency Graph
          </span>
        </div>

        {/* Exact Corpus Header Strip (Olive-sage band) */}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-[#EEF4DF] border-y border-[#B6CDA2] text-xs font-semibold text-stone-800">
                <th className={compact ? 'py-1.5 px-2.5 w-[145px]' : 'py-2 px-4 w-[180px] sm:w-[215px]'}>
                  <span>Translation</span>
                  <span className="block text-[10px] font-normal text-stone-600">
                    الترجمة والموضع
                  </span>
                </th>
                <th className={`${compact ? 'py-1.5 px-2.5 w-[130px]' : 'py-2 px-4 w-[170px] sm:w-[210px]'} text-center`}>
                  <span>Arabic word</span>
                  <span className="block text-[10px] font-normal text-stone-600">
                    الكلمة وأقسامها
                  </span>
                </th>
                <th className={compact ? 'py-1.5 px-2.5' : 'py-2 px-4'}>
                  <span>Syntax &amp; morphology</span>
                  <span className="block text-[10px] font-normal text-stone-600">
                    التحليل النحوي والصرفي والإعراب
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.words.map((word, idx) => {
                const isSelected = selectedWordIndex === word.wordIndex;
                const nonDetSegments = word.segments.filter((s) => s.pos !== 'DET');
                const segCols = nonDetSegments.length > 0 ? nonDetSegments : word.segments;
                const spokenIdx = idx + 1;
                const isWordSaved =
                  savedWordIds?.has(buildLearningWordId(word.surah, word.ayah, word.wordIndex)) ??
                  false;

                return (
                  <tr
                    key={word.location}
                    onClick={() => onSelectWord(word.wordIndex)}
                    className={`cursor-pointer border-b border-dashed border-[#B6CDA2]/60 transition-colors ${
                      isSelected ? 'bg-[#B6CDA2]/25' : 'hover:bg-[#FCF9F0]'
                    }`}
                  >
                    {/* Col 1: Location, Actions, Transliteration, WBW English Translation */}
                    <td className={`${compact ? 'py-2.5 px-2.5' : 'py-3.5 px-4'} align-middle`}>
                      <div className="flex flex-col items-start gap-0.5 leading-snug">
                        <div className="flex items-center gap-1">
                          <span className="text-[11px] font-mono-tabular text-stone-600">
                            ({word.location})
                          </span>
                          <button
                            type="button"
                            onClick={(e) =>
                              playWordPronunciation(word.surah, word.ayah, spokenIdx, word.wordAudioUrl, e)
                            }
                            title="استمع لنطق الكلمة · Listen"
                            aria-label={`نطق ${word.arabicFull}`}
                            className="p-0.5 rounded text-stone-500 hover:text-emerald-800 transition-colors"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                          {onInspectWordRoot && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onInspectWordRoot(word.surah, word.ayah, word.wordIndex);
                              }}
                              title="Root & Occurrences · الجذر ومواضعها"
                              className="p-0.5 rounded text-stone-500 hover:text-emerald-800 transition-colors"
                            >
                              <BookOpen className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {onToggleSaveWord && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleSaveWord(word, data);
                              }}
                              title={
                                isWordSaved
                                  ? 'Remove from Learning Folder'
                                  : 'Save to Learning Folder'
                              }
                              className={`p-0.5 rounded transition-colors ${
                                isWordSaved
                                  ? 'text-emerald-800 hover:text-red-700'
                                  : 'text-stone-400 hover:text-emerald-800'
                              }`}
                            >
                              {isWordSaved ? (
                                <BookmarkCheck className="w-3.5 h-3.5" />
                              ) : (
                                <Bookmark className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                        {word.transliteration && (
                          <span className="text-[11px] font-medium text-[#3B6EA5]">
                            {word.transliteration}
                          </span>
                        )}
                        {word.wbwTranslation && (
                          <span className="text-xs font-medium text-stone-900">
                            {word.wbwTranslation}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Col 2: Segmented Color-Coded Arabic Word + Dots + POS Tags Underneath */}
                    <td className={`${compact ? 'py-2.5 px-2.5' : 'py-3.5 px-4'} align-middle text-center`}>
                      <div className="inline-flex flex-col items-center">
                        <div
                          dir="rtl"
                          className={`font-corpus-ar ${compact ? 'text-2xl' : 'text-3xl'} leading-[1.45] tracking-normal`}
                        >
                          {word.segments.map((seg, si) => (
                            <span
                              key={`${word.location}-ar-${si}`}
                              style={{
                                color: CORPUS_POS_COLOR[seg.pos] || '#1E293B',
                              }}
                            >
                              {seg.arabic}
                            </span>
                          ))}
                        </div>

                        <div
                          dir="rtl"
                          className="flex items-start justify-center gap-3 mt-1"
                        >
                          {segCols.map((seg, si) => {
                            const c = CORPUS_POS_COLOR[seg.pos] || '#475569';
                            return (
                              <div
                                key={`${word.location}-tag-${si}`}
                                className="flex flex-col items-center leading-tight"
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full mb-0.5"
                                  style={{ backgroundColor: c }}
                                />
                                <span
                                  className="text-[10.5px] font-semibold"
                                  style={{ color: c }}
                                >
                                  {seg.pos}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </td>

                    {/* Col 3: Per-Segment POS Descriptions + Green Arabic Summary Line */}
                    <td className={`${compact ? 'py-2.5 px-2.5' : 'py-3.5 px-4'} align-middle`}>
                      <div className="flex flex-col items-end text-right space-y-1">
                        {segCols.map((seg, si) => {
                          const c = CORPUS_POS_COLOR[seg.pos] || '#475569';
                          return (
                            <div
                              key={`${word.location}-desc-${si}`}
                              dir="ltr"
                              className="text-[11px] sm:text-xs text-stone-800 leading-relaxed"
                            >
                              <span className="font-semibold" style={{ color: c }}>
                                {seg.pos}
                              </span>{' '}
                              – <span>{seg.englishDescription || seg.posLabel.toLowerCase()}</span>
                            </div>
                          );
                        })}

                        {word.corpusArabicLine && (
                          <div
                            dir="rtl"
                            className="font-corpus-label text-[14px] sm:text-[15px] font-normal text-[#15803D] pt-0.5 leading-relaxed"
                          >
                            {word.corpusArabicLine}
                          </div>
                        )}

                        {(word.root || word.lemma) && (
                          <div
                            dir="rtl"
                            className="flex items-center gap-3 text-[11px] text-stone-500 pt-0.5"
                          >
                            {word.root && (
                              <span>
                                الجذر:{' '}
                                <span className="font-corpus-ar text-sm text-amber-800">
                                  {word.root}
                                </span>
                              </span>
                            )}
                            {word.lemma && (
                              <span>
                                الأصل:{' '}
                                <span className="font-corpus-ar text-sm text-stone-700">
                                  {word.lemma}
                                </span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
