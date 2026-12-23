import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Pause, Play, RefreshCw, Upload } from 'lucide-react';
import { InfoTooltip } from '../components/InfoTooltip';
import { TheoryButton } from '../components/TheoryButton';
import { InputSourceType, ModulationScheme, SimParams } from '../dsp/types';

export type VideoQualityPreset = 'low' | 'standard' | 'high';

export const VIDEO_QUALITY_DIMENSIONS: Record<
  VideoQualityPreset,
  { width: number; height: number; label: string }
> = {
  low: { width: 96, height: 54, label: 'Low (96×54)' },
  standard: { width: 128, height: 72, label: 'Std (128×72)' },
  high: { width: 160, height: 90, label: 'High (160×90)' },
};

interface ControlSidebarProps {
  params: SimParams;
  onChange: (patch: Partial<SimParams>) => void;
  onAudioFileSelected: (file: File) => void;
  onVideoFileSelected: (file: File) => void;
  audioFileName: string | null;
  audioSampleMode: 'builtin' | 'uploaded';
  onSelectAudioSampleMode: (mode: 'builtin' | 'uploaded') => void;
  audioPlaying: boolean;
  onToggleAudioPlay: () => void;
  audioAbMode: 'original' | 'recovered';
  onChangeAudioAbMode: (mode: 'original' | 'recovered') => void;
  videoFileName: string | null;
  videoPlaying: boolean;
  onToggleVideoPlay: () => void;
  videoQuality: VideoQualityPreset;
  onChangeVideoQuality: (q: VideoQualityPreset) => void;
  mediaError: string | null;
  theoryOpen: boolean;
  onToggleTheory: () => void;
}

const SCHEME_BUTTONS: Array<{ id: ModulationScheme | 'SSB'; label: string }> = [
  { id: 'AM', label: 'AM (DSB-LC)' },
  { id: 'DSB-SC', label: 'DSB-SC' },
  { id: 'SSB', label: 'SSB' },
  { id: 'VSB', label: 'VSB' },
  { id: 'FM', label: 'FM' },
  { id: 'PM', label: 'PM' },
];

const SOURCES: Array<{ id: InputSourceType; label: string }> = [
  { id: 'sine', label: 'Sinusoid' },
  { id: 'multitone', label: 'Multi-Tone' },
  { id: 'triangle', label: 'Triangular' },
  { id: 'pulse', label: 'Pulse / Square' },
  { id: 'audio', label: 'Audio File' },
  { id: 'video', label: 'Video (≤30s)' },
];

interface SliderControlProps {
  label: string;
  tooltip?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  decimals?: number;
  warn?: boolean;
  onChange: (val: number) => void;
}

const SliderControl: React.FC<SliderControlProps> = ({
  label,
  tooltip,
  value,
  min,
  max,
  step,
  unit,
  decimals = 1,
  warn = false,
  onChange,
}) => (
  <div className="flex flex-col gap-1">
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-slate-300 inline-flex items-center gap-1 min-w-0">
        <span className="truncate">{label}</span>
        {tooltip && <InfoTooltip text={tooltip} />}
      </span>
      <span
        className={`font-mono tabular-nums text-[11px] shrink-0 ${
          warn ? 'text-amber-400 font-semibold' : 'text-sky-300'
        }`}
      >
        {value.toFixed(decimals)}
        {unit ? ` ${unit}` : ''}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="w-full"
    />
  </div>
);

