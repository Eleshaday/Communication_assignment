import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';

interface InfoTooltipProps {
  text: string;
}

/**
 * Subtle theory tooltip matching the existing dark slate/sky palette.
 * Works cleanly on hover and keyboard focus.
 */
export const InfoTooltip: React.FC<InfoTooltipProps> = ({ text }) => {
  const [open, setOpen] = useState(false);

  return (
    <span
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        aria-label={text}
        className="text-slate-500 hover:text-sky-300 focus-visible:text-sky-300 focus-visible:outline-none transition-colors p-0.5"
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>
      {open && (
        <span
          role="tooltip"
          className="absolute z-40 bottom-full left-1/2 -translate-x-1/2 mb-1.5 w-56 px-2.5 py-2 rounded border border-slate-700 bg-[#0B0F17] text-[11px] leading-snug text-slate-200 font-sans font-normal shadow-lg pointer-events-none"
        >
          {text}
        </span>
      )}
    </span>
  );
};
