import React, { useMemo } from 'react';
import { InfoTooltip } from '../components/InfoTooltip';
import { TheoryButton } from '../components/TheoryButton';
import { ChartSeries, PointHighlight, ScientificChart } from '../components/plots/ScientificChart';
import { TRACE_COLORS } from '../components/plots/canvasUtils';
import {
  computeEmphasisImprovement,
  theoreticalPostDetectionSnrDb,
} from '../dsp/theory';
import { ModulationScheme, PipelineResult, SimParams } from '../dsp/types';

interface SnrEmphasisModuleProps {
  params: SimParams;
  pipeline: PipelineResult;
  onChange: (patch: Partial<SimParams>) => void;
  theoryOpen: boolean;
  onToggleTheory: () => void;
}

const COMPARE_SCHEMES: ModulationScheme[] = ['AM', 'DSB-SC', 'SSB-USB', 'FM'];

export const SnrEmphasisModule: React.FC<SnrEmphasisModuleProps> = ({
  params,
  pipeline,
  onChange,
  theoryOpen,
  onToggleTheory,
}) => {
  const { telemetry } = pipeline;
  const wHz = Math.max(1000, telemetry.messageBwHz < 1200 ? 4000 : telemetry.messageBwHz);
  const emphasisMetrics = useMemo(
    () => computeEmphasisImprovement(wHz, params.emphasisTauUs),
    [wHz, params.emphasisTauUs]
  );

  const snrCurves = useMemo(() => {
    const cnrs: number[] = [];
    const amY: number[] = [];
    const dsbY: number[] = [];
    const ssbY: number[] = [];
    const fmY: number[] = [];
    const fmDeY: number[] = [];

    for (let cnr = -4; cnr <= 40; cnr += 0.5) {
      cnrs.push(cnr);
      amY.push(
        theoreticalPostDetectionSnrDb({
          scheme: 'AM',
          amDemodMode: params.amDemodMode,
          cnrDb: cnr,
          amModIndex: Math.min(1.0, params.amModIndex),
          fmBeta: params.fmBeta,
          messageBwHz: telemetry.messageBwHz,
        }).postSnrDb
      );
      dsbY.push(
        theoreticalPostDetectionSnrDb({
          scheme: 'DSB-SC',
          cnrDb: cnr,
          amModIndex: params.amModIndex,
          fmBeta: params.fmBeta,
          messageBwHz: telemetry.messageBwHz,
        }).postSnrDb
      );
      ssbY.push(
        theoreticalPostDetectionSnrDb({
          scheme: 'SSB-USB',
          cnrDb: cnr,
          amModIndex: params.amModIndex,
          fmBeta: params.fmBeta,
          messageBwHz: telemetry.messageBwHz,
        }).postSnrDb
      );
      fmY.push(
        theoreticalPostDetectionSnrDb({
          scheme: 'FM',
          cnrDb: cnr,
          amModIndex: params.amModIndex,
          fmBeta: params.fmBeta,
          messageBwHz: telemetry.messageBwHz,
          emphasisEnabled: false,
        }).postSnrDb
      );
      fmDeY.push(
        theoreticalPostDetectionSnrDb({
          scheme: 'FM',
          cnrDb: cnr,
          amModIndex: params.amModIndex,
          fmBeta: params.fmBeta,
          messageBwHz: wHz,
          emphasisEnabled: true,
          emphasisTauUs: params.emphasisTauUs,
        }).postSnrDb
      );
    }

    return [
      {
        label: `FM + De-Emph (β=${params.fmBeta.toFixed(1)}, τ=${params.emphasisTauUs}µs)`,
        color: TRACE_COLORS.recovered,
        x: cnrs,
        y: fmDeY,
        lineWidth: 1.75,
        dashed: true,
      },
      {
        label: `FM (β=${params.fmBeta.toFixed(1)})`,
        color: TRACE_COLORS.modulated,
        x: cnrs,
        y: fmY,
        lineWidth: 2,
      },
      {
        label: 'DSB-SC (B_T=2W)',
        color: TRACE_COLORS.original,
        x: cnrs,
        y: dsbY,
        lineWidth: 1.5,
      },
      {
        label: 'SSB (B_T=W)',
        color: TRACE_COLORS.theory,
        x: cnrs,
        y: ssbY,
        lineWidth: 1.4,
        dashed: true,
      },
      {
        label: `AM (μ=${Math.min(1, params.amModIndex).toFixed(2)})`,
        color: TRACE_COLORS.channel,
        x: cnrs,
        y: amY,
        lineWidth: 1.6,
      },
    ] as ChartSeries[];
  }, [params.amDemodMode, params.amModIndex, params.fmBeta, params.emphasisTauUs, telemetry.messageBwHz, wHz]);

  const liveHighlights: PointHighlight[] = params.awgnEnabled
    ? [
        {
          x: Math.max(-4, Math.min(40, telemetry.preDetectionSnrDb)),
          y: Math.max(-10, Math.min(72, telemetry.postDetectionSnrDb)),
          label: `Live Sim (${params.scheme}): ${telemetry.postDetectionSnrDb.toFixed(1)} dB`,
          color: '#38BDF8',
        },
      ]
    : [];

  const emphasisCurves = useMemo(() => {
    const freqsKhz: number[] = [];
    const hPeDb: number[] = [];
    const hDeDb: number[] = [];
    const rawFmNoiseDb: number[] = [];
    const deFmNoiseDb: number[] = [];

    const f1 = emphasisMetrics.f1Hz;
    const f2 = Math.max(f1 * 6, 15000);

    for (let f = 100; f <= 10000; f += 100) {
      freqsKhz.push(f / 1000);
      const peMag = Math.sqrt((1 + (f / f1) ** 2) / (1 + (f / f2) ** 2));
      const deMag = 1 / Math.sqrt(1 + (f / f1) ** 2);
      hPeDb.push(20 * Math.log10(peMag));
      hDeDb.push(20 * Math.log10(deMag));

      const rawPsd = (f / f1) ** 2;
      const dePsd = rawPsd / (1 + (f / f1) ** 2);
      rawFmNoiseDb.push(10 * Math.log10(Math.max(rawPsd, 1e-4)));
      deFmNoiseDb.push(10 * Math.log10(Math.max(dePsd, 1e-4)));
    }

    return {
      filterSeries: [
        {
          label: `Pre-Emphasis |H_pe(f)| (τ=${params.emphasisTauUs}µs)`,
          color: TRACE_COLORS.modulated,
          x: freqsKhz,
          y: hPeDb,
          lineWidth: 2,
        },
        {
          label: 'De-Emphasis |H_de(f)|',
          color: TRACE_COLORS.original,
          x: freqsKhz,
          y: hDeDb,
          lineWidth: 2,
        },
      ] as ChartSeries[],
      noisePsdSeries: [
        {
          label: 'Raw FM Noise PSD (∝ f²)',
          color: TRACE_COLORS.channel,
          x: freqsKhz,
          y: rawFmNoiseDb,
          lineWidth: 1.8,
        },
        {
          label: 'De-Emphasized Noise PSD',
          color: TRACE_COLORS.recovered,
          x: freqsKhz,
          y: deFmNoiseDb,
          type: 'area' as const,
          lineWidth: 1.8,
        },
      ] as ChartSeries[],
    };
  }, [emphasisMetrics.f1Hz, params.emphasisTauUs]);

  return (
    <div className="flex flex-col lg:flex-row flex-1 min-h-0">
      {/* Compact Tab-Specific Sidebar */}
      <aside className="w-full lg:w-[290px] shrink-0 bg-[#0F1522] border-b lg:border-b-0 lg:border-r border-slate-800 p-3 flex flex-col gap-3 lg:overflow-y-auto">
        <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-slate-100">SNR &amp; Threshold Controls</h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Compare live operating point against analytical curves.
              </p>
            </div>
            <TheoryButton active={theoryOpen} onClick={onToggleTheory} />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] text-slate-400">Live Test Scheme</span>
            <div className="grid grid-cols-2 gap-1.5">
              {COMPARE_SCHEMES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onChange({ scheme: s })}
                  className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors ${
                    params.scheme === s
                      ? 'bg-amber-500/15 border-amber-400 text-amber-200 font-semibold'
                      : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {s === 'SSB-USB' ? 'SSB' : s}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300 inline-flex items-center gap-1">
                Channel CNR
                <InfoTooltip text="Pre-detection CNR inside B_T. Below ~11.5 dB, FM hits the nonlinear click-noise threshold knee." />
              </span>
              <span className="font-mono text-sky-300 tabular-nums">
                {params.inputCnrDb.toFixed(1)} dB
              </span>
            </div>
            <input
              type="range"
              min={-4}
              max={40}
              step={0.5}
              value={params.inputCnrDb}
              onChange={(e) => onChange({ awgnEnabled: true, inputCnrDb: parseFloat(e.target.value) })}
            />
          </div>

          {params.scheme === 'AM' && (
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">AM Index (μ)</span>
                <span className="font-mono text-amber-300 tabular-nums">
                  {Math.min(1, params.amModIndex).toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1.0}
                step={0.05}
                value={Math.min(1, params.amModIndex)}
                onChange={(e) => onChange({ amModIndex: parseFloat(e.target.value) })}
              />
            </div>
          )}

          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300 inline-flex items-center gap-1">
                FM Index (β)
                <InfoTooltip text="Higher β increases wideband FM SNR gain as 3β²(β+1), raising the curve above DSB/SSB." />
              </span>
              <span className="font-mono text-amber-300 tabular-nums">
                {params.fmBeta.toFixed(2)} rad
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={10}
              step={0.1}
              value={params.fmBeta}
              onChange={(e) => onChange({ fmBeta: parseFloat(e.target.value) })}
            />
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex flex-col gap-2">
            <span className="text-[11px] font-medium text-slate-400 inline-flex items-center gap-1">
              FM Pre/De-Emphasis Standard
              <InfoTooltip text="Standard RC time constants controlling corner frequency f_1 = 1/(2πτ) for noise suppression." />
            </span>
            <div className="grid grid-cols-3 gap-1">
              {[
                { label: '50 µs', tau: 50 },
                { label: '75 µs', tau: 75 },
                { label: '150 µs', tau: 150 },
              ].map((p) => (
                <button
                  key={p.tau}
                  type="button"
                  onClick={() => onChange({ emphasisTauUs: p.tau })}
                  className={`px-2 py-1 text-[10px] font-mono rounded border transition-colors ${
                    params.emphasisTauUs === p.tau
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                      : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Time Constant (τ)</span>
                <span className="font-mono text-emerald-300 tabular-nums">
                  {params.emphasisTauUs} µs
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={200}
                step={5}
                value={params.emphasisTauUs}
                onChange={(e) => onChange({ emphasisTauUs: parseFloat(e.target.value) })}
              />
            </div>
          </div>
        </div>
      </aside>

      {/* Main Plots Stage */}
      <main className="flex-1 min-w-0 p-3.5 overflow-y-auto flex flex-col gap-3">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Active Scheme</span>
            <span className="text-sm font-mono font-semibold text-amber-300">{params.scheme}</span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Measured Pre-CNR</span>
            <span className="text-sm font-mono font-semibold text-slate-100 tabular-nums">
              {params.awgnEnabled ? `${telemetry.preDetectionSnrDb.toFixed(1)} dB` : '∞ dB'}
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Simulated SNR_o</span>
            <span className="text-sm font-mono font-semibold text-sky-300 tabular-nums">
              {telemetry.postDetectionSnrDb.toFixed(1)} dB
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Analytical SNR_o</span>
            <span className="text-sm font-mono font-semibold text-violet-300 tabular-nums">
              {telemetry.theoreticalPostSnrDb.toFixed(1)} dB
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">De-Emphasis Gain</span>
            <span className="text-sm font-mono font-semibold text-emerald-300 tabular-nums">
              +{emphasisMetrics.improvementDb.toFixed(2)} dB
            </span>
          </div>
        </div>

        <ScientificChart
          title="Post-Detection SNR_o (dB) vs. Pre-Detection CNR (dB) — Theory Curves & Live DSP Point"
          subtitle="Notice the nonlinear FM Threshold Knee around 10–13 dB CNR where phase clicks degrade SNR_o"
          series={snrCurves}
          xMin={-4}
          xMax={40}
          yMin={-10}
          yMax={72}
          xLabel="Pre-Detection CNR [dB]"
          yLabel="Post-Detection SNR_o [dB]"
          xUnit="dB"
          yUnit="dB"
          verticalMarkers={[
            { x: 11.5, label: 'FM Threshold (~11.5 dB)', color: TRACE_COLORS.channel },
          ]}
          highlights={liveHighlights}
          height={295}
        />

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <ScientificChart
            title="Pre-Emphasis |H_pe(f)| & De-Emphasis |H_de(f)| Frequency Response"
            subtitle={`Corner frequency f_1 = 1/(2πτ) = ${(emphasisMetrics.f1Hz / 1000).toFixed(2)} kHz`}
            series={emphasisCurves.filterSeries}
            xMin={0}
            xMax={10}
            yMin={-20}
            yMax={20}
            xLabel="Baseband Frequency [kHz]"
            yLabel="Gain [dB]"
            xUnit="kHz"
            yUnit="dB"
            verticalMarkers={[
              {
                x: emphasisMetrics.f1Hz / 1000,
                label: `f_1=${(emphasisMetrics.f1Hz / 1000).toFixed(2)}k`,
                color: '#E2E8F0',
              },
            ]}
            height={240}
          />

          <ScientificChart
            title="FM Post-Detection Noise PSD: Parabolic (f²) vs. De-Emphasized"
            subtitle={`De-emphasis suppresses HF noise above f_1 (+${emphasisMetrics.improvementDb.toFixed(2)} dB SNR gain)`}
            series={emphasisCurves.noisePsdSeries}
            xMin={0}
            xMax={10}
            yMin={-25}
            yMax={20}
            xLabel="Baseband Frequency [kHz]"
            yLabel="Relative Noise PSD [dB]"
            xUnit="kHz"
            yUnit="dB"
            verticalMarkers={[
              { x: emphasisMetrics.f1Hz / 1000, label: 'f_1', color: '#E2E8F0' },
              { x: wHz / 1000, label: `W=${(wHz / 1000).toFixed(1)}k`, color: TRACE_COLORS.theory },
            ]}
            height={240}
          />
        </div>
      </main>
    </div>
  );
};
