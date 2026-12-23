import React, { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { InfoTooltip } from '../components/InfoTooltip';
import { TheoryButton } from '../components/TheoryButton';
import { ChartSeries, ScientificChart, VerticalMarker } from '../components/plots/ScientificChart';
import { TRACE_COLORS } from '../components/plots/canvasUtils';
import { applyBandpassFilter } from '../dsp/channel';
import { applyLowpassFilter } from '../dsp/demodulators';
import { computeSpectrum, fft, ifft } from '../dsp/fft';
import { computeHilbert } from '../dsp/hilbert';
import { computeSuperhetTheory } from '../dsp/theory';
import { SIM_FS, SIM_N } from '../dsp/types';

export interface SuperhetConfig {
  fcHz: number;
  fIfHz: number;
  rfFilterQ: number;
  imageEnabled: boolean;
  imageRelDb: number;
}

interface SuperhetModuleProps {
  config: SuperhetConfig;
  onChangeConfig: (patch: Partial<SuperhetConfig>) => void;
  theoryOpen: boolean;
  onToggleTheory: () => void;
}

function applyRlcPreselector(
  signal: Float64Array,
  fs: number,
  fcHz: number,
  qFactor: number
): Float64Array {
  const n = signal.length;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = signal[i];

  fft(re, im);
  const df = fs / n;
  const half = n >> 1;

  for (let k = 0; k < n; k++) {
    const f = k <= half ? k * df : (n - k) * df;
    if (f < 10) {
      re[k] = 0;
      im[k] = 0;
      continue;
    }
    const detune = qFactor * (f / fcHz - fcHz / f);
    const denom = 1 + detune * detune;
    const hr = 1 / denom;
    const hi = -detune / denom;
    const xr = re[k];
    const xi = im[k];
    re[k] = xr * hr - xi * hi;
    im[k] = xr * hi + xi * hr;
  }

  ifft(re, im);
  return re;
}

export const SuperhetModule: React.FC<SuperhetModuleProps> = ({
  config,
  onChangeConfig,
  theoryOpen,
  onToggleTheory,
}) => {
  const { fcHz, fIfHz, rfFilterQ, imageEnabled, imageRelDb } = config;
  const [showAntennaSpec, setShowAntennaSpec] = useState(true);

  const theory = useMemo(
    () => computeSuperhetTheory(fcHz, fIfHz, rfFilterQ),
    [fcHz, fIfHz, rfFilterQ]
  );

  const sim = useMemo(() => {
    const fs = SIM_FS;
    const n = SIM_N;
    const dt = 1 / fs;
    const fmDesired = 320;
    const fmImage = 720;
    const imgAmp = imageEnabled ? Math.pow(10, imageRelDb / 20) : 0;

    const antenna = new Float64Array(n);
    const desiredMsg = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      const t = i * dt;
      const m1 = Math.cos(2 * Math.PI * fmDesired * t);
      desiredMsg[i] = m1;
      const sDesired = (1 + 0.75 * m1) * Math.cos(2 * Math.PI * fcHz * t);

      let sImg = 0;
      if (imageEnabled && theory.fImageHz < fs / 2 - 900) {
        const m2 = Math.cos(2 * Math.PI * fmImage * t + 0.6);
        sImg = imgAmp * (1 + 0.85 * m2) * Math.cos(2 * Math.PI * theory.fImageHz * t);
      }
      antenna[i] = sDesired + sImg;
    }

    const rfOut = applyRlcPreselector(antenna, fs, fcHz, rfFilterQ);

    const mixerOut = new Float64Array(n);
    const wLo = 2 * Math.PI * theory.fLoHz;
    for (let i = 0; i < n; i++) {
      mixerOut[i] = rfOut[i] * 2.0 * Math.cos(wLo * i * dt);
    }

    const ifOut = applyBandpassFilter(mixerOut, fs, Math.max(200, fIfHz - 950), fIfHz + 950, 90);
    const hilb = computeHilbert(ifOut, fs, fIfHz);
    const lpf = applyLowpassFilter(hilb.envelope, fs, 1100, 80);

    let dc = 0;
    for (let i = 128; i < n - 128; i++) dc += lpf[i];
    dc /= n - 256;
    const demod = new Float64Array(n);
    for (let i = 0; i < n; i++) demod[i] = (lpf[i] - dc) / 0.75;

    const antSpec = computeSpectrum(antenna, fs, 'hann');
    const rfSpec = computeSpectrum(rfOut, fs, 'hann');
    const ifSpec = computeSpectrum(ifOut, fs, 'hann');

    const imgBin = Math.round(theory.fImageHz / antSpec.df);
    const antImgMag = antSpec.magLinear[Math.min(imgBin, antSpec.magLinear.length - 1)];
    const rfImgMag = rfSpec.magLinear[Math.min(imgBin, rfSpec.magLinear.length - 1)];
    const measuredIrrDb =
      imageEnabled && antImgMag > 1e-6
        ? 20 * Math.log10(antImgMag / Math.max(rfImgMag, 1e-8))
        : theory.imageRejectionDb;

    const rfFreqsKhz = new Float64Array(antSpec.freqs.length);
    const rlcCurveDb = new Float64Array(antSpec.freqs.length);
    for (let i = 0; i < antSpec.freqs.length; i++) {
      const f = antSpec.freqs[i];
      rfFreqsKhz[i] = f / 1000;
      if (f < 20) {
        rlcCurveDb[i] = -60;
      } else {
        const detune = rfFilterQ * (f / fcHz - fcHz / f);
        rlcCurveDb[i] = Math.max(-60, -10 * Math.log10(1 + detune * detune));
      }
    }

    const start = 256;
    const visCount = Math.floor(0.016 * fs);
    const tMs = new Float64Array(visCount);
    const origSlice = new Float64Array(visCount);
    const recSlice = new Float64Array(visCount);
    for (let i = 0; i < visCount; i++) {
      tMs[i] = (i / fs) * 1000;
      origSlice[i] = desiredMsg[start + i];
      recSlice[i] = demod[start + i];
    }

    return {
      antSpec,
      rfSpec,
      ifSpec,
      rfFreqsKhz,
      rlcCurveDb,
      measuredIrrDb,
      tMs,
      origSlice,
      recSlice,
    };
  }, [fcHz, fIfHz, rfFilterQ, imageEnabled, imageRelDb, theory]);

  const rfMaxKhz = Math.min(SIM_FS / 2000, Math.max(13, theory.fImageHz / 1000 + 2));

  const rfSeries: ChartSeries[] = [
    ...(showAntennaSpec
      ? [
          {
            label: 'Antenna Input (RF + Image)',
            color: TRACE_COLORS.channel,
            x: sim.rfFreqsKhz,
            y: sim.antSpec.magDb,
            lineWidth: 1.25,
            dashed: true,
          },
        ]
      : []),
    {
      label: 'RF Preselector Output',
      color: TRACE_COLORS.modulated,
      x: sim.rfFreqsKhz,
      y: sim.rfSpec.magDb,
      type: 'area' as const,
      lineWidth: 1.6,
    },
    {
      label: `RF BPF |H(f)| (Q=${rfFilterQ.toFixed(1)})`,
      color: TRACE_COLORS.theory,
      x: sim.rfFreqsKhz,
      y: sim.rlcCurveDb,
      lineWidth: 1.5,
    },
  ];

  const rfMarkers: VerticalMarker[] = [
    { x: fcHz / 1000, label: `f_c=${(fcHz / 1000).toFixed(1)}k`, color: TRACE_COLORS.original },
    { x: theory.fLoHz / 1000, label: `f_LO=${(theory.fLoHz / 1000).toFixed(1)}k`, color: '#E2E8F0' },
    {
      x: theory.fImageHz / 1000,
      label: `f_im=${(theory.fImageHz / 1000).toFixed(1)}k`,
      color: TRACE_COLORS.channel,
    },
  ];

  return (
    <div className="flex flex-col lg:flex-row flex-1 min-h-0">
      {/* Compact Tab-Specific Sidebar */}
      <aside className="w-full lg:w-[290px] shrink-0 bg-[#0F1522] border-b lg:border-b-0 lg:border-r border-slate-800 p-3 flex flex-col gap-3 lg:overflow-y-auto">
        <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-slate-100">Superhet Tuner Controls</h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                High-side LO: f_LO = f_c + f_IF · Image: f_im = f_c + 2f_IF
              </p>
            </div>
            <TheoryButton active={theoryOpen} onClick={onToggleTheory} />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300 inline-flex items-center gap-1">
                Tuned Station (f_c)
                <InfoTooltip text="Desired RF broadcast carrier frequency tracked by both the RF preselector and LO." />
              </span>
              <span className="font-mono text-sky-300 tabular-nums">{(fcHz / 1000).toFixed(2)} kHz</span>
            </div>
            <input
              type="range"
              min={3000}
              max={6400}
              step={128}
              value={fcHz}
              onChange={(e) => onChangeConfig({ fcHz: parseFloat(e.target.value) })}
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300 inline-flex items-center gap-1">
                Intermediate Freq (f_IF)
                <InfoTooltip text="Higher f_IF pushes the image station farther from f_c, easing RF preselector selectivity." />
              </span>
              <span className="font-mono text-emerald-300 tabular-nums">{(fIfHz / 1000).toFixed(2)} kHz</span>
            </div>
            <input
              type="range"
              min={1200}
              max={3200}
              step={128}
              value={fIfHz}
              onChange={(e) => onChangeConfig({ fIfHz: parseFloat(e.target.value) })}
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300 inline-flex items-center gap-1">
                RF Preselector Q
                <InfoTooltip text="Quality factor Q = f_c / BW_3dB. Higher Q narrows the RF filter to reject the image at f_im." />
              </span>
              <span
                className={`font-mono tabular-nums font-semibold ${
                  rfFilterQ < 4 ? 'text-rose-400' : 'text-violet-300'
                }`}
              >
                Q = {rfFilterQ.toFixed(1)}
              </span>
            </div>
            <input
              type="range"
              min={0.5}
              max={35}
              step={0.5}
              value={rfFilterQ}
              onChange={(e) => onChangeConfig({ rfFilterQ: parseFloat(e.target.value) })}
            />
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-300 inline-flex items-center gap-1">
                Image Interferer
                <InfoTooltip text="Places a 720 Hz AM station at the exact image frequency f_im = f_c + 2f_IF." />
              </span>
              <button
                type="button"
                onClick={() => onChangeConfig({ imageEnabled: !imageEnabled })}
                className={`px-2.5 py-1 text-[11px] font-mono rounded border transition-colors ${
                  imageEnabled
                    ? 'bg-rose-500/15 border-rose-400 text-rose-200'
                    : 'bg-[#0B0F17] border-slate-700 text-slate-400'
                }`}
              >
                {imageEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            {imageEnabled && (
              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Interferer Level</span>
                  <span className="font-mono text-rose-300 tabular-nums">
                    {imageRelDb >= 0 ? `+${imageRelDb}` : imageRelDb} dBc
                  </span>
                </div>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={imageRelDb}
                  onChange={(e) => onChangeConfig({ imageRelDb: parseFloat(e.target.value) })}
                />
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Plots Stage */}
      <main className="flex-1 min-w-0 p-3.5 overflow-y-auto flex flex-col gap-3">
        {/* Architecture Chain */}
        <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex items-center gap-1.5 overflow-x-auto">
          {[
            { name: 'Antenna', detail: 'f_c & f_im' },
            { name: 'RF Preselector', detail: `f_0=${(fcHz / 1000).toFixed(1)}k · Q=${rfFilterQ.toFixed(1)}` },
            { name: 'Mixer + LO', detail: `f_LO=${(theory.fLoHz / 1000).toFixed(1)} kHz` },
            { name: 'Fixed IF BPF', detail: `f_IF=${(fIfHz / 1000).toFixed(1)} kHz` },
            { name: 'AM Detector', detail: '320 Hz Desired' },
          ].map((blk, i, arr) => (
            <React.Fragment key={blk.name}>
              <div className="flex-1 min-w-[120px] bg-[#0B0F17] border border-slate-800 rounded px-2.5 py-1.5">
                <div className="text-[11px] font-semibold text-slate-200">{blk.name}</div>
                <div className="text-[10px] font-mono text-sky-300 tabular-nums mt-0.5">{blk.detail}</div>
              </div>
              {i < arr.length - 1 && <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />}
            </React.Fragment>
          ))}
        </div>

        {/* Readout Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Local Oscillator f_LO</span>
            <span className="text-sm font-mono font-semibold text-slate-100 tabular-nums">
              {(theory.fLoHz / 1000).toFixed(2)} kHz
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Image Freq f_im</span>
            <span className="text-sm font-mono font-semibold text-rose-300 tabular-nums">
              {(theory.fImageHz / 1000).toFixed(2)} kHz
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">RF 3-dB Bandwidth</span>
            <span className="text-sm font-mono font-semibold text-violet-300 tabular-nums">
              {(theory.rfBandwidth3dBHz / 1000).toFixed(2)} kHz
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Theory IRR (Q)</span>
            <span className="text-sm font-mono font-semibold text-emerald-300 tabular-nums">
              {theory.imageRejectionDb.toFixed(1)} dB
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Measured Suppression</span>
            <span className="text-sm font-mono font-semibold text-sky-300 tabular-nums">
              {sim.measuredIrrDb.toFixed(1)} dB
            </span>
          </div>
        </div>

        <ScientificChart
          title="RF Spectrum: Antenna Input, Tunable RF Preselector |H_RF(f)|, LO, and Image Station"
          subtitle="Lower Q lets the image at f_im pass into the mixer"
          series={rfSeries}
          xMin={0}
          xMax={rfMaxKhz}
          yMin={-65}
          yMax={12}
          xLabel="Frequency [kHz]"
          yLabel="Magnitude [dBV / dB]"
          xUnit="kHz"
          yUnit="dB"
          verticalMarkers={rfMarkers}
          headerRight={
            <button
              type="button"
              onClick={() => setShowAntennaSpec((v) => !v)}
              className={`px-2 py-0.5 text-[10px] font-medium rounded border transition-colors ${
                showAntennaSpec
                  ? 'bg-rose-500/15 border-rose-400/50 text-rose-200'
                  : 'bg-[#0B0F17] border-slate-700 text-slate-400'
              }`}
            >
              Show Antenna Input
            </button>
          }
          height={255}
        />

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          <ScientificChart
            title={`IF Bandpass Filter Output Spectrum (f_IF = ${(fIfHz / 1000).toFixed(2)} kHz)`}
            subtitle="Desired sidebands at ±320 Hz; Image interference appears at ±720 Hz"
            series={[
              {
                label: 'IF BPF Output Spectrum',
                color: TRACE_COLORS.recovered,
                x: sim.rfFreqsKhz,
                y: sim.ifSpec.magDb,
                type: 'area',
                lineWidth: 1.7,
              },
            ]}
            xMin={Math.max(0, (fIfHz - 1800) / 1000)}
            xMax={(fIfHz + 1800) / 1000}
            yMin={-65}
            yMax={10}
            xLabel="IF Frequency [kHz]"
            yLabel="Magnitude [dBV]"
            xUnit="kHz"
            yUnit="dBV"
            verticalMarkers={[
              { x: fIfHz / 1000, label: 'f_IF', color: '#E2E8F0' },
              { x: (fIfHz + 320) / 1000, label: '+320 Hz (Des)', color: TRACE_COLORS.original },
              { x: (fIfHz + 720) / 1000, label: '+720 Hz (Img)', color: TRACE_COLORS.channel },
            ]}
            height={235}
          />

          <ScientificChart
            title="Demodulated Baseband Output vs. Desired 320 Hz Message"
            subtitle="Increase RF Preselector Q to eliminate 720 Hz image interference"
            series={[
              {
                label: 'Desired Station m_1(t) (320 Hz)',
                color: TRACE_COLORS.original,
                x: sim.tMs,
                y: sim.origSlice,
                lineWidth: 1.5,
                dashed: true,
              },
              {
                label: 'Superhet Detector Output',
                color: TRACE_COLORS.recovered,
                x: sim.tMs,
                y: sim.recSlice,
                lineWidth: 1.7,
              },
            ]}
            xMin={0}
            xMax={16}
            yMin={-2.2}
            yMax={2.2}
            xLabel="Time [ms]"
            yLabel="Amplitude [V]"
            xUnit="ms"
            yUnit="V"
            height={235}
          />
        </div>
      </main>
    </div>
  );
};
