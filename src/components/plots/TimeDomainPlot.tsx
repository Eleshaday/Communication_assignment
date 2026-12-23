import React, { useEffect, useRef, useState } from 'react';
import { computeHilbert } from '../../dsp/hilbert';
import {
  drawAxesAndGrid,
  drawCrosshair,
  drawLegend,
  PlotRect,
  setupHiDpiCanvas,
  TRACE_COLORS,
} from './canvasUtils';

interface TimeDomainPlotProps {
  title: string;
  signal: Float64Array;
  fs: number;
  traceColor: string;
  traceLabel: string;
  showEnvelopeOption?: boolean;
  overlaySignal?: Float64Array | null;
  overlayColor?: string;
  overlayLabel?: string;
  defaultWindowMs?: number;
  height?: number;
}

const TIME_WINDOWS_MS = [2.5, 5, 10, 25, 60, 125];

export const TimeDomainPlot: React.FC<TimeDomainPlotProps> = ({
  title,
  signal,
  fs,
  traceColor,
  traceLabel,
  showEnvelopeOption = false,
  overlaySignal = null,
  overlayColor = '#94A3B8',
  overlayLabel,
  defaultWindowMs = 10,
  height = 220,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 520, height });
  const [windowMs, setWindowMs] = useState<number>(defaultWindowMs);
  const [showEnvelope, setShowEnvelope] = useState<boolean>(true);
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

    const totalMs = (signal.length / fs) * 1000;
    const visibleMs = Math.min(windowMs, totalMs);
    const visibleSamples = Math.max(16, Math.min(signal.length, Math.floor((visibleMs / 1000) * fs)));

    let maxAbs = 0.25;
    for (let i = 0; i < visibleSamples; i++) {
      const a = Math.abs(signal[i]);
      if (a > maxAbs) maxAbs = a;
      if (overlaySignal && i < overlaySignal.length) {
        const oa = Math.abs(overlaySignal[i]);
        if (oa > maxAbs) maxAbs = oa;
      }
    }
    const yBound = maxAbs * 1.18;

    const { xToPx, yToPx, pxToX, pxToY } = drawAxesAndGrid(ctx, rect, {
      xMin: 0,
      xMax: visibleMs,
      yMin: -yBound,
      yMax: yBound,
      xLabel: 'Time [ms]',
      yLabel: 'Amplitude [V]',
      xTickCount: 6,
      yTickCount: 5,
    });

    // Clip to plot area
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.left, rect.top, rect.width, rect.height);
    ctx.clip();

    const step = Math.max(1, Math.floor(visibleSamples / (rect.width * 2)));

    // Optional faint previous-stage comparison waveform
    if (overlaySignal) {
      ctx.save();
      ctx.strokeStyle = overlayColor;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      const maxOv = Math.min(visibleSamples, overlaySignal.length);
      for (let i = 0; i < maxOv; i += step) {
        const px = xToPx((i / fs) * 1000);
        const py = yToPx(overlaySignal[i]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Draw main waveform
    ctx.strokeStyle = traceColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < visibleSamples; i += step) {
      const tMs = (i / fs) * 1000;
      const px = xToPx(tMs);
      const py = yToPx(signal[i]);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Optional Analytic Envelope overlay for RF/Modulated signals
    const drawEnv = showEnvelopeOption && showEnvelope;
    if (drawEnv) {
      const hilb = computeHilbert(signal, fs);
      ctx.strokeStyle = TRACE_COLORS.theory;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      // +Envelope
      ctx.beginPath();
      for (let i = 0; i < visibleSamples; i += step) {
        const px = xToPx((i / fs) * 1000);
        const py = yToPx(hilb.envelope[i]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      // -Envelope
      ctx.beginPath();
      for (let i = 0; i < visibleSamples; i += step) {
        const px = xToPx((i / fs) * 1000);
        const py = yToPx(-hilb.envelope[i]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();

    const legend: Array<{ label: string; color: string; dashed?: boolean }> = [
      { label: traceLabel, color: traceColor },
    ];
    if (overlaySignal && overlayLabel) {
      legend.push({ label: overlayLabel, color: overlayColor, dashed: true });
    }
    if (drawEnv) {
      legend.push({ label: '±|z(t)| Envelope', color: TRACE_COLORS.theory, dashed: true });
    }
    drawLegend(ctx, rect, legend);

    const crosshairText = mouse
      ? `t = ${pxToX(mouse.x).toFixed(2)} ms | v = ${pxToY(mouse.y).toFixed(3)} V`
      : null;
    drawCrosshair(ctx, rect, mouse, crosshairText);
  }, [signal, fs, traceColor, traceLabel, overlaySignal, overlayColor, overlayLabel, windowMs, showEnvelope, showEnvelopeOption, size, mouse]);

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-xs font-semibold text-slate-200 tracking-wide whitespace-nowrap">
          {title}
        </h3>
        <div className="flex items-center gap-2">
          {showEnvelopeOption && (
            <button
              type="button"
              onClick={() => setShowEnvelope((v) => !v)}
              className={`px-2 py-0.5 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                showEnvelope
                  ? 'bg-violet-500/15 border-violet-500/50 text-violet-300'
                  : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              Envelope
            </button>
          )}
          <div className="flex items-center bg-[#0B0F17] border border-slate-800 rounded p-0.5">
            {TIME_WINDOWS_MS.map((ms) => (
              <button
                key={ms}
                type="button"
                onClick={() => setWindowMs(ms)}
                className={`px-1.5 py-0.5 text-[10px] font-mono tabular-nums rounded transition-colors whitespace-nowrap ${
                  windowMs === ms
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {ms}ms
              </button>
            ))}
          </div>
        </div>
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
