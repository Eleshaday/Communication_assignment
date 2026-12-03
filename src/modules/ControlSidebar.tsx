import React, { useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw, Upload } from 'lucide-react';
import { InputSourceType, ModulationScheme, SimParams } from '../dsp/types';

interface ControlSidebarProps {
  params: SimParams;
  onChange: (patch: Partial<SimParams>) => void;
  onAudioFileSelected: (file: File) => void;
  onVideoFileSelected: (file: File) => void;
  audioFileName: string | null;
  videoFileName: string | null;
  mediaError: string | null;
}

const SCHEMES: Array<{ id: ModulationScheme; label: string }> = [
  { id: 'AM', label: 'AM (DSB-LC)' },
  { id: 'DSB-SC', label: 'DSB-SC' },
  { id: 'SSB-USB', label: 'SSB-USB' },
  { id: 'SSB-LSB', label: 'SSB-LSB' },
  { id: 'VSB', label: 'VSB' },
  { id: 'FM', label: 'FM' },
  { id: 'PM', label: 'PM' },
];

const SOURCES: Array<{ id: InputSourceType; label: string }> = [
  { id: 'sine', label: 'Sinusoid' },
  { id: 'multitone', label: 'Multi-Tone' },
  { id: 'triangle', label: 'Triangular' },
  { id: 'pulse', label: 'Pulse / Square' },
  { id: 'audio', label: 'Audio Track' },
  { id: 'video', label: 'Video (≤30s)' },
];

