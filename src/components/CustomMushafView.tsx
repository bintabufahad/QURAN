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
} from 'lucide-react';
import {
  clearCustomMushaf,
  CustomMushafMeta,
  getCustomMushafPageImageUrl,
  getCustomMushafPdfBlob,
  loadCustomMushafMeta,
  saveCustomMushafImages,
  saveCustomMushafMeta,
  saveCustomMushafPdf,
} from '../utils/customMushafStore';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface CustomMushafViewProps {
  madaniPage: number;
}

export const CustomMushafView: React.FC<CustomMushafViewProps> = ({ madaniPage }) => {
  const [meta, setMeta] = useState<CustomMushafMeta | null>(() => loadCustomMushafMeta());
  const [standalonePage, setStandalonePage] = useState(1);
  const [loadingAsset, setLoadingAsset] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const loadedPdfIdRef = useRef<string | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const imagesInputRef = useRef<HTMLInputElement | null>(null);

  const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 500, h: 680 });

  const targetPage = useMemoTargetPage(meta, madaniPage, standalonePage);

  function useMemoTargetPage(
    m: CustomMushafMeta | null,
    mPage: number,
    sPage: number
  ): number {
    if (!m) return 1;
    const raw = m.syncWithMadaniPage ? mPage + (m.pageOffset || 0) : sPage;
    return Math.max(1, Math.min(m.totalPages, raw));
  }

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
  }, [meta]);

  // Render PDF page scaled cleanly to fit box with zero scroll
  useEffect(() => {
    if (!meta || meta.type !== 'pdf') return;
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
  }, [meta, targetPage, boxSize]);

  // Load Image page URL from IndexedDB
  useEffect(() => {
    if (!meta || meta.type !== 'images') {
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
  }, [meta, targetPage]);

  const handleUploadPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLoadingAsset(true);
    setStatusError(null);
    try {
      const buf = await file.arrayBuffer();
      const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
      pdfDocRef.current = doc;
      const saved = await saveCustomMushafPdf(file, doc.numPages, 0);
      loadedPdfIdRef.current = saved.id;
      setMeta(saved);
      setStandalonePage(1);
    } catch (err: any) {
      setStatusError(err?.message || 'Could not read PDF file.');
    } finally {
      setLoadingAsset(false);
    }
  };

  const handleUploadImages = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setLoadingAsset(true);
    setStatusError(null);
    try {
      const saved = await saveCustomMushafImages(files, `My Mushaf (${files.length} pages)`, 0);
      e.target.value = '';
      pdfDocRef.current = null;
      loadedPdfIdRef.current = null;
      setMeta(saved);
      setStandalonePage(1);
    } catch (err: any) {
      setStatusError(err?.message || 'Could not save Mushaf images.');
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
        onChange={handleUploadPdf}
        className="hidden"
      />
      <input
        ref={imagesInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleUploadImages}
        className="hidden"
      />

      {!meta ? (
        <div className="flex-1 min-h-0 rounded-xl border-2 border-dashed border-[#B6CDA2] bg-[#FCF9F0] flex flex-col items-center justify-center p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#EEF4DF] border border-[#B6CDA2] flex items-center justify-center text-emerald-900">
            <BookOpenCheck className="w-6 h-6" />
          </div>
          <div className="max-w-md space-y-1.5">
            <h3 className="text-sm font-bold text-stone-900">
              ارفع مصحفك الخاص · Upload Your Personal Mushaf
            </h3>
            <p className="text-xs text-stone-600 leading-relaxed">
              Memorizing from the exact Mushaf layout your eyes are accustomed to strengthens visual Hifz recall. Upload any Mushaf PDF (e.g. 13-line, Indo-Pak, Tajweed, or Warsh) or page images — stored privately on your device so Pen, Highlighter & Hide-Ayah tools work right on top.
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
              <span>Upload Mushaf PDF</span>
            </button>
            <button
              type="button"
              onClick={() => imagesInputRef.current?.click()}
              disabled={loadingAsset}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border-2 border-[#B6CDA2] text-stone-900 text-xs font-bold hover:bg-[#B6CDA2]/25 transition-colors"
            >
              <ImagePlus className="w-4 h-4 text-emerald-800" />
              <span>Upload Page Images</span>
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
                <span>{meta.syncWithMadaniPage ? 'Synced' : 'Manual'}</span>
              </button>

              {meta.syncWithMadaniPage ? (
                <div className="inline-flex items-center gap-0.5 bg-white border border-[#B6CDA2] rounded px-1 py-0.5">
                  <button
                    type="button"
                    onClick={() => updateOffset(-1)}
                    className="px-1 font-bold hover:bg-[#B6CDA2]/30 rounded"
                    title="Decrease PDF page offset"
                  >
                    −
                  </button>
                  <span className="font-mono-tabular text-[10px] px-1">
                    Offset {meta.pageOffset >= 0 ? `+${meta.pageOffset}` : meta.pageOffset}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateOffset(1)}
                    className="px-1 font-bold hover:bg-[#B6CDA2]/30 rounded"
                    title="Increase PDF page offset"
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
                Replace PDF
              </button>
              <button
                type="button"
                onClick={handleClear}
                title="Remove uploaded Mushaf"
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
