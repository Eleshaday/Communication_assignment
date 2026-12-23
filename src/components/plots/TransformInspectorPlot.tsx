import React, { useEffect, useMemo, useRef, useState } from 'react';
import { computeAutocorrelation, computeSpectrum } from '../../dsp/fft';
import { computeHilbert } from '../../dsp/hilbert';
import {
  drawAxesAndGrid,
  drawCrosshair,
  drawLegend,
  PlotRect,
  setupHiDpiCanvas,
  TRACE_COLORS,
} from './canvasUtils';

interface TransformInspectorPlotProps {
  title: string;
  signal: Float64Array;
  fs: number;
  stageLabel: string;
  isBandpassStage: boolean;
  carrierFreqHz: number;
  forcedMode?: 'hilbert' | 'fourier' | 'autocorr';
  height?: number;
}

type TransformMode = 'hilbert' | 'fourier' | 'autocorr';

export const TransformInspectorPlot: React.FC<TransformInspectorPlotProps> = ({
  title,
  signal,
  fs,
  stageLabel,
  isBandpassStage,
  carrierFreqHz,
  forcedMode,
  height = 230,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 520, height });
  const [internalMode, setInternalMode] = useState<TransformMode>('hilbert');
  const mode = forcedMode ?? internalMode;
  const setMode = setInternalMode;
  const [mouse, setMouse] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 50) setSize({ width: w, height });
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [height]);

  const hilb = useMemo(() => computeHilbert(signal, fs, carrierFreqHz), [signal, fs, carrierFreqHz]);
  const spec = useMemo(() => computeSpectrum(signal, fs, 'hann'), [signal, fs]);
  const acf = useMemo(() => computeAutocorrelation(signal, fs, 320), [signal, fs]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = setupHiDpiCanvas(canvas, size.width, size.height);
    if (!ctx) return;

    ctx.clearRect(0, 0, size.width, size.height);

    const rect: PlotRect = {
      left: 58,
      top: 10,
      width: size.width - 72,
      height: size.height - 46,
      right: size.width - 14,
      bottom: size.height - 36,
    };

    if (mode === 'hilbert') {
      const start = 128;
      const visibleSamples = Math.min(signal.length - 256, Math.floor(0.01 * fs));
      const visMs = (visibleSamples / fs) * 1000;

      let maxAbs = 0.25;
      for (let i = 0; i < visibleSamples; i++) {
        maxAbs = Math.max(
          maxAbs,
          Math.abs(hilb.analyticRe[start + i]),
          Math.abs(hilb.hilbert[start + i]),
          hilb.envelope[start + i]
        );
      }
      const yBound = maxAbs * 1.18;

      const { xToPx, yToPx, pxToX, pxToY } = drawAxesAndGrid(ctx, rect, {
        xMin: 0,
        xMax: visMs,
        yMin: -yBound,
        yMax: yBound,
        xLabel: 'Time [ms]',
        yLabel: 'Amplitude [V]',
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.left, rect.top, rect.width, rect.height);
      ctx.clip();

      const drawArr = (arr: Float64Array, color: string, width: number, dashed = false) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dashed ? [4, 3] : []);
        ctx.beginPath();
        for (let i = 0; i < visibleSamples; i++) {
          const px = xToPx((i / fs) * 1000);
          const py = yToPx(arr[start + i]);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      };

      drawArr(hilb.analyticRe, TRACE_COLORS.original, 1.4, false);
      drawArr(hilb.hilbert, TRACE_COLORS.theory, 1.35, false);
      drawArr(hilb.envelope, TRACE_COLORS.modulated, 1.5, true);

      ctx.restore();

      drawLegend(ctx, rect, [
        { label: 'x(t)', color: TRACE_COLORS.original },
        { label: 'H{x(t)}', color: TRACE_COLORS.theory },
        { label: '|z(t)| Env', color: TRACE_COLORS.modulated, dashed: true },
      ]);

      const crosshairText = mouse
        ? `t = ${pxToX(mouse.x).toFixed(2)} ms | v = ${pxToY(mouse.y).toFixed(3)} V`
        : null;
      drawCrosshair(ctx, rect, mouse, crosshairText);
    } else if (mode === 'fourier') {
      // Split vertically: Top = Magnitude |X(f)|, Bottom = Phase angle(X(f)) in [-pi, pi]
      const midGap = 24;
      const halfH = (rect.height - midGap) / 2;
      const topRect: PlotRect = {
        ...rect,
        height: halfH,
        bottom: rect.top + halfH,
      };
      const botRect: PlotRect = {
        ...rect,
        top: rect.top + halfH + midGap,
        height: halfH,
      };

      const maxFreqKhz = isBandpassStage
        ? Math.min(fs / 2000, Math.max(carrierFreqHz / 1000 + 5, 10))
        : 5.0;

      let peakMag = 1e-4;
      for (let i = 0; i < spec.freqs.length; i++) {
        if (spec.freqs[i] / 1000 > maxFreqKhz) break;
        if (spec.magLinear[i] > peakMag) peakMag = spec.magLinear[i];
      }

      const tMap = drawAxesAndGrid(ctx, topRect, {
        xMin: 0,
        xMax: maxFreqKhz,
        yMin: 0,
        yMax: peakMag * 1.15,
        xLabel: '',
        yLabel: '|X(f)| [V]',
        yTickCount: 3,
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(topRect.left, topRect.top, topRect.width, topRect.height);
      ctx.clip();
      ctx.strokeStyle = TRACE_COLORS.original;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < spec.freqs.length; i++) {
        const fk = spec.freqs[i] / 1000;
        if (fk > maxFreqKhz) break;
        const px = tMap.xToPx(fk);
        const py = tMap.yToPx(spec.magLinear[i]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();

      const bMap = drawAxesAndGrid(ctx, botRect, {
        xMin: 0,
        xMax: maxFreqKhz,
        yMin: -Math.PI,
        yMax: Math.PI,
        xLabel: 'Frequency [kHz]',
        yLabel: '∠X(f) [rad]',
        yTickCount: 3,
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(botRect.left, botRect.top, botRect.width, botRect.height);
      ctx.clip();
      ctx.strokeStyle = TRACE_COLORS.theory;
      ctx.lineWidth = 1.2;
      for (let i = 0; i < spec.freqs.length; i++) {
        const fk = spec.freqs[i] / 1000;
        if (fk > maxFreqKhz) break;
        // Draw vertical phase stems only where magnitude is meaningful (> 2% peak)
        if (spec.magLinear[i] > peakMag * 0.02) {
          const px = bMap.xToPx(fk);
          const py0 = bMap.yToPx(0);
          const py1 = bMap.yToPx(spec.phaseRad[i]);
          ctx.beginPath();
          ctx.moveTo(px, py0);
          ctx.lineTo(px, py1);
          ctx.stroke();
        }
      }
      ctx.restore();
    } else {
      // Autocorrelation R_xx(tau) via Wiener-Khinchin
      const lags = acf.lagsMs;
      const vals = acf.values;
      const xMin = lags[0];
      const xMax = lags[lags.length - 1];
      let maxAbs = 0.05;
      for (let i = 0; i < vals.length; i++) {
        if (Math.abs(vals[i]) > maxAbs) maxAbs = Math.abs(vals[i]);
      }
      const yBound = maxAbs * 1.18;

      const { xToPx, yToPx, pxToX, pxToY } = drawAxesAndGrid(ctx, rect, {
        xMin,
        xMax,
        yMin: -yBound,
        yMax: yBound,
        xLabel: 'Lag τ [ms]',
        yLabel: 'R_xx(τ) [V²]',
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.left, rect.top, rect.width, rect.height);
      ctx.clip();

      ctx.strokeStyle = TRACE_COLORS.recovered;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < lags.length; i++) {
        const px = xToPx(lags[i]);
        const py = yToPx(vals[i]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Highlight R_xx(0) = Average Power P_x
      const p0X = xToPx(0);
      const p0Y = yToPx(vals[Math.floor(vals.length / 2)]);
      ctx.fillStyle = TRACE_COLORS.modulated;
      ctx.beginPath();
      ctx.arc(p0X, p0Y, 3.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      const r0 = vals[Math.floor(vals.length / 2)];
      drawLegend(ctx, rect, [
        { label: `R_xx(τ) — ${stageLabel}`, color: TRACE_COLORS.recovered },
        { label: `R_xx(0) = P = ${r0.toFixed(3)} W`, color: TRACE_COLORS.modulated },
      ]);

      const crosshairText = mouse
        ? `τ = ${pxToX(mouse.x).toFixed(2)} ms | R_xx = ${pxToY(mouse.y).toFixed(4)} V²`
        : null;
      drawCrosshair(ctx, rect, mouse, crosshairText);
    }
  }, [mode, hilb, spec, acf, signal.length, fs, stageLabel, isBandpassStage, carrierFreqHz, size, mouse]);

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-xs font-semibold text-slate-200 tracking-wide whitespace-nowrap">
          {title}
        </h3>
        {!forcedMode && (
          <div className="flex items-center bg-[#0B0F17] border border-slate-800 rounded p-0.5">
            {(
              [
                { id: 'hilbert', label: 'Hilbert & Env' },
                { id: 'fourier', label: 'Fourier Mag/∠' },
                { id: 'autocorr', label: 'Autocorr R_xx(τ)' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setMode(t.id)}
                className={`px-2 py-0.5 text-[10px] font-medium rounded transition-colors whitespace-nowrap ${
                  mode === t.id ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div ref={containerRef} className="w-full relative">
        <canvas
          ref={canvasRef}
          style={{ width: size.width, height: size.height }}
          className="block cursor-crosshair"
          onMouseMove={(e) => {
            const bounds = e.currentTarget.getBoundingClientRect();
            setMouse({ x: e.clientX - bounds.left, y: e.clientY - bounds.top });
          }}
          onMouseLeave={() => setMouse(null)}
        />
      </div>
    </div>
  );
};
