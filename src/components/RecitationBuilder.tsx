import React, { useMemo, useRef, useState } from 'react';
import {
  Play,
  Plus,
  Trash2,
  Save,
  Upload,
  AlertTriangle,
  CheckCircle2,
  ArrowLeft,
  Search,
  Volume2,
  Link as LinkIcon,
  FolderOpen,
  Music2,
} from 'lucide-react';
import {
  Chapter,
  CustomAudioSource,
  CustomRecitationConfig,
  RecitationSegment,
  ReciterProfile,
} from '../types/quran';
import {
  saveAudioBlob,
  deleteAudioBlob,
  saveCustomAudioMeta,
} from '../utils/customAudioStore';

const JUZ_START_PAGES = [
  1, 22, 42, 62, 82, 102, 121, 142, 162, 182,
  201, 222, 242, 262, 282, 302, 322, 342, 362, 382,
  402, 422, 442, 462, 482, 502, 522, 542, 562, 582,
];

interface RecitationBuilderProps {
  chapters: Chapter[];
  reciters: ReciterProfile[];
  customAudioSources: CustomAudioSource[];
  onUpdateCustomAudioSources: (sources: CustomAudioSource[]) => void;
  savedPlaylists: CustomRecitationConfig[];
  onSavePlaylist: (config: CustomRecitationConfig) => Promise<void>;
  onDeletePlaylist: (id: string) => Promise<void>;
  onStartPlayback: (config: CustomRecitationConfig, startSegmentIdx?: number) => void;
  activeConfigId?: string;
  onDivideCustomAudio?: (sourceId: string) => void;
}

type UploadScopeType = 'surah' | 'ayah-range' | 'page' | 'juz';

function getScopeSummaryLabel(src: CustomAudioSource, chapters: Chapter[]): string {
  const ch = src.surah ? chapters.find((c) => c.id === src.surah) : undefined;
  if (src.scopeType === 'page' && src.pageStart) {
    return src.pageEnd && src.pageEnd > src.pageStart
      ? `صفحة ${src.pageStart}–${src.pageEnd}`
      : `صفحة ${src.pageStart}`;
  }
  if (src.scopeType === 'juz' && src.juz) {
    return `الجزء ${src.juz} (ص ${src.pageStart || JUZ_START_PAGES[src.juz - 1] || 1})`;
  }
  if (src.scopeType === 'ayah-range' && src.surah) {
    return `سورة ${ch?.name_arabic || src.surah} (${src.startAyah || 1}–${src.endAyah || ch?.verses_count || 1})`;
  }
  if (src.surah) {
    return `سورة ${ch?.name_arabic || src.surah}`;
  }
  return 'عام · All Quran';
}

