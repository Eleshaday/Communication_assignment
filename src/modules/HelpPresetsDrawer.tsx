import React from 'react';
import { Play, X } from 'lucide-react';
import { DEFAULT_SIM_PARAMS, LabTabId, SignalStageId, SimParams } from '../dsp/types';
import { SuperhetConfig } from './SuperhetModule';

export interface GuidedPreset {
  id: string;
  title: string;
  concept: string;
  whatToObserve: string;
  targetTab: LabTabId;
  targetStage?: SignalStageId;
  paramsPatch: Partial<SimParams>;
  superhetPatch?: Partial<SuperhetConfig>;
}

export const GUIDED_PRESETS: GuidedPreset[] = [
  {
    id: 'am-overmod',
    title: 'AM Over-Modulation (μ = 1.4)',
    concept: 'Envelope Detector Phase Reversal',
    whatToObserve:
      'Inspect the Modulator envelope crossing zero and the Recovered Output folding negative troughs upward, degrading correlation and MSE. Switch to Coherent AM to see distortion vanish.',
    targetTab: 'transceiver',
    targetStage: 'modulated',
    paramsPatch: {
      ...DEFAULT_SIM_PARAMS,
      sourceType: 'sine',
      scheme: 'AM',
      amModIndex: 1.4,
      amDemodMode: 'envelope',
      awgnEnabled: false,
    },
  },
  {
    id: 'ssb-phase-err',
    title: 'SSB Coherent Phase Error (Δφ = 45°)',
    concept: 'Synchronous Detection Quadrature Distortion',
    whatToObserve:
      'Inspect SSB-USB spectrum (half bandwidth B_T = W) and observe how a 45° LO phase error mixes Hilbert quadrature H{m(t)} into the recovered multi-tone waveform.',
    targetTab: 'transceiver',
    targetStage: 'recovered',
    paramsPatch: {
      ...DEFAULT_SIM_PARAMS,
      sourceType: 'multitone',
      messageFreq: 320,
      scheme: 'SSB-USB',
      loPhaseErrorDeg: 45,
      loFreqOffsetHz: 0,
      awgnEnabled: false,
    },
  },
  {
    id: 'fm-carrier-null',
    title: 'FM Carrier Null (β = 2.405)',
    concept: 'Exact Bessel Zero J_0(2.4048) = 0',
    whatToObserve:
      'Opens the FM & Bessel Explorer where the carrier line at f_c vanishes completely in both theoretical |J_0(β)| and the simulated Radix-2 FFT while sidebands carry 100% of signal power.',
    targetTab: 'bessel',
    paramsPatch: {
      ...DEFAULT_SIM_PARAMS,
      sourceType: 'sine',
      messageFreq: 400,
      carrierFreq: 6000,
      scheme: 'FM',
      fmBeta: 2.405,
      awgnEnabled: false,
    },
  },
  {
    id: 'fm-threshold',
    title: 'FM Threshold Breakdown (CNR = 6 dB)',
    concept: 'Nonlinear Rice Click-Noise Knee',
    whatToObserve:
      'Below ~11 dB CNR, FM loses its wideband SNR advantage as random noise vectors encircle the origin, producing sharp phase-click spikes in the demodulated trace and plunging down the SNR_o knee.',
    targetTab: 'snr',
    targetStage: 'recovered',
    paramsPatch: {
      ...DEFAULT_SIM_PARAMS,
      sourceType: 'sine',
      messageFreq: 400,
      carrierFreq: 5120,
      scheme: 'FM',
      fmBeta: 4.0,
      awgnEnabled: true,
      inputCnrDb: 6.0,
    },
  },
  {
    id: 'image-interference',
    title: 'Image Frequency Interference (Q = 1.5)',
    concept: 'Superheterodyne Preselector Selectivity',
    whatToObserve:
      'A strong interferer at f_im = f_c + 2·f_IF leaks through the wide RF filter (Q=1.5) and folds straight onto f_IF, corrupting the 320 Hz signal with a 720 Hz beat. Drag Q up to 20 to eliminate it.',
    targetTab: 'superhet',
    paramsPatch: {},
    superhetPatch: {
      fcHz: 4000,
      fIfHz: 2000,
      rfFilterQ: 1.5,
      imageEnabled: true,
      imageRelDb: 3,
    },
  },
  {
    id: 'video-am-noise',
    title: 'Live Video FM Threshold Sparklies',
    concept: 'Real-Time Y/U/V Scanline Modulation',
    whatToObserve:
      'Modulates live video scanlines through FM at 8 dB CNR, visibly generating classic analog satellite/FM horizontal black-and-white threshold sparklies on the reconstructed video canvas.',
    targetTab: 'transceiver',
    targetStage: 'recovered',
    paramsPatch: {
      ...DEFAULT_SIM_PARAMS,
      sourceType: 'video',
      scheme: 'FM',
      fmBeta: 2.0,
      awgnEnabled: true,
      inputCnrDb: 8.0,
    },
  },
];