export const ControlSidebar: React.FC<ControlSidebarProps> = ({
  params,
  onChange,
  onAudioFileSelected,
  onVideoFileSelected,
  audioFileName,
  audioSampleMode,
  onSelectAudioSampleMode,
  audioPlaying,
  onToggleAudioPlay,
  audioAbMode,
  onChangeAudioAbMode,
  videoFileName,
  videoPlaying,
  onToggleVideoPlay,
  videoQuality,
  onChangeVideoQuality,
  mediaError,
  theoryOpen,
  onToggleTheory,
}) => {
  const [openCards, setOpenCards] = useState({
    source: true,
    modulation: true,
    channel: true,
  });

  const toggleCard = (key: keyof typeof openCards) => {
    setOpenCards((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const isSsb = params.scheme === 'SSB-USB' || params.scheme === 'SSB-LSB';
  const isCoherentActive =
    params.scheme === 'DSB-SC' ||
    isSsb ||
    params.scheme === 'VSB' ||
    (params.scheme === 'AM' && params.amDemodMode === 'coherent');

  // Compact header summary badges for collapsible sections
  const sourceSummary = (() => {
    switch (params.sourceType) {
      case 'sine':
        return `Sine | ${params.messageFreq} Hz`;
      case 'multitone':
        return `2+ Tone | ${params.messageFreq}/${params.messageFreq2 ?? params.messageFreq * 2} Hz`;
      case 'triangle':
        return `Tri | ${params.messageFreq} Hz`;
      case 'pulse':
        return `Pulse | ${Math.round(params.pulseDuty * 100)}%`;
      case 'audio':
        return audioSampleMode === 'uploaded' && audioFileName ? 'Audio | Upload' : 'Audio | Sample';
      case 'video':
        return `Video | ${videoQuality.toUpperCase()}`;
    }
  })();

  const modSummary = (() => {
    if (params.scheme === 'AM') return `AM | μ=${params.amModIndex.toFixed(2)}`;
    if (params.scheme === 'FM')
      return `FM | β=${params.fmBeta.toFixed(1)} | ${params.emphasisEnabled ? `PE ${params.emphasisTauUs}µs` : 'PE OFF'}`;
    if (params.scheme === 'PM') return `PM | k_p=${params.pmKp.toFixed(1)}`;
    return `${params.scheme} | Coherent`;
  })();

  const channelSummary = [
    params.awgnEnabled ? `CNR ${params.inputCnrDb.toFixed(0)} dB` : 'Noiseless',
    params.channelBwEnabled ? `BW ${(params.channelBwHz / 1000).toFixed(1)}k` : null,
  ]
    .filter(Boolean)
    .join(' | ');

  return (
    <aside className="w-full lg:w-[320px] xl:w-[336px] shrink-0 bg-[#0F1522] border-b lg:border-b-0 lg:border-r border-slate-800 flex flex-col gap-2.5 p-3 lg:overflow-y-auto">
      <div className="flex items-center justify-between gap-2 px-0.5 pb-1 border-b border-slate-800/80">
        <span className="text-xs font-semibold text-slate-100 tracking-wide">
          Transceiver Controls
        </span>
        <TheoryButton active={theoryOpen} onClick={onToggleTheory} />
      </div>

      {/* CARD 1: INPUT SOURCE */}
      <section className="bg-[#111827] border border-slate-800 rounded-md overflow-visible">
        <button
          type="button"
          onClick={() => toggleCard('source')}
          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left text-xs font-semibold text-slate-100 tracking-wide"
        >
          <span className="whitespace-nowrap">1. Input Source</span>
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="text-[10px] font-mono font-normal text-sky-300 bg-[#0B0F17] border border-slate-800 rounded px-1.5 py-0.5 truncate max-w-[140px]">
              {sourceSummary}
            </span>
            {openCards.source ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
          </span>
        </button>

        {openCards.source && (
          <div className="px-3 pb-3 pt-1 border-t border-slate-800/70 flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-1.5">
              {SOURCES.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => onChange({ sourceType: src.id })}
                  className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap truncate ${
                    params.sourceType === src.id
                      ? 'bg-sky-500/15 border-sky-400 text-sky-200'
                      : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>

            {/* Synthetic Controls (STRICTLY hidden for audio and video) */}
            {params.sourceType !== 'audio' && params.sourceType !== 'video' && (
              <div className="flex flex-col gap-2.5 pt-1">
                <SliderControl
                  label="Amplitude (A_m)"
                  tooltip="Peak baseband message voltage. Scales modulation depth for DSB-SC, SSB, VSB, and PM."
                  value={params.messageAmp}
                  min={0.2}
                  max={2.0}
                  step={0.05}
                  unit="V"
                  decimals={2}
                  onChange={(v) => onChange({ messageAmp: v })}
                />

                {params.sourceType === 'multitone' ? (
                  <>
                    <SliderControl
                      label="Tone 1 Freq (f_m1)"
                      tooltip="Primary baseband tone frequency in Hz. Combined with f_m2 and harmonic component."
                      value={params.messageFreq}
                      min={100}
                      max={1500}
                      step={16}
                      unit="Hz"
                      decimals={0}
                      onChange={(v) => onChange({ messageFreq: v })}
                    />
                    <SliderControl
                      label="Tone 2 Freq (f_m2)"
                      tooltip="Secondary baseband tone frequency. Adjust to inspect inter-tone spacing and sideband bandwidth."
                      value={params.messageFreq2 ?? params.messageFreq * 2}
                      min={160}
                      max={2200}
                      step={16}
                      unit="Hz"
                      decimals={0}
                      onChange={(v) => onChange({ messageFreq2: v })}
                    />
                  </>
                ) : (
                  <SliderControl
                    label="Frequency (f_m)"
                    tooltip="Baseband message frequency in Hz. Sets sideband spacing (f_c ± f_m) and required bandwidth B_T."
                    value={params.messageFreq}
                    min={100}
                    max={2000}
                    step={16}
                    unit="Hz"
                    decimals={0}
                    onChange={(v) => onChange({ messageFreq: v })}
                  />
                )}

                {params.sourceType === 'pulse' && (
                  <SliderControl
                    label="Duty Cycle (%)"
                    tooltip="Fraction of each period spent high. Changing duty cycle alters the sinc harmonic nulls in the spectrum."
                    value={params.pulseDuty * 100}
                    min={10}
                    max={90}
                    step={5}
                    unit="%"
                    decimals={0}
                    onChange={(v) => onChange({ pulseDuty: v / 100 })}
                  />
                )}
              </div>
            )}

            {/* Audio File Controls ONLY */}
            {params.sourceType === 'audio' && (
              <div className="flex flex-col gap-2.5 pt-1 text-xs">
                <div className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                    Sample Selector
                    <InfoTooltip text="Switch between the built-in synthesized speech/chord clip and your uploaded audio file." />
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectAudioSampleMode('builtin')}
                      className={`px-2 py-1 text-[11px] rounded border transition-colors ${
                        audioSampleMode === 'builtin'
                          ? 'bg-sky-500/15 border-sky-400 text-sky-200'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Built-In Sample
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectAudioSampleMode('uploaded')}
                      disabled={!audioFileName}
                      className={`px-2 py-1 text-[11px] rounded border transition-colors disabled:opacity-40 ${
                        audioSampleMode === 'uploaded'
                          ? 'bg-sky-500/15 border-sky-400 text-sky-200'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Uploaded File
                    </button>
                  </div>
                </div>

                <label className="flex items-center justify-center gap-2 px-3 py-2 rounded border border-dashed border-slate-700 bg-[#0B0F17] text-slate-300 hover:border-sky-400 hover:text-sky-200 cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {audioFileName ? audioFileName : 'Upload Audio (.wav, .mp3, .ogg)'}
                  </span>
                  <input
                    type="file"
                    accept="audio/wav,audio/mpeg,audio/ogg,audio/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onAudioFileSelected(f);
                    }}
                  />
                </label>

                <button
                  type="button"
                  onClick={onToggleAudioPlay}
                  className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-sky-500 text-slate-950 font-semibold text-xs hover:bg-sky-400 transition-colors"
                >
                  {audioPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {audioPlaying ? 'Pause Audio' : 'Play Audio'}
                </button>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeAudioAbMode('original')}
                    className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                      audioAbMode === 'original'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                        : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Original
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeAudioAbMode('recovered')}
                    className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
                      audioAbMode === 'recovered'
                        ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200'
                        : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Recovered
                  </button>
                </div>
              </div>
            )}

            {/* Video Clip Controls ONLY */}
            {params.sourceType === 'video' && (
              <div className="flex flex-col gap-2.5 pt-1 text-xs">
                <label className="flex items-center justify-center gap-2 px-3 py-2 rounded border border-dashed border-slate-700 bg-[#0B0F17] text-slate-300 hover:border-sky-400 hover:text-sky-200 cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {videoFileName ? videoFileName : 'Upload Video ≤30s (.mp4, .webm)'}
                  </span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) onVideoFileSelected(f);
                    }}
                  />
                </label>

                <button
                  type="button"
                  onClick={onToggleVideoPlay}
                  className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-sky-500 text-slate-950 font-semibold text-xs hover:bg-sky-400 transition-colors"
                >
                  {videoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {videoPlaying ? 'Pause Video' : 'Play Video'}
                </button>

                <div className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                    Frame Quality / Resolution
                    <InfoTooltip text="Sets scanline processing resolution per frame. Lower resolution runs faster; higher resolution reveals sharper edge ringing." />
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(['low', 'standard', 'high'] as VideoQualityPreset[]).map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => onChangeVideoQuality(q)}
                        className={`px-1.5 py-1 text-[10px] font-mono rounded border transition-colors whitespace-nowrap ${
                          videoQuality === q
                            ? 'bg-sky-500/15 border-sky-400 text-sky-200'
                            : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {VIDEO_QUALITY_DIMENSIONS[q].label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {mediaError && <p className="text-[11px] text-rose-400 font-medium">{mediaError}</p>}
          </div>
        )}
      </section>

      {/* CARD 2: MODULATION & RECEIVER */}
      <section className="bg-[#111827] border border-slate-800 rounded-md overflow-visible">
        <button
          type="button"
          onClick={() => toggleCard('modulation')}
          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left text-xs font-semibold text-slate-100 tracking-wide"
        >
          <span className="whitespace-nowrap">2. Modulation &amp; Receiver</span>
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="text-[10px] font-mono font-normal text-amber-300 bg-[#0B0F17] border border-slate-800 rounded px-1.5 py-0.5 truncate max-w-[140px]">
              {modSummary}
            </span>
            {openCards.modulation ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
          </span>
        </button>

        {openCards.modulation && (
          <div className="px-3 pb-3 pt-1 border-t border-slate-800/70 flex flex-col gap-3">
            {/* Modulation Scheme Selector */}
            <div className="grid grid-cols-3 gap-1.5">
              {SCHEME_BUTTONS.map((btn) => {
                const active = btn.id === 'SSB' ? isSsb : params.scheme === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => {
                      if (btn.id === 'SSB') {
                        onChange({ scheme: isSsb ? params.scheme : 'SSB-USB' });
                      } else {
                        onChange({ scheme: btn.id });
                      }
                    }}
                    className={`px-2 py-1.5 text-[11px] font-mono rounded border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-amber-500/15 border-amber-400 text-amber-200 font-semibold'
                        : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>

            {/* Sideband Selector ONLY for SSB */}
            {isSsb && (
              <div className="flex flex-col gap-1">
                <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                  Sideband
                  <InfoTooltip text="USB keeps frequencies above f_c; LSB keeps frequencies below f_c. Both use half the bandwidth of DSB." />
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChange({ scheme: 'SSB-USB' })}
                    className={`px-2 py-1.5 text-[11px] font-mono rounded border transition-colors ${
                      params.scheme === 'SSB-USB'
                        ? 'bg-violet-500/15 border-violet-500/50 text-violet-300'
                        : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    USB (Upper)
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ scheme: 'SSB-LSB' })}
                    className={`px-2 py-1.5 text-[11px] font-mono rounded border transition-colors ${
                      params.scheme === 'SSB-LSB'
                        ? 'bg-violet-500/15 border-violet-500/50 text-violet-300'
                        : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    LSB (Lower)
                  </button>
                </div>
              </div>
            )}

            {/* Common Carrier Controls */}
            <SliderControl
              label="Carrier Amplitude (A_c)"
              tooltip="Unmodulated RF carrier peak voltage. Total carrier power is A_c² / 2 in a 1 Ω load."
              value={params.carrierAmp}
              min={0.5}
              max={3.0}
              step={0.1}
              unit="V"
              decimals={1}
              onChange={(v) => onChange({ carrierAmp: v })}
            />

            <SliderControl
              label="Carrier Frequency (f_c)"
              tooltip="Center RF frequency in Hz. Kept well below Nyquist (16.384 kHz) to prevent spectral aliasing."
              value={params.carrierFreq}
              min={2000}
              max={12000}
              step={128}
              unit="Hz"
              decimals={0}
              onChange={(v) => onChange({ carrierFreq: v })}
            />

            {/* AM-specific controls */}
            {params.scheme === 'AM' && (
              <>
                <SliderControl
                  label="Modulation Index (μ)"
                  tooltip="Ratio of message peak to carrier amplitude. Above μ = 1.0 causes over-modulation phase reversal in envelope detection."
                  value={params.amModIndex}
                  min={0.0}
                  max={1.8}
                  step={0.05}
                  unit=""
                  decimals={2}
                  warn={params.amModIndex > 1.0}
                  onChange={(v) => onChange({ amModIndex: v })}
                />
                {params.amModIndex > 1.0 && (
                  <p className="text-[11px] text-amber-400 font-mono">
                    Over-modulation (μ &gt; 1.0): envelope crosses zero
                  </p>
                )}

                <div className="flex flex-col gap-1">
                  <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                    Demodulator
                    <InfoTooltip text="Envelope tracks |z(t)| cheaply but distorts when μ > 1. Coherent multiplies by a synced LO and works at any μ." />
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          amDemodMode: 'envelope',
                          loPhaseErrorDeg: 0,
                          loFreqOffsetHz: 0,
                        })
                      }
                      className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                        params.amDemodMode === 'envelope'
                          ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Envelope
                    </button>
                    <button
                      type="button"
                      onClick={() => onChange({ amDemodMode: 'coherent' })}
                      className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors ${
                        params.amDemodMode === 'coherent'
                          ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Coherent
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Locked Coherent Demodulator readout for DSB-SC, SSB, VSB */}
            {(params.scheme === 'DSB-SC' || isSsb || params.scheme === 'VSB') && (
              <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#0B0F17] border border-slate-800 text-[11px]">
                <span className="text-slate-400 inline-flex items-center gap-1">
                  Demodulator
                  <InfoTooltip text="Suppressed-carrier and single-sideband schemes lack a full carrier reference and require synchronous coherent detection." />
                </span>
                <span className="font-mono text-emerald-300 font-medium">Coherent (Locked)</span>
              </div>
            )}

            {/* FM-specific controls */}
            {params.scheme === 'FM' && (
              <div className="flex flex-col gap-2.5">
                <SliderControl
                  label="Modulation Index (β)"
                  tooltip="Ratio Δf / f_m. Higher β expands Carson's bandwidth 2(β+1)f_m while boosting post-detection SNR above threshold."
                  value={params.fmBeta}
                  min={0.1}
                  max={12.0}
                  step={0.05}
                  unit="rad"
                  decimals={2}
                  onChange={(v) => onChange({ fmBeta: v })}
                />
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>Peak Deviation Δf</span>
                  <span className="text-slate-200 tabular-nums">
                    {(params.fmBeta * params.messageFreq).toFixed(0)} Hz
                  </span>
                </div>

                {/* Pre-Emphasis / De-Emphasis ONLY in FM mode */}
                <div className="pt-2 border-t border-slate-800/70 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-300 inline-flex items-center gap-1">
                      Pre / De-Emphasis
                      <InfoTooltip text="Boosts high audio frequencies before FM transmission and attenuates them after demodulation to cut parabolic f² FM noise." />
                    </span>
                    <button
                      type="button"
                      onClick={() => onChange({ emphasisEnabled: !params.emphasisEnabled })}
                      className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors ${
                        params.emphasisEnabled
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                          : 'bg-[#0B0F17] border-slate-700 text-slate-400'
                      }`}
                    >
                      {params.emphasisEnabled ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  {params.emphasisEnabled && (
                    <label className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-slate-400 inline-flex items-center gap-1">
                        Time Constant (τ)
                        <InfoTooltip text="Standard broadcast constants: 75 µs (North America, f_1 = 2.12 kHz) and 50 µs (Europe, f_1 = 3.18 kHz)." />
                      </span>
                      <select
                        value={params.emphasisTauUs}
                        onChange={(e) => onChange({ emphasisTauUs: Number(e.target.value) })}
                        className="bg-[#0B0F17] border border-slate-700 rounded px-2 py-1 text-[11px] font-mono text-sky-300 focus:outline-none focus:border-sky-400"
                      >
                        <option value={50}>50 µs (EU)</option>
                        <option value={75}>75 µs (US)</option>
                        <option value={150}>150 µs (High)</option>
                      </select>
                    </label>
                  )}
                </div>
              </div>
            )}

            {/* PM-specific controls */}
            {params.scheme === 'PM' && (
              <SliderControl
                label="Phase Sensitivity (k_p)"
                tooltip="Proportionality constant between message voltage m(t) and instantaneous carrier phase shift θ(t) in radians."
                value={params.pmKp}
                min={0.2}
                max={6.0}
                step={0.1}
                unit="rad/V"
                decimals={1}
                onChange={(v) => onChange({ pmKp: v })}
              />
            )}

            {/* Coherent Impairment Sliders ONLY when coherent demod is active */}
            {isCoherentActive && (
              <div className="pt-2 border-t border-slate-800/70 flex flex-col gap-2.5">
                <span className="text-[11px] font-medium text-slate-400">
                  Coherent LO Impairments
                </span>
                <SliderControl
                  label="LO Phase Error (Δφ)"
                  tooltip="Phase mismatch between TX and RX carrier. Attenuates AM/DSB by cos(Δφ) and mixes Hilbert quadrature into SSB."
                  value={params.loPhaseErrorDeg}
                  min={0}
                  max={90}
                  step={1}
                  unit="°"
                  decimals={0}
                  warn={params.loPhaseErrorDeg > 0}
                  onChange={(v) => onChange({ loPhaseErrorDeg: v })}
                />
                <SliderControl
                  label="LO Freq Offset (Δf)"
                  tooltip="Frequency drift between TX and RX oscillators, creating a slow cosine amplitude fading envelope at beat frequency Δf."
                  value={params.loFreqOffsetHz}
                  min={-40}
                  max={40}
                  step={1}
                  unit="Hz"
                  decimals={0}
                  warn={params.loFreqOffsetHz !== 0}
                  onChange={(v) => onChange({ loFreqOffsetHz: v })}
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* CARD 3: CHANNEL */}
      <section className="bg-[#111827] border border-slate-800 rounded-md overflow-visible">
        <button
          type="button"
          onClick={() => toggleCard('channel')}
          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left text-xs font-semibold text-slate-100 tracking-wide"
        >
          <span className="whitespace-nowrap">3. Channel</span>
          <span className="flex items-center gap-1.5 min-w-0">
            <span className="text-[10px] font-mono font-normal text-rose-300 bg-[#0B0F17] border border-slate-800 rounded px-1.5 py-0.5 truncate max-w-[140px]">
              {channelSummary}
            </span>
            {openCards.channel ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
          </span>
        </button>

        {openCards.channel && (
          <div className="px-3 pb-3 pt-1 border-t border-slate-800/70 flex flex-col gap-3">
            <SliderControl
              label="Attenuation"
              tooltip="Free-space or cable power loss in dB applied to the transmitted waveform before receiver amplification."
              value={params.channelAttenDb}
              min={0}
              max={30}
              step={1}
              unit="dB"
              decimals={0}
              onChange={(v) => onChange({ channelAttenDb: v })}
            />

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-300 inline-flex items-center gap-1">
                AWGN Noise
                <InfoTooltip text="Injects calibrated Additive White Gaussian Noise (Box-Muller) across the channel spectrum." />
              </span>
              <div className="flex items-center gap-1.5">
                {params.awgnEnabled && (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        noiseSeed: ((params.noiseSeed * 1664525 + 1013904223) >>> 0) % 999983,
                      })
                    }
                    title="Generate new noise realization"
                    className="p-1 rounded bg-[#0B0F17] border border-slate-700 text-slate-400 hover:text-slate-100 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onChange({ awgnEnabled: !params.awgnEnabled })}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors ${
                    params.awgnEnabled
                      ? 'bg-rose-500/15 border-rose-400 text-rose-200'
                      : 'bg-[#0B0F17] border-slate-700 text-slate-400'
                  }`}
                >
                  {params.awgnEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* Input SNR slider ONLY when AWGN Noise is ON */}
            {params.awgnEnabled && (
              <SliderControl
                label="Input SNR / CNR"
                tooltip="Pre-detection carrier-to-noise ratio in transmission bandwidth B_T. Drop FM below ~11 dB to trigger threshold breakdown."
                value={params.inputCnrDb}
                min={-5}
                max={45}
                step={0.5}
                unit="dB"
                decimals={1}
                warn={params.scheme === 'FM' && params.inputCnrDb < 12}
                onChange={(v) => onChange({ inputCnrDb: v })}
              />
            )}

            <div className="pt-2 border-t border-slate-800/70 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300 inline-flex items-center gap-1">
                  Bandlimiting
                  <InfoTooltip text="Restricts the RF channel passband. Narrowing below B_T clips outer sidebands and increases distortion." />
                </span>
                <button
                  type="button"
                  onClick={() => onChange({ channelBwEnabled: !params.channelBwEnabled })}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors ${
                    params.channelBwEnabled
                      ? 'bg-amber-500/15 border-amber-400 text-amber-200'
                      : 'bg-[#0B0F17] border-slate-700 text-slate-400'
                  }`}
                >
                  {params.channelBwEnabled ? 'ON' : 'OFF'}
                </button>
              </div>

              {/* Channel Bandwidth Limit slider ONLY when Bandlimiting is ON */}
              {params.channelBwEnabled && (
                <SliderControl
                  label="Channel BW Limit"
                  tooltip="Passband width around carrier f_c in Hz. Compare against theoretical B_T in Live Measurements."
                  value={params.channelBwHz}
                  min={400}
                  max={12000}
                  step={100}
                  unit="Hz"
                  decimals={0}
                  onChange={(v) => onChange({ channelBwHz: v })}
                />
              )}
            </div>
          </div>
        )}
      </section>
    </aside>
  );
};
