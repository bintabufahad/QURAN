export interface Chapter {
  id: number;
  revelation_place: string;
  revelation_order: number;
  bismillah_pre: boolean;
  name_simple: string;
  name_complex: string;
  name_arabic: string;
  verses_count: number;
  pages: [number, number];
}

export interface QuranWord {
  id: number;
  position: number;
  audio_url: string | null;
  char_type_name: 'word' | 'end' | string;
  text_uthmani: string;
  text_uthmani_tajweed?: string;
  code_v2?: string;
  v2_page?: number;
  line_number: number;
  location: string;
  page_number: number;
  translation?: {
    text: string;
    language_name: string;
  };
  transliteration?: {
    text: string | null;
    language_name: string;
  };
}

export interface QuranVerse {
  id: number;
  verse_number: number;
  verse_key: string;
  hizb_number: number;
  rub_el_hizb_number: number;
  page_number: number;
  juz_number: number;
  text_uthmani?: string;
  words: QuranWord[];
  translations?: Array<{
    id: number;
    resource_id: number;
    text: string;
    resource_name?: string;
  }>;
}

export interface MorphSegment {
  location: string;
  wordIndex: number;
  segmentIndex: number;
  arabic: string;
  pos: string;
  posLabel: string;
  posArabic: string;
  role: 'PREFIX' | 'STEM' | 'SUFFIX';
  root?: string;
  lemma?: string;
  fam?: string;
  features: string[];
  grammarTags: string[];
  englishDescription?: string;
  arabicDescription?: string;
  caseState?: 'NOM' | 'ACC' | 'GEN';
  mood?: 'IND' | 'SUBJ' | 'JUS';
  voice?: 'ACT' | 'PASS';
  verbForm?: string;
  gender?: 'M' | 'F';
  number?: 'S' | 'D' | 'P';
  person?: '1' | '2' | '3';
  rawFeatures: string;
}

export interface WordMorphology {
  surah: number;
  ayah: number;
  wordIndex: number;
  location: string;
  arabicFull: string;
  segments: MorphSegment[];
  primaryPos: string;
  primaryPosLabel: string;
  root?: string;
  lemma?: string;
  corpusArabicLine?: string;
  wbwTranslation?: string;
  transliteration?: string;
  wordAudioUrl?: string | null;
  textTajweed?: string;
}

export interface WordDisplaySegment {
  arabic: string;
  pos: string;
  posArabic: string;
  isDet?: boolean;
}

export interface SyntaxNode {
  nodeIndex: number;
  nodeId: string;
  kind: 'word' | 'reference' | 'elided' | 'phrase';
  location?: string;
  segmentIndex?: number;
  arabic?: string;
  phonetic?: string;
  translation?: string;
  pos?: string;
  posArabic?: string;
  fam?: string;
  wordGroupId?: string;
  displaySegments?: WordDisplaySegment[];
  phraseType?: string;
  phraseLabel?: string;
  phraseArabic?: string;
  startNode?: number;
  endNode?: number;
  wordStart?: number;
  wordEnd?: number;
}

export interface SyntaxEdge {
  fromNode: number;
  toNode: number;
  tag: string;
  arabicLabel: string;
  englishLabel: string;
  description: string;
}

export type GraphDatasetSource = 'qac-gold-treebank' | 'eqtb-noorbayan';

export interface ParsedSyntaxGraph {
  graphNumber: number;
  ayahKey: string;
  source: GraphDatasetSource;
  nodes: SyntaxNode[];
  edges: SyntaxEdge[];
}

export interface IrabEntry {
  wordStart: number;
  wordEnd: number;
  text: string;
}

export interface AyahLinguisticsResponse {
  ayahKey: string;
  surah: number;
  ayah: number;
  hasGoldTreebank: boolean;
  graphSource: GraphDatasetSource;
  verseTextUthmani: string;
  verseTranslation: string;
  sahihTranslation?: string;
  muhsinKhanTranslation?: string;
  words: WordMorphology[];
  graphs: ParsedSyntaxGraph[];
  irab: IrabEntry[];
}

export interface ReciterProfile {
  id: string;
  mp3quranReciterId: number;
  moshafId: number;
  name: string;
  arabicName?: string;
  rewaya: string;
  serverUrl: string;
  ayahAudioBaseUrl?: string;
  surahTotal: number;
  availableSurahs: number[];
  missingSurahs: number[];
  isComplete: boolean;
  hasExactAyahTiming: boolean;
  timingReadId?: number;
  featured: boolean;
  notes?: string;
}

