import React, { useMemo, useState } from 'react';
import { Loader2, X } from 'lucide-react';

interface TranslationWithFootnotesProps {
  text?: string;
  className?: string;
  style?: React.CSSProperties;
  dir?: 'ltr' | 'rtl';
  accentClassName?: string;
  fallbackText?: string;
}

type Segment =
  | { type: 'text'; value: string }
  | { type: 'footnote'; id: string; label: string };

const footnoteClientCache = new Map<string, string>();

function parseTranslationSegments(raw?: string): Segment[] {
  if (!raw) return [];
  const segments: Segment[] = [];
  const regex = /<sup\b[^>]*foot_note\s*=\s*(?:["']?)(\d+)(?:["']?)[^>]*>([\s\S]*?)<\/sup>/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      const textChunk = raw
        .slice(lastIndex, match.index)
        .replace(/<[^>]+>/g, '');
      if (textChunk) segments.push({ type: 'text', value: textChunk });
    }
    const id = match[1];
    const label = match[2].replace(/<[^>]+>/g, '').trim() || '1';
    segments.push({ type: 'footnote', id, label });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < raw.length) {
    const rest = raw.slice(lastIndex).replace(/<[^>]+>/g, '');
    if (rest) segments.push({ type: 'text', value: rest });
  }

  return segments;
}

export const TranslationWithFootnotes: React.FC<TranslationWithFootnotesProps> = ({
  text,
  className = '',
  style,
  dir = 'ltr',
  accentClassName = 'text-emerald-900 hover:text-emerald-950',
  fallbackText,
}) => {
  const segments = useMemo(() => parseTranslationSegments(text), [text]);
  const [openFootnote, setOpenFootnote] = useState<{ id: string; label: string } | null>(null);
  const [footnoteBody, setFootnoteBody] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!text && fallbackText) {
    return (
      <div dir={dir} style={style} className={className}>
        {fallbackText}
      </div>
    );
  }
  if (!text) return null;

  const handleToggleFootnote = async (
    e: React.MouseEvent,
    id: string,
    label: string
  ) => {
    e.stopPropagation();
    if (openFootnote?.id === id) {
      setOpenFootnote(null);
      return;
    }

    setOpenFootnote({ id, label });
    setError(null);

    const cached = footnoteClientCache.get(id);
    if (cached !== undefined) {
      setFootnoteBody(cached);
      setLoading(false);
      return;
    }

    setLoading(true);
    setFootnoteBody('');
    try {
      const res = await fetch(`/api/translation/footnote/${id}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const fnText = String(json?.text || '').trim() || 'No footnote text returned.';
      footnoteClientCache.set(id, fnText);
      setFootnoteBody(fnText);
    } catch (err: any) {
      setError(err?.message || 'Unable to load footnote');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div dir={dir} className="space-y-1.5">
      <p style={style} className={className}>
        {segments.map((seg, idx) =>
          seg.type === 'text' ? (
            <React.Fragment key={idx}>{seg.value}</React.Fragment>
          ) : (
            <button
              key={`${seg.id}-${idx}`}
              type="button"
              onClick={(e) => handleToggleFootnote(e, seg.id, seg.label)}
              title={`View Footnote [${seg.label}]`}
              className={`inline-flex items-baseline align-baseline font-mono-tabular text-[11px] font-bold underline decoration-dotted underline-offset-2 mx-0.5 cursor-pointer transition-colors ${
                openFootnote?.id === seg.id
                  ? 'bg-[#EEF4DF] text-emerald-950 px-1 rounded'
                  : accentClassName
              }`}
            >
              [{seg.label}]
            </button>
          )
        )}
      </p>

      {openFootnote && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="rounded-lg border border-[#B6CDA2] bg-[#FCF9F0] px-3 py-2 text-[11.5px] text-stone-800 leading-relaxed flex items-start justify-between gap-2"
        >
          <div className="min-w-0 flex-1">
            <span className="font-bold text-emerald-950 mr-1.5">
              Footnote [{openFootnote.label}]:
            </span>
            {loading ? (
              <span className="inline-flex items-center gap-1 text-stone-500">
                <Loader2 className="w-3 h-3 animate-spin" />
                Loading footnote…
              </span>
            ) : error ? (
              <span className="text-red-700">{error}</span>
            ) : (
              <span>{footnoteBody}</span>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOpenFootnote(null);
            }}
            aria-label="Close footnote"
            className="p-0.5 text-stone-500 hover:text-stone-900 shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
