import React from 'react';
import { ComparisonPlot } from '../components/plots/ComparisonPlot';
import { FrequencyPlot } from '../components/plots/FrequencyPlot';
import { PhasorDiagramPlot } from '../components/plots/PhasorDiagramPlot';
import { TimeDomainPlot } from '../components/plots/TimeDomainPlot';
import { TransformInspectorPlot } from '../components/plots/TransformInspectorPlot';
import { WaterfallPlot } from '../components/plots/WaterfallPlot';
import { PipelineResult, SignalStageId, SimParams } from '../dsp/types';
import { STAGE_LIST } from './BlockDiagramStrip';
import { MediaPanel } from './MediaPanel';

interface TransceiverModuleProps {
  params: SimParams;
  pipeline: PipelineResult;
  activeStage: SignalStageId;
  audioSamples: Float32Array;
  audioLabel: string;
  videoUrl: string | null;
  videoLabel: string;
  onLiveFrameUpdate: (frame: Float64Array) => void;
}

interface TelemetryCellProps {
  label: string;
  measured: string;
  theory?: string;
  tone?: 'default' | 'good' | 'warn';
}

const TelemetryCell: React.FC<TelemetryCellProps> = ({
  label,
  measured,
  theory,
  tone = 'default',
}) => {
  const valColor =
    tone === 'warn'
      ? 'text-amber-300'
      : tone === 'good'
      ? 'text-emerald-300'
      : 'text-slate-100';
  return (
    <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2 flex flex-col justify-between min-w-0">
      <span className="text-[10px] font-medium text-slate-400 truncate">{label}</span>
      <span className={`text-sm font-mono font-semibold tabular-nums mt-0.5 ${valColor} truncate`}>
        {measured}
      </span>
      {theory && (
        <span className="text-[10px] font-mono text-slate-500 tabular-nums truncate mt-0.5">
          {theory}
        </span>
      )}
    </div>
  );
};

