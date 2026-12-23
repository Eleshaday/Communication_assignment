import React, { useEffect } from 'react';
import { BookOpen, Play, X } from 'lucide-react';
import { ResolvedTheory, TheoryVerifyAction } from '../data/theoryNotes';

interface TheoryDrawerProps {
  open: boolean;
  resolved: ResolvedTheory;
  onClose: () => void;
  onVerifyNow: (action: TheoryVerifyAction) => void;
}

/**
 * Non-blocking, section-scoped right-hand Theory slide-over drawer.
 * Displays ONLY the communication theory matching the active tab, view, and scheme.
 * Never dims or blocks interaction with the plots.
 */
export const TheoryDrawer: React.FC<TheoryDrawerProps> = ({
  open,
  resolved,
  onClose,
  onVerifyNow,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const { note, subBlocks } = resolved;

  return (
    <aside
      role="complementary"
      aria-label={`Theory — ${note.sectionName}`}
      className="fixed top-12 right-0 bottom-0 w-full sm:w-[420px] z-40 bg-[#0F1522] border-l border-slate-800 shadow-2xl flex flex-col"
    >
      {/* Header: Theory — [Active Section or Scheme Name] */}
      <div className="px-4 py-3 border-b border-slate-800 flex items-start justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sky-300">
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-100 leading-snug">
              Theory — {note.sectionName}
            </h2>
          </div>
          <p className="text-[10.5px] font-mono text-slate-400 mt-0.5">
            ECEG-3174 · Lathi / Haykin Conventions
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close theory drawer"
          className="p-1.5 rounded bg-[#111827] border border-slate-700 text-slate-400 hover:text-white hover:border-slate-500 transition-colors shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable 4-Part Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4 flex flex-col gap-4">
        {/* 1. What Is Happening Physically? */}
        <section className="flex flex-col gap-1.5">
          <h3 className="text-[11px] font-semibold text-sky-300 tracking-wide">
            1. What Is Happening Physically?
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">{note.physical}</p>
        </section>

        {/* 2. Key Equations & Trade-Offs */}
        <section className="flex flex-col gap-2">
          <h3 className="text-[11px] font-semibold text-sky-300 tracking-wide">
            2. Key Equations &amp; Trade-Offs
          </h3>
          <div className="bg-[#0B0F17] border border-slate-800 rounded-md p-3 flex flex-col gap-2">
            {note.equations.map((eq, idx) => (
              <div key={idx} className="flex flex-col gap-0.5">
                {eq.label && (
                  <span className="text-[10px] text-slate-500 font-medium">{eq.label}</span>
                )}
                <div className="text-[11.5px] font-mono text-sky-300 leading-snug break-words">
                  {eq.formula}
                </div>
              </div>
            ))}
          </div>
          <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed list-disc pl-4">
            {note.tradeoffs.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </section>

        {/* Conditional Active Sub-Blocks (strictly matching active state only) */}
        {subBlocks.map((sub) => (
          <section
            key={sub.id}
            className="bg-[#111827] border border-amber-500/40 rounded-md p-3 flex flex-col gap-1.5"
          >
            <h4 className="text-[11px] font-semibold text-amber-300">{sub.title}</h4>
            <p className="text-[11.5px] text-slate-300 leading-relaxed">{sub.summary}</p>
            <div className="bg-[#0B0F17] border border-slate-800 rounded px-2.5 py-1.5 text-[11px] font-mono text-amber-200 break-words">
              {sub.equation}
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">{sub.note}</p>
          </section>
        ))}

        {/* 3. How This Section Verifies It */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-semibold text-emerald-300 tracking-wide">
              3. How This Section Verifies It
            </h3>
            <button
              type="button"
              onClick={() => onVerifyNow(note.verifyAction)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-400 text-slate-950 font-semibold text-[11px] hover:bg-sky-300 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3 h-3" />
              {note.verifyAction.label}
            </button>
          </div>
          <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed list-disc pl-4">
            {note.verifyPoints.map((pt, idx) => (
              <li key={idx}>{pt}</li>
            ))}
          </ul>
        </section>

        {/* 4. Real-World Use */}
        <section className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2.5 flex flex-col gap-1">
          <h3 className="text-[10.5px] font-semibold text-slate-400 tracking-wide">
            4. Real-World Use
          </h3>
          <p className="text-xs text-slate-200 leading-relaxed">{note.realWorld}</p>
        </section>
      </div>
    </aside>
  );
};
