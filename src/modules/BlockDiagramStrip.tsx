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

export interface ActiveStageInfo {
  name: string;
  description: string;
  equation: string;
  color: string;
}

/**
 * Compute textbook explanation and active equation for the currently inspected stage.
 */
export function getActiveStageInfo(
  activeStage: SignalStageId,
  params: SimParams,
  isHilbertFilterSelected = false
): ActiveStageInfo {
  const mu = params.amModIndex.toFixed(2);
  const beta = params.fmBeta.toFixed(2);
  const kp = params.pmKp.toFixed(1);
  const tau = params.emphasisTauUs;
  const f1Khz = (1 / (2 * Math.PI * Math.max(5, tau) * 1e-6) / 1000).toFixed(2);

  if (isHilbertFilterSelected) {
    const isVsb = params.scheme === 'VSB';
    return {
      name: isVsb ? 'VSB Shaping Filter' : 'Hilbert / SSB Filter',
      description: isVsb
        ? 'Applies odd-symmetric vestigial rolloff around f_c to trim one sideband while preserving DC fidelity.'
        : 'Uses a 90° phase-shifting Hilbert transform H{m(t)} to cancel the unwanted sideband and halve bandwidth to W.',
      equation: isVsb
        ? 'H_VSB(f_c + f) + H_VSB(f_c − f) = 1'
        : params.scheme === 'SSB-USB'
        ? 's(t) = (A_c/2)[m(t)cos(2πf_c t) − m̂(t)sin(2πf_c t)]'
        : 's(t) = (A_c/2)[m(t)cos(2πf_c t) + m̂(t)sin(2πf_c t)]',
      color: TRACE_COLORS.theory,
    };
  }

  switch (activeStage) {
    case 'source':
      return {
        name: 'Baseband Message Source',
        description:
          params.sourceType === 'sine'
            ? `Generates a pure sinusoidal test tone at f_m = ${params.messageFreq} Hz to verify modulation theory cleanly.`
            : params.sourceType === 'multitone'
            ? `Combines harmonic tones starting at f_m1 = ${params.messageFreq} Hz and f_m2 = ${params.messageFreq2 ?? params.messageFreq * 2} Hz.`
            : params.sourceType === 'triangle'
            ? `Synthesizes a bandlimited triangular wave (fundamental f_m = ${params.messageFreq} Hz) with odd harmonics.`
            : params.sourceType === 'pulse'
            ? `Synthesizes a periodic bandlimited pulse train at f_m = ${params.messageFreq} Hz (${Math.round(params.pulseDuty * 100)}% duty).`
            : params.sourceType === 'audio'
            ? 'Feeds real mono audio frames at 32.8 kHz through the analog transceiver for A/B listening verification.'
            : 'Converts live video frames into Y/U/V luminance scanlines for modulation through the channel.',
        equation:
          params.sourceType === 'sine'
            ? 'm(t) = A_m cos(2πf_m t)'
            : params.sourceType === 'multitone'
            ? 'm(t) = A_m [a₁cos(2πf_m1 t) + a₂cos(2πf_m2 t) + ...]'
            : params.sourceType === 'audio'
            ? 'm(t) = x_audio(t)  (B_W ≈ 3.4 kHz)'
            : params.sourceType === 'video'
            ? 'Y(t) = 0.299R + 0.587G + 0.114B'
            : 'm(t) = Σ c_k cos(2πk f_m t)',
        color: TRACE_COLORS.original,
      };

    case 'preemphasis':
      return {
        name: 'Pre-Emphasis Filter',
        description: `Boosts high baseband frequencies above f_1 = ${f1Khz} kHz before FM modulation to counteract parabolic f² FM noise.`,
        equation: `H_pe(f) = (1 + j·f/f₁) / (1 + j·f/f₂),  τ = ${tau} µs`,
        color: TRACE_COLORS.preemphasis,
      };

    case 'modulated': {
      let desc = 'Translates the baseband message onto the RF carrier for bandpass transmission.';
      let eq = 's(t) = A_c·m(t)·cos(2πf_c t)';
      if (params.scheme === 'AM') {
        desc = `Adds DC carrier bias to keep the envelope non-negative when μ ≤ 1.0 (currently μ = ${mu}).`;
        eq = 's(t) = A_c [1 + μ·m_n(t)] cos(2πf_c t)';
      } else if (params.scheme === 'DSB-SC') {
        desc = 'Multiplies m(t) directly by the carrier with 100% power efficiency and suppressed carrier line.';
        eq = 's(t) = A_c·m(t)·cos(2πf_c t)';
      } else if (params.scheme === 'SSB-USB') {
        desc = 'Transmits only the upper sideband [f_c, f_c + W] using Hilbert quadrature phase cancellation.';
        eq = 's(t) = (A_c/2)[m(t)cos(2πf_c t) − m̂(t)sin(2πf_c t)]';
      } else if (params.scheme === 'SSB-LSB') {
        desc = 'Transmits only the lower sideband [f_c − W, f_c] using Hilbert quadrature phase cancellation.';
        eq = 's(t) = (A_c/2)[m(t)cos(2πf_c t) + m̂(t)sin(2πf_c t)]';
      } else if (params.scheme === 'VSB') {
        desc = 'Passes one full sideband plus a symmetric vestige of the other to preserve low-frequency content.';
        eq = 'S(f) = ½A_c [M(f−f_c) + M(f+f_c)] · H_VSB(f)';
      } else if (params.scheme === 'FM') {
        desc = `Varies instantaneous frequency proportionally to m(t) with constant envelope and index β = ${beta}.`;
        eq = 's(t) = A_c cos(2πf_c t + 2πk_f ∫m(τ)dτ)';
      } else if (params.scheme === 'PM') {
        desc = `Modulates carrier phase angle directly with sensitivity k_p = ${kp} rad/V and constant envelope.`;
        eq = 's(t) = A_c cos(2πf_c t + k_p·m(t))';
      }
      return {
        name: `Modulator (${params.scheme})`,
        description: desc,
        equation: eq,
        color: TRACE_COLORS.modulated,
      };
    }

    case 'channel':
      return {
        name: 'AWGN Channel',
        description: params.awgnEnabled
          ? `Attenuates the signal by ${params.channelAttenDb} dB and adds white Gaussian noise calibrated to CNR = ${params.inputCnrDb.toFixed(1)} dB.`
          : `Attenuates the signal by ${params.channelAttenDb} dB under ideal noiseless propagation conditions.`,
        equation: params.awgnEnabled
          ? 'r(t) = α·s(t) + n(t),  CNR = P_s / (N₀·B_T)'
          : 'r(t) = α·s(t),  α = 10^(−L/20)',
        color: TRACE_COLORS.channel,
      };

    case 'tuner':
      return {
        name: 'RF / IF Bandpass Tuner',
        description: 'Rejects out-of-band noise and adjacent energy outside the active transmission bandwidth B_T.',
        equation: 'R_f(f) = R(f) · H_BPF(f),  BW ≈ B_T',
        color: TRACE_COLORS.tuner,
      };

    case 'demodulated':
      if (params.scheme === 'AM' && params.amDemodMode === 'envelope') {
        return {
          name: 'Envelope Detector',
          description: 'Tracks the analytic signal magnitude |z(t)| and removes DC offset; distorts if μ > 1.0.',
          equation: 'y_d(t) = LPF{ |r_f(t) + j·r̂_f(t)| } − DC',
          color: TRACE_COLORS.demodulated,
        };
      }
      if (params.scheme === 'FM') {
        return {
          name: 'FM Arctan Discriminator',
          description: 'Recovers instantaneous frequency deviation from successive complex baseband phase differences.',
          equation: 'y_d(t) = (1 / 2πk_f) · d/dt [ arg(z_bb(t)) ]',
          color: TRACE_COLORS.demodulated,
        };
      }
      if (params.scheme === 'PM') {
        return {
          name: 'PM Phase Detector',
          description: 'Unwraps the complex baseband carrier phase angle to recover m(t) scaled by 1/k_p.',
          equation: 'y_d(t) = (1 / k_p) · unwrap[ arg(z_bb(t)) ]',
          color: TRACE_COLORS.demodulated,
        };
      }
      return {
        name: 'Coherent / Synchronous Detector',
        description: `Mixes with a local oscillator cos(2π(f_c+Δf)t + Δφ) and low-pass filters; phase error Δφ = ${params.loPhaseErrorDeg}° attenuates output by cos(Δφ).`,
        equation: 'y_d(t) = LPF{ 2·r_f(t)·cos(2π(f_c+Δf)t + Δφ) }',
        color: TRACE_COLORS.demodulated,
      };

    case 'deemphasis':
      return {
        name: 'De-Emphasis Filter',
        description: `Attenuates boosted high frequencies above f_1 = ${f1Khz} kHz to restore flat signal response and suppress FM noise.`,
        equation: `H_de(f) = 1 / (1 + j·f/f₁),  τ = ${tau} µs`,
        color: TRACE_COLORS.recovered,
      };

    case 'recovered':
      return {
        name: 'Recovered Baseband Output',
        description: 'Final reconstructed message estimate m̂(t) compared directly against the original source m(t) for MSE and correlation.',
        equation: 'MSE = E[(m̂(t) − m(t))²],  SNR_o = P_m / P_err',
        color: TRACE_COLORS.recovered,
      };
  }
}

