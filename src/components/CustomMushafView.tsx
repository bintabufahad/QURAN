import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  FileUp,
  ImagePlus,
  Trash2,
  Link2,
  Link2Off,
  Loader2,
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  Check,
  X,
} from 'lucide-react';
import { Chapter } from '../types/quran';
import {
  clearCustomMushaf,
  CustomMushafMeta,
  getCustomMushafPageImageUrl,
  getCustomMushafPdfBlob,
  loadCustomMushafMeta,
  resolveCustomTargetPage,
  saveCustomMushafImages,
  saveCustomMushafMeta,
  saveCustomMushafPdf,
  sortImageFilesNaturally,
} from '../utils/customMushafStore';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface CustomMushafViewProps {
  madaniPage: number;
  chapters?: Chapter[];
}

type PendingUpload =
  | {
      kind: 'pdf';
      file: File;
      doc: pdfjsLib.PDFDocumentProxy;
      totalPages: number;
      anchorPdfPage: number;
      anchorQuranPage: number;
    }
  | {
      kind: 'images';
      files: File[];
      assignedQuranPages: number[];
      startQuranPage: number;
    };

export const CustomMushafView: React.FC<CustomMushafViewProps> = ({
  madaniPage,
  chapters = [],
}) => {
  const [meta, setMeta] = useState<CustomMushafMeta | null>(() => loadCustomMushafMeta());
  const [standalonePage, setStandalonePage] = useState(1);
  const [loadingAsset, setLoadingAsset] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [pendingUpload, setPendingUpload] = useState<PendingUpload | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const loadedPdfIdRef = useRef<string | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const imagesInputRef = useRef<HTMLInputElement | null>(null);

  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 500, h: 680 });

  const targetPage = resolveCustomTargetPage(meta, madaniPage, standalonePage);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId = 0;

    const applySize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setBoxSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };

    const scheduleSize = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        applySize();
      });
    };

    applySize();
    const ro = new ResizeObserver(scheduleSize);
    ro.observe(el);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [meta, pendingUpload]);

  // Render PDF page scaled cleanly to fit box with zero scroll
  useEffect(() => {
    if (!meta || meta.type !== 'pdf' || pendingUpload) return;
    let cancelled = false;

    const loadAndRender = async () => {
      setLoadingAsset(true);
      setStatusError(null);
      try {
        if (loadedPdfIdRef.current !== meta.id || !pdfDocRef.current) {
          const blob = await getCustomMushafPdfBlob(meta.id);
          if (!blob) {
            throw new Error('Stored Mushaf PDF file could not be found in browser storage.');
          }
          const buf = await blob.arrayBuffer();
          const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
          if (cancelled) return;
          pdfDocRef.current = doc;
          loadedPdfIdRef.current = meta.id;
        }

        const doc = pdfDocRef.current;
        if (!doc) return;
        const pageNum = Math.max(1, Math.min(doc.numPages, targetPage));
        const pdfPage = await doc.getPage(pageNum);
        if (cancelled) return;

        const baseViewport = pdfPage.getViewport({ scale: 1 });
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const availW = Math.max(120, boxSize.w - 8);
        const availH = Math.max(120, boxSize.h - 8);
        const fitScale = Math.min(availW / baseViewport.width, availH / baseViewport.height);
        const viewport = pdfPage.getViewport({ scale: fitScale * dpr });

        const canvas = pdfCanvasRef.current;
        if (!canvas) return;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore
          }
        }
        const task = pdfPage.render({
          canvas,
          canvasContext: ctx,
          viewport,
        });
        renderTaskRef.current = task;
        await task.promise;
        if (!cancelled) setLoadingAsset(false);
      } catch (err: any) {
        if (!cancelled && err?.name !== 'RenderingCancelledException') {
          setStatusError(err?.message || 'Failed to render Mushaf PDF page');
          setLoadingAsset(false);
        }
      }
    };

    loadAndRender();
    return () => {
      cancelled = true;
    };
  }, [meta, targetPage, boxSize, pendingUpload]);

  // Load Image page URL from IndexedDB
  useEffect(() => {
    if (!meta || meta.type !== 'images' || pendingUpload) {
      setImageUrl(null);
      return;
    }
    let cancelled = false;
    let objectUrl: string | null = null;
    setLoadingAsset(true);
    setStatusError(null);

    getCustomMushafPageImageUrl(meta.id, targetPage)
      .then((url) => {
        if (cancelled) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setImageUrl(url);
        setLoadingAsset(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setStatusError(err?.message || 'Failed to load Mushaf page image');
          setLoadingAsset(false);
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [meta, targetPage, pendingUpload]);

  const handleSelectPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLoadingAsset(true);
    setStatusError(null);
    try {
      const buf = await file.arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
      setPendingUpload({
        kind: 'pdf',
        file,
        doc,
        totalPages: doc.numPages,
        anchorPdfPage: 1,
        anchorQuranPage: madaniPage || 1,
      });
    } catch (err: any) {
      setStatusError(err?.message || 'Could not read PDF file.');
    } finally {
      setLoadingAsset(false);
    }
  };

  const handleSelectImages = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const sorted = sortImageFilesNaturally(files);
    e.target.value = '';
    setStatusError(null);

    const startPg = madaniPage || 1;
    setPendingUpload({
      kind: 'images',
      files: sorted,
      startQuranPage: startPg,
      assignedQuranPages: sorted.map((_, idx) => Math.min(604, startPg + idx)),
    });
  };

  const handleConfirmPendingUpload = async () => {
    if (!pendingUpload) return;
    setLoadingAsset(true);
    setStatusError(null);
    try {
      if (pendingUpload.kind === 'pdf') {
        const offset = pendingUpload.anchorPdfPage - pendingUpload.anchorQuranPage;
        pdfDocRef.current = pendingUpload.doc;
        const saved = await saveCustomMushafPdf(
          pendingUpload.file,
          pendingUpload.totalPages,
          offset
        );
        loadedPdfIdRef.current = saved.id;
        setMeta(saved);
        setStandalonePage(1);
        setPendingUpload(null);
      } else {
        const pageMap: Record<string, number> = {};
        pendingUpload.assignedQuranPages.forEach((qPg, idx) => {
          const clampedQ = Math.max(1, Math.min(604, qPg || 1));
          pageMap[String(clampedQ)] = idx + 1;
        });
        const offset = 1 - pendingUpload.startQuranPage;
        const saved = await saveCustomMushafImages(
          pendingUpload.files,
          `مصحفي (${pendingUpload.files.length} صفحة)`,
          offset,
          pageMap
        );
        pdfDocRef.current = null;
        loadedPdfIdRef.current = null;
        setMeta(saved);
        setStandalonePage(1);
        setPendingUpload(null);
      }
    } catch (err: any) {
      setStatusError(err?.message || 'Failed to save Mushaf files.');
    } finally {
      setLoadingAsset(false);
    }
  };

  const updateOffset = (delta: number) => {
    if (!meta) return;
    const next: CustomMushafMeta = {
      ...meta,
      pageOffset: (meta.pageOffset || 0) + delta,
      updatedAt: new Date().toISOString(),
    };
    saveCustomMushafMeta(next);
    setMeta(next);
  };

  const toggleSync = () => {
    if (!meta) return;
    const next: CustomMushafMeta = {
      ...meta,
      syncWithMadaniPage: !meta.syncWithMadaniPage,
      updatedAt: new Date().toISOString(),
    };
    saveCustomMushafMeta(next);
    setMeta(next);
  };

  const handleClear = async () => {
    await clearCustomMushaf();
    pdfDocRef.current = null;
    loadedPdfIdRef.current = null;
    setImageUrl(null);
    setMeta(null);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5 overflow-hidden relative z-[2]">
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        onChange={handleSelectPdf}
        className="hidden"
      />
      <input
        ref={imagesInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleSelectImages}
        className="hidden"
      />

      {pendingUpload ? (
        <div className="flex-1 min-h-0 rounded-xl border-2 border-[#B6CDA2] bg-white p-4 sm:p-5 overflow-y-auto custom-scrollbar flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#B6CDA2]/60">
              <div>
                <h3 className="text-sm font-extrabold text-emerald-950">
                  تحديد صفحات المصحف · Specify Page Numbers Before Saving
                </h3>
                <p className="text-xs text-stone-600">
                  {pendingUpload.kind === 'pdf'
                    ? `${pendingUpload.file.name} (${pendingUpload.totalPages} صفحة في الملف)`
                    : `تم اختيار ${pendingUpload.files.length} صورة — حدد رقم صفحة القرآن لكل صورة`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingUpload(null)}
                className="p-1.5 rounded-lg border border-[#B6CDA2] text-stone-700 hover:bg-red-50 hover:text-red-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pendingUpload.kind === 'pdf' ? (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl bg-[#FCF9F0] border border-[#B6CDA2] p-3 space-y-2.5">
                  <div className="font-bold text-emerald-950">
                    مطابقة رقم صفحة الملف مع رقم صفحة القرآن (1–604):
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="block text-[11px] font-semibold text-stone-700">
                        رقم الصفحة داخل ملف الـ PDF (مثلاً 1 أو 3 بعد الغلاف)
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={pendingUpload.totalPages}
                        value={pendingUpload.anchorPdfPage}
                        onChange={(e) =>
                          setPendingUpload({
                            ...pendingUpload,
                            anchorPdfPage: Math.max(
                              1,
                              Math.min(pendingUpload.totalPages, Number(e.target.value) || 1)
                            ),
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-white font-mono-tabular font-bold text-stone-900"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="block text-[11px] font-semibold text-stone-700">
                        توافق صفحة القرآن الكريم رقم (1–604)
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={604}
                        value={pendingUpload.anchorQuranPage}
                        onChange={(e) =>
                          setPendingUpload({
                            ...pendingUpload,
                            anchorQuranPage: Math.max(
                              1,
                              Math.min(604, Number(e.target.value) || 1)
                            ),
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-white font-mono-tabular font-bold text-stone-900"
                      />
                    </label>
                  </div>

                  {chapters.length > 0 && (
                    <label className="block space-y-1">
                      <span className="block text-[11px] font-semibold text-stone-700">
                        أو اختر السورة التي تبدأ عندها تلك الصفحة (اختياري):
                      </span>
                      <select
                        value=""
                        onChange={(e) => {
                          const sid = Number(e.target.value);
                          const ch = chapters.find((c) => c.id === sid);
                          if (ch) {
                            setPendingUpload({
                              ...pendingUpload,
                              anchorQuranPage: ch.pages[0],
                            });
                          }
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-white font-bold text-stone-900"
                      >
                        <option value="">اختر السورة لضبط رقم الصفحة تلقائياً…</option>
                        {chapters.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.id}. {ch.name_arabic} ({ch.name_simple}) — صفحة {ch.pages[0]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl bg-[#FCF9F0] border border-[#B6CDA2] p-3 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <label className="space-y-1">
                      <span className="block text-[11px] font-bold text-emerald-950">
                        تبدأ الصورة الأولى من صفحة القرآن رقم (1–604):
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={604}
                        value={pendingUpload.startQuranPage}
                        onChange={(e) => {
                          const startPg = Math.max(
                            1,
                            Math.min(604, Number(e.target.value) || 1)
                          );
                          setPendingUpload({
                            ...pendingUpload,
                            startQuranPage: startPg,
                            assignedQuranPages: pendingUpload.files.map((_, idx) =>
                              Math.min(604, startPg + idx)
                            ),
                          });
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-white font-mono-tabular font-bold text-stone-900"
                      />
                    </label>

                    {chapters.length > 0 && (
                      <label className="space-y-1">
                        <span className="block text-[11px] font-semibold text-stone-700">
                          أو ابدأ من سورة:
                        </span>
                        <select
                          value=""
                          onChange={(e) => {
                            const sid = Number(e.target.value);
                            const ch = chapters.find((c) => c.id === sid);
                            if (ch) {
                              const startPg = ch.pages[0];
                              setPendingUpload({
                                ...pendingUpload,
                                startQuranPage: startPg,
                                assignedQuranPages: pendingUpload.files.map((_, idx) =>
                                  Math.min(604, startPg + idx)
                                ),
                              });
                            }
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-white font-bold text-stone-900"
                        >
                          <option value="">اختر السورة…</option>
                          {chapters.map((ch) => (
                            <option key={ch.id} value={ch.id}>
                              {ch.id}. {ch.name_arabic} — صفحة {ch.pages[0]}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                </div>

                <div className="max-h-52 overflow-y-auto custom-scrollbar rounded-xl border border-[#B6CDA2]/70 divide-y divide-stone-100">
                  {pendingUpload.files.slice(0, 60).map((f, idx) => (
                    <div
                      key={`${f.name}-${idx}`}
                      className="px-3 py-1.5 flex items-center justify-between gap-2 bg-white"
                    >
                      <span className="text-[11px] font-medium text-stone-700 truncate">
                        {idx + 1}. {f.name}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10.5px] text-stone-500">صفحة القرآن:</span>
                        <input
                          type="number"
                          min={1}
                          max={604}
                          value={pendingUpload.assignedQuranPages[idx]}
                          onChange={(e) => {
                            const val = Math.max(1, Math.min(604, Number(e.target.value) || 1));
                            const nextPages = [...pendingUpload.assignedQuranPages];
                            nextPages[idx] = val;
                            setPendingUpload({
                              ...pendingUpload,
                              assignedQuranPages: nextPages,
                            });
                          }}
                          className="w-16 px-2 py-0.5 rounded border border-[#B6CDA2] font-mono-tabular font-bold text-stone-900 text-center"
                        />
                      </div>
                    </div>
                  ))}
                  {pendingUpload.files.length > 60 && (
                    <div className="px-3 py-2 text-[11px] text-stone-500 bg-[#FCF9F0]">
                      + {pendingUpload.files.length - 60} صورة إضافية مرتبة تلقائياً بالتتابع من الصفحة {pendingUpload.startQuranPage}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#B6CDA2]/50">
            <button
              type="button"
              onClick={() => setPendingUpload(null)}
              className="px-3 py-1.5 rounded-lg border border-[#B6CDA2] bg-white text-xs font-bold text-stone-700"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={handleConfirmPendingUpload}
              disabled={loadingAsset}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-bold hover:bg-emerald-900"
            >
              {loadingAsset ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>حفظ وترتيب الصفحات · Save Mushaf</span>
            </button>
          </div>
        </div>
      ) : !meta ? (
        <div className="flex-1 min-h-0 rounded-xl border-2 border-dashed border-[#B6CDA2] bg-[#FCF9F0] flex flex-col items-center justify-center p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#EEF4DF] border border-[#B6CDA2] flex items-center justify-center text-emerald-900">
            <BookOpenCheck className="w-6 h-6" />
          </div>
          <div className="max-w-md space-y-1.5">
            <h3 className="text-sm font-bold text-stone-900">
              ارفع مصحفك الخاص · Upload Your Personal Mushaf
            </h3>
            <p className="text-xs text-stone-600 leading-relaxed">
              Memorizing from the exact Mushaf layout your eyes are accustomed to strengthens visual Hifz recall. Upload any Mushaf PDF or page images and assign their exact Quran page numbers (1–604) — saved permanently on your device.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => pdfInputRef.current?.click()}
              disabled={loadingAsset}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-800 text-white text-xs font-bold hover:bg-emerald-900 transition-colors shadow-xs"
            >
              {loadingAsset ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
              <span>رفع ملف PDF</span>
            </button>
            <button
              type="button"
              onClick={() => imagesInputRef.current?.click()}
              disabled={loadingAsset}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border-2 border-[#B6CDA2] text-stone-900 text-xs font-bold hover:bg-[#B6CDA2]/25 transition-colors"
            >
              <ImagePlus className="w-4 h-4 text-emerald-800" />
              <span>رفع صور الصفحات</span>
            </button>
          </div>

          {statusError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 px-3 py-1.5 rounded-lg">
              {statusError}
            </p>
          )}
        </div>
      ) : (
        <>
          {/* Compact Calibration & Page Sync Strip */}
          <div className="shrink-0 px-2.5 py-1 rounded-lg border border-[#B6CDA2]/70 bg-[#EEF4DF] flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-stone-900 relative z-30">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-bold truncate max-w-[140px]" title={meta.name}>
                {meta.name}
              </span>
              <span className="font-mono-tabular text-[10.5px] bg-white px-1.5 py-0.5 rounded border border-[#B6CDA2]">
                p.{targetPage}/{meta.totalPages}
              </span>
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              <button
                type="button"
                onClick={toggleSync}
                title="Sync page number automatically with Madani Mushaf navigation"
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-bold ${
                  meta.syncWithMadaniPage
                    ? 'bg-[#B6CDA2] border-[#B6CDA2] text-black'
                    : 'bg-white border-[#B6CDA2] text-stone-700'
                }`}
              >
                {meta.syncWithMadaniPage ? (
                  <Link2 className="w-3 h-3" />
                ) : (
                  <Link2Off className="w-3 h-3" />
                )}
                <span>{meta.syncWithMadaniPage ? 'متزامن' : 'يدوي'}</span>
              </button>

              {meta.syncWithMadaniPage ? (
                <div className="inline-flex items-center gap-0.5 bg-white border border-[#B6CDA2] rounded px-1 py-0.5">
                  <button
                    type="button"
                    onClick={() => updateOffset(-1)}
                    className="px-1 font-bold hover:bg-[#B6CDA2]/30 rounded"
                    title="Decrease page offset"
                  >
                    −
                  </button>
                  <span className="font-mono-tabular text-[10px] px-1">
                    فرق {meta.pageOffset >= 0 ? `+${meta.pageOffset}` : meta.pageOffset}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateOffset(1)}
                    className="px-1 font-bold hover:bg-[#B6CDA2]/30 rounded"
                    title="Increase page offset"
                  >
                    +
                  </button>
                </div>
              ) : (
                <div className="inline-flex items-center gap-0.5 bg-white border border-[#B6CDA2] rounded px-1 py-0.5">
                  <button
                    type="button"
                    onClick={() => setStandalonePage((p) => Math.max(1, p - 1))}
                    className="p-0.5 hover:bg-[#B6CDA2]/30 rounded"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <span className="font-mono-tabular text-[10px] px-1">{targetPage}</span>
                  <button
                    type="button"
                    onClick={() => setStandalonePage((p) => Math.min(meta.totalPages, p + 1))}
                    className="p-0.5 hover:bg-[#B6CDA2]/30 rounded"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => pdfInputRef.current?.click()}
                className="px-1.5 py-0.5 rounded border border-[#B6CDA2] bg-white hover:bg-[#B6CDA2]/20 text-[10px] font-bold"
              >
                تبديل PDF
              </button>
              <button
                type="button"
                onClick={() => imagesInputRef.current?.click()}
                className="px-1.5 py-0.5 rounded border border-[#B6CDA2] bg-white hover:bg-[#B6CDA2]/20 text-[10px] font-bold"
              >
                تبديل صور
              </button>
              <button
                type="button"
                onClick={handleClear}
                title="حذف المصحف المرفوع"
                className="p-1 rounded border border-red-200 bg-white text-red-700 hover:bg-red-50"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Full-Fit Mushaf Render Viewport (sits beneath Highlighter & Ink Layers) */}
          <div
            ref={containerRef}
            className="flex-1 min-h-0 flex items-center justify-center relative overflow-hidden"
          >
            {loadingAsset && (
              <div className="absolute inset-0 flex items-center justify-center bg-[#FCF9F0]/70 z-10">
                <Loader2 className="w-6 h-6 animate-spin text-emerald-800" />
              </div>
            )}

            {statusError ? (
              <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                {statusError}
              </div>
            ) : meta.type === 'pdf' ? (
              <canvas
                ref={pdfCanvasRef}
                className="max-w-full max-h-full object-contain shadow-xs rounded"
              />
            ) : imageUrl ? (
              <img
                src={imageUrl}
                alt={`My Mushaf page ${targetPage}`}
                className="max-w-full max-h-full object-contain select-none pointer-events-none rounded shadow-xs"
              />
            ) : null}
          </div>
        </>
      )}
    </div>
  );
};
