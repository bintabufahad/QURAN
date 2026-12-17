import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  Loader2,
  ArrowUpRight,
  ArrowDownUp,
  ChevronDown,
  ChevronUp,
  BookOpen,
  Layers,
  FolderOpen,
  X,
} from 'lucide-react';
import {
  Chapter,
  NounVocabCategory,
  SavedLearningWord,
  VocabNounItem,
  VocabParticleItem,
  VocabRootItem,
  VocabVerbItem,
  VocabularyCatalogPayload,
  WordRootSection,
} from '../types/quran';
import { LearningFolderView } from './LearningFolderView';
import { TranslationWithFootnotes } from './TranslationWithFootnotes';
import { fetchVerseTranslations, VerseTranslationsPayload } from '../utils/verseTranslationsClient';

export type VocabTab = 'particles' | 'verbs' | 'nouns' | 'roots' | 'learning-folder';

interface VocabularyViewProps {
  chapters: Chapter[];
  onJumpToMushaf: (surah: number, ayah: number, wordIndex?: number, pageNumber?: number) => void;
  learningWords?: SavedLearningWord[];
  onSaveLearningWord?: (word: SavedLearningWord) => void;
  onRemoveLearningWord?: (wordId: string) => void;
  initialTab?: VocabTab;
  initialTabNonce?: number;
}
type NounSectionTab = 'ADJ' | 'PARTICIPLES' | 'VN' | 'LOC_T' | 'PN' | 'PRON_GROUP' | 'N';

const VERB_FORM_LABELS: Record<string, { ar: string; roman: string }> = {
  '1': { ar: 'فَعَلَ (المجرد)', roman: 'Form I' },
  '2': { ar: 'فَعَّلَ', roman: 'Form II' },
  '3': { ar: 'فَاعَلَ', roman: 'Form III' },
  '4': { ar: 'أَفْعَلَ', roman: 'Form IV' },
  '5': { ar: 'تَفَعَّلَ', roman: 'Form V' },
  '6': { ar: 'تَفَاعَلَ', roman: 'Form VI' },
  '7': { ar: 'انْفَعَلَ', roman: 'Form VII' },
  '8': { ar: 'افْتَعَلَ', roman: 'Form VIII' },
  '9': { ar: 'افْعَلَّ', roman: 'Form IX' },
  '10': { ar: 'اسْتَفْعَلَ', roman: 'Form X' },
};

const NOUN_SECTIONS: Array<{
  id: NounSectionTab;
  ar: string;
  en: string;
  categories: NounVocabCategory[];
}> = [
  { id: 'ADJ', ar: 'الصفات', en: 'Adjectives', categories: ['ADJ'] },
  {
    id: 'PARTICIPLES',
    ar: 'اسم الفاعل والمفعول',
    en: 'Participles',
    categories: ['ACT_PCPL', 'PASS_PCPL'],
  },
  { id: 'VN', ar: 'المصادر', en: 'Verbal Nouns', categories: ['VN'] },
  { id: 'LOC_T', ar: 'المكان والزمان', en: 'Place & Time', categories: ['LOC', 'T'] },
  { id: 'PN', ar: 'أسماء العلم', en: 'Proper Nouns', categories: ['PN'] },
  {
    id: 'PRON_GROUP',
    ar: 'الضمائر والإشارة والموصول',
    en: 'Pronouns & Relatives',
    categories: ['PRON', 'DEM', 'REL'],
  },
  { id: 'N', ar: 'الأسماء العامة', en: 'Common Nouns', categories: ['N'] },
];

const ASPECT_LABELS: Record<'PERF' | 'IMPF' | 'IMPV', { ar: string; en: string }> = {
  PERF: { ar: 'ماضٍ', en: 'Perfect' },
  IMPF: { ar: 'مضارع', en: 'Imperfect' },
  IMPV: { ar: 'أمر', en: 'Imperative' },
};

const VOICE_LABELS: Record<'ACT' | 'PASS', { ar: string; en: string }> = {
  ACT: { ar: 'مبني للمعلوم', en: 'Active' },
  PASS: { ar: 'مبني للمجهول', en: 'Passive' },
};

let cachedCatalogMemory: VocabularyCatalogPayload | null = null;

function stripDiacritics(s: string): string {
  return s.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '');
}

interface SelectedInspection {
  kind: 'particle' | 'verb' | 'noun' | 'root';
  titleAr: string;
  subtitle: string;
  meaningAr?: string;
  meaningEn?: string;
  pastFormAr?: string;
  presentFormAr?: string;
  singularAr?: string;
  pluralAr?: string;
  rootCoreMeaning?: string;
  countHint: number;
  summary?: string;
  derivedForms?: string[];
  sections: WordRootSection[];
  totalOccurrences: number;
  loading: boolean;
  error?: string;
}

const EMPTY_LEARNING_WORDS: SavedLearningWord[] = [];
const NOOP_WORD = () => {};