export interface AyahTiming {
  ayah: number;
  startTimeMs: number;
  endTimeMs: number;
  precision: 'exact-ms' | 'proportional';
}

export interface CustomAudioSource {
  id: string;
  label: string;
  fileName?: string;
  url?: string;
  isLocalUpload: boolean;
  startOffsetSec?: number;
  endOffsetSec?: number;
  scopeType?: 'surah' | 'ayah-range' | 'page' | 'juz';
  surah?: number;
  startAyah?: number;
  endAyah?: number;
  pageStart?: number;
  pageEnd?: number;
  juz?: number;
}

export interface RecitationSegment {
  id: string;
  surah: number;
  startAyah: number;
  endAyah: number;
  reciterId: string;
  fallbackReciterId?: string;
  customAudioId?: string;
  customLabel?: string;
}

export interface CustomRecitationConfig {
  id: string;
  name: string;
  description?: string;
  surah: number;
  autoFallback: boolean;
  defaultFallbackReciterId: string;
  segments: RecitationSegment[];
  updatedAt?: string;
}

export interface CoverageSummary {
  totalQuranSurahs: number;
  totalQuranAyahs: number;
  totalQuranWords: number;
  totalMorphSegments: number;
  goldTreebankAyahs: number;
  goldTreebankSurahs: number;
  goldTreebankCoveragePct: number;
  eqtbAyahs: number;
  eqtbSurahs: number;
  eqtbCoveragePct: number;
  goldCoveredRanges: Array<{ range: string; status: string; ayahs: number; source: string }>;
  irabCoveredAyahs: number;
}

export type TafsirEditionId =
  | 'saadi-ar'
  | 'ibn-kathir-ar'
  | 'ibn-kathir-en'
  | 'khulasa-ar'
  | 'khulasa-en';

export interface TafsirSadiResponse {
  edition?: TafsirEditionId;
  ayahKey: string;
  surah: number;
  ayah: number;
  ayahText: string;
  tafsirText: string;
  bookTitle: string;
  author: string;
  sourceLabel: string;
  language?: 'ar' | 'en';
  tashkeelPolicy?: string;
}

export interface WordRootOccurrence {
  location: string;
  surah: number;
  ayah: number;
  wordIndex: number;
  transliteration?: string;
  translation: string;
  morphLabel?: string;
  beforeArabic: string;
  targetArabic: string;
  afterArabic: string;
}

export interface WordRootSection {
  heading: string;
  formLabel: string;
  meaning?: string;
  pastFormAr?: string;
  presentFormAr?: string;
  singularAr?: string;
  pluralAr?: string;
  meaningVariants?: string[];
  occurrences: WordRootOccurrence[];
}

export interface WordRootSegmentSummary {
  arabic: string;
  pos: string;
  posLabel: string;
  posArabic: string;
  role: 'PREFIX' | 'STEM' | 'SUFFIX';
  englishDescription: string;
  root?: string;
  lemma?: string;
  verbForm?: string;
  grammarTags: string[];
}

export interface WordRootConcordanceResponse {
  surah: number;
  ayah: number;
  wordIndex: number;
  location: string;
  arabicWord: string;
  rootArabic: string | null;
  buckwalterRoot: string | null;
  lemmaArabic?: string | null;
  posLabel?: string;
  posArabic?: string;
  isParticle?: boolean;
  verbForm?: string | null;
  grammarSummaryEn?: string;
  grammarSummaryAr?: string;
  segments?: WordRootSegmentSummary[];
  particleMeaningAr?: string;
  particleMeaningEn?: string;
  rootCoreMeaning?: string;
  wbwTranslation?: string;
  transliteration?: string;
  wordAudioUrl?: string | null;
  pageNumber?: number;
  ayahTextUthmani?: string;
  ayahTranslation?: string;
  sahihTranslation?: string;
  muhsinKhanTranslation?: string;
  summary: string;
  derivedForms: string[];
  totalOccurrences: number;
  sections: WordRootSection[];
  source: 'corpus-dictionary' | 'local-morphology' | 'no-root';
}

export type NounVocabCategory =
  | 'ADJ'
  | 'ACT_PCPL'
  | 'PASS_PCPL'
  | 'VN'
  | 'LOC'
  | 'T'
  | 'PN'
  | 'PRON'
  | 'DEM'
  | 'REL'
  | 'N';