interface HelpPresetsDrawerProps {
  open: boolean;
  onClose: () => void;
  onApplyPreset: (preset: GuidedPreset) => void;
}

export const HelpPresetsDrawer: React.FC<HelpPresetsDrawerProps> = ({
  open,
  onClose,
  onApplyPreset,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Help and Guided Experiments"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-[#0F1522] border-l border-slate-800 h-full overflow-y-auto p-5 flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Quick Help &amp; Guided Course Experiments
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              ECEG-3174 · Analog Communication Systems (Lathi / Haykin Conventions)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help drawer"
            className="p-1.5 rounded bg-[#111827] border border-slate-700 text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Workflow Instructions */}
        <section className="flex flex-col gap-2 text-xs text-slate-300 leading-relaxed">
          <h3 className="text-xs font-semibold text-sky-300 tracking-wide">
            How to Run an Experiment in 3 Steps
          </h3>
          <ol className="list-decimal list-inside space-y-1.5 text-slate-300">
            <li>
              <span className="font-medium text-slate-100">Choose a Source &amp; Scheme</span> in the left sidebar (synthetic waveforms, real audio playback with A/B switching, or live Y/U/V video scanline modulation).
            </li>
            <li>
              <span className="font-medium text-slate-100">Probe Any Stage</span> by clicking blocks in the top Signal Chain (`Source` → `Modulator` → `AWGN Channel` → `RF/IF Tuner` → `Demodulator` → `Recovered Output`) to route that exact signal to the Time, Spectrum/PSD, Phasor, Waterfall, and Transform plots.
            </li>
            <li>
              <span className="font-medium text-slate-100">Verify Theory vs. Measured DSP</span> using the top readout strip and dedicated Tabs 2–5 (Bessel spectrum, Superheterodyne image rejection, FM threshold knee, and Friis link budget).
            </li>
          </ol>
          <p className="text-[11px] font-mono text-slate-400 pt-1">
            Simulation Engine: F_s = 32,768 Hz · N = 4096 samples (Δf = 8.0 Hz) · Alias-free Nyquist guard active.
          </p>
        </section>

        {/* One-Click Presets */}
        <section className="flex flex-col gap-2.5">
          <h3 className="text-xs font-semibold text-amber-300 tracking-wide">
            One-Click Verification Presets
          </h3>

          <div className="flex flex-col gap-2.5">
            {GUIDED_PRESETS.map((preset) => (
              <div
                key={preset.id}
                className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold text-slate-100">{preset.title}</h4>
                    <span className="text-[11px] font-mono text-sky-300">{preset.concept}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onApplyPreset(preset);
                      onClose();
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded bg-sky-500 text-slate-950 font-semibold text-[11px] hover:bg-sky-400 transition-colors shrink-0 whitespace-nowrap"
                  >
                    <Play className="w-3 h-3" />
                    Load
                  </button>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {preset.whatToObserve}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
