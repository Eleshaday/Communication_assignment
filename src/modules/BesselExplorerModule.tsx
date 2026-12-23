import React, { useMemo } from 'react';
import { InfoTooltip } from '../components/InfoTooltip';
import { TheoryButton } from '../components/TheoryButton';
import { ChartSeries, ScientificChart, VerticalMarker } from '../components/plots/ScientificChart';
import { TRACE_COLORS } from '../components/plots/canvasUtils';
import { computeSpectrum } from '../dsp/fft';
import { besselJ, computeBesselAnalysis } from '../dsp/theory';
import { SIM_FS, SIM_N, SimParams } from '../dsp/types';

interface BesselExplorerModuleProps {
  params: SimParams;
  onChange: (patch: Partial<SimParams>) => void;
  theoryOpen: boolean;
  onToggleTheory: () => void;
}

const CARRIER_NULL_PRESETS = [
  { label: 'Narrowband (β = 0.3)', beta: 0.3 },
  { label: '1st Null (β = 2.405)', beta: 2.405 },
  { label: 'Wideband (β = 5.0)', beta: 5.0 },
  { label: '2nd Null (β = 5.520)', beta: 5.520 },
  { label: '3rd Null (β = 8.654)', beta: 8.654 },
];

export const BesselExplorerModule: React.FC<BesselExplorerModuleProps> = ({
  params,
  onChange,
  theoryOpen,
  onToggleTheory,
}) => {
  const fmHz = Math.min(params.messageFreq, 640);
  const fcHz = Math.max(4800, Math.min(8192, params.carrierFreq));
  const beta = params.fmBeta;
  const ac = params.carrierAmp;

  const bessel = useMemo(() => computeBesselAnalysis(beta, fmHz, 15), [beta, fmHz]);

  const fmSpectrum = useMemo(() => {
    const sig = new Float64Array(SIM_N);
    const wc = 2 * Math.PI * fcHz;
    const wm = 2 * Math.PI * fmHz;
    for (let i = 0; i < SIM_N; i++) {
      const t = i / SIM_FS;
      sig[i] = ac * Math.cos(wc * t + beta * Math.sin(wm * t));
    }
    return computeSpectrum(sig, SIM_FS, 'hann');
  }, [ac, fcHz, fmHz, beta]);

  const { fftFreqsKhz, stemXKhz, stemY, xMinKhz, xMaxKhz } = useMemo(() => {
    const freqsKhz = new Float64Array(fmSpectrum.freqs.length);
    for (let i = 0; i < fmSpectrum.freqs.length; i++) {
      freqsKhz[i] = fmSpectrum.freqs[i] / 1000;
    }

    const sx: number[] = [];
    const sy: number[] = [];
    sx.push(fcHz / 1000);
    sy.push(ac * Math.abs(bessel.values[0]));
    for (let n = 1; n < bessel.values.length; n++) {
      const amp = ac * Math.abs(bessel.values[n]);
      const fLow = (fcHz - n * fmHz) / 1000;
      const fHigh = (fcHz + n * fmHz) / 1000;
      if (fLow > 0.05) {
        sx.push(fLow);
        sy.push(amp);
      }
      if (fHigh < SIM_FS / 2000 - 0.05) {
        sx.push(fHigh);
        sy.push(amp);
      }
    }

    const spanKhz = Math.max(2.5, ((beta + 3.5) * fmHz) / 1000);
    const xMin = Math.max(0, fcHz / 1000 - spanKhz);
    const xMax = Math.min(SIM_FS / 2000, fcHz / 1000 + spanKhz);

    return { fftFreqsKhz: freqsKhz, stemXKhz: sx, stemY: sy, xMinKhz: xMin, xMaxKhz: xMax };
  }, [fmSpectrum, bessel, ac, fcHz, fmHz, beta]);

  const besselCurves = useMemo(() => {
    const xs: number[] = [];
    const j0: number[] = [];
    const j1: number[] = [];
    const j2: number[] = [];
    const j3: number[] = [];
    for (let b = 0; b <= 12; b += 0.1) {
      xs.push(Number(b.toFixed(2)));
      j0.push(besselJ(0, b));
      j1.push(besselJ(1, b));
      j2.push(besselJ(2, b));
      j3.push(besselJ(3, b));
    }
    return [
      { label: 'J_0(β) Carrier', color: TRACE_COLORS.modulated, x: xs, y: j0, lineWidth: 2 },
      { label: 'J_1(β)', color: TRACE_COLORS.original, x: xs, y: j1, lineWidth: 1.5 },
      { label: 'J_2(β)', color: TRACE_COLORS.recovered, x: xs, y: j2, lineWidth: 1.5 },
      { label: 'J_3(β)', color: TRACE_COLORS.theory, x: xs, y: j3, lineWidth: 1.4, dashed: true },
    ] as ChartSeries[];
  }, []);

  const spectrumSeries: ChartSeries[] = [
    {
      label: 'Simulated FM FFT |S(f)|',
      color: TRACE_COLORS.original,
      x: fftFreqsKhz,
      y: fmSpectrum.magLinear,
      type: 'area',
      lineWidth: 1.5,
    },
    {
      label: 'Exact Theory A_c|J_n(β)|',
      color: TRACE_COLORS.modulated,
      x: stemXKhz,
      y: stemY,
      type: 'stem',
      lineWidth: 2,
    },
  ];

  const carsonLo = (fcHz - bessel.carsonBwHz / 2) / 1000;
  const carsonHi = (fcHz + bessel.carsonBwHz / 2) / 1000;
  const specMarkers: VerticalMarker[] = [
    { x: fcHz / 1000, label: 'f_c', color: '#94A3B8' },
    { x: carsonLo, label: 'Carson -', color: TRACE_COLORS.theory },
    { x: carsonHi, label: 'Carson +', color: TRACE_COLORS.theory },
  ];

  return (
    <div className="flex flex-col lg:flex-row flex-1 min-h-0">
      {/* Compact Tab-Specific Sidebar */}
      <aside className="w-full lg:w-[290px] shrink-0 bg-[#0F1522] border-b lg:border-b-0 lg:border-r border-slate-800 p-3 flex flex-col gap-3 lg:overflow-y-auto">
        <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-slate-100">FM &amp; Bessel Controls</h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Pure-tone FM: s(t) = A_c cos(2πf_c t + β sin(2πf_m t))
              </p>
            </div>
            <TheoryButton active={theoryOpen} onClick={onToggleTheory} />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 inline-flex items-center gap-1">
                Modulation Index (β)
                <InfoTooltip text="Sets Bessel sideband amplitudes J_n(β). Carrier vanishes at β = 2.405, 5.520, and 8.654." />
              </span>
              <span className="font-mono text-amber-300 font-semibold tabular-nums">
                {beta.toFixed(3)} rad
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={12.0}
              step={0.005}
              value={beta}
              onChange={(e) => onChange({ scheme: 'FM', fmBeta: parseFloat(e.target.value) })}
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 inline-flex items-center gap-1">
                Tone Frequency (f_m)
                <InfoTooltip text="Controls spacing between adjacent sideband spectral lines (f_c ± n·f_m)." />
              </span>
              <span className="font-mono text-sky-300 tabular-nums">{fmHz} Hz</span>
            </div>
            <input
              type="range"
              min={160}
              max={640}
              step={16}
              value={fmHz}
              onChange={(e) => onChange({ messageFreq: parseFloat(e.target.value) })}
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 inline-flex items-center gap-1">
                Carrier Frequency (f_c)
                <InfoTooltip text="Center frequency around which symmetric Bessel sideband pairs appear." />
              </span>
              <span className="font-mono text-sky-300 tabular-nums">
                {(fcHz / 1000).toFixed(2)} kHz
              </span>
            </div>
            <input
              type="range"
              min={4800}
              max={8192}
              step={128}
              value={fcHz}
              onChange={(e) => onChange({ carrierFreq: parseFloat(e.target.value) })}
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">Carrier Amplitude (A_c)</span>
              <span className="font-mono text-sky-300 tabular-nums">{ac.toFixed(1)} V</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={2.5}
              step={0.1}
              value={ac}
              onChange={(e) => onChange({ carrierAmp: parseFloat(e.target.value) })}
            />
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-slate-400">
              Carrier Null Quick Jumps
            </span>
            {CARRIER_NULL_PRESETS.map((p) => (
              <button
                key={p.beta}
                type="button"
                onClick={() => onChange({ scheme: 'FM', fmBeta: p.beta })}
                className={`w-full text-left px-2.5 py-1.5 text-[11px] font-mono rounded border transition-colors ${
                  Math.abs(beta - p.beta) < 0.02
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Main Plots Stage */}
      <main className="flex-1 min-w-0 p-3.5 overflow-y-auto flex flex-col gap-3">
        {/* Compact Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Carrier |J_0(β)|</span>
            <span className="text-sm font-mono font-semibold text-amber-300 tabular-nums">
              {Math.abs(bessel.values[0]).toFixed(4)}
            </span>
            <span className="text-[10px] font-mono text-slate-500 block tabular-nums">
              {(bessel.carrierPowerFraction * 100).toFixed(1)}% power
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Carson&apos;s Rule B_T</span>
            <span className="text-sm font-mono font-semibold text-violet-300 tabular-nums">
              {(bessel.carsonBwHz / 1000).toFixed(2)} kHz
            </span>
            <span className="text-[10px] font-mono text-slate-500 block">2(β + 1)f_m</span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Exact 98% Power BW</span>
            <span className="text-sm font-mono font-semibold text-emerald-300 tabular-nums">
              {(bessel.exact98BwHz / 1000).toFixed(2)} kHz
            </span>
            <span className="text-[10px] font-mono text-slate-500 block tabular-nums">
              n_max = ±{bessel.significantSidebands98} pairs
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Peak Deviation Δf</span>
            <span className="text-sm font-mono font-semibold text-sky-300 tabular-nums">
              {(beta * fmHz).toFixed(0)} Hz
            </span>
            <span className="text-[10px] font-mono text-slate-500 block tabular-nums">
              Δ = {((bessel.carsonBwHz - bessel.exact98BwHz) / 1000 >= 0 ? '+' : '')}
              {((bessel.carsonBwHz - bessel.exact98BwHz) / 1000).toFixed(2)} kHz vs 98%
            </span>
          </div>
        </div>

        {/* Primary Charts */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <ScientificChart
            title="Theoretical |J_n(β)| Line Spectrum vs. Simulated FM FFT"
            subtitle={`f_c = ${(fcHz / 1000).toFixed(2)} kHz, f_m = ${fmHz} Hz`}
            series={spectrumSeries}
            xMin={xMinKhz}
            xMax={xMaxKhz}
            yMin={0}
            yMax={ac * 1.15}
            xLabel="Frequency [kHz]"
            yLabel="Amplitude [V]"
            xUnit="kHz"
            yUnit="V"
            verticalMarkers={specMarkers}
            shadedBand={{
              xStart: carsonLo,
              xEnd: carsonHi,
              color: 'rgba(167, 139, 250, 0.09)',
            }}
            height={285}
          />

          <ScientificChart
            title="Bessel Functions J_n(β) vs. Modulation Index β"
            subtitle="Carrier nulls occur at J_0(β) = 0 (2.405, 5.520, 8.654)"
            series={besselCurves}
            xMin={0}
            xMax={12}
            yMin={-0.55}
            yMax={1.1}
            xLabel="Modulation Index β [rad]"
            yLabel="J_n(β) [Dimensionless]"
            xUnit="rad"
            verticalMarkers={[
              { x: beta, label: `β=${beta.toFixed(2)}`, color: '#F8FAFC' },
              { x: 2.405, label: 'Null 1', color: '#475569' },
              { x: 5.520, label: 'Null 2', color: '#475569' },
              { x: 8.654, label: 'Null 3', color: '#475569' },
            ]}
            highlights={[
              {
                x: beta,
                y: besselJ(0, beta),
                label: `J_0=${besselJ(0, beta).toFixed(3)}`,
                color: TRACE_COLORS.modulated,
              },
            ]}
            height={285}
          />
        </div>

        {/* Exact Bessel Sideband Table */}
        <div className="bg-[#111827] border border-slate-800 rounded-md p-3.5">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-semibold text-slate-200">
              Exact Bessel Sideband Coefficient Table (n = 0 to 15)
            </h3>
            <span className="text-[11px] font-mono text-slate-400">
              Power Check: J_0² + 2 Σ J_n² ={' '}
              {(
                bessel.values[0] ** 2 +
                2 * bessel.values.slice(1).reduce((acc, v) => acc + v * v, 0)
              ).toFixed(5)}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                  <th className="py-1.5 px-2">Order n</th>
                  <th className="py-1.5 px-2">Offset (f_c ± n·f_m)</th>
                  <th className="py-1.5 px-2">J_n(β)</th>
                  <th className="py-1.5 px-2">|J_n(β)|</th>
                  <th className="py-1.5 px-2">Level [dBc]</th>
                  <th className="py-1.5 px-2">Pair Power [%]</th>
                  <th className="py-1.5 px-2">Inside 98% BW</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {bessel.orders.map((n) => {
                  const val = bessel.values[n];
                  const mag = Math.abs(val);
                  const dbc = 20 * Math.log10(Math.max(mag, 1e-6));
                  const pairPowerPct = (n === 0 ? val * val : 2 * val * val) * 100;
                  const in98 = n <= bessel.significantSidebands98;
                  return (
                    <tr
                      key={n}
                      className={`${
                        n === 0 ? 'bg-amber-500/5' : in98 ? 'bg-slate-900/30' : 'text-slate-500'
                      }`}
                    >
                      <td className="py-1 px-2 font-semibold text-slate-200">
                        {n === 0 ? '0 (Carrier)' : `±${n}`}
                      </td>
                      <td className="py-1 px-2 text-slate-300">
                        {n === 0
                          ? `${(fcHz / 1000).toFixed(2)} kHz`
                          : `${((fcHz - n * fmHz) / 1000).toFixed(2)} / ${((fcHz + n * fmHz) / 1000).toFixed(2)} kHz`}
                      </td>
                      <td className="py-1 px-2">{val >= 0 ? ` ${val.toFixed(5)}` : val.toFixed(5)}</td>
                      <td className="py-1 px-2 text-sky-300">{mag.toFixed(5)}</td>
                      <td className="py-1 px-2">{dbc.toFixed(1)} dB</td>
                      <td className="py-1 px-2">{pairPowerPct.toFixed(2)}%</td>
                      <td className="py-1 px-2">
                        {in98 ? (
                          <span className="text-emerald-400">Significant</span>
                        ) : (
                          <span className="text-slate-500">Negligible</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
};
