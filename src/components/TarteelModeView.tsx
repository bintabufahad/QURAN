import React, { useEffect, useState } from 'react';
import {
  Link2,
  ExternalLink,
  Columns2,
  Check,
  Edit3,
  Trash2,
} from 'lucide-react';

interface TarteelModeViewProps {
  embedUrl: string;
  onChangeEmbedUrl: (url: string) => void;
  isRevisionSideOpen?: boolean;
  onToggleRevisionSide?: () => void;
  compactHeader?: boolean;
}

function normalizeSafeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export const TarteelModeView: React.FC<TarteelModeViewProps> = ({
  embedUrl,
  onChangeEmbedUrl,
  isRevisionSideOpen = false,
  onToggleRevisionSide,
  compactHeader = false,
}) => {
  const [embedDraft, setEmbedDraft] = useState(embedUrl);
  const [editingUrl, setEditingUrl] = useState(!embedUrl);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setEmbedDraft(embedUrl);
    if (embedUrl) {
      setEditingUrl(false);
    }
  }, [embedUrl]);

  const handleSaveEmbed = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const normalized = normalizeSafeUrl(embedDraft);
    onChangeEmbedUrl(normalized);
    setEmbedDraft(normalized);
    if (normalized) setEditingUrl(false);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleClearEmbed = () => {
    onChangeEmbedUrl('');
    setEmbedDraft('');
    setEditingUrl(true);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2 overflow-hidden">
      {/* Permanent Tarteel Embed Link Bar + Optional Revision Side-by-Side Toggle */}
      <div className="shrink-0 rounded-xl border border-[#B6CDA2] bg-[#EEF4DF] px-2.5 py-2 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-lg bg-emerald-800 text-white flex items-center justify-center shrink-0">
              <Link2 className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <div className="font-bold text-emerald-950 text-xs truncate">
                ترتيل · رابط التضمين الدائم
              </div>
              {!compactHeader && (
                <div className="text-[10px] text-stone-600 truncate">
                  يُحفظ الرابط تلقائياً ويعمل جنباً إلى جنب مع صفحة المراجعة
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {embedUrl && !editingUrl && (
              <>
                <button
                  type="button"
                  onClick={() => setEditingUrl(true)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#B6CDA2] bg-white text-stone-800 hover:bg-[#B6CDA2]/20 font-bold text-[11px]"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>تعديل الرابط</span>
                </button>
                <a
                  href={embedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#B6CDA2] bg-white text-emerald-900 hover:bg-[#B6CDA2]/20 font-bold text-[11px]"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>فتح</span>
                </a>
              </>
            )}

            {onToggleRevisionSide && (
              <button
                type="button"
                onClick={onToggleRevisionSide}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-bold text-[11px] transition-colors ${
                  isRevisionSideOpen
                    ? 'bg-emerald-800 border-emerald-900 text-white'
                    : 'bg-white border-[#B6CDA2] text-emerald-950 hover:bg-[#B6CDA2]/25'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>{isRevisionSideOpen ? 'إغلاق المراجعة' : 'فتح المراجعة'}</span>
              </button>
            )}
          </div>
        </div>

        {(editingUrl || !embedUrl) && (
          <form onSubmit={handleSaveEmbed} className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              value={embedDraft}
              onChange={(e) => setEmbedDraft(e.target.value)}
              placeholder="الصق رابط ترتيل هنا (مثال: https://app.tarteel.ai)…"
              className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-white text-stone-900 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-700"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-800 text-white font-bold hover:bg-emerald-900"
            >
              <Check className="w-3.5 h-3.5" />
              <span>حفظ الرابط</span>
            </button>
            {embedUrl && (
              <>
                <button
                  type="button"
                  onClick={() => setEditingUrl(false)}
                  className="px-2.5 py-1.5 rounded-lg border border-[#B6CDA2] bg-white text-stone-700 font-semibold"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleClearEmbed}
                  title="إزالة الرابط المحفوظ"
                  className="p-1.5 rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            {savedNotice && (
              <span className="text-[11px] font-bold text-emerald-800">تم الحفظ ✓</span>
            )}
          </form>
        )}
      </div>

      {/* Embedded Tarteel Frame or Clean Empty Embed Prompt */}
      {embedUrl ? (
        <div className="flex-1 min-h-[300px] flex flex-col rounded-xl border border-[#B6CDA2] bg-white overflow-hidden">
          <iframe
            src={embedUrl}
            title="Tarteel Embedded Workspace"
            allow="microphone; autoplay; fullscreen; clipboard-read; clipboard-write"
            className="w-full flex-1 min-h-[300px] border-0 touch-auto"
          />
        </div>
      ) : (
        <div className="flex-1 min-h-[260px] rounded-xl border border-dashed border-[#B6CDA2] bg-white p-6 flex flex-col items-center justify-center text-center gap-2 text-xs text-stone-600">
          <Link2 className="w-7 h-7 text-emerald-800" />
          <p className="font-bold text-stone-900 text-sm">
            الصق رابط ترتيل الخاص بك بالأعلى لحفظه دائماً
          </p>
          <p className="max-w-sm">
            Paste your Tarteel embed link above and save it once — it remains saved permanently unless you replace or remove it.
          </p>
        </div>
      )}
    </div>
  );
};