export interface VocabParticleItem {
  key: string;
  pos: string;
  posArabic: string;
  posLabel: string;
  lemma: string;
  arabicSample: string;
  count: number;
  categoryKey: string;
  categoryAr: string;
  categoryEn: string;
  meaningAr: string;
  meaningEn: string;
  sampleLocation: string;
}

export interface VocabVerbItem {
  key: string;
  lemma: string;
  rootArabic: string | null;
  verbForm: string;
  arabicSample: string;
  pastFormAr?: string;
  presentFormAr?: string;
  meaningSummary?: string;
  count: number;
  voices: Array<'ACT' | 'PASS'>;
  aspects: Array<'PERF' | 'IMPF' | 'IMPV'>;
  comboCounts: Record<string, number>;
  sampleLocation: string;
}

export interface VocabNounItem {
  key: string;
  category: NounVocabCategory;
  categoryAr: string;
  categoryEn: string;
  lemma: string;
  rootArabic: string | null;
  arabicSample: string;
  singularAr?: string;
  pluralAr?: string;
  meaningSummary?: string;
  count: number;
  sampleLocation: string;
}

export interface VocabRootItem {
  rootArabic: string;
  spacedRoot: string;
  totalCount: number;
  verbCount: number;
  nounCount: number;
  topForms: string[];
  sampleLocation: string;
}

export interface VocabularyCatalogPayload {
  summary: {
    particleTypes: number;
    particleOccurrences: number;
    verbLemmas: number;
    verbOccurrences: number;
    nounLemmas: number;
    nounOccurrences: number;
    rootCount: number;
  };
  particles: VocabParticleItem[];
  verbFormStats: Array<{
    form: string;
    total: number;
    combos: Record<string, number>;
  }>;
  verbs: VocabVerbItem[];
  nounCategoryCounts: Record<NounVocabCategory, { count: number; uniqueLemmas: number }>;
  nouns: VocabNounItem[];
  roots: VocabRootItem[];
}

export interface VocabularyOccurrencesPayload {
  totalOccurrences: number;
  sections: WordRootSection[];
}

export interface SavedLearningWord {
  id: string;
  surah: number;
  ayah: number;
  wordIndex: number;
  location: string;
  pageNumber?: number;
  surahNameAr?: string;
  surahNameEn?: string;
  arabicWord: string;
  wbwTranslation: string;
  transliteration?: string;
  rootArabic?: string | null;
  lemmaArabic?: string | null;
  posLabel?: string;
  posArabic?: string;
  verbForm?: string | null;
  grammarSummaryEn?: string;
  grammarSummaryAr?: string;
  ayahTextUthmani?: string;
  ayahTranslation?: string;
  wordAudioUrl?: string | null;
  note?: string;
  savedAt: string;
}

export interface TarteelVerifyResponse {
  transcript: string;
  matchedWordIndices: number[];
  missedWordIndices: number[];
  mistakenWords: Array<{ wordIndex: number; expected: string; heard: string; note?: string }>;
  feedback: string;
  accuracyPct: number;
}

export interface CustomVoiceMapping {
  id: string;
  label: string;
  surah: number;
  ayah: number;
  wordStart: number | null; // null => full ayah
  wordEnd: number | null;
  arabicSnippet: string;
  audioBlobId: string;
  durationSec: number;
  createdAt: string;
}

export interface DividedAyahPart {
  id: string;
  label: string;
  wordStart: number;
  wordEnd: number;
  surahNumber?: number;
  ayahNumber?: number;
  arabicSnippet: string;
  startSec: number;
  endSec: number;
  repeatCount: number | 'inf';
  useVoiceMappingId?: string;
}

export interface DividedAyahPreset {
  id: string;
  name: string;
  scope?: 'ayah' | 'surah';
  scopeType?: 'ayah' | 'surah' | 'ayah-range' | 'page';
  surah: number;
  ayah: number;
  startAyah?: number;
  endAyah?: number;
  pageStart?: number;
  pageEnd?: number;
  reciterId: string;
  customAudioId?: string;
  audioUrl?: string;
  startOffsetSec?: number;
  orderMode: 'sequential' | 'cumulative' | 'single';
  loopCount: number | 'inf';
  parts: DividedAyahPart[];
  updatedAt: string;
}