export const RecitationBuilder: React.FC<RecitationBuilderProps> = ({
  chapters,
  reciters,
  customAudioSources,
  onUpdateCustomAudioSources,
  savedPlaylists,
  onSavePlaylist,
  onDeletePlaylist,
  onStartPlayback,
  activeConfigId,
  onDivideCustomAudio,
}) => {
  // Clean empty initial state — user chooses everything explicitly
  const [configName, setConfigName] = useState('');
  const [configId, setConfigId] = useState<string>(() => `rec-${Date.now()}`);
  const [surah, setSurah] = useState<number>(0); // 0 = Prompt "اختر السورة · Select Surah"
  const [autoFallback, setAutoFallback] = useState<boolean>(true);
  const [defaultFallbackId, setDefaultFallbackId] = useState<string>('mp3q-123');
  const [segments, setSegments] = useState<RecitationSegment[]>([]);

  // Explicit Upload Scope Controls (Surah / Ayah Range / Page / Juz)
  const [uploadScopeType, setUploadScopeType] = useState<UploadScopeType>('surah');
  const [uploadSurah, setUploadSurah] = useState<number>(0);
  const [uploadStartAyah, setUploadStartAyah] = useState<number>(1);
  const [uploadEndAyah, setUploadEndAyah] = useState<number>(7);
  const [uploadPageStart, setUploadPageStart] = useState<number>(1);
  const [uploadPageEnd, setUploadPageEnd] = useState<number>(1);
  const [uploadJuz, setUploadJuz] = useState<number>(1);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [reciterSearch, setReciterSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [builderWarning, setBuilderWarning] = useState<string | null>(null);
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [customLabelInput, setCustomLabelInput] = useState('');
  const [inlineUrlInputs, setInlineUrlInputs] = useState<Record<string, string>>({});
  const [pendingUploadSegmentIdx, setPendingUploadSegmentIdx] = useState<number | null>(null);

  const libraryFileInputRef = useRef<HTMLInputElement | null>(null);
  const segmentFileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedChapter = chapters.find((c) => c.id === surah);
  const maxAyahs = selectedChapter?.verses_count || 286;
  const uploadChapter = chapters.find((c) => c.id === uploadSurah);
  const uploadMaxAyahs = uploadChapter?.verses_count || 286;

  const reciterMap = useMemo(() => {
    const map = new Map<string, ReciterProfile>();
    for (const r of reciters) map.set(r.id, r);
    return map;
  }, [reciters]);

  const featuredReciters = useMemo(() => reciters.filter((r) => r.featured), [reciters]);

  const filteredCatalog = useMemo(() => {
    const q = reciterSearch.trim().toLowerCase();
    if (!q) return reciters.slice(0, 18);
    return reciters
      .filter(
        (r) =>
          r.name.toLowerCase().includes(q) ||
          (r.arabicName && r.arabicName.includes(q)) ||
          r.rewaya.toLowerCase().includes(q)
      )
      .slice(0, 24);
  }, [reciters, reciterSearch]);

  const completeFallbackCandidates = useMemo(
    () => reciters.filter((r) => r.isComplete),
    [reciters]
  );

  const handleSurahChange = (newSurah: number) => {
    setSurah(newSurah);
    setBuilderWarning(null);
    if (newSurah <= 0) return;
    const ch = chapters.find((c) => c.id === newSurah);
    const total = ch?.verses_count || 7;
    if (segments.length > 0) {
      setSegments((prev) =>
        prev.map((seg, idx) => ({
          ...seg,
          surah: newSurah,
          startAyah: idx === 0 ? 1 : Math.min(seg.startAyah, total),
          endAyah: idx === prev.length - 1 ? total : Math.min(seg.endAyah, total),
        }))
      );
    }
    // Sync upload scope default to this Surah if not yet selected
    if (uploadSurah === 0) {
      setUploadSurah(newSurah);
      setUploadStartAyah(1);
      setUploadEndAyah(total);
    }
  };

  const handleAddSegment = () => {
    if (surah <= 0) {
      setBuilderWarning('اختر السورة أولاً · Please choose a Surah first');
      return;
    }
    setBuilderWarning(null);
    const last = segments[segments.length - 1];
    const nextStart = last ? Math.min(maxAyahs, last.endAyah + 1) : 1;
    const defaultSource =
      customAudioSources.find((src) => src.surah === surah) || null;
    setSegments((prev) => [
      ...prev,
      {
        id: `seg-${Date.now()}`,
        surah,
        startAyah: nextStart,
        endAyah: maxAyahs,
        reciterId: defaultSource ? 'custom-upload' : 'mp3q-123',
        customAudioId: defaultSource?.id,
      },
    ]);
  };

  const handleSplitSegment = (idx: number) => {
    const seg = segments[idx];
    if (!seg || seg.endAyah - seg.startAyah < 1) return;
    const mid = Math.floor((seg.startAyah + seg.endAyah) / 2);
    const first: RecitationSegment = { ...seg, endAyah: mid };
    const second: RecitationSegment = {
      ...seg,
      id: `seg-${Date.now()}`,
      startAyah: mid + 1,
    };
    const next = [...segments];
    next.splice(idx, 1, first, second);
    setSegments(next);
  };

  const updateSegment = (idx: number, patch: Partial<RecitationSegment>) => {
    setSegments((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const removeSegment = (idx: number) => {
    setSegments((prev) => prev.filter((_, i) => i !== idx));
  };

  const resolveUploadScopeFields = (assignToSegmentIdx: number | null): Partial<CustomAudioSource> | null => {
    if (assignToSegmentIdx !== null && segments[assignToSegmentIdx]) {
      const seg = segments[assignToSegmentIdx];
      const ch = chapters.find((c) => c.id === seg.surah);
      return {
        scopeType: 'ayah-range',
        surah: seg.surah,
        startAyah: seg.startAyah,
        endAyah: seg.endAyah,
        pageStart: ch?.pages[0] || 1,
      };
    }

    if (uploadScopeType === 'surah') {
      if (uploadSurah <= 0) {
        setUploadError('يرجى تحديد السورة أولاً · Please choose which Surah this audio is for.');
        return null;
      }
      const ch = chapters.find((c) => c.id === uploadSurah);
      return {
        scopeType: 'surah',
        surah: uploadSurah,
        startAyah: 1,
        endAyah: ch?.verses_count || 1,
        pageStart: ch?.pages[0] || 1,
        pageEnd: ch?.pages[1] || ch?.pages[0] || 1,
      };
    }

    if (uploadScopeType === 'ayah-range') {
      if (uploadSurah <= 0) {
        setUploadError('يرجى تحديد السورة ونطاق الآيات · Select the Surah & Ayah range.');
        return null;
      }
      const ch = chapters.find((c) => c.id === uploadSurah);
      const maxA = ch?.verses_count || 286;
      const sA = Math.max(1, Math.min(maxA, uploadStartAyah || 1));
      const eA = Math.max(sA, Math.min(maxA, uploadEndAyah || sA));
      return {
        scopeType: 'ayah-range',
        surah: uploadSurah,
        startAyah: sA,
        endAyah: eA,
        pageStart: ch?.pages[0] || 1,
      };
    }

    if (uploadScopeType === 'page') {
      const pStart = Math.max(1, Math.min(604, uploadPageStart || 1));
      const pEnd = Math.max(pStart, Math.min(604, uploadPageEnd || pStart));
      const matchedCh = chapters.find((c) => pStart >= c.pages[0] && pStart <= c.pages[1]);
      return {
        scopeType: 'page',
        pageStart: pStart,
        pageEnd: pEnd,
        surah: matchedCh?.id,
      };
    }

    // juz
    const safeJuz = Math.max(1, Math.min(30, uploadJuz || 1));
    const jStartPage = JUZ_START_PAGES[safeJuz - 1] || 1;
    const jEndPage = safeJuz < 30 ? (JUZ_START_PAGES[safeJuz] || 604) - 1 : 604;
    const matchedCh = chapters.find((c) => jStartPage >= c.pages[0] && jStartPage <= c.pages[1]);
    return {
      scopeType: 'juz',
      juz: safeJuz,
      pageStart: jStartPage,
      pageEnd: jEndPage,
      surah: matchedCh?.id,
    };
  };

  const handleUploadCustomFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
    assignToSegmentIdx: number | null = null
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);

    const scopeFields = resolveUploadScopeFields(assignToSegmentIdx);
    if (!scopeFields) {
      e.target.value = '';
      return;
    }

    const id = `custom-${Date.now()}`;
    await saveAudioBlob(id, file);

    const tempMeta: CustomAudioSource = {
      id,
      label: '',
      fileName: file.name,
      isLocalUpload: true,
      ...scopeFields,
    };
    const scopeSuffix = getScopeSummaryLabel(tempMeta, chapters);
    const defaultLabel = `${file.name.replace(/\.[^.]+$/, '')} (${scopeSuffix})`;

    const newSource: CustomAudioSource = {
      ...tempMeta,
      label: customLabelInput.trim() || defaultLabel,
    };
    const updated = [newSource, ...customAudioSources];
    saveCustomAudioMeta(updated);
    onUpdateCustomAudioSources(updated);

    if (assignToSegmentIdx !== null) {
      updateSegment(assignToSegmentIdx, {
        reciterId: 'custom-upload',
        customAudioId: id,
      });
    }

    setCustomLabelInput('');
    setPendingUploadSegmentIdx(null);
    e.target.value = '';
  };

  const handleAddCustomUrl = (assignToSegmentIdx: number | null = null, explicitUrl?: string) => {
    const urlVal = (explicitUrl ?? customUrlInput).trim();
    if (!urlVal) return;
    setUploadError(null);

    const scopeFields = resolveUploadScopeFields(assignToSegmentIdx);
    if (!scopeFields) return;

    const id = `custom-url-${Date.now()}`;
    const tempMeta: CustomAudioSource = {
      id,
      label: '',
      url: urlVal,
      isLocalUpload: false,
      ...scopeFields,
    };
    const scopeSuffix = getScopeSummaryLabel(tempMeta, chapters);

    const newSource: CustomAudioSource = {
      ...tempMeta,
      label: customLabelInput.trim() || `تلاوة خاصة (${scopeSuffix})`,
    };
    const updated = [newSource, ...customAudioSources];
    saveCustomAudioMeta(updated);
    onUpdateCustomAudioSources(updated);

    if (assignToSegmentIdx !== null && segments[assignToSegmentIdx]) {
      const segInfo = segments[assignToSegmentIdx];
      updateSegment(assignToSegmentIdx, {
        reciterId: 'custom-upload',
        customAudioId: id,
      });
      setInlineUrlInputs((prev) => ({ ...prev, [segInfo.id]: '' }));
    } else {
      setCustomUrlInput('');
      setCustomLabelInput('');
    }
  };

  const handleDeleteCustomSource = async (source: CustomAudioSource) => {
    if (source.isLocalUpload) {
      await deleteAudioBlob(source.id).catch(() => {});
    }
    const updated = customAudioSources.filter((s) => s.id !== source.id);
    saveCustomAudioMeta(updated);
    onUpdateCustomAudioSources(updated);
  };

  const handlePlaySingleCustomSource = (src: CustomAudioSource) => {
    const targetSurah = src.surah || 1;
    const ch = chapters.find((c) => c.id === targetSurah);
    const startA = src.startAyah || 1;
    const endA = src.endAyah || ch?.verses_count || startA;
    const cfg: CustomRecitationConfig = {
      id: `quick-${src.id}`,
      name: src.label,
      surah: targetSurah,
      autoFallback: true,
      defaultFallbackReciterId: defaultFallbackId,
      segments: [
        {
          id: `qseg-${src.id}`,
          surah: targetSurah,
          startAyah: startA,
          endAyah: endA,
          reciterId: 'custom-upload',
          customAudioId: src.id,
        },
      ],
    };
    onStartPlayback(cfg, 0);
  };

  const buildCurrentConfig = (): CustomRecitationConfig | null => {
    if (surah <= 0) {
      setBuilderWarning('اختر السورة أولاً · Please select a Surah first.');
      return null;
    }
    if (segments.length === 0) {
      setBuilderWarning('أضف نطاق آيات واحد على الأقل · Add at least one Ayah range.');
      return null;
    }
    setBuilderWarning(null);
    return {
      id: configId,
      name:
        configName.trim() ||
        `تلاوة ${selectedChapter?.name_arabic || `سورة ${surah}`}`,
      surah,
      autoFallback,
      defaultFallbackReciterId: defaultFallbackId,
      segments,
    };
  };

  const handleSave = async () => {
    const cfg = buildCurrentConfig();
    if (!cfg) return;
    setSaving(true);
    try {
      await onSavePlaylist(cfg);
      setSaveBanner(`تم حفظ "${cfg.name}" · Saved`);
      setTimeout(() => setSaveBanner(null), 3500);
    } finally {
      setSaving(false);
    }
  };

  const handleStartConfiguredPlayback = (idx = 0) => {
    const cfg = buildCurrentConfig();
    if (!cfg) return;
    onStartPlayback(cfg, idx);
  };

  const handleLoadPlaylist = (pl: CustomRecitationConfig) => {
    setConfigId(pl.id);
    setConfigName(pl.name);
    setSurah(pl.surah);
    setAutoFallback(pl.autoFallback);
    setDefaultFallbackId(pl.defaultFallbackReciterId);
    setSegments(pl.segments);
    setBuilderWarning(null);
  };

  const triggerSegmentUpload = (idx: number) => {
    setPendingUploadSegmentIdx(idx);
    segmentFileInputRef.current?.click();
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Hidden input used by inline segment upload buttons */}
      <input
        ref={segmentFileInputRef}
        type="file"
        accept="audio/*"
        onChange={(e) => handleUploadCustomFile(e, pendingUploadSegmentIdx)}
        className="hidden"
      />

      {/* Top Studio Header */}
      <div className="p-5 rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 flex flex-wrap items-center justify-between gap-4 shadow-xl">
        <div dir="rtl" className="text-right">
          <h1 className="font-ar text-xl sm:text-2xl font-bold text-stone-900">
            منشئ التلاوة المخصصة متعدد القراء
          </h1>
          <p className="text-[11px] font-medium text-stone-500">
            Create Your Own Recitation — Multi-Reciter & Custom Audio Studio
          </p>
          <p className="text-xs text-stone-700 mt-1.5 max-w-2xl">
            اختر السورة وأضف نطاقات الآيات يدوياً، أو ارفع تسجيلاتك وحدد السورة أو الصفحة أو الجزء أو الآيات لتظهر فوراً في قائمة القراء أعلى المصحف.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {segments.length > 0 && (
            <button
              type="button"
              onClick={() => handleStartConfiguredPlayback(0)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-800 text-white hover:bg-emerald-900 transition-colors text-right"
            >
              <Play className="w-3.5 h-3.5 shrink-0" />
              <span className="leading-tight">
                <span className="block text-xs font-semibold">تشغيل التلاوة المخصصة</span>
                <span className="block text-[9.5px] text-emerald-100">Play Custom Sequence</span>
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Builder Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.3fr_0.7fr] gap-6 items-start">
        {/* LEFT: Range Composer & Playlists */}
        <div className="space-y-5">
          <div className="p-5 rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 space-y-5 shadow-xl">
            {/* Configuration Metadata Row */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div dir="rtl">
                <label
                  htmlFor="recitation-config-name"
                  className="block text-xs font-semibold text-stone-800 mb-1"
                >
                  اسم التلاوة المخصصة{' '}
                  <span className="text-[10px] font-normal text-stone-500">
                    · Configuration Name
                  </span>
                </label>
                <input
                  id="recitation-config-name"
                  type="text"
                  placeholder="مثال: تلاوة سورة الكهف…"
                  value={configName}
                  onChange={(e) => setConfigName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#B6CDA2] bg-white text-stone-900 focus-visible:outline-2 focus-visible:outline-emerald-700"
                />
              </div>

              <div dir="rtl">
                <label
                  htmlFor="recitation-surah-select"
                  className="block text-xs font-semibold text-stone-800 mb-1"
                >
                  السورة المختارة{' '}
                  <span className="text-[10px] font-normal text-stone-500">
                    · Select Surah
                  </span>
                </label>
                <select
                  id="recitation-surah-select"
                  value={surah}
                  onChange={(e) => handleSurahChange(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#B6CDA2] bg-white text-stone-900 focus-visible:outline-2 focus-visible:outline-emerald-700 font-semibold"
                >
                  <option value={0}>— اختر السورة · Select Surah —</option>
                  {chapters.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.id}. سورة {ch.name_arabic} ({ch.name_simple}) — {ch.verses_count} آية
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {builderWarning && (
              <div dir="rtl" className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
                <span>{builderWarning}</span>
              </div>
            )}

            {/* Global Incomplete Collection Fallback Policy */}
            <div
              dir="rtl"
              className="p-4 rounded-xl bg-white border border-[#B6CDA2]/70 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-stone-900">
                  سياسة القارئ البديل عند نقص المصحف{' '}
                  <span className="text-[10px] font-normal text-stone-500">
                    · Incomplete Collection Fallback
                  </span>
                </div>
                <p className="text-xs text-stone-600">
                  {surah > 0
                    ? `استبدال القارئ تلقائياً إذا لم يسجل سورة ${selectedChapter?.name_arabic || surah}.`
                    : 'استبدال القارئ تلقائياً عند اختيار السورة إذا لم تتوفر لديه.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoFallback}
                    onChange={(e) => setAutoFallback(e.target.checked)}
                    className="rounded border-[#B6CDA2] text-emerald-700 focus:ring-emerald-700"
                  />
                  <span>تفعيل البديل التلقائي · Auto-Fallback</span>
                </label>

                <select
                  aria-label="القارئ البديل الافتراضي · Default fallback reciter"
                  value={defaultFallbackId}
                  onChange={(e) => setDefaultFallbackId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-stone-900"
                >
                  {completeFallbackCandidates.slice(0, 25).map((r) => (
                    <option key={r.id} value={r.id}>
                      البديل: {r.arabicName || r.name} (١١٤/١١٤)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Ayah Range Segments List */}
            <div className="space-y-3">
              <div dir="rtl" className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-stone-900">
                  مقاطع نطاقات الآيات ({segments.length}){' '}
                  <span className="text-[10px] font-normal text-stone-500">
                    · Ayah Range Segments
                  </span>
                </h2>
                <button
                  type="button"
                  onClick={handleAddSegment}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-[#B6CDA2] text-black hover:bg-[#a3be8c] transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة نطاق آيات · Add Range</span>
                </button>
              </div>

              {segments.length === 0 ? (
                <div
                  dir="rtl"
                  className="p-6 rounded-xl border border-dashed border-[#B6CDA2] bg-white text-center space-y-2"
                >
                  <p className="text-xs font-bold text-stone-800">
                    لم يتم إضافة أي نطاق آيات بعد
                  </p>
                  <p className="text-[11px] text-stone-600">
                    اختر السورة من الأعلى ثم اضغط «إضافة نطاق آيات»، أو ارفع تلاوة محددة مباشرة من القسم الجانبي.
                  </p>
                </div>
              ) : (
                segments.map((seg, idx) => {
                  const isCustom = seg.reciterId === 'custom-upload';
                  const rec = reciterMap.get(seg.reciterId);
                  const isSurahMissing = !isCustom && rec && !rec.availableSurahs.includes(seg.surah);
                  const resolvedFallbackId = seg.fallbackReciterId || defaultFallbackId;
                  const fallbackRec = reciterMap.get(resolvedFallbackId);

                  return (
                    <div
                      key={seg.id}
                      className={`p-4 rounded-xl border transition-colors ${
                        isSurahMissing && !autoFallback
                          ? 'border-amber-400 bg-amber-50'
                          : isCustom
                          ? 'border-emerald-600/50 bg-emerald-50/70'
                          : 'border-[#B6CDA2]/60 bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-mono-tabular text-xs font-semibold text-stone-500 w-6">
                          0{idx + 1}
                        </span>

                        <div className="flex items-center gap-1.5">
                          <label className="text-xs text-stone-700">من آية</label>
                          <input
                            type="number"
                            min={1}
                            max={maxAyahs}
                            value={seg.startAyah}
                            onChange={(e) => {
                              const val = Math.max(1, Math.min(maxAyahs, Number(e.target.value) || 1));
                              updateSegment(idx, {
                                startAyah: val,
                                endAyah: Math.max(val, seg.endAyah),
                              });
                            }}
                            className="w-16 px-2 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-stone-900"
                          />
                        </div>

                        <div className="flex items-center gap-1.5">
                          <label className="text-xs text-stone-700">إلى آية</label>
                          <input
                            type="number"
                            min={seg.startAyah}
                            max={maxAyahs}
                            value={seg.endAyah}
                            onChange={(e) => {
                              const val = Math.max(
                                seg.startAyah,
                                Math.min(maxAyahs, Number(e.target.value) || seg.startAyah)
                              );
                              updateSegment(idx, { endAyah: val });
                            }}
                            className="w-16 px-2 py-1.5 text-xs font-mono-tabular rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-stone-900"
                          />
                        </div>

                        <div className="flex-1 min-w-[230px]">
                          <select
                            dir="rtl"
                            aria-label={`قارئ المقطع ${idx + 1}`}
                            value={seg.reciterId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              updateSegment(idx, {
                                reciterId: nextId,
                                customAudioId:
                                  nextId === 'custom-upload'
                                    ? customAudioSources[0]?.id
                                    : undefined,
                              });
                            }}
                            className="w-full px-3 py-1.5 text-xs font-medium rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-stone-900"
                          >
                            <optgroup label="تلاوتي المفضلة (ملف مرفوع / رابط) · Uploaded Audio">
                              <option value="custom-upload">
                                تلاوتي المرفوعة · My Uploaded Recitation
                              </option>
                            </optgroup>
                            <optgroup label="القراء المعتمدون · Featured Reciters">
                              {featuredReciters.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.arabicName || r.name} ({r.surahTotal}/114
                                  {r.hasExactAyahTiming ? ' · توقيت دقيق' : ' · تلاوة السورة'})
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="بقية القراء (MP3Quran) · All Reciters">
                              {reciters
                                .filter((r) => !r.featured)
                                .slice(0, 80)
                                .map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.arabicName || r.name} ({r.surahTotal}/114)
                                  </option>
                                ))}
                            </optgroup>
                          </select>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => triggerSegmentUpload(idx)}
                            title="ارفع ملف MP3 لهذا النطاق مباشرة"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border border-emerald-700/40 bg-emerald-50 text-emerald-900 hover:bg-emerald-100 transition-colors"
                          >
                            <Upload className="w-3 h-3" />
                            <span>رفع ملف · Upload MP3</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleStartConfiguredPlayback(idx)}
                            title="تشغيل من هذا المقطع · Play from segment"
                            className="p-1.5 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-emerald-800 hover:bg-[#B6CDA2]/25"
                          >
                            <Play className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSplitSegment(idx)}
                            disabled={seg.endAyah - seg.startAyah < 1}
                            className="px-2 py-1 text-[11px] font-medium rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-stone-800 hover:bg-[#B6CDA2]/25 disabled:opacity-40"
                          >
                            تقسيم · Split
                          </button>
                          <button
                            type="button"
                            onClick={() => removeSegment(idx)}
                            aria-label="حذف المقطع"
                            className="p-1.5 rounded-lg text-stone-500 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {isCustom && (
                        <div
                          dir="rtl"
                          className="mt-3 pt-3 border-t border-emerald-200 space-y-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <Music2 className="w-3.5 h-3.5 text-emerald-700" />
                              <span className="font-semibold text-stone-800">
                                تلاوتك لهذا النطاق ({seg.startAyah}–{seg.endAyah}):
                              </span>
                              {customAudioSources.length > 0 ? (
                                <select
                                  value={seg.customAudioId || customAudioSources[0].id}
                                  onChange={(e) =>
                                    updateSegment(idx, { customAudioId: e.target.value })
                                  }
                                  className="px-2.5 py-1 rounded-lg border border-[#B6CDA2] bg-white text-stone-900"
                                >
                                  {customAudioSources.map((src) => (
                                    <option key={src.id} value={src.id}>
                                      {src.label} — {getScopeSummaryLabel(src, chapters)}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="text-amber-700">
                                  لم يتم رفع ملف صوتي بعد — ارفع ملف MP3 الآن أو الصق رابطاً أدناه.
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => triggerSegmentUpload(idx)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-800 text-white hover:bg-emerald-900 font-medium"
                            >
                              <Upload className="w-3.5 h-3.5" />
                              <span>اختر ملف MP3/WAV · Upload</span>
                            </button>
                          </div>

                          <div className="flex items-center gap-2">
                            <input
                              type="url"
                              placeholder="أو الصق رابط ملف صوتي مباشر لهذا النطاق…"
                              value={inlineUrlInputs[seg.id] || ''}
                              onChange={(e) =>
                                setInlineUrlInputs((prev) => ({
                                  ...prev,
                                  [seg.id]: e.target.value,
                                }))
                              }
                              className="flex-1 px-2.5 py-1.5 text-xs rounded-lg border border-[#B6CDA2] bg-white text-stone-900"
                            />
                            <button
                              type="button"
                              disabled={!(inlineUrlInputs[seg.id] || '').trim()}
                              onClick={() => handleAddCustomUrl(idx, inlineUrlInputs[seg.id])}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#B6CDA2] text-black font-bold hover:bg-[#a3be8c] disabled:opacity-40"
                            >
                              <LinkIcon className="w-3 h-3" />
                              <span>ربط · Attach</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {isSurahMissing && (
                        <div
                          dir="rtl"
                          className="mt-3 pt-3 border-t border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-2 text-amber-900">
                            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
                            <span>
                              سورة {selectedChapter?.name_arabic || seg.surah} غير متوفرة لدى{' '}
                              <strong>{rec.arabicName || rec.name}</strong> ({rec.surahTotal}/114 سورة).
                              {autoFallback && fallbackRec && (
                                <>
                                  {' '}
                                  <ArrowLeft className="inline w-3 h-3 mx-0.5" /> سيتم التشغيل تلقائياً بصوت{' '}
                                  <strong>{fallbackRec.arabicName || fallbackRec.name}</strong>.
                                </>
                              )}
                            </span>
                          </div>

                          <select
                            aria-label="القارئ البديل لهذا المقطع"
                            value={resolvedFallbackId}
                            onChange={(e) =>
                              updateSegment(idx, { fallbackReciterId: e.target.value })
                            }
                            className="px-2.5 py-1 rounded-lg border border-amber-300 bg-[#FCF9F0] text-stone-900"
                          >
                            {completeFallbackCandidates.slice(0, 25).map((r) => (
                              <option key={r.id} value={r.id}>
                                البديل: {r.arabicName || r.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {!isCustom && rec && !isSurahMissing && (
                        <div
                          dir="rtl"
                          className="mt-2 flex items-center gap-2 text-[11px] text-stone-600"
                        >
                          <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
                          <span>
                            سورة {selectedChapter?.name_arabic || seg.surah} متوفرة ·{' '}
                            {rec.hasExactAyahTiming
                              ? 'توقيت دقيق بالمللي ثانية لكل آية (Exact ms timing)'
                              : 'بث صوتي كامل للسورة (Surah MP3 stream)'}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Save Row */}
            <div className="pt-4 border-t border-[#B6CDA2]/40 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-emerald-800 font-medium">
                {saveBanner || ''}
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving || segments.length === 0 || surah <= 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-[#B6CDA2] bg-white text-stone-900 hover:bg-[#B6CDA2]/20 transition-colors disabled:opacity-40"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? 'جارٍ الحفظ…' : 'حفظ الترتيب · Save'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleStartConfiguredPlayback(0)}
                  disabled={segments.length === 0 || surah <= 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-800 text-white hover:bg-emerald-900 transition-colors disabled:opacity-40"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>استمع الآن · Listen Now</span>
                </button>
              </div>
            </div>
          </div>

          {/* Saved Custom Recitation Configurations */}
          <div
            dir="rtl"
            className="p-5 rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 shadow-xl"
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-emerald-800" />
                <h3 className="text-sm font-semibold text-stone-900">
                  التلاوات المحفوظة ({savedPlaylists.length}){' '}
                  <span className="text-[10px] font-normal text-stone-500">
                    · Saved Configurations
                  </span>
                </h3>
              </div>
            </div>

            {savedPlaylists.length === 0 ? (
              <p className="text-xs text-stone-600 py-3">
                لا توجد قوائم محفوظة بعد. اختر السورة وأضف المقاطع ثم اضغط «حفظ الترتيب» للرجوع إليها في أي وقت.
              </p>
            ) : (
              <div className="divide-y divide-[#B6CDA2]/30">
                {savedPlaylists.map((pl) => {
                  const ch = chapters.find((c) => c.id === pl.surah);
                  const isActive = activeConfigId === pl.id;
                  return (
                    <div
                      key={pl.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-stone-900 truncate">
                          {pl.name}
                        </div>
                        <div className="text-xs text-stone-600">
                          سورة {ch?.name_arabic || pl.surah} ({ch?.name_simple}) · {pl.segments.length} مقاطع
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleLoadPlaylist(pl)}
                          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#B6CDA2] bg-white text-stone-800 hover:bg-[#B6CDA2]/20"
                        >
                          تعديل · Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onStartPlayback(pl, 0)}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg ${
                            isActive
                              ? 'bg-emerald-800 text-white'
                              : 'bg-emerald-50 text-emerald-900 border border-emerald-700/30'
                          }`}
                        >
                          <Play className="w-3 h-3" />
                          <span>تشغيل · Play</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeletePlaylist(pl.id)}
                          aria-label={`حذف ${pl.name}`}
                          className="p-1.5 text-stone-500 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Uploaded Favourite Recitations (Asked Surah/Page/Juz/Ayah Scope!) + Reciter Directory */}
        <div className="space-y-5">
          <div
            dir="rtl"
            className="p-5 rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 space-y-4 shadow-xl"
          >
            <div>
              <h3 className="text-sm font-bold text-stone-900">
                رفع تلاوتي الخاصة وتحديد موضعها
              </h3>
              <p className="text-[10px] text-stone-500">
                Upload Recitation & Specify Surah, Ayah Range, Page, or Juz
              </p>
              <p className="text-xs text-stone-600 mt-1">
                حدد السورة أو نطاق الآيات أو الصفحة أو الجزء قبل الرفع، وستظهر تلاوتك أول خيار في قائمة القارئ داخل صفحة المصحف.
              </p>
            </div>

            {/* Scope Selector: Surah | Ayah Range | Page | Juz */}
            <div className="space-y-2.5 bg-white p-3 rounded-xl border border-[#B6CDA2]/70">
              <div className="text-[11px] font-bold text-stone-800">
                ١. حدد الموضع · Choose Scope
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                {(
                  [
                    { id: 'surah', label: 'سورة · Surah' },
                    { id: 'ayah-range', label: 'آيات · Ayah Range' },
                    { id: 'page', label: 'صفحة · Page' },
                    { id: 'juz', label: 'جزء · Juz' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setUploadScopeType(opt.id);
                      setUploadError(null);
                    }}
                    className={`py-1.5 px-2 rounded-lg border font-bold transition-colors ${
                      uploadScopeType === opt.id
                        ? 'bg-emerald-800 border-emerald-900 text-white'
                        : 'bg-[#FCF9F0] border-[#B6CDA2] text-stone-800 hover:bg-[#B6CDA2]/20'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {(uploadScopeType === 'surah' || uploadScopeType === 'ayah-range') && (
                <div className="space-y-2">
                  <select
                    aria-label="اختر السورة للرفع · Select Surah for upload"
                    value={uploadSurah}
                    onChange={(e) => {
                      const sid = Number(e.target.value);
                      setUploadSurah(sid);
                      setUploadError(null);
                      const ch = chapters.find((c) => c.id === sid);
                      if (ch) {
                        setUploadStartAyah(1);
                        setUploadEndAyah(ch.verses_count);
                      }
                    }}
                    className="w-full px-2.5 py-1.5 text-xs font-bold rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] text-stone-900"
                  >
                    <option value={0}>— اختر السورة · Select Surah —</option>
                    {chapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.id}. سورة {ch.name_arabic} ({ch.name_simple})
                      </option>
                    ))}
                  </select>

                  {uploadScopeType === 'ayah-range' && uploadSurah > 0 && (
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <label className="block text-[10px] text-stone-600 mb-0.5">
                          من آية · From Ayah
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={uploadMaxAyahs}
                          value={uploadStartAyah}
                          onChange={(e) => {
                            const v = Math.max(1, Math.min(uploadMaxAyahs, Number(e.target.value) || 1));
                            setUploadStartAyah(v);
                            if (uploadEndAyah < v) setUploadEndAyah(v);
                          }}
                          className="w-full px-2 py-1 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-stone-600 mb-0.5">
                          إلى آية · To Ayah
                        </label>
                        <input
                          type="number"
                          min={uploadStartAyah}
                          max={uploadMaxAyahs}
                          value={uploadEndAyah}
                          onChange={(e) => {
                            const v = Math.max(
                              uploadStartAyah,
                              Math.min(uploadMaxAyahs, Number(e.target.value) || uploadStartAyah)
                            );
                            setUploadEndAyah(v);
                          }}
                          className="w-full px-2 py-1 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {uploadScopeType === 'page' && (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <label className="block text-[10px] text-stone-600 mb-0.5">
                      من صفحة · Page From
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={604}
                      value={uploadPageStart}
                      onChange={(e) => {
                        const v = Math.max(1, Math.min(604, Number(e.target.value) || 1));
                        setUploadPageStart(v);
                        if (uploadPageEnd < v) setUploadPageEnd(v);
                      }}
                      className="w-full px-2 py-1 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-stone-600 mb-0.5">
                      إلى صفحة · Page To
                    </label>
                    <input
                      type="number"
                      min={uploadPageStart}
                      max={604}
                      value={uploadPageEnd}
                      onChange={(e) => {
                        const v = Math.max(uploadPageStart, Math.min(604, Number(e.target.value) || uploadPageStart));
                        setUploadPageEnd(v);
                      }}
                      className="w-full px-2 py-1 rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] font-mono-tabular"
                    />
                  </div>
                </div>
              )}

              {uploadScopeType === 'juz' && (
                <div>
                  <label className="block text-[10px] text-stone-600 mb-0.5">
                    اختر الجزء · Select Juz
                  </label>
                  <select
                    value={uploadJuz}
                    onChange={(e) => setUploadJuz(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs font-bold rounded-lg border border-[#B6CDA2] bg-[#FCF9F0]"
                  >
                    {JUZ_START_PAGES.map((pg, idx) => (
                      <option key={idx + 1} value={idx + 1}>
                        الجزء {idx + 1} · Juz {idx + 1} (ص {pg})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {uploadError && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-[11px] text-amber-900 font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                <span>{uploadError}</span>
              </div>
            )}

            <div className="space-y-2.5">
              <input
                type="text"
                placeholder="اسم القارئ أو التلاوة (اختياري) · Reciter / Track Name"
                value={customLabelInput}
                onChange={(e) => setCustomLabelInput(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#B6CDA2] bg-white text-stone-900"
              />

              <input
                ref={libraryFileInputRef}
                type="file"
                accept="audio/*"
                onChange={(e) => handleUploadCustomFile(e, null)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => {
                  const ok = resolveUploadScopeFields(null);
                  if (!ok) return;
                  libraryFileInputRef.current?.click();
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-bold rounded-lg border border-dashed border-emerald-700/70 bg-white text-emerald-900 hover:bg-emerald-50 transition-colors"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>رفع ملف صوتي (MP3 / WAV / M4A)</span>
              </button>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="url"
                  placeholder="أو الصق رابط ملف MP3 مباشر…"
                  value={customUrlInput}
                  onChange={(e) => setCustomUrlInput(e.target.value)}
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-[#B6CDA2] bg-white text-stone-900"
                />
                <button
                  type="button"
                  onClick={() => handleAddCustomUrl(null)}
                  disabled={!customUrlInput.trim()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-lg bg-[#B6CDA2] text-black hover:bg-[#a3be8c] disabled:opacity-40"
                >
                  <LinkIcon className="w-3 h-3" />
                  <span>إضافة</span>
                </button>
              </div>
            </div>

            {customAudioSources.length > 0 && (
              <div className="pt-3 border-t border-[#B6CDA2]/40 space-y-2">
                <div className="text-[11px] font-bold text-emerald-950">
                  التلاوات المرفوعة ({customAudioSources.length}) — اضغط تشغيل للذهاب للموضع مباشرة
                </div>
                {customAudioSources.map((src) => (
                  <div
                    key={src.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white border border-[#B6CDA2]/50 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-stone-900 truncate">
                        {src.label}
                      </div>
                      <div className="text-[10.5px] text-emerald-800 font-semibold">
                        {getScopeSummaryLabel(src, chapters)}
                      </div>
                      <div className="text-[10px] text-stone-500 truncate">
                        {src.isLocalUpload ? `محلي (${src.fileName})` : src.url}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {onDivideCustomAudio && (
                        <button
                          type="button"
                          onClick={() => onDivideCustomAudio(src.id)}
                          title="تقسيم أو تقطيع آية بآية · Open in Audio Division Studio"
                          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-[#B6CDA2] bg-[#EEF4DF] text-emerald-950 text-[11px] font-bold hover:bg-[#B6CDA2]/60"
                        >
                          <span>تقسيم</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handlePlaySingleCustomSource(src)}
                        title="تشغيل في المصحف والانتقال إلى الموضع"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-800 text-white text-[11px] font-bold hover:bg-emerald-900"
                      >
                        <Play className="w-3 h-3" />
                        <span>تشغيل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomSource(src)}
                        aria-label={`حذف ${src.label}`}
                        className="p-1 text-stone-500 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Reciters & Collection Completeness Directory */}
          <div
            dir="rtl"
            className="p-5 rounded-2xl border-2 border-[#B6CDA2] bg-[#FCF9F0] text-stone-900 space-y-4 shadow-xl"
          >
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                دليل القراء وتوافر السور ({reciters.length} قارئاً)
              </h3>
              <p className="text-[10px] text-stone-500">
                Reciter Collection Completeness & Mujawwad Editions
              </p>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-stone-500 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="ابحث عن قارئ (عبد الباسط، المنشاوي، الحصري، القطامي)…"
                value={reciterSearch}
                onChange={(e) => setReciterSearch(e.target.value)}
                className="w-full pr-8 pl-3 py-2 text-xs rounded-lg border border-[#B6CDA2] bg-white text-stone-900"
              />
            </div>

            <div className="max-h-[380px] overflow-y-auto custom-scrollbar divide-y divide-[#B6CDA2]/30">
              {filteredCatalog.map((r) => {
                const targetS = surah > 0 ? surah : uploadSurah;
                const availableInCurrentSurah = targetS > 0 ? r.availableSurahs.includes(targetS) : r.isComplete;
                return (
                  <div key={r.id} className="py-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-stone-900 truncate">
                          {r.arabicName || r.name}
                        </div>
                        <div className="text-[10px] text-stone-500 truncate">
                          {r.name} · {r.rewaya}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-mono-tabular font-semibold whitespace-nowrap shrink-0 ${
                          r.isComplete ? 'text-emerald-800' : 'text-amber-700'
                        }`}
                      >
                        {r.surahTotal}/114
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-stone-600">
                        {r.hasExactAyahTiming
                          ? 'توقيت دقيق بالآية'
                          : 'ملف سورة متصلة'}
                      </span>
                      {targetS > 0 && (
                        <span
                          className={
                            availableInCurrentSurah
                              ? 'text-emerald-800'
                              : 'text-amber-700 font-medium'
                          }
                        >
                          {availableInCurrentSurah
                            ? `متوفر في سورة ${chapters.find((c) => c.id === targetS)?.name_arabic || targetS}`
                            : `غير متوفر في السورة`}
                        </span>
                      )}
                    </div>

                    {!r.isComplete && r.missingSurahs.length <= 10 && (
                      <div className="text-[11px] text-stone-600 flex items-center gap-1">
                        <Volume2 className="w-3 h-3 shrink-0" />
                        <span>السور الناقصة: {r.missingSurahs.join('، ')}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
