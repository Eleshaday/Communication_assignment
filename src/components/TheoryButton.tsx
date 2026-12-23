import React from 'react';
import { BookOpen } from 'lucide-react';

interface TheoryButtonProps {
  active: boolean;
  onClick: () => void;
}

export const TheoryButton: React.FC<TheoryButtonProps> = ({ active, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={active}
    aria-label="Toggle theory drawer for this section"
    className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
      active
        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
        : 'bg-[#0B0F17] border-slate-700 text-slate-300 hover:border-sky-400 hover:text-sky-200'
    }`}
  >
    <BookOpen className="w-3 h-3" />
    <span>Theory</span>
  </button>
);