export const TransceiverModule: React.FC<TransceiverModuleProps> = ({
  params,
  pipeline,
  activeStage,
  audioSamples,
  audioLabel,
  videoUrl,
  videoLabel,
  onLiveFrameUpdate,
}) => {
  const stageMeta = STAGE_LIST.find((s) => s.id === activeStage) ?? STAGE_LIST[2];
  const activeSignal = pipeline.stages[activeStage];
  const { telemetry, fs } = pipeline;

  const waterfallMaxKhz = stageMeta.isBandpass
    ? Math.min(fs / 2000, Math.max(pipeline.effectiveCarrierFreq / 1000 + Math.max(4, telemetry.theoreticalBwHz / 1200), 10))
    : 5.0;

  return (
    <div className="flex flex-col gap-3">
      {/* Inline Engineering Alerts (Nyquist / Over-Modulation / FM Threshold) */}
      {(telemetry.nyquistWarning || telemetry.overModulated || telemetry.fmThresholdWarning) && (
        <div className="flex flex-wrap items-center gap-3 px-3 py-2 rounded-md bg-amber-950/30 border border-amber-500/40 text-xs text-amber-200 font-mono">
          {telemetry.nyquistWarning && <span>▲ Nyquist Guard: {telemetry.nyquistWarning}</span>}
          {telemetry.overModulated && (
            <span>
              ▲ Over-Modulation (μ = {params.amModIndex.toFixed(2)}): Envelope inversion distorts non-coherent detection.
            </span>
          )}
          {telemetry.fmThresholdWarning && (
            <span>
              ▲ FM Threshold Region (CNR = {params.inputCnrDb.toFixed(1)} dB &lt; 12 dB): Nonlinear phase-click breakdown active.
            </span>
          )}
        </div>
      )}

      {/* Telemetry Readout Strip (Theory vs. Measured) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
        <TelemetryCell
          label="Signal Power P_s"
          measured={`${telemetry.signalPowerW.toFixed(3)} W`}
          theory={`${telemetry.signalPowerDbm.toFixed(1)} dBm (1 Ω)`}
        />
        <TelemetryCell
          label="In-Band Noise P_n"
          measured={
            params.awgnEnabled
              ? `${telemetry.noisePowerW < 0.001 ? telemetry.noisePowerW.toExponential(2) : telemetry.noisePowerW.toFixed(4)} W`
              : '0.000 W'
          }
          theory={params.awgnEnabled ? `${telemetry.noisePowerDbm.toFixed(1)} dBm` : 'Noiseless'}
        />
        <TelemetryCell
          label="Bandwidth B_T (98%)"
          measured={`${(telemetry.measuredBwHz / 1000).toFixed(2)} kHz`}
          theory={`Theory: ${(telemetry.theoreticalBwHz / 1000).toFixed(2)} kHz`}
        />
        <TelemetryCell
          label="Power Efficiency η"
          measured={`${telemetry.powerEfficiencyPct.toFixed(1)}%`}
          theory={`Theory: ${telemetry.theoreticalEfficiencyPct.toFixed(1)}%`}
        />
        <TelemetryCell
          label="Pre-Detection CNR"
          measured={params.awgnEnabled ? `${telemetry.preDetectionSnrDb.toFixed(1)} dB` : '∞ dB'}
          theory={`γ = ${telemetry.gammaDb.toFixed(1)} dB`}
          tone={telemetry.fmThresholdWarning ? 'warn' : 'default'}
        />
        <TelemetryCell
          label="Post-Detection SNR_o"
          measured={`${telemetry.postDetectionSnrDb.toFixed(1)} dB`}
          theory={`Theory: ${telemetry.theoreticalPostSnrDb.toFixed(1)} dB`}
          tone={
            telemetry.postDetectionSnrDb < 10
              ? 'warn'
              : telemetry.postDetectionSnrDb > 22
              ? 'good'
              : 'default'
          }
        />
        <TelemetryCell
          label="Fidelity (r / MSE)"
          measured={`r = ${telemetry.correlation.toFixed(4)}`}
          theory={`MSE = ${telemetry.mse.toExponential(2)}`}
          tone={telemetry.correlation > 0.96 ? 'good' : telemetry.correlation < 0.75 ? 'warn' : 'default'}
        />
      </div>

      {/* Media Panel (when Audio or Video input is selected) */}
      {(params.sourceType === 'audio' || params.sourceType === 'video') && (
        <MediaPanel
          params={params}
          audioSamples={audioSamples}
          audioLabel={audioLabel}
          videoUrl={videoUrl}
          videoLabel={videoLabel}
          onLiveFrameUpdate={onLiveFrameUpdate}
        />
      )}

      {/* Row 1: Inspected Stage Time Domain & Frequency Spectrum / PSD */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <TimeDomainPlot
          title={`Time Domain — ${stageMeta.fullLabel} (${stageMeta.symbol})`}
          signal={activeSignal}
          fs={fs}
          traceColor={stageMeta.color}
          traceLabel={`${stageMeta.shortLabel} ${stageMeta.symbol}`}
          showEnvelopeOption={stageMeta.isBandpass}
          height={230}
        />
        <FrequencyPlot
          title={`Frequency Domain — ${stageMeta.fullLabel}`}
          signal={activeSignal}
          fs={fs}
          traceColor={stageMeta.color}
          traceLabel={stageMeta.symbol}
          theoreticalBwHz={
            stageMeta.isBandpass ? telemetry.theoreticalBwHz : telemetry.messageBwHz
          }
          carrierFreqHz={pipeline.effectiveCarrierFreq}
          isBandpassStage={stageMeta.isBandpass}
          height={230}
        />
      </div>

      {/* Row 2: Original vs. Demodulated Comparison & Mathematical Transform Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <ComparisonPlot
          title="Original Message m(t) vs. Recovered Output m̂(t)"
          original={pipeline.stages.source}
          recovered={pipeline.stages.recovered}
          fs={fs}
          height={235}
        />
        <TransformInspectorPlot
          title={`Transform Inspector — ${stageMeta.shortLabel} (${stageMeta.symbol})`}
          signal={activeSignal}
          fs={fs}
          stageLabel={stageMeta.shortLabel}
          isBandpassStage={stageMeta.isBandpass}
          carrierFreqHz={pipeline.effectiveCarrierFreq}
          height={235}
        />
      </div>

      {/* Row 3: Phasor Diagram (Hilbert Analytic Vector) & STFT Spectrum Waterfall */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        <PhasorDiagramPlot
          title={`Phasor Diagram — ${stageMeta.shortLabel} Analytic Vector`}
          signal={activeSignal}
          fs={fs}
          carrierFreqHz={pipeline.effectiveCarrierFreq}
          scheme={params.scheme}
          isBandpassStage={stageMeta.isBandpass}
          amModIndex={params.amModIndex}
          carrierAmp={params.carrierAmp}
          height={245}
        />
        <WaterfallPlot
          title={`STFT Spectrum Waterfall — ${stageMeta.shortLabel}`}
          signal={activeSignal}
          fs={fs}
          maxFreqKhz={waterfallMaxKhz}
          height={245}
        />
      </div>
    </div>
  );
};