interface BlockDiagramStripProps {
  activeStage: SignalStageId;
  onSelectStage: (stage: SignalStageId, isHilbertFilter?: boolean) => void;
  isHilbertFilterSelected?: boolean;
  params: SimParams;
}

interface DiagramNode {
  key: string;
  stageId: SignalStageId;
  shortLabel: string;
  symbol: string;
  color: string;
  subtext: string;
  isHilbertFilter?: boolean;
}

export const BlockDiagramStrip: React.FC<BlockDiagramStripProps> = ({
  activeStage,
  onSelectStage,
  isHilbertFilterSelected = false,
  params,
}) => {
  const showEmphasis = params.scheme === 'FM' && params.emphasisEnabled;
  const showSsbFilter =
    params.scheme === 'SSB-USB' || params.scheme === 'SSB-LSB' || params.scheme === 'VSB';

  const getDemodSubtext = () => {
    if (params.scheme === 'FM') return 'Atan Discr.';
    if (params.scheme === 'PM') return 'Phase Det.';
    if (params.scheme === 'AM') return params.amDemodMode === 'envelope' ? 'Envelope' : 'Coherent';
    return 'Coherent';
  };

  // Build dynamic signal chain containing ONLY blocks active for the current scheme
  const nodes: DiagramNode[] = [
    {
      key: 'source',
      stageId: 'source',
      shortLabel: 'Source',
      symbol: 'm(t)',
      color: TRACE_COLORS.original,
      subtext:
        params.sourceType === 'sine'
          ? `${params.messageFreq} Hz`
          : params.sourceType === 'multitone'
          ? `${params.messageFreq}/${params.messageFreq2 ?? params.messageFreq * 2} Hz`
          : params.sourceType.toUpperCase(),
    },
  ];

  if (showEmphasis) {
    nodes.push({
      key: 'preemphasis',
      stageId: 'preemphasis',
      shortLabel: 'Pre-Emphasis',
      symbol: 'm_p(t)',
      color: TRACE_COLORS.preemphasis,
      subtext: `τ=${params.emphasisTauUs} µs`,
    });
  }

  nodes.push({
    key: 'modulated',
    stageId: 'modulated',
    shortLabel: 'Modulator',
    symbol: 's(t)',
    color: TRACE_COLORS.modulated,
    subtext: `${params.scheme} · ${(params.carrierFreq / 1000).toFixed(1)}k`,
  });

  if (showSsbFilter) {
    nodes.push({
      key: 'hilbert-filter',
      stageId: 'modulated',
      shortLabel: params.scheme === 'VSB' ? 'VSB Filter' : 'Hilbert / SSB Filter',
      symbol: params.scheme === 'VSB' ? 'H_VSB' : 'H{m}',
      color: TRACE_COLORS.theory,
      subtext:
        params.scheme === 'SSB-USB'
          ? 'USB Pass'
          : params.scheme === 'SSB-LSB'
          ? 'LSB Pass'
          : 'Vestigial',
      isHilbertFilter: true,
    });
  }

  nodes.push(
    {
      key: 'channel',
      stageId: 'channel',
      shortLabel: 'AWGN Channel',
      symbol: 'r(t)',
      color: TRACE_COLORS.channel,
      subtext: params.awgnEnabled ? `CNR ${params.inputCnrDb} dB` : 'Noiseless',
    },
    {
      key: 'tuner',
      stageId: 'tuner',
      shortLabel: 'RF/IF Tuner',
      symbol: 'r_f(t)',
      color: TRACE_COLORS.tuner,
      subtext: 'BPF Matched',
    },
    {
      key: 'demodulated',
      stageId: 'demodulated',
      shortLabel: 'Demodulator',
      symbol: 'y_d(t)',
      color: TRACE_COLORS.demodulated,
      subtext: getDemodSubtext(),
    }
  );

  if (showEmphasis) {
    nodes.push({
      key: 'deemphasis',
      stageId: 'deemphasis',
      shortLabel: 'De-Emphasis',
      symbol: 'y_de(t)',
      color: TRACE_COLORS.recovered,
      subtext: `τ=${params.emphasisTauUs} µs`,
    });
  }

  nodes.push({
    key: 'recovered',
    stageId: 'recovered',
    shortLabel: 'Recovered Output',
    symbol: 'm̂(t)',
    color: TRACE_COLORS.recovered,
    subtext: 'Baseband',
  });

  const info = getActiveStageInfo(activeStage, params, isHilbertFilterSelected);

  return (
    <div className="shrink-0">
      {/* Dynamic Signal Probe Chain */}
      <div className="bg-[#0F1522] border-b border-slate-800 px-4 py-2 overflow-x-auto">
        <div className="flex items-center justify-between gap-2 min-w-[780px]">
          <div className="text-[11px] font-medium text-slate-400 shrink-0 pr-2 border-r border-slate-800">
            Signal Probe Chain
            <span className="block text-[10px] text-slate-500">Click stage to inspect</span>
          </div>

          <div className="flex items-center flex-1 justify-between gap-1">
            {nodes.map((node, idx) => {
              const isSelected = node.isHilbertFilter
                ? isHilbertFilterSelected
                : activeStage === node.stageId && !isHilbertFilterSelected;

              return (
                <React.Fragment key={node.key}>
                  <button
                    type="button"
                    onClick={() => onSelectStage(node.stageId, Boolean(node.isHilbertFilter))}
                    className={`flex-1 min-w-[100px] px-2.5 py-1.5 rounded border text-left transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                      isSelected
                        ? 'bg-[#162033] border-sky-400 text-slate-100'
                        : 'bg-[#111827] border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-semibold whitespace-nowrap truncate">
                        {node.shortLabel}
                      </span>
                      <span
                        className="text-[10px] font-mono shrink-0"
                        style={{ color: isSelected ? node.color : undefined }}
                      >
                        {node.symbol}
                      </span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 tabular-nums whitespace-nowrap truncate mt-0.5">
                      {node.subtext}
                    </div>
                  </button>
                  {idx < nodes.length - 1 && (
                    <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" aria-hidden="true" />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </div>

      {/* Slim 1-Line Contextual Stage Explainer Banner */}
      <div className="bg-[#111827] border-b border-slate-800 px-4 py-1.5 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className="text-[11px] font-semibold whitespace-nowrap shrink-0"
            style={{ color: info.color }}
          >
            {info.name}
          </span>
          <span className="text-slate-600 text-xs shrink-0" aria-hidden="true">
            ·
          </span>
          <span className="text-xs text-slate-300 truncate">{info.description}</span>
        </div>
        <div className="px-2 py-0.5 rounded bg-[#0B0F17] border border-slate-800 text-[11px] font-mono text-sky-300 whitespace-nowrap shrink-0">
          {info.equation}
        </div>
      </div>
    </div>
  );
};
