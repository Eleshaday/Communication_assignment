import React, { useMemo } from 'react';
import { ChartSeries, PointHighlight, ScientificChart } from '../components/plots/ScientificChart';
import { TRACE_COLORS } from '../components/plots/canvasUtils';
import {
  computeEmphasisImprovement,
  theoreticalPostDetectionSnrDb,
} from '../dsp/theory';
import { PipelineResult, SimParams } from '../dsp/types';

interface SnrEmphasisModuleProps {
  params: SimParams;
  pipeline: PipelineResult;
  onChange: (patch: Partial<SimParams>) => void;
}

export const SnrEmphasisModule: React.FC<SnrEmphasisModuleProps> = ({
  params,
  pipeline,
  onChange,
}) => {
  const { telemetry } = pipeline;
  const wHz = Math.max(1000, telemetry.messageBwHz < 1200 ? 4000 : telemetry.messageBwHz);
  const emphasisMetrics = useMemo(
    () => computeEmphasisImprovement(wHz, params.emphasisTauUs),
    [wHz, params.emphasisTauUs]
  );

  // Analytical Post-Detection SNR_o (dB) vs Pre-Detection CNR (dB) curves for AM, DSB-SC, SSB, FM, FM+De-Emphasis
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

    const series: ChartSeries[] = [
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
    ];
    return series;
  }, [params.amDemodMode, params.amModIndex, params.fmBeta, params.emphasisTauUs, telemetry.messageBwHz, wHz]);

  // Live Simulated Operating Point overlaid directly on the analytical curves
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

  // Pre-Emphasis & De-Emphasis Transfer Functions |H_pe(f)| and |H_de(f)|
  const emphasisCurves = useMemo(() => {
    const freqsKhz: number[] = [];
    const hPeDb: number[] = [];
    const hDeDb: number[] = [];
    const rawFmNoiseDb: number[] = [];
    const deFmNoiseDb: number[] = [];

    const f1 = emphasisMetrics.f1Hz;
    const f2 = Math.max(f1 * 6, 15000);
    const maxF = 10000;

    for (let f = 100; f <= maxF; f += 100) {
      freqsKhz.push(f / 1000);
      const peMag = Math.sqrt((1 + (f / f1) ** 2) / (1 + (f / f2) ** 2));
      const deMag = 1 / Math.sqrt(1 + (f / f1) ** 2);
      hPeDb.push(20 * Math.log10(peMag));
      hDeDb.push(20 * Math.log10(deMag));

      // Normalized FM discriminator parabolic noise PSD: S_n(f) ∝ (f / f1)^2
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
          label: `De-Emphasis |H_de(f)|`,
          color: TRACE_COLORS.original,
          x: freqsKhz,
          y: hDeDb,
          lineWidth: 2,
        },
      ] as ChartSeries[],
      noisePsdSeries: [
        {
          label: 'Raw FM Discriminator Noise PSD (∝ f²)',
          color: TRACE_COLORS.channel,
          x: freqsKhz,
          y: rawFmNoiseDb,
          lineWidth: 1.8,
        },
        {
          label: 'De-Emphasized FM Noise PSD (Flattened)',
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
    <div className="flex flex-col gap-3">
      {/* Interactive Controls Header */}
      <div className="bg-[#111827] border border-slate-800 rounded-md p-3.5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              AWGN Performance, FM Threshold Knee &amp; Pre/De-Emphasis Gain
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Compare analytical SNR_o vs. Pre-Detection CNR curves against the live simulated DSP transceiver operating point.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {[
              { label: 'US FM (75 µs)', tau: 75 },
              { label: 'EU FM (50 µs)', tau: 50 },
              { label: 'Strong (150 µs)', tau: 150 },
            ].map((p) => (
              <button
                key={p.tau}
                type="button"
                onClick={() => onChange({ emphasisEnabled: true, emphasisTauUs: p.tau })}
                className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors whitespace-nowrap ${
                  params.emphasisTauUs === p.tau
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-800/80">
          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300">Live Channel CNR (Test Point)</span>
              <span className="font-mono text-sky-300 tabular-nums">{params.inputCnrDb.toFixed(1)} dB</span>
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

          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300">FM Index β</span>
              <span className="font-mono text-amber-300 tabular-nums">{params.fmBeta.toFixed(2)} rad</span>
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

          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300">Emphasis Time Constant τ</span>
              <span className="font-mono text-emerald-300 tabular-nums">
                {params.emphasisTauUs} µs (f_1 = {(emphasisMetrics.f1Hz / 1000).toFixed(2)} kHz)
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

        {/* Summary Telemetry */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <div className="bg-[#0B0F17] border border-slate-800 rounded px-3 py-1.5">
            <span className="text-[10px] text-slate-400 block">Active Scheme</span>
            <span className="text-sm font-mono font-semibold text-amber-300">{params.scheme}</span>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800 rounded px-3 py-1.5">
            <span className="text-[10px] text-slate-400 block">Measured Pre-CNR</span>
            <span className="text-sm font-mono font-semibold text-slate-100 tabular-nums">
              {params.awgnEnabled ? `${telemetry.preDetectionSnrDb.toFixed(1)} dB` : '∞ dB'}
            </span>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800 rounded px-3 py-1.5">
            <span className="text-[10px] text-slate-400 block">Simulated SNR_o</span>
            <span className="text-sm font-mono font-semibold text-sky-300 tabular-nums">
              {telemetry.postDetectionSnrDb.toFixed(1)} dB
            </span>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800 rounded px-3 py-1.5">
            <span className="text-[10px] text-slate-400 block">Analytical SNR_o</span>
            <span className="text-sm font-mono font-semibold text-violet-300 tabular-nums">
              {telemetry.theoreticalPostSnrDb.toFixed(1)} dB
            </span>
          </div>
          <div className="bg-[#0B0F17] border border-slate-800 rounded px-3 py-1.5">
            <span className="text-[10px] text-slate-400 block">De-Emphasis Gain (W={(wHz / 1000).toFixed(1)}k)</span>
            <span className="text-sm font-mono font-semibold text-emerald-300 tabular-nums">
              +{emphasisMetrics.improvementDb.toFixed(2)} dB
            </span>
          </div>
        </div>
      </div>

      {/* Main Analytical SNR Curves + Live Simulated Operating Point */}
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
        height={300}
      />

      {/* Pre/De-Emphasis Filter Response & FM Noise PSD Flattening */}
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
          height={250}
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
            {
              x: emphasisMetrics.f1Hz / 1000,
              label: `f_1`,
              color: '#E2E8F0',
            },
            {
              x: wHz / 1000,
              label: `W=${(wHz / 1000).toFixed(1)}k`,
              color: TRACE_COLORS.theory,
            },
          ]}
          height={250}
        />
      </div>
    </div>
  );
};
