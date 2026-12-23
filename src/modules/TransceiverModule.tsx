import React from 'react';
import { ComparisonPlot } from '../components/plots/ComparisonPlot';
import { FrequencyPlot } from '../components/plots/FrequencyPlot';
import { PhasorDiagramPlot } from '../components/plots/PhasorDiagramPlot';
import { TimeDomainPlot } from '../components/plots/TimeDomainPlot';
import { TransformInspectorPlot } from '../components/plots/TransformInspectorPlot';
import { WaterfallPlot } from '../components/plots/WaterfallPlot';
import { PipelineResult, SignalStageId, SimParams } from '../dsp/types';
import { getActiveStageInfo, STAGE_LIST } from './BlockDiagramStrip';
import { VideoQualityPreset } from './ControlSidebar';
import { MediaPanel } from './MediaPanel';

export type TransceiverViewId = 'overview' | 'phasor' | 'transforms' | 'media';

interface TransceiverModuleProps {
  params: SimParams;
  pipeline: PipelineResult;
  activeStage: SignalStageId;
  isHilbertFilterSelected: boolean;
  activeView: TransceiverViewId;
  onChangeView: (view: TransceiverViewId) => void;
  audioSamples: Float32Array;
  audioLabel: string;
  audioPlaying: boolean;
  onAudioPlayingChange: (playing: boolean) => void;
  audioAbMode: 'original' | 'recovered';
  onChangeAudioAbMode: (mode: 'original' | 'recovered') => void;
  videoUrl: string | null;
  videoLabel: string;
  videoPlaying: boolean;
  onVideoPlayingChange: (playing: boolean) => void;
  videoQuality: VideoQualityPreset;
  onChangeVideoQuality: (q: VideoQualityPreset) => void;
  onLiveFrameUpdate: (frame: Float64Array) => void;
  onSwitchSource: (src: 'audio' | 'video') => void;
}

const DISPLAY_VIEWS: Array<{ id: TransceiverViewId; label: string }> = [
  { id: 'overview', label: 'A. Core Overview' },
  { id: 'phasor', label: 'B. Phasor & Waterfall' },
  { id: 'transforms', label: 'C. Math Transforms' },
  { id: 'media', label: 'D. Audio & Video Lab' },
];