export const VocabularyView: React.FC<VocabularyViewProps> = ({
  chapters,
  onJumpToMushaf,
  learningWords = EMPTY_LEARNING_WORDS,
  onSaveLearningWord = NOOP_WORD,
  onRemoveLearningWord = NOOP_WORD,
  initialTab = 'particles',
  initialTabNonce = 0,
}) => {
  const [catalog, setCatalog] = useState<VocabularyCatalogPayload | null>(cachedCatalogMemory);
  const [loadingCatalog, setLoadingCatalog] = useState(!cachedCatalogMemory);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<VocabTab>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(100);

  useEffect(() => {
    if (initialTabNonce > 0) {
      setActiveTab(initialTab);
    }
  }, [initialTab, initialTabNonce]);

  // Particles filter
  const [selectedParticleCat, setSelectedParticleCat] = useState<string>('ALL');

  // Verbs hierarchical filters (Form -> Voice -> Tense/Aspect)
  const [selectedVerbForm, setSelectedVerbForm] = useState<string>('ALL');
  const [selectedVoice, setSelectedVoice] = useState<'ALL' | 'ACT' | 'PASS'>('ALL');
  const [selectedAspect, setSelectedAspect] = useState<'ALL' | 'PERF' | 'IMPF' | 'IMPV'>('ALL');

  // Nouns section filters
  const [selectedNounSection, setSelectedNounSection] = useState<NounSectionTab>('ADJ');
  const [participleSubFilter, setParticipleSubFilter] = useState<'ALL' | 'ACT_PCPL' | 'PASS_PCPL'>('ALL');
  const [locTimeSubFilter, setLocTimeSubFilter] = useState<'ALL' | 'LOC' | 'T'>('ALL');
  const [pronSubFilter, setPronSubFilter] = useState<'ALL' | 'PRON' | 'DEM' | 'REL'>('ALL');

  // Roots sort
  const [rootSortOrder, setRootSortOrder] = useState<'desc' | 'asc'>('desc');

  // Selected occurrence inspection drawer/panel + verse expander state
  const [inspection, setInspection] = useState<SelectedInspection | null>(null);
  const [occurrenceFilter, setOccurrenceFilter] = useState('');
  const [expandedOccKeys, setExpandedOccKeys] = useState<Record<string, boolean>>({});
  const [versePayloads, setVersePayloads] = useState<Record<string, VerseTranslationsPayload>>({});
  const [loadingVerseKeys, setLoadingVerseKeys] = useState<Record<string, boolean>>({});
  const [verseErrors, setVerseErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (cachedCatalogMemory) {
      setCatalog(cachedCatalogMemory);
      setLoadingCatalog(false);
      return;
    }
    let cancelled = false;
    setLoadingCatalog(true);
    fetch('/api/linguistics/vocabulary')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: VocabularyCatalogPayload) => {
        cachedCatalogMemory = data;
        if (!cancelled) {
          setCatalog(data);
          setLoadingCatalog(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setCatalogError(err?.message || 'Failed to load Quranic vocabulary catalog');
          setLoadingCatalog(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setVisibleLimit(100);
  }, [
    activeTab,
    searchQuery,
    selectedParticleCat,
    selectedVerbForm,
    selectedVoice,
    selectedAspect,
    selectedNounSection,
    participleSubFilter,
    locTimeSubFilter,
    pronSubFilter,
    rootSortOrder,
  ]);

  const chapterMap = useMemo(() => {
    const m = new Map<number, Chapter>();
    for (const ch of chapters) m.set(ch.id, ch);
    return m;
  }, [chapters]);

  // ── Particles Filtering ──────────────────────────────────────────────────
  const particleCategories = useMemo(() => {
    if (!catalog) return [];
    const map = new Map<string, { key: string; ar: string; en: string; totalCount: number; types: number }>();
    for (const p of catalog.particles) {
      const existing = map.get(p.categoryKey);
      if (existing) {
        existing.totalCount += p.count;
        existing.types += 1;
      } else {
        map.set(p.categoryKey, {
          key: p.categoryKey,
          ar: p.categoryAr,
          en: p.categoryEn,
          totalCount: p.count,
          types: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalCount - a.totalCount);
  }, [catalog]);

  const filteredParticles = useMemo(() => {
    if (!catalog) return [];
    const q = searchQuery.trim().toLowerCase();
    const qAr = stripDiacritics(searchQuery.trim());
    return catalog.particles.filter((p) => {
      if (selectedParticleCat !== 'ALL' && p.categoryKey !== selectedParticleCat) return false;
      if (!q) return true;
      return (
        stripDiacritics(p.lemma).includes(qAr) ||
        stripDiacritics(p.arabicSample).includes(qAr) ||
        p.meaningAr.includes(searchQuery.trim()) ||
        p.meaningEn.toLowerCase().includes(q) ||
        p.posArabic.includes(searchQuery.trim()) ||
        p.posLabel.toLowerCase().includes(q)
      );
    });
  }, [catalog, selectedParticleCat, searchQuery]);

  // ── Verbs Cascading Availability (Form -> Voice -> Tense) ────────────────
  const availableVoicesForForm = useMemo(() => {
    if (!catalog) return [] as Array<'ACT' | 'PASS'>;
    const stats =
      selectedVerbForm === 'ALL'
        ? catalog.verbFormStats
        : catalog.verbFormStats.filter((s) => s.form === selectedVerbForm);
    const hasAct = stats.some((s) =>
      Object.entries(s.combos).some(([k, v]) => k.startsWith('ACT:') && v > 0)
    );
    const hasPass = stats.some((s) =>
      Object.entries(s.combos).some(([k, v]) => k.startsWith('PASS:') && v > 0)
    );
    const out: Array<'ACT' | 'PASS'> = [];
    if (hasAct) out.push('ACT');
    if (hasPass) out.push('PASS');
    return out;
  }, [catalog, selectedVerbForm]);

  useEffect(() => {
    if (selectedVoice !== 'ALL' && !availableVoicesForForm.includes(selectedVoice)) {
      setSelectedVoice('ALL');
    }
  }, [availableVoicesForForm, selectedVoice]);

  const availableAspectsForSelection = useMemo(() => {
    if (!catalog) return [] as Array<'PERF' | 'IMPF' | 'IMPV'>;
    const stats =
      selectedVerbForm === 'ALL'
        ? catalog.verbFormStats
        : catalog.verbFormStats.filter((s) => s.form === selectedVerbForm);
    const ordered: Array<'PERF' | 'IMPF' | 'IMPV'> = ['PERF', 'IMPF', 'IMPV'];
    return ordered.filter((asp) =>
      stats.some((s) =>
        Object.entries(s.combos).some(([k, v]) => {
          if (v <= 0) return false;
          const [vo, a] = k.split(':');
          if (a !== asp) return false;
          if (selectedVoice !== 'ALL' && vo !== selectedVoice) return false;
          return true;
        })
      )
    );
  }, [catalog, selectedVerbForm, selectedVoice]);

  useEffect(() => {
    if (selectedAspect !== 'ALL' && !availableAspectsForSelection.includes(selectedAspect)) {
      setSelectedAspect('ALL');
    }
  }, [availableAspectsForSelection, selectedAspect]);

  const getVerbFilteredCount = (v: VocabVerbItem): number => {
    let total = 0;
    for (const [ck, cnt] of Object.entries(v.comboCounts)) {
      const [vo, asp] = ck.split(':');
      if (selectedVoice !== 'ALL' && vo !== selectedVoice) continue;
      if (selectedAspect !== 'ALL' && asp !== selectedAspect) continue;
      total += cnt;
    }
    return total;
  };

  const filteredVerbs = useMemo(() => {
    if (!catalog) return [];
    const qAr = stripDiacritics(searchQuery.trim());
    const qLow = searchQuery.trim().toLowerCase();
    const out: Array<{ item: VocabVerbItem; filteredCount: number }> = [];
    for (const v of catalog.verbs) {
      if (selectedVerbForm !== 'ALL' && v.verbForm !== selectedVerbForm) continue;
      const cnt = getVerbFilteredCount(v);
      if (cnt <= 0) continue;
      if (qAr || qLow) {
        const matchAr =
          stripDiacritics(v.lemma).includes(qAr) ||
          stripDiacritics(v.arabicSample).includes(qAr) ||
          (v.pastFormAr ? stripDiacritics(v.pastFormAr).includes(qAr) : false) ||
          (v.presentFormAr ? stripDiacritics(v.presentFormAr).includes(qAr) : false) ||
          (v.rootArabic ? stripDiacritics(v.rootArabic).includes(qAr) : false) ||
          (v.meaningSummary ? v.meaningSummary.toLowerCase().includes(qLow) : false);
        if (!matchAr) continue;
      }
      out.push({ item: v, filteredCount: cnt });
    }
    out.sort((a, b) => b.filteredCount - a.filteredCount);
    return out;
  }, [catalog, selectedVerbForm, selectedVoice, selectedAspect, searchQuery]);

  // ── Nouns Section Filtering ──────────────────────────────────────────────
  const activeNounCategories = useMemo<NounVocabCategory[]>(() => {
    if (selectedNounSection === 'PARTICIPLES') {
      return participleSubFilter === 'ALL' ? ['ACT_PCPL', 'PASS_PCPL'] : [participleSubFilter];
    }
    if (selectedNounSection === 'LOC_T') {
      return locTimeSubFilter === 'ALL' ? ['LOC', 'T'] : [locTimeSubFilter];
    }
    if (selectedNounSection === 'PRON_GROUP') {
      return pronSubFilter === 'ALL' ? ['PRON', 'DEM', 'REL'] : [pronSubFilter];
    }
    const sec = NOUN_SECTIONS.find((s) => s.id === selectedNounSection);
    return sec ? sec.categories : ['N'];
  }, [selectedNounSection, participleSubFilter, locTimeSubFilter, pronSubFilter]);

  const filteredNouns = useMemo(() => {
    if (!catalog) return [];
    const allowed = new Set<NounVocabCategory>(activeNounCategories);
    const qAr = stripDiacritics(searchQuery.trim());
    const qLow = searchQuery.trim().toLowerCase();
    return catalog.nouns.filter((n) => {
      if (!allowed.has(n.category)) return false;
      if (!qAr && !qLow) return true;
      return (
        stripDiacritics(n.lemma).includes(qAr) ||
        stripDiacritics(n.arabicSample).includes(qAr) ||
        (n.singularAr ? stripDiacritics(n.singularAr).includes(qAr) : false) ||
        (n.pluralAr ? stripDiacritics(n.pluralAr).includes(qAr) : false) ||
        (n.rootArabic ? stripDiacritics(n.rootArabic).includes(qAr) : false) ||
        (n.meaningSummary ? n.meaningSummary.toLowerCase().includes(qLow) : false) ||
        n.categoryAr.includes(searchQuery.trim()) ||
        n.categoryEn.toLowerCase().includes(qLow)
      );
    });
  }, [catalog, activeNounCategories, searchQuery]);

  // ── Roots Filtering & Sorting ────────────────────────────────────────────
  const filteredRoots = useMemo(() => {
    if (!catalog) return [];
    const qAr = stripDiacritics(searchQuery.trim());
    const list = catalog.roots.filter((r) => {
      if (!qAr) return true;
      return (
        r.rootArabic.includes(qAr) ||
        r.spacedRoot.includes(qAr) ||
        r.topForms.some((f) => stripDiacritics(f).includes(qAr))
      );
    });
    if (rootSortOrder === 'asc') {
      return [...list].sort((a, b) => a.totalCount - b.totalCount);
    }
    return list;
  }, [catalog, searchQuery, rootSortOrder]);

  // ── Verse Expander Toggle ────────────────────────────────────────────────
  const toggleOccurrenceExpand = (occKey: string, occSurah: number, occAyah: number) => {
    const nextOpen = !expandedOccKeys[occKey];
    setExpandedOccKeys((prev) => ({ ...prev, [occKey]: nextOpen }));
    if (!nextOpen) return;

    const ayahKey = `${occSurah}:${occAyah}`;
    if (versePayloads[ayahKey] || loadingVerseKeys[ayahKey]) return;

    setLoadingVerseKeys((prev) => ({ ...prev, [ayahKey]: true }));
    fetchVerseTranslations(occSurah, occAyah)
      .then((payload) => {
        setVersePayloads((prev) => ({ ...prev, [ayahKey]: payload }));
      })
      .catch((err) => {
        setVerseErrors((prev) => ({
          ...prev,
          [ayahKey]: err?.message || 'Failed to load full ayah translations',
        }));
      })
      .finally(() => {
        setLoadingVerseKeys((prev) => ({ ...prev, [ayahKey]: false }));
      });
  };

  // ── Inspection Loaders ───────────────────────────────────────────────────
  const inspectParticle = async (p: VocabParticleItem) => {
    setOccurrenceFilter('');
    setExpandedOccKeys({});
    setInspection({
      kind: 'particle',
      titleAr: p.lemma,
      subtitle: `${p.posLabel} (${p.posArabic})`,
      meaningAr: p.meaningAr,
      meaningEn: p.meaningEn,
      countHint: p.count,
      sections: [],
      totalOccurrences: p.count,
      loading: true,
    });
    try {
      const qs = new URLSearchParams({
        kind: 'particle',
        pos: p.pos,
        lemma: p.lemma,
        limit: '150',
      });
      const res = await fetch(`/api/linguistics/vocabulary/occurrences?${qs.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setInspection((prev) =>
        prev
          ? {
              ...prev,
              sections: data.sections || [],
              totalOccurrences: data.totalOccurrences || p.count,
              loading: false,
            }
          : null
      );
    } catch (err: any) {
      setInspection((prev) =>
        prev ? { ...prev, loading: false, error: err?.message || 'Failed to load verses' } : null
      );
    }
  };

  const inspectVerb = async (v: VocabVerbItem, filteredCount: number) => {
    setOccurrenceFilter('');
    setExpandedOccKeys({});
    const formMeta = VERB_FORM_LABELS[v.verbForm];
    const parts = [
      formMeta ? `${formMeta.roman} (${formMeta.ar})` : `Form ${v.verbForm}`,
      v.rootArabic ? `Root: ${v.rootArabic.split('').join(' ')}` : '',
      selectedVoice !== 'ALL' ? `${VOICE_LABELS[selectedVoice].en} (${VOICE_LABELS[selectedVoice].ar})` : '',
      selectedAspect !== 'ALL' ? `${ASPECT_LABELS[selectedAspect].en} (${ASPECT_LABELS[selectedAspect].ar})` : '',
    ].filter(Boolean);

    setInspection({
      kind: 'verb',
      titleAr: v.lemma,
      subtitle: parts.join(' · '),
      meaningEn: v.meaningSummary,
      pastFormAr: v.pastFormAr,
      presentFormAr: v.presentFormAr,
      countHint: filteredCount,
      sections: [],
      totalOccurrences: filteredCount,
      loading: true,
    });
    try {
      const qs = new URLSearchParams({
        kind: 'verb',
        lemma: v.lemma,
        verbForm: v.verbForm,
        limit: '150',
      });
      if (v.rootArabic) qs.set('root', v.rootArabic);
      if (selectedVoice !== 'ALL') qs.set('voice', selectedVoice);
      if (selectedAspect !== 'ALL') qs.set('aspect', selectedAspect);
      const res = await fetch(`/api/linguistics/vocabulary/occurrences?${qs.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setInspection((prev) =>
        prev
          ? {
              ...prev,
              sections: data.sections || [],
              totalOccurrences: data.totalOccurrences || filteredCount,
              loading: false,
            }
          : null
      );
    } catch (err: any) {
      setInspection((prev) =>
        prev ? { ...prev, loading: false, error: err?.message || 'Failed to load verses' } : null
      );
    }
  };

  const inspectNoun = async (n: VocabNounItem) => {
    setOccurrenceFilter('');
    setExpandedOccKeys({});
    const parts = [
      `${n.categoryEn} (${n.categoryAr})`,
      n.rootArabic ? `Root: ${n.rootArabic.split('').join(' ')}` : 'Rootless Lemma',
    ];
    setInspection({
      kind: 'noun',
      titleAr: n.lemma,
      subtitle: parts.join(' · '),
      meaningEn: n.meaningSummary,
      singularAr: n.singularAr,
      pluralAr: n.pluralAr,
      countHint: n.count,
      sections: [],
      totalOccurrences: n.count,
      loading: true,
    });
    try {
      const qs = new URLSearchParams({
        kind: 'noun',
        lemma: n.lemma,
        nounCategory: n.category,
        limit: '150',
      });
      const res = await fetch(`/api/linguistics/vocabulary/occurrences?${qs.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setInspection((prev) =>
        prev
          ? {
              ...prev,
              sections: data.sections || [],
              totalOccurrences: data.totalOccurrences || n.count,
              loading: false,
            }
          : null
      );
    } catch (err: any) {
      setInspection((prev) =>
        prev ? { ...prev, loading: false, error: err?.message || 'Failed to load verses' } : null
      );
    }
  };

  const inspectRoot = async (r: VocabRootItem) => {
    setOccurrenceFilter('');
    setExpandedOccKeys({});
    const [s, a, w] = r.sampleLocation.split(':').map(Number);
    setInspection({
      kind: 'root',
      titleAr: r.spacedRoot,
      subtitle: `${r.totalCount.toLocaleString()}× in Quran · ${r.verbCount} Verbs · ${r.nounCount} Nouns`,
      countHint: r.totalCount,
      sections: [],
      totalOccurrences: r.totalCount,
      loading: true,
    });
    try {
      const qs = new URLSearchParams({
        surah: String(s || 1),
        ayah: String(a || 1),
        word: String(w || 1),
        root: r.rootArabic,
      });
      const res = await fetch(`/api/linguistics/word-root?${qs.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setInspection((prev) =>
        prev
          ? {
              ...prev,
              rootCoreMeaning: data.rootCoreMeaning,
              summary: data.summary,
              derivedForms: data.derivedForms || [],
              sections: data.sections || [],
              totalOccurrences: data.totalOccurrences || r.totalCount,
              loading: false,
            }
          : null
      );
    } catch (err: any) {
      setInspection((prev) =>
        prev ? { ...prev, loading: false, error: err?.message || 'Failed to load verses' } : null
      );
    }
  };

  const filteredInspectionSections = useMemo(() => {
    if (!inspection) return [];
    const q = occurrenceFilter.trim().toLowerCase();
    if (!q) return inspection.sections;
    return inspection.sections
      .map((sec) => ({
        ...sec,
        occurrences: sec.occurrences.filter(
          (o) =>
            o.location.includes(q) ||
            o.translation.toLowerCase().includes(q) ||
            (o.morphLabel?.toLowerCase().includes(q) ?? false) ||
            o.targetArabic.includes(occurrenceFilter.trim()) ||
            o.beforeArabic.includes(occurrenceFilter.trim()) ||
            o.afterArabic.includes(occurrenceFilter.trim()) ||
            (chapterMap.get(o.surah)?.name_simple.toLowerCase().includes(q) ?? false) ||
            (chapterMap.get(o.surah)?.name_arabic.includes(occurrenceFilter.trim()) ?? false)
        ),
      }))
      .filter((sec) => sec.occurrences.length > 0);
  }, [inspection, occurrenceFilter, chapterMap]);

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-5 py-4 space-y-4">
      {/* Header & 5 Categories (including مجلد التعلم) */}
      <div className="rounded-xl border border-[#B6CDA2] bg-white p-3.5 sm:p-4 space-y-3 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h1 className="text-base sm:text-lg font-extrabold text-emerald-950 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-emerald-800 shrink-0" />
              <span>Quranic Vocabulary · مفردات القرآن</span>
            </h1>
            <p className="text-xs text-stone-600 mt-0.5">
              {catalog ? (
                <>
                  {catalog.summary.particleTypes.toLocaleString()} Particles ({catalog.summary.particleOccurrences.toLocaleString()})
                  {' · '}
                  {catalog.summary.verbLemmas.toLocaleString()} Verbs ({catalog.summary.verbOccurrences.toLocaleString()})
                  {' · '}
                  {catalog.summary.nounLemmas.toLocaleString()} Nouns ({catalog.summary.nounOccurrences.toLocaleString()})
                  {' · '}
                  {catalog.summary.rootCount.toLocaleString()} Roots
                  {' · '}
                  {learningWords.length} Saved
                </>
              ) : (
                `${learningWords.length} Saved Words in Learning Folder`
              )}
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                {
                  id: 'particles',
                  ar: 'الحروف',
                  count: catalog?.summary.particleTypes ?? null,
                },
                {
                  id: 'verbs',
                  ar: 'الأفعال',
                  count: catalog?.summary.verbLemmas ?? null,
                },
                {
                  id: 'nouns',
                  ar: 'الأسماء',
                  count: catalog?.summary.nounLemmas ?? null,
                },
                {
                  id: 'roots',
                  ar: 'الجذور',
                  count: catalog?.summary.rootCount ?? null,
                },
                {
                  id: 'learning-folder',
                  ar: 'مجلد التعلم',
                  count: learningWords.length,
                },
              ] as Array<{ id: VocabTab; ar: string; count: number | null }>
            ).map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(t.id);
                    setSearchQuery('');
                  }}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                    active
                      ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black shadow-xs'
                      : 'bg-[#FCF9F0] border-[#B6CDA2]/70 text-stone-800 hover:bg-[#B6CDA2]/25'
                  }`}
                >
                  {t.id === 'learning-folder' && <FolderOpen className="w-3.5 h-3.5 text-emerald-800 shrink-0" />}
                  <span>{t.ar}</span>
                  {t.count !== null && (
                    <span className="font-mono-tabular text-[11px] opacity-75">
                      ({t.count.toLocaleString()})
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sub-Filters + Search Bar (for Corpus tabs once catalog is loaded) */}
        {activeTab !== 'learning-folder' && catalog && (
        <div className="pt-2.5 border-t border-[#B6CDA2]/50 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  activeTab === 'particles'
                    ? 'Search particle or meaning (مِنْ، إنَّ، preposition, negation...)'
                    : activeTab === 'verbs'
                    ? 'Search verb, root, or English meaning (علم، send, forgive...)'
                    : activeTab === 'nouns'
                    ? 'Search noun, root, or meaning (رحيم، messenger, book...)'
                    : 'Search Quranic root (أله، رحم، علم...)'
                }
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-xs text-stone-900 focus:outline-none focus:border-emerald-800"
              />
            </div>

            {activeTab === 'roots' && (
              <button
                type="button"
                onClick={() => setRootSortOrder((o) => (o === 'desc' ? 'asc' : 'desc'))}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-xs font-bold text-emerald-950 hover:bg-[#B6CDA2]/25 whitespace-nowrap shrink-0 self-start sm:self-auto"
              >
                <ArrowDownUp className="w-3.5 h-3.5" />
                <span>
                  {rootSortOrder === 'desc'
                    ? 'Frequency: High → Low'
                    : 'Frequency: Low → High'}
                </span>
              </button>
            )}
          </div>

          {/* Particles Category Strip */}
          {activeTab === 'particles' && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setSelectedParticleCat('ALL')}
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                  selectedParticleCat === 'ALL'
                    ? 'bg-emerald-900 border-emerald-900 text-white'
                    : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
                }`}
              >
                جميع الحروف ({catalog.particles.length})
              </button>
              {particleCategories.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setSelectedParticleCat(c.key)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                    selectedParticleCat === c.key
                      ? 'bg-emerald-900 border-emerald-900 text-white'
                      : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
                  }`}
                >
                  {c.ar} ({c.types})
                </button>
              ))}
            </div>
          )}

          {/* Verbs Cascading Filters: Forms I-X -> Voice -> Aspect */}
          {activeTab === 'verbs' && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-bold text-stone-600 ml-1">الأبواب الصرفية:</span>
                <button
                  type="button"
                  onClick={() => setSelectedVerbForm('ALL')}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                    selectedVerbForm === 'ALL'
                      ? 'bg-emerald-900 border-emerald-900 text-white'
                      : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
                  }`}
                >
                  كل الأبواب
                </button>
                {catalog.verbFormStats.map((fs) => {
                  const meta = VERB_FORM_LABELS[fs.form];
                  return (
                    <button
                      key={fs.form}
                      type="button"
                      onClick={() => setSelectedVerbForm(fs.form)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                        selectedVerbForm === fs.form
                          ? 'bg-emerald-900 border-emerald-900 text-white'
                          : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
                      }`}
                    >
                      {meta ? `${meta.ar}` : `Form ${fs.form}`}{' '}
                      <span className="opacity-70 font-mono-tabular">({fs.total.toLocaleString()})</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {/* Voice filter — dynamically only voices present for selected Form */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-bold text-stone-600">البناء:</span>
                  <button
                    type="button"
                    onClick={() => setSelectedVoice('ALL')}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                      selectedVoice === 'ALL'
                        ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                        : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
                    }`}
                  >
                    الكل
                  </button>
                  {availableVoicesForForm.map((vo) => (
                    <button
                      key={vo}
                      type="button"
                      onClick={() => setSelectedVoice(vo)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                        selectedVoice === vo
                          ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                          : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
                      }`}
                    >
                      {VOICE_LABELS[vo].ar}
                    </button>
                  ))}
                </div>

                {/* Tense / Aspect filter — dynamically only tenses present for Form + Voice */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-bold text-stone-600">الزمن:</span>
                  <button
                    type="button"
                    onClick={() => setSelectedAspect('ALL')}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                      selectedAspect === 'ALL'
                        ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                        : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
                    }`}
                  >
                    الكل
                  </button>
                  {availableAspectsForSelection.map((asp) => (
                    <button
                      key={asp}
                      type="button"
                      onClick={() => setSelectedAspect(asp)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                        selectedAspect === asp
                          ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                          : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
                      }`}
                    >
                      {ASPECT_LABELS[asp].ar}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Nouns Section Tabs */}
          {activeTab === 'nouns' && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                {NOUN_SECTIONS.map((sec) => {
                  const totalOcc = sec.categories.reduce(
                    (sum, c) => sum + (catalog.nounCategoryCounts[c]?.count || 0),
                    0
                  );
                  if (totalOcc === 0) return null;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setSelectedNounSection(sec.id)}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold ${
                        selectedNounSection === sec.id
                          ? 'bg-emerald-900 border-emerald-900 text-white'
                          : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
                      }`}
                    >
                      {sec.ar}{' '}
                      <span className="opacity-75 font-mono-tabular">
                        ({totalOcc.toLocaleString()})
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedNounSection === 'PARTICIPLES' && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'ALL', label: 'الكل (اسم الفاعل واسم المفعول)' },
                      { id: 'ACT_PCPL', label: `اسم الفاعل (${catalog.nounCategoryCounts.ACT_PCPL.count.toLocaleString()})` },
                      { id: 'PASS_PCPL', label: `اسم المفعول (${catalog.nounCategoryCounts.PASS_PCPL.count.toLocaleString()})` },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setParticipleSubFilter(opt.id)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                        participleSubFilter === opt.id
                          ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                          : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              {selectedNounSection === 'LOC_T' && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'ALL', label: 'الكل (المكان والزمان)' },
                      { id: 'LOC', label: `ظرف المكان (${catalog.nounCategoryCounts.LOC.count.toLocaleString()})` },
                      { id: 'T', label: `ظرف الزمان (${catalog.nounCategoryCounts.T.count.toLocaleString()})` },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLocTimeSubFilter(opt.id)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                        locTimeSubFilter === opt.id
                          ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                          : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              {selectedNounSection === 'PRON_GROUP' && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'ALL', label: 'الكل' },
                      { id: 'PRON', label: `الضمائر (${catalog.nounCategoryCounts.PRON.count.toLocaleString()})` },
                      { id: 'DEM', label: `أسماء الإشارة (${catalog.nounCategoryCounts.DEM.count.toLocaleString()})` },
                      { id: 'REL', label: `الأسماء الموصولة (${catalog.nounCategoryCounts.REL.count.toLocaleString()})` },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPronSubFilter(opt.id)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                        pronSubFilter === opt.id
                          ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                          : 'bg-white border-[#B6CDA2]/70 text-stone-700 hover:bg-[#B6CDA2]/20'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        )}
      </div>

      {/* Main Content Area: Learning Folder OR Vocabulary Grid + Occurrences Drawer */}
      {activeTab === 'learning-folder' ? (
        <LearningFolderView
          words={learningWords}
          chapters={chapters}
          onSaveOrUpdateWord={onSaveLearningWord}
          onRemoveWord={onRemoveLearningWord}
          onJumpToMushafWord={onJumpToMushaf}
        />
      ) : loadingCatalog ? (
        <div className="rounded-xl border border-[#B6CDA2] bg-white px-4 py-16 flex flex-col items-center justify-center gap-3 text-stone-700">
          <Loader2 className="w-7 h-7 animate-spin text-emerald-800" />
          <p className="text-sm font-bold text-emerald-950">
            جاري فهرسة مفردات القرآن الكريم (الحروف والأفعال والأسماء والجذور)…
          </p>
          <p className="text-xs text-stone-500">
            Indexing all Quranic particles, verbs (Forms I–X), nouns &amp; roots from the Corpus…
          </p>
        </div>
      ) : catalogError || !catalog ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-900">
          {catalogError || 'Unable to load Quranic vocabulary catalog.'}
        </div>
      ) : (
      <div
        className={`grid gap-4 items-start ${
          inspection ? 'grid-cols-1 lg:grid-cols-12' : 'grid-cols-1'
        }`}
      >
        {/* Left / Full Column: Item Cards */}
        <div className={inspection ? 'lg:col-span-6 space-y-3' : 'space-y-3'}>
          {activeTab === 'particles' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {filteredParticles.slice(0, visibleLimit).map((p) => {
                  const isActive =
                    inspection?.kind === 'particle' &&
                    inspection.titleAr === p.lemma &&
                    inspection.subtitle.includes(p.posLabel);
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => inspectParticle(p)}
                      className={`text-left rounded-xl border p-3 transition-colors flex flex-col justify-between gap-2 ${
                        isActive
                          ? 'border-emerald-800 bg-[#EEF4DF]'
                          : 'border-[#B6CDA2]/80 bg-white hover:bg-[#FCF9F0]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-emerald-900">{p.posArabic}</div>
                          <div className="text-[10.5px] text-stone-500">{p.categoryAr}</div>
                        </div>
                        <span dir="rtl" className="font-quran text-2xl text-stone-900 leading-none">
                          {p.lemma}
                        </span>
                      </div>
                      <div className="space-y-1">
                        <p dir="rtl" className="text-xs font-semibold text-stone-800 line-clamp-2">
                          {p.meaningAr}
                        </p>
                        <p className="text-[11px] text-stone-600 line-clamp-2">{p.meaningEn}</p>
                      </div>
                      <div className="pt-1.5 border-t border-stone-100 flex items-center justify-between text-[11px]">
                        <span className="text-stone-500">{p.posLabel}</span>
                        <span className="font-mono-tabular font-extrabold text-emerald-900">
                          {p.count.toLocaleString()}×
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
              {filteredParticles.length > visibleLimit && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((v) => v + 100)}
                    className="px-4 py-2 rounded-lg border border-[#B6CDA2] bg-white text-xs font-bold text-emerald-950 hover:bg-[#B6CDA2]/25"
                  >
                    عرض المزيد ({filteredParticles.length - visibleLimit} متبقي)
                  </button>
                </div>
              )}
            </>
          )}

          {activeTab === 'verbs' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {filteredVerbs.slice(0, visibleLimit).map(({ item: v, filteredCount }) => {
                  const formMeta = VERB_FORM_LABELS[v.verbForm];
                  const isActive =
                    inspection?.kind === 'verb' &&
                    inspection.titleAr === v.lemma &&
                    inspection.subtitle.includes(formMeta?.roman || `Form ${v.verbForm}`);
                  return (
                    <button
                      key={v.key}
                      type="button"
                      onClick={() => inspectVerb(v, filteredCount)}
                      className={`text-left rounded-xl border p-3 transition-colors flex flex-col justify-between gap-2 ${
                        isActive
                          ? 'border-emerald-800 bg-[#EEF4DF]'
                          : 'border-[#B6CDA2]/80 bg-white hover:bg-[#FCF9F0]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-[11px] font-bold text-emerald-900">
                            {formMeta ? `${formMeta.roman} · ${formMeta.ar}` : `Form ${v.verbForm}`}
                          </div>
                          {v.rootArabic && (
                            <div dir="rtl" className="text-xs font-semibold text-amber-900">
                              الجذر: {v.rootArabic.split('').join(' ')}
                            </div>
                          )}
                        </div>
                        <span dir="rtl" className="font-quran text-2xl text-stone-900 leading-none shrink-0">
                          {v.lemma}
                        </span>
                      </div>

                      {v.meaningSummary && (
                        <p className="text-xs font-semibold text-stone-900 line-clamp-2">
                          {v.meaningSummary}
                        </p>
                      )}

                      {(v.presentFormAr || v.pastFormAr) && (
                        <div className="text-[11.5px] text-stone-700 flex items-center gap-2.5 flex-wrap">
                          {v.presentFormAr && (
                            <span>
                              المضارع:{' '}
                              <strong dir="rtl" className="font-corpus-ar text-sm text-emerald-950">
                                {v.presentFormAr}
                              </strong>
                            </span>
                          )}
                          {v.pastFormAr && (
                            <span>
                              الماضي:{' '}
                              <strong dir="rtl" className="font-corpus-ar text-sm text-emerald-950">
                                {v.pastFormAr}
                              </strong>
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 text-[11px] text-stone-600 pt-1.5 border-t border-stone-100">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {v.voices.map((vo) => (
                            <span key={vo} className="font-semibold">
                              {VOICE_LABELS[vo].en}
                            </span>
                          ))}
                          <span>·</span>
                          {v.aspects.map((asp) => (
                            <span key={asp}>{ASPECT_LABELS[asp].ar}</span>
                          ))}
                        </div>
                        <span className="font-mono-tabular font-extrabold text-emerald-900 shrink-0">
                          {filteredCount.toLocaleString()}×
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
              {filteredVerbs.length > visibleLimit && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((v) => v + 100)}
                    className="px-4 py-2 rounded-lg border border-[#B6CDA2] bg-white text-xs font-bold text-emerald-950 hover:bg-[#B6CDA2]/25"
                  >
                    Show More ({filteredVerbs.length - visibleLimit} remaining)
                  </button>
                </div>
              )}
            </>
          )}

          {activeTab === 'nouns' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {filteredNouns.slice(0, visibleLimit).map((n) => {
                  const isActive =
                    inspection?.kind === 'noun' &&
                    inspection.titleAr === n.lemma &&
                    inspection.subtitle.includes(n.categoryAr);
                  return (
                    <button
                      key={n.key}
                      type="button"
                      onClick={() => inspectNoun(n)}
                      className={`text-left rounded-xl border p-3 transition-colors flex flex-col justify-between gap-2 ${
                        isActive
                          ? 'border-emerald-800 bg-[#EEF4DF]'
                          : 'border-[#B6CDA2]/80 bg-white hover:bg-[#FCF9F0]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-[11px] font-bold text-emerald-900">
                            {n.categoryEn} · {n.categoryAr}
                          </div>
                          {n.rootArabic ? (
                            <div dir="rtl" className="text-xs font-semibold text-amber-900">
                              الجذر: {n.rootArabic.split('').join(' ')}
                            </div>
                          ) : (
                            <div className="text-[11px] text-stone-500">Rootless Form</div>
                          )}
                        </div>
                        <span dir="rtl" className="font-quran text-2xl text-stone-900 leading-none shrink-0">
                          {n.lemma}
                        </span>
                      </div>

                      {n.meaningSummary && (
                        <p className="text-xs font-semibold text-stone-900 line-clamp-2">
                          {n.meaningSummary}
                        </p>
                      )}

                      {(n.singularAr || n.pluralAr) && (
                        <div
                          dir="rtl"
                          className="text-[11.5px] text-stone-700 flex items-center gap-2 flex-wrap"
                        >
                          {n.singularAr && (
                            <span>
                              المفرد: <strong className="font-corpus-ar text-sm text-emerald-950">{n.singularAr}</strong>
                            </span>
                          )}
                          {n.pluralAr && (
                            <span>
                              الجمع: <strong className="font-corpus-ar text-sm text-emerald-950">{n.pluralAr}</strong>
                            </span>
                          )}
                        </div>
                      )}

                      <div className="pt-1.5 border-t border-stone-100 flex items-center justify-between text-[11px]">
                        <span className="text-stone-500">{n.categoryEn}</span>
                        <span className="font-mono-tabular font-extrabold text-emerald-900">
                          {n.count.toLocaleString()}×
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
              {filteredNouns.length > visibleLimit && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((v) => v + 100)}
                    className="px-4 py-2 rounded-lg border border-[#B6CDA2] bg-white text-xs font-bold text-emerald-950 hover:bg-[#B6CDA2]/25"
                  >
                    عرض المزيد ({filteredNouns.length - visibleLimit} متبقي)
                  </button>
                </div>
              )}
            </>
          )}

          {activeTab === 'roots' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {filteredRoots.slice(0, visibleLimit).map((r) => {
                  const isActive =
                    inspection?.kind === 'root' && inspection.titleAr === r.spacedRoot;
                  return (
                    <button
                      key={r.rootArabic}
                      type="button"
                      onClick={() => inspectRoot(r)}
                      className={`text-left rounded-xl border p-3 transition-colors flex flex-col justify-between gap-2 ${
                        isActive
                          ? 'border-emerald-800 bg-[#EEF4DF]'
                          : 'border-[#B6CDA2]/80 bg-white hover:bg-[#FCF9F0]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-0.5 text-[11px] text-stone-600">
                          <div className="font-bold text-emerald-950">
                            {r.verbCount} أفعال · {r.nounCount} أسماء
                          </div>
                          {r.topForms.length > 0 && (
                            <div dir="rtl" className="font-corpus-ar text-sm text-stone-800 truncate max-w-[160px]">
                              {r.topForms.join(' ، ')}
                            </div>
                          )}
                        </div>
                        <span dir="rtl" className="font-corpus-ar text-2xl font-bold text-amber-950 leading-none">
                          {r.spacedRoot}
                        </span>
                      </div>
                      <div className="pt-1.5 border-t border-stone-100 flex items-center justify-between text-[11px]">
                        <span className="text-stone-500">الجذر القرآني</span>
                        <span className="font-mono-tabular font-extrabold text-emerald-900">
                          {r.totalCount.toLocaleString()}× في القرآن
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
              {filteredRoots.length > visibleLimit && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((v) => v + 100)}
                    className="px-4 py-2 rounded-lg border border-[#B6CDA2] bg-white text-xs font-bold text-emerald-950 hover:bg-[#B6CDA2]/25"
                  >
                    عرض المزيد ({filteredRoots.length - visibleLimit} جذراً متبقياً)
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Right Column: Verses & Grammatical Occurrences Inspector */}
        {inspection && (
          <div className="lg:col-span-6 lg:sticky lg:top-16 rounded-xl border-2 border-[#B6CDA2] bg-white shadow-md flex flex-col max-h-[82vh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 border-b border-[#B6CDA2]/70 bg-[#EEF4DF] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span dir="rtl" className="font-quran text-2xl font-bold text-emerald-950">
                    {inspection.titleAr}
                  </span>
                  <span className="font-mono-tabular text-xs font-extrabold text-emerald-900 bg-white border border-[#B6CDA2] px-2 py-0.5 rounded-md">
                    {inspection.totalOccurrences.toLocaleString()}× in Quran
                  </span>
                </div>
                <p className="text-xs text-stone-700 font-medium truncate mt-0.5">
                  {inspection.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspection(null)}
                aria-label="Close occurrences panel"
                className="p-1.5 rounded-lg border border-[#B6CDA2] bg-white text-stone-700 hover:bg-red-50 hover:text-red-700 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3.5 space-y-3">
              {(inspection.meaningAr ||
                inspection.meaningEn ||
                inspection.pastFormAr ||
                inspection.presentFormAr ||
                inspection.singularAr ||
                inspection.pluralAr) && (
                <div className="rounded-lg border border-[#B6CDA2]/70 bg-[#FCF9F0] p-3 space-y-1.5">
                  {inspection.meaningAr && (
                    <p dir="rtl" className="text-sm font-bold text-emerald-950">
                      {inspection.meaningAr}
                    </p>
                  )}
                  {inspection.meaningEn && (
                    <p className="text-xs font-semibold text-stone-800">
                      Quranic Meanings: {inspection.meaningEn}
                    </p>
                  )}
                  {(inspection.presentFormAr || inspection.pastFormAr) && (
                    <div className="text-xs text-emerald-950 flex items-center gap-3 flex-wrap pt-0.5">
                      {inspection.presentFormAr && (
                        <span>
                          Present (المضارع):{' '}
                          <strong dir="rtl" className="font-corpus-ar text-sm">
                            {inspection.presentFormAr}
                          </strong>
                        </span>
                      )}
                      {inspection.pastFormAr && (
                        <span>
                          Past (الماضي):{' '}
                          <strong dir="rtl" className="font-corpus-ar text-sm">
                            {inspection.pastFormAr}
                          </strong>
                        </span>
                      )}
                    </div>
                  )}
                  {(inspection.singularAr || inspection.pluralAr) && (
                    <div className="text-xs text-emerald-950 flex items-center gap-3 flex-wrap pt-0.5">
                      {inspection.singularAr && (
                        <span>
                          Singular (المفرد):{' '}
                          <strong dir="rtl" className="font-corpus-ar text-sm">
                            {inspection.singularAr}
                          </strong>
                        </span>
                      )}
                      {inspection.pluralAr && (
                        <span>
                          Plural (الجمع):{' '}
                          <strong dir="rtl" className="font-corpus-ar text-sm">
                            {inspection.pluralAr}
                          </strong>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}

              {inspection.rootCoreMeaning && (
                <div className="rounded-lg border border-[#B6CDA2]/70 bg-[#FCF9F0] px-3 py-2 text-xs text-stone-800">
                  <span className="font-bold text-emerald-950">Quranic Meanings · المعاني القرآنية: </span>
                  <span>{inspection.rootCoreMeaning}</span>
                </div>
              )}

              {inspection.summary && (
                <div className="rounded-lg border border-[#B6CDA2]/70 bg-[#FCF9F0] p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                    <Layers className="w-3.5 h-3.5 text-emerald-800" />
                    <span>Derived Forms · المشتقات والأوزان في القرآن</span>
                  </div>
                  <p className="text-xs text-stone-700 leading-relaxed">{inspection.summary}</p>
                  {inspection.derivedForms && inspection.derivedForms.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {inspection.derivedForms.slice(0, 8).map((df, i) => (
                        <div
                          key={i}
                          className="px-2 py-1 rounded-md bg-white border border-[#B6CDA2]/50 text-[11px] text-stone-800"
                        >
                          {df}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {inspection.loading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-stone-600">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-800" />
                  <span className="text-xs font-medium">
                    Loading Quranic verses, meanings &amp; grammar…
                  </span>
                </div>
              ) : inspection.error ? (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {inspection.error}
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={occurrenceFilter}
                      onChange={(e) => setOccurrenceFilter(e.target.value)}
                      placeholder="Filter by meaning, surah, or ayah (e.g. 2:255)…"
                      className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-xs text-stone-900 focus:outline-none"
                    />
                  </div>

                  {filteredInspectionSections.map((sec, sIdx) => (
                    <div
                      key={`${sec.heading}-${sIdx}`}
                      className="rounded-xl border border-[#B6CDA2]/70 overflow-hidden"
                    >
                      <div className="px-3 py-2 bg-[#EEF4DF] border-b border-[#B6CDA2]/60 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-emerald-950">
                            {sec.formLabel || sec.heading}
                            {sec.meaning ? ` — “${sec.meaning}”` : ''}
                          </span>
                          <span className="text-[11px] font-mono-tabular font-semibold text-stone-700 shrink-0">
                            {sec.occurrences.length}×
                          </span>
                        </div>

                        {(sec.presentFormAr || sec.pastFormAr || sec.singularAr || sec.pluralAr) && (
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-emerald-950">
                            {sec.presentFormAr && (
                              <span>
                                Present (المضارع):{' '}
                                <span dir="rtl" className="font-corpus-ar font-bold text-sm">
                                  {sec.presentFormAr}
                                </span>
                              </span>
                            )}
                            {sec.pastFormAr && (
                              <span>
                                Past (الماضي):{' '}
                                <span dir="rtl" className="font-corpus-ar font-bold text-sm">
                                  {sec.pastFormAr}
                                </span>
                              </span>
                            )}
                            {sec.singularAr && (
                              <span>
                                Singular (المفرد):{' '}
                                <span dir="rtl" className="font-corpus-ar font-bold text-sm">
                                  {sec.singularAr}
                                </span>
                              </span>
                            )}
                            {sec.pluralAr && (
                              <span>
                                Plural (الجمع):{' '}
                                <span dir="rtl" className="font-corpus-ar font-bold text-sm">
                                  {sec.pluralAr}
                                </span>
                              </span>
                            )}
                          </div>
                        )}

                        {sec.meaningVariants && sec.meaningVariants.length > 0 && (
                          <div className="text-[11px] text-stone-700">
                            <span className="font-semibold text-stone-800">Meanings: </span>
                            <span>{sec.meaningVariants.join(' · ')}</span>
                          </div>
                        )}
                      </div>

                      <div className="divide-y divide-stone-100">
                        {sec.occurrences.map((occ, oIdx) => {
                          const ch = chapterMap.get(occ.surah);
                          const occKey = `${sIdx}-${occ.location}-${oIdx}`;
                          const isExpanded = Boolean(expandedOccKeys[occKey]);
                          const ayahKey = `${occ.surah}:${occ.ayah}`;
                          const verseData = versePayloads[ayahKey];
                          const isLoadingVerse = Boolean(loadingVerseKeys[ayahKey]);
                          const verseError = verseErrors[ayahKey];

                          return (
                            <div key={occKey} className="bg-white">
                              <button
                                type="button"
                                onClick={() => toggleOccurrenceExpand(occKey, occ.surah, occ.ayah)}
                                className="w-full text-left px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#FCF9F0] transition-colors"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex items-center gap-2 flex-wrap text-[11px] text-stone-700">
                                    <span className="font-mono-tabular font-bold text-emerald-950">
                                      {occ.surah}:{occ.ayah}
                                    </span>
                                    {ch && (
                                      <span className="font-bold text-stone-800">
                                        {ch.name_simple} ({ch.name_arabic})
                                      </span>
                                    )}
                                    {occ.transliteration && (
                                      <span className="font-mono text-sky-800">
                                        {occ.transliteration}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs font-bold text-stone-900">
                                    {occ.translation}
                                  </p>
                                  {occ.morphLabel && (
                                    <p className="text-[11px] text-stone-600">{occ.morphLabel}</p>
                                  )}
                                </div>

                                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                                  <div
                                    dir="rtl"
                                    className="font-corpus-ar text-lg text-stone-800 text-right"
                                  >
                                    {occ.beforeArabic && (
                                      <span className="text-stone-400">{occ.beforeArabic} </span>
                                    )}
                                    <span className="text-emerald-900 font-bold underline decoration-[#B6CDA2] decoration-2 underline-offset-4">
                                      {occ.targetArabic}
                                    </span>
                                    {occ.afterArabic && (
                                      <span className="text-stone-400"> {occ.afterArabic}</span>
                                    )}
                                  </div>
                                  {isExpanded ? (
                                    <ChevronUp className="w-4 h-4 text-emerald-900 shrink-0" />
                                  ) : (
                                    <ChevronDown className="w-4 h-4 text-emerald-800 shrink-0" />
                                  )}
                                </div>
                              </button>

                              {isExpanded && (
                                <div className="px-3.5 py-3 bg-[#FCF9F0] border-t border-[#B6CDA2]/40 space-y-2.5">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-stone-600">
                                      Full Ayah {occ.surah}:{occ.ayah}
                                      {ch ? ` · ${ch.name_simple} (${ch.name_arabic})` : ''}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => onJumpToMushaf(occ.surah, occ.ayah, occ.wordIndex)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#B6CDA2] bg-white text-[11px] font-bold text-emerald-950 hover:bg-[#EEF4DF] transition-colors shrink-0"
                                    >
                                      <span>Go to Ayah</span>
                                      <ArrowUpRight className="w-3.5 h-3.5" />
                                    </button>
                                  </div>

                                  {isLoadingVerse ? (
                                    <div className="py-2 flex items-center gap-2 text-xs text-stone-600">
                                      <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-800" />
                                      <span>Loading full verse &amp; translations…</span>
                                    </div>
                                  ) : verseError ? (
                                    <div className="text-xs text-red-700">{verseError}</div>
                                  ) : verseData ? (
                                    <div className="space-y-2">
                                      {verseData.verseTextUthmani && (
                                        <p
                                          dir="rtl"
                                          className="font-quran text-xl text-stone-900 leading-loose"
                                        >
                                          {verseData.verseTextUthmani}
                                        </p>
                                      )}
                                      {verseData.sahihTranslation && (
                                        <div className="pt-1.5 border-t border-stone-200/70 space-y-0.5">
                                          <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-900 block">
                                            Sahih International
                                          </span>
                                          <TranslationWithFootnotes
                                            text={verseData.sahihTranslation}
                                            className="text-xs text-stone-800 leading-relaxed"
                                          />
                                        </div>
                                      )}
                                      {verseData.muhsinKhanTranslation && (
                                        <div className="pt-1.5 border-t border-stone-200/70 space-y-0.5">
                                          <span className="text-[10px] font-bold uppercase tracking-wide text-amber-900 block">
                                            Al-Hilali &amp; Muhsin Khan
                                          </span>
                                          <TranslationWithFootnotes
                                            text={verseData.muhsinKhanTranslation}
                                            className="text-xs text-stone-800 leading-relaxed"
                                            accentClassName="text-amber-900 hover:text-amber-950"
                                          />
                                        </div>
                                      )}
                                    </div>
                                  ) : null}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
};
