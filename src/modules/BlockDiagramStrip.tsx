import React from 'react';
import { ChevronRight } from 'lucide-react';
import { SignalStageId, SimParams } from '../dsp/types';
import { TRACE_COLORS } from '../components/plots/canvasUtils';

export interface StageMetadata {
  id: SignalStageId;
  shortLabel: string;
  fullLabel: string;
  symbol: string;
  color: string;
  isBandpass: boolean;
}

export const STAGE_LIST: StageMetadata[] = [
  {
    id: 'source',
    shortLabel: 'Source',
    fullLabel: 'Baseband Message Source',
    symbol: 'm(t)',
    color: TRACE_COLORS.original,
    isBandpass: false,
  },
  {
    id: 'preemphasis',
    shortLabel: 'Pre-Emphasis',
    fullLabel: 'Pre-Emphasis Filter',
    symbol: 'm_p(t)',
    color: TRACE_COLORS.preemphasis,
    isBandpass: false,
  },
  {
    id: 'modulated',
    shortLabel: 'Modulator',
    fullLabel: 'Modulated TX Output',
    symbol: 's(t)',
    color: TRACE_COLORS.modulated,
    isBandpass: true,
  },
  {
    id: 'channel',
    shortLabel: 'AWGN Channel',
    fullLabel: 'Channel Output (Atten + AWGN)',
    symbol: 'r(t)',
    color: TRACE_COLORS.channel,
    isBandpass: true,
  },
  {
    id: 'tuner',
    shortLabel: 'RF/IF Tuner',
    fullLabel: 'RF/IF Bandpass Filter Out',
    symbol: 'r_f(t)',
    color: TRACE_COLORS.tuner,
    isBandpass: true,
  },
  {
    id: 'demodulated',
    shortLabel: 'Demodulator',
    fullLabel: 'Demodulator Output',
    symbol: 'y_d(t)',
    color: TRACE_COLORS.demodulated,
    isBandpass: false,
  },
  {
    id: 'deemphasis',
    shortLabel: 'De-Emphasis',
    fullLabel: 'De-Emphasis Filter',
    symbol: 'y_de(t)',
    color: TRACE_COLORS.recovered,
    isBandpass: false,
  },
  {
    id: 'recovered',
    shortLabel: 'Recovered Output',
    fullLabel: 'Recovered Baseband Output',
    symbol: 'm̂(t)',
    color: TRACE_COLORS.recovered,
    isBandpass: false,
  },
];

interface BlockDiagramStripProps {
  activeStage: SignalStageId;
  onSelectStage: (stage: SignalStageId) => void;
  params: SimParams;
}

export const BlockDiagramStrip: React.FC<BlockDiagramStripProps> = ({
  activeStage,
  onSelectStage,
  params,
}) => {
  const getStageSubtext = (id: SignalStageId): string => {
    switch (id) {
      case 'source':
        return params.sourceType === 'sine'
          ? `${params.messageFreq} Hz`
          : params.sourceType.toUpperCase();
      case 'preemphasis':
        return params.emphasisEnabled ? `τ=${params.emphasisTauUs} µs` : 'Bypass';
      case 'modulated':
        return `${params.scheme} · ${(params.carrierFreq / 1000).toFixed(1)}k`;
      case 'channel':
        return params.awgnEnabled ? `CNR ${params.inputCnrDb} dB` : 'Noiseless';
      case 'tuner':
        return 'BPF Matched';
      case 'demodulated':
        if (params.scheme === 'FM') return 'Atan Discr.';
        if (params.scheme === 'PM') return 'Phase Det.';
        if (params.scheme === 'AM') return params.amDemodMode === 'envelope' ? 'Envelope' : 'Coherent';
        return 'Coherent';
      case 'deemphasis':
        return params.emphasisEnabled ? `τ=${params.emphasisTauUs} µs` : 'Bypass';
      case 'recovered':
        return 'Baseband';
    }
  };

  return (
    <div className="bg-[#0F1522] border-b border-slate-800 px-4 py-2 overflow-x-auto">
      <div className="flex items-center justify-between gap-2 min-w-[960px]">
        <div className="text-[11px] font-medium text-slate-400 shrink-0 pr-2 border-r border-slate-800">
          Signal Probe Chain
          <span className="block text-[10px] text-slate-500">Click stage to inspect</span>
        </div>

        <div className="flex items-center flex-1 justify-between gap-1">
          {STAGE_LIST.map((stage, idx) => {
            const isSelected = activeStage === stage.id;
            const isBypassed =
              (stage.id === 'preemphasis' || stage.id === 'deemphasis') &&
              !params.emphasisEnabled;

            return (
              <React.Fragment key={stage.id}>
                <button
                  type="button"
                  onClick={() => onSelectStage(stage.id)}
                  className={`flex-1 min-w-[96px] px-2.5 py-1.5 rounded border text-left transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                    isSelected
                      ? 'bg-[#162033] border-sky-400 text-slate-100'
                      : isBypassed
                      ? 'bg-[#0B0F17] border-slate-800/70 text-slate-500 hover:border-slate-700 hover:text-slate-300'
                      : 'bg-[#111827] border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold whitespace-nowrap truncate">
                      {stage.shortLabel}
                    </span>
                    <span
                      className="text-[10px] font-mono shrink-0"
                      style={{ color: isSelected ? stage.color : undefined }}
                    >
                      {stage.symbol}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-400 tabular-nums whitespace-nowrap truncate mt-0.5">
                    {getStageSubtext(stage.id)}
                  </div>
                </button>
                {idx < STAGE_LIST.length - 1 && (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
};