interface SliderControlProps {
  label: string;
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
    <div className="flex items-center justify-between text-xs">
      <span className="text-slate-300">{label}</span>
      <span
        className={`font-mono tabular-nums text-[11px] ${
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
  videoFileName,
  mediaError,
}) => {
  const [openCards, setOpenCards] = useState({
    source: true,
    modulation: true,
    channel: true,
  });

  const toggleCard = (key: keyof typeof openCards) => {
    setOpenCards((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const isCoherentActive =
    params.scheme === 'DSB-SC' ||
    params.scheme === 'SSB-USB' ||
    params.scheme === 'SSB-LSB' ||
    params.scheme === 'VSB' ||
    params.scheme === 'PM' ||
    (params.scheme === 'AM' && params.amDemodMode === 'coherent');

  return (
    <aside className="w-full lg:w-[320px] xl:w-[340px] shrink-0 bg-[#0F1522] border-r border-slate-800 flex flex-col divide-y divide-slate-800 overflow-y-auto">
      {/* CARD 1: INPUT SOURCE */}
      <section className="p-4">
        <button
          type="button"
          onClick={() => toggleCard('source')}
          className="w-full flex items-center justify-between text-left text-xs font-semibold text-slate-100 tracking-wide"
        >
          <span>1. Input Source</span>
          {openCards.source ? (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {openCards.source && (
          <div className="mt-3 flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-1.5">
              {SOURCES.map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => onChange({ sourceType: src.id })}
                  className={`px-2.5 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap truncate ${
                    params.sourceType === src.id
                      ? 'bg-sky-500/15 border-sky-400 text-sky-200'
                      : 'bg-[#111827] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>

            {params.sourceType !== 'audio' && params.sourceType !== 'video' && (
              <div className="flex flex-col gap-3 pt-1">
                <SliderControl
                  label="Message Amplitude A_m"
                  value={params.messageAmp}
                  min={0.2}
                  max={2.0}
                  step={0.05}
                  unit="V"
                  decimals={2}
                  onChange={(v) => onChange({ messageAmp: v })}
                />
                <SliderControl
                  label="Message Frequency f_m"
                  value={params.messageFreq}
                  min={100}
                  max={2000}
                  step={16}
                  unit="Hz"
                  decimals={0}
                  onChange={(v) => onChange({ messageFreq: v })}
                />
                {params.sourceType === 'pulse' && (
                  <SliderControl
                    label="Pulse Duty Cycle"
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

            {params.sourceType === 'audio' && (
              <div className="flex flex-col gap-2 pt-1 text-xs">
                <label className="flex items-center justify-center gap-2 px-3 py-2 rounded border border-dashed border-slate-700 bg-[#111827] text-slate-300 hover:border-sky-400 hover:text-sky-200 cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5" />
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
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Built-in synthesized speech/chord track is loaded by default. Use the Audio Player strip in the workspace for Play/Pause and Original vs. Recovered A/B switching.
                </p>
              </div>
            )}

            {params.sourceType === 'video' && (
              <div className="flex flex-col gap-2 pt-1 text-xs">
                <label className="flex items-center justify-center gap-2 px-3 py-2 rounded border border-dashed border-slate-700 bg-[#111827] text-slate-300 hover:border-sky-400 hover:text-sky-200 cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5" />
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
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Built-in broadcast test pattern runs live scanline Y/U/V modulation. Adjust AM μ &gt; 1 or lower FM CNR to observe live image artifacts.
                </p>
              </div>
            )}

            {mediaError && (
              <p className="text-[11px] text-rose-400 font-medium">{mediaError}</p>
            )}
          </div>
        )}
      </section>

      {/* CARD 2: SYSTEM / MODULATION PARAMETERS */}
      <section className="p-4">
        <button
          type="button"
          onClick={() => toggleCard('modulation')}
          className="w-full flex items-center justify-between text-left text-xs font-semibold text-slate-100 tracking-wide"
        >
          <span>2. System &amp; Modulation</span>
          {openCards.modulation ? (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {openCards.modulation && (
          <div className="mt-3 flex flex-col gap-3">
            {/* Modulation Scheme */}
            <div className="grid grid-cols-3 gap-1.5">
              {SCHEMES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onChange({ scheme: s.id })}
                  className={`px-2 py-1.5 text-[11px] font-mono rounded border transition-colors whitespace-nowrap ${
                    params.scheme === s.id
                      ? 'bg-amber-500/15 border-amber-400 text-amber-200 font-semibold'
                      : 'bg-[#111827] border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <SliderControl
              label="Carrier Amplitude A_c"
              value={params.carrierAmp}
              min={0.5}
              max={3.0}
              step={0.1}
              unit="V"
              decimals={1}
              onChange={(v) => onChange({ carrierAmp: v })}
            />

            <SliderControl
              label="Carrier Frequency f_c"
              value={params.carrierFreq}
              min={2000}
              max={12000}
              step={128}
              unit="Hz"
              decimals={0}
              onChange={(v) => onChange({ carrierFreq: v })}
            />

            {params.scheme === 'AM' && (
              <>
                <SliderControl
                  label="AM Modulation Index μ"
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
                    Over-modulation (μ &gt; 1.0): envelope phase reversal active
                  </p>
                )}

                <div className="flex flex-col gap-1.5">
                  <span className="text-xs text-slate-300">AM Demodulator</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onChange({ amDemodMode: 'envelope' })}
                      className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                        params.amDemodMode === 'envelope'
                          ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200'
                          : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Envelope Detector
                    </button>
                    <button
                      type="button"
                      onClick={() => onChange({ amDemodMode: 'coherent' })}
                      className={`px-2 py-1.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                        params.amDemodMode === 'coherent'
                          ? 'bg-emerald-500/15 border-emerald-400 text-emerald-200'
                          : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Coherent / Sync
                    </button>
                  </div>
                </div>
              </>
            )}

            {params.scheme === 'FM' && (
              <div className="flex flex-col gap-2">
                <SliderControl
                  label="FM Modulation Index β"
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
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                  <span>Demodulator</span>
                  <span className="text-emerald-300">Arctan Phase-Diff</span>
                </div>
              </div>
            )}

            {params.scheme === 'PM' && (
              <SliderControl
                label="PM Phase Sensitivity k_p"
                value={params.pmKp}
                min={0.2}
                max={6.0}
                step={0.1}
                unit="rad/V"
                decimals={1}
                onChange={(v) => onChange({ pmKp: v })}
              />
            )}

            {/* Coherent Detection Impairments */}
            {(isCoherentActive || params.scheme === 'FM') && (
              <div className="pt-2 border-t border-slate-800/80 flex flex-col gap-2.5">
                <span className="text-[11px] font-medium text-slate-400">
                  Local Oscillator Impairments
                </span>
                {isCoherentActive && (
                  <SliderControl
                    label="LO Phase Error Δφ"
                    value={params.loPhaseErrorDeg}
                    min={0}
                    max={90}
                    step={1}
                    unit="°"
                    decimals={0}
                    warn={params.loPhaseErrorDeg > 0}
                    onChange={(v) => onChange({ loPhaseErrorDeg: v })}
                  />
                )}
                <SliderControl
                  label="LO Freq Offset Δf"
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

            {/* Pre-Emphasis / De-Emphasis */}
            <div className="pt-2 border-t border-slate-800/80 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">Pre / De-Emphasis</span>
                <button
                  type="button"
                  onClick={() => onChange({ emphasisEnabled: !params.emphasisEnabled })}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors ${
                    params.emphasisEnabled
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                      : 'bg-[#111827] border-slate-700 text-slate-400'
                  }`}
                >
                  {params.emphasisEnabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
              {params.emphasisEnabled && (
                <div className="flex flex-col gap-2">
                  <div className="grid grid-cols-3 gap-1">
                    {[50, 75, 150].map((tau) => (
                      <button
                        key={tau}
                        type="button"
                        onClick={() => onChange({ emphasisTauUs: tau })}
                        className={`px-2 py-1 text-[10px] font-mono rounded border transition-colors ${
                          params.emphasisTauUs === tau
                            ? 'bg-sky-500/15 border-sky-400 text-sky-200'
                            : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {tau} µs
                      </button>
                    ))}
                  </div>
                  <SliderControl
                    label="Time Constant τ"
                    value={params.emphasisTauUs}
                    min={15}
                    max={250}
                    step={5}
                    unit="µs"
                    decimals={0}
                    onChange={(v) => onChange({ emphasisTauUs: v })}
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* CARD 3: CHANNEL CONTROLS */}
      <section className="p-4">
        <button
          type="button"
          onClick={() => toggleCard('channel')}
          className="w-full flex items-center justify-between text-left text-xs font-semibold text-slate-100 tracking-wide"
        >
          <span>3. Channel &amp; AWGN</span>
          {openCards.channel ? (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400" />
          )}
        </button>

        {openCards.channel && (
          <div className="mt-3 flex flex-col gap-3">
            <SliderControl
              label="Channel Attenuation"
              value={params.channelAttenDb}
              min={0}
              max={30}
              step={1}
              unit="dB"
              decimals={0}
              onChange={(v) => onChange({ channelAttenDb: v })}
            />

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-300">AWGN Noise</span>
              <div className="flex items-center gap-1.5">
                {params.awgnEnabled && (
                  <button
                    type="button"
                    onClick={() =>
                      onChange({ noiseSeed: ((params.noiseSeed * 1664525 + 1013904223) >>> 0) % 999983 })
                    }
                    title="Generate new noise realization"
                    className="p-1 rounded bg-[#111827] border border-slate-700 text-slate-400 hover:text-slate-100 transition-colors"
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
                      : 'bg-[#111827] border-slate-700 text-slate-400'
                  }`}
                >
                  {params.awgnEnabled ? 'Active' : 'Off'}
                </button>
              </div>
            </div>

            {params.awgnEnabled && (
              <SliderControl
                label="Input CNR / SNR"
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

            <div className="pt-2 border-t border-slate-800/80 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">Channel BW Limit</span>
                <button
                  type="button"
                  onClick={() => onChange({ channelBwEnabled: !params.channelBwEnabled })}
                  className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors ${
                    params.channelBwEnabled
                      ? 'bg-amber-500/15 border-amber-400 text-amber-200'
                      : 'bg-[#111827] border-slate-700 text-slate-400'
                  }`}
                >
                  {params.channelBwEnabled ? 'Limited' : 'Wideband'}
                </button>
              </div>
              {params.channelBwEnabled && (
                <SliderControl
                  label="Channel Bandwidth"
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