export const TransceiverModule: React.FC<TransceiverModuleProps> = ({
  params,
  pipeline,
  activeStage,
  isHilbertFilterSelected,
  activeView,
  onChangeView,
  audioSamples,
  audioLabel,
  audioPlaying,
  onAudioPlayingChange,
  audioAbMode,
  onChangeAudioAbMode,
  videoUrl,
  videoLabel,
  videoPlaying,
  onVideoPlayingChange,
  videoQuality,
  onChangeVideoQuality,
  onLiveFrameUpdate,
  onSwitchSource,
}) => {
  const stageMeta = STAGE_LIST.find((s) => s.id === activeStage) ?? STAGE_LIST[2];
  const stageInfo = getActiveStageInfo(activeStage, params, isHilbertFilterSelected);
  const activeSignal = pipeline.stages[activeStage];
  const { telemetry, fs } = pipeline;

  const isMediaSource = params.sourceType === 'audio' || params.sourceType === 'video';
  const waterfallMaxKhz = stageMeta.isBandpass
    ? Math.min(
        fs / 2000,
        Math.max(pipeline.effectiveCarrierFreq / 1000 + Math.max(4, telemetry.theoreticalBwHz / 1200), 10)
      )
    : 5.0;

  return (
    <div className="flex flex-col gap-3">
      {/* Focused Display View Switcher */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div
          role="tablist"
          aria-label="Display View Switcher"
          className="flex items-center gap-1 bg-[#0F1522] border border-slate-800 rounded-md p-1 overflow-x-auto"
        >
          {DISPLAY_VIEWS.map((view) => {
            const isActive = activeView === view.id;
            const isMediaHighlight = view.id === 'media' && isMediaSource && !isActive;
            return (
              <button
                key={view.id}
                role="tab"
                aria-selected={isActive}
                type="button"
                onClick={() => onChangeView(view.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/40'
                    : isMediaHighlight
                    ? 'text-emerald-300 border border-emerald-500/40 bg-emerald-500/10 hover:text-emerald-200'
                    : 'text-slate-400 border border-transparent hover:text-slate-100'
                }`}
              >
                {view.label}
              </button>
            );
          })}
        </div>

        {/* Inline compact status warnings only when triggered */}
        {(telemetry.nyquistWarning || telemetry.overModulated || telemetry.fmThresholdWarning) && (
          <div className="flex flex-wrap items-center gap-2 px-2.5 py-1 rounded bg-amber-950/30 border border-amber-500/40 text-[11px] text-amber-200 font-mono">
            {telemetry.nyquistWarning && <span>▲ Nyquist Guard Active</span>}
            {telemetry.overModulated && <span>▲ Over-Modulated (μ={params.amModIndex.toFixed(2)})</span>}
            {telemetry.fmThresholdWarning && <span>▲ FM Threshold (CNR {params.inputCnrDb.toFixed(1)} dB)</span>}
          </div>
        )}
      </div>

      {/* VIEW A: CORE OVERVIEW (Clean 2x2 Grid — Default) */}
      {activeView === 'overview' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <TimeDomainPlot
            title={`Time Domain — ${stageInfo.name}`}
            signal={activeSignal}
            fs={fs}
            traceColor={stageMeta.color}
            traceLabel={`${stageMeta.shortLabel} ${stageMeta.symbol}`}
            showEnvelopeOption={stageMeta.isBandpass}
            height={250}
          />

          <FrequencyPlot
            title={`Frequency Spectrum / PSD — ${stageInfo.name}`}
            signal={activeSignal}
            fs={fs}
            traceColor={stageMeta.color}
            traceLabel={stageMeta.symbol}
            theoreticalBwHz={
              stageMeta.isBandpass ? telemetry.theoreticalBwHz : telemetry.messageBwHz
            }
            carrierFreqHz={pipeline.effectiveCarrierFreq}
            isBandpassStage={stageMeta.isBandpass}
            height={250}
          />

          <ComparisonPlot
            title="Original Message m(t) vs. Demodulated Output m̂(t)"
            original={pipeline.stages.source}
            recovered={pipeline.stages.recovered}
            fs={fs}
            height={250}
          />

          {/* Compact Live Measurements & Active Equation Card */}
          <div className="bg-[#111827] border border-slate-800 rounded-md p-3.5 flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-200 tracking-wide">
                Live Measurements &amp; Active Equation
              </h3>
              <span className="text-[11px] font-mono text-amber-300">
                {params.scheme}
              </span>
            </div>

            {/* Active Equation */}
            <div className="bg-[#0B0F17] border border-slate-800 rounded px-3 py-2 flex flex-col gap-0.5">
              <span className="text-[10px] text-slate-400">Inspected Stage: {stageInfo.name}</span>
              <span className="text-xs font-mono text-sky-300 break-words">
                {stageInfo.equation}
              </span>
            </div>

            {/* Theory vs. Measured Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-slate-800 text-[10px] text-slate-400">
                    <th className="py-1 pr-2 font-sans font-medium">Metric</th>
                    <th className="py-1 px-2 font-sans font-medium">Measured DSP</th>
                    <th className="py-1 pl-2 font-sans font-medium text-right">Theory</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  <tr>
                    <td className="py-1.5 pr-2 font-sans text-slate-300">Signal Power P_s</td>
                    <td className="py-1.5 px-2 text-slate-100">{telemetry.signalPowerW.toFixed(3)} W</td>
                    <td className="py-1.5 pl-2 text-right text-slate-400">
                      {telemetry.signalPowerDbm.toFixed(1)} dBm
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-2 font-sans text-slate-300">In-Band Noise P_n</td>
                    <td className="py-1.5 px-2 text-slate-100">
                      {params.awgnEnabled
                        ? telemetry.noisePowerW < 0.001
                          ? `${telemetry.noisePowerW.toExponential(2)} W`
                          : `${telemetry.noisePowerW.toFixed(4)} W`
                        : '0.000 W'}
                    </td>
                    <td className="py-1.5 pl-2 text-right text-slate-400">
                      {params.awgnEnabled ? `${telemetry.noisePowerDbm.toFixed(1)} dBm` : 'Noiseless'}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-2 font-sans text-slate-300">Bandwidth B_T (98%)</td>
                    <td className="py-1.5 px-2 text-slate-100">
                      {(telemetry.measuredBwHz / 1000).toFixed(2)} kHz
                    </td>
                    <td className="py-1.5 pl-2 text-right text-violet-300">
                      {(telemetry.theoreticalBwHz / 1000).toFixed(2)} kHz
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-2 font-sans text-slate-300">Power Efficiency η</td>
                    <td className="py-1.5 px-2 text-slate-100">
                      {telemetry.powerEfficiencyPct.toFixed(1)}%
                    </td>
                    <td className="py-1.5 pl-2 text-right text-slate-400">
                      {telemetry.theoreticalEfficiencyPct.toFixed(1)}%
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-2 font-sans text-slate-300">Pre / Post SNR</td>
                    <td
                      className={`py-1.5 px-2 font-semibold ${
                        telemetry.fmThresholdWarning
                          ? 'text-amber-300'
                          : telemetry.postDetectionSnrDb > 20
                          ? 'text-emerald-300'
                          : 'text-slate-100'
                      }`}
                    >
                      {params.awgnEnabled ? `${telemetry.preDetectionSnrDb.toFixed(1)}` : '∞'} /{' '}
                      {telemetry.postDetectionSnrDb.toFixed(1)} dB
                    </td>
                    <td className="py-1.5 pl-2 text-right text-slate-400">
                      {telemetry.theoreticalPostSnrDb.toFixed(1)} dB
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 pr-2 font-sans text-slate-300">Fidelity (r / MSE)</td>
                    <td
                      className={`py-1.5 px-2 font-semibold ${
                        telemetry.correlation > 0.96
                          ? 'text-emerald-300'
                          : telemetry.correlation < 0.75
                          ? 'text-amber-300'
                          : 'text-slate-100'
                      }`}
                    >
                      r = {telemetry.correlation.toFixed(4)}
                    </td>
                    <td className="py-1.5 pl-2 text-right text-slate-400">
                      MSE {telemetry.mse.toExponential(2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* VIEW B: PHASOR & WATERFALL (Side-by-Side) */}
      {activeView === 'phasor' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <PhasorDiagramPlot
            title={`Phasor Diagram — ${stageInfo.name} Analytic Vector`}
            signal={activeSignal}
            fs={fs}
            carrierFreqHz={pipeline.effectiveCarrierFreq}
            scheme={params.scheme}
            isBandpassStage={stageMeta.isBandpass}
            amModIndex={params.amModIndex}
            carrierAmp={params.carrierAmp}
            height={390}
          />
          <WaterfallPlot
            title={`STFT Spectrum Waterfall — ${stageInfo.name}`}
            signal={activeSignal}
            fs={fs}
            maxFreqKhz={waterfallMaxKhz}
            height={390}
          />
        </div>
      )}

      {/* VIEW C: MATH TRANSFORMS (Fourier Mag/Phase, Hilbert & Analytic Envelope, Autocorrelation) */}
      {activeView === 'transforms' && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <TransformInspectorPlot
            title={`Fourier Magnitude |X(f)| & Phase ∠X(f) — ${stageMeta.shortLabel}`}
            signal={activeSignal}
            fs={fs}
            stageLabel={stageMeta.shortLabel}
            isBandpassStage={stageMeta.isBandpass}
            carrierFreqHz={pipeline.effectiveCarrierFreq}
            forcedMode="fourier"
            height={270}
          />
          <TransformInspectorPlot
            title={`Hilbert Transform H{x(t)} & Analytic Envelope |z(t)|`}
            signal={activeSignal}
            fs={fs}
            stageLabel={stageMeta.shortLabel}
            isBandpassStage={stageMeta.isBandpass}
            carrierFreqHz={pipeline.effectiveCarrierFreq}
            forcedMode="hilbert"
            height={270}
          />
          <div className="xl:col-span-2">
            <TransformInspectorPlot
              title={`Autocorrelation R_xx(τ) via Wiener-Khinchin Theorem — ${stageMeta.shortLabel}`}
              signal={activeSignal}
              fs={fs}
              stageLabel={stageMeta.shortLabel}
              isBandpassStage={stageMeta.isBandpass}
              carrierFreqHz={pipeline.effectiveCarrierFreq}
              forcedMode="autocorr"
              height={235}
            />
          </div>
        </div>
      )}

      {/* VIEW D: AUDIO & VIDEO LAB */}
      {activeView === 'media' && (
        <MediaPanel
          params={params}
          audioSamples={audioSamples}
          audioLabel={audioLabel}
          audioPlaying={audioPlaying}
          onAudioPlayingChange={onAudioPlayingChange}
          audioAbMode={audioAbMode}
          onChangeAudioAbMode={onChangeAudioAbMode}
          videoUrl={videoUrl}
          videoLabel={videoLabel}
          videoPlaying={videoPlaying}
          onVideoPlayingChange={onVideoPlayingChange}
          videoQuality={videoQuality}
          onChangeVideoQuality={onChangeVideoQuality}
          onLiveFrameUpdate={onLiveFrameUpdate}
          onSwitchSource={onSwitchSource}
          expanded
        />
      )}
    </div>
  );
};
