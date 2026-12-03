import React, { useEffect, useRef, useState } from 'react';
import {
  drawAxesAndGrid,
  drawCrosshair,
  drawLegend,
  PlotRect,
  setupHiDpiCanvas,
  TRACE_COLORS,
} from './canvasUtils';

interface ComparisonPlotProps {
  title: string;
  original: Float64Array;
  recovered: Float64Array;
  fs: number;
  height?: number;
}

export const ComparisonPlot: React.FC<ComparisonPlotProps> = ({
  title,
  original,
  recovered,
  fs,
  height = 230,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 520, height });
  const [layout, setLayout] = useState<'overlay' | 'split'>('overlay');
  const [showError, setShowError] = useState<boolean>(true);
  const [windowMs, setWindowMs] = useState<number>(12.5);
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

    // Skip first 128 samples where FFT filter edge transient can exist
    const startIdx = Math.min(128, Math.floor(original.length * 0.05));
    const maxSamples = original.length - startIdx * 2;
    const visibleSamples = Math.max(
      32,
      Math.min(maxSamples, Math.floor((windowMs / 1000) * fs))
    );
    const visibleMs = (visibleSamples / fs) * 1000;

    let maxAbs = 0.25;
    for (let i = 0; i < visibleSamples; i++) {
      const idx = startIdx + i;
      maxAbs = Math.max(maxAbs, Math.abs(original[idx]), Math.abs(recovered[idx]));
    }
    const yBound = maxAbs * 1.18;

    const drawTrace = (
      data: Float64Array,
      xToPx: (x: number) => number,
      yToPx: (y: number) => number,
      color: string,
      width = 1.6,
      dashed = false
    ) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dashed ? [4, 3] : []);
      ctx.beginPath();
      const step = Math.max(1, Math.floor(visibleSamples / 600));
      for (let i = 0; i < visibleSamples; i += step) {
        const px = xToPx((i / fs) * 1000);
        const py = yToPx(data[startIdx + i]);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    };

    if (layout === 'overlay') {
      const rect: PlotRect = {
        left: 58,
        top: 10,
        width: size.width - 72,
        height: size.height - 46,
        right: size.width - 14,
        bottom: size.height - 36,
      };

      const { xToPx, yToPx, pxToX, pxToY } = drawAxesAndGrid(ctx, rect, {
        xMin: 0,
        xMax: visibleMs,
        yMin: -yBound,
        yMax: yBound,
        xLabel: 'Time [ms]',
        yLabel: 'Amplitude [V]',
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(rect.left, rect.top, rect.width, rect.height);
      ctx.clip();

      drawTrace(original, xToPx, yToPx, TRACE_COLORS.original, 1.7, false);
      drawTrace(recovered, xToPx, yToPx, TRACE_COLORS.recovered, 1.6, false);

      if (showError) {
        const err = new Float64Array(original.length);
        for (let i = startIdx; i < startIdx + visibleSamples; i++) {
          err[i] = recovered[i] - original[i];
        }
        drawTrace(err, xToPx, yToPx, TRACE_COLORS.error, 1.15, true);
      }
      ctx.restore();

      const legend: Array<{ label: string; color: string; dashed?: boolean }> = [
        { label: 'Original m(t)', color: TRACE_COLORS.original },
        { label: 'Recovered m̂(t)', color: TRACE_COLORS.recovered },
      ];
      if (showError) {
        legend.push({ label: 'Residual e(t)', color: TRACE_COLORS.error, dashed: true });
      }
      drawLegend(ctx, rect, legend);

      const crosshairText = mouse
        ? `t = ${pxToX(mouse.x).toFixed(2)} ms | v = ${pxToY(mouse.y).toFixed(3)} V`
        : null;
      drawCrosshair(ctx, rect, mouse, crosshairText);
    } else {
      // Side-by-side split view: Left = Original, Right = Recovered
      const gap = 46;
      const halfW = (size.width - 58 - 14 - gap) / 2;
      const leftRect: PlotRect = {
        left: 58,
        top: 10,
        width: Math.max(80, halfW),
        height: size.height - 46,
        right: 58 + Math.max(80, halfW),
        bottom: size.height - 36,
      };
      const rightRect: PlotRect = {
        left: leftRect.right + gap,
        top: 10,
        width: Math.max(80, halfW),
        height: size.height - 46,
        right: leftRect.right + gap + Math.max(80, halfW),
        bottom: size.height - 36,
      };

      const lMap = drawAxesAndGrid(ctx, leftRect, {
        xMin: 0,
        xMax: visibleMs,
        yMin: -yBound,
        yMax: yBound,
        xLabel: 'Time [ms]',
        yLabel: 'Original [V]',
        xTickCount: 4,
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(leftRect.left, leftRect.top, leftRect.width, leftRect.height);
      ctx.clip();
      drawTrace(original, lMap.xToPx, lMap.yToPx, TRACE_COLORS.original, 1.6, false);
      ctx.restore();
      drawLegend(ctx, leftRect, [{ label: 'Original m(t)', color: TRACE_COLORS.original }]);

      const rMap = drawAxesAndGrid(ctx, rightRect, {
        xMin: 0,
        xMax: visibleMs,
        yMin: -yBound,
        yMax: yBound,
        xLabel: 'Time [ms]',
        yLabel: '',
        xTickCount: 4,
      });

      ctx.save();
      ctx.beginPath();
      ctx.rect(rightRect.left, rightRect.top, rightRect.width, rightRect.height);
      ctx.clip();
      drawTrace(recovered, rMap.xToPx, rMap.yToPx, TRACE_COLORS.recovered, 1.6, false);
      ctx.restore();
      drawLegend(ctx, rightRect, [{ label: 'Recovered m̂(t)', color: TRACE_COLORS.recovered }]);
    }
  }, [original, recovered, fs, layout, showError, windowMs, size, mouse]);

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-xs font-semibold text-slate-200 tracking-wide whitespace-nowrap">
          {title}
        </h3>
        <div className="flex items-center gap-1.5">
          {layout === 'overlay' && (
            <button
              type="button"
              onClick={() => setShowError((e) => !e)}
              className={`px-2 py-0.5 text-[10px] font-medium rounded border transition-colors whitespace-nowrap ${
                showError
                  ? 'bg-rose-500/15 border-rose-500/50 text-rose-300'
                  : 'bg-[#0B0F17] border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              Residual e(t)
            </button>
          )}
          <div className="flex items-center bg-[#0B0F17] border border-slate-800 rounded p-0.5">
            <button
              type="button"
              onClick={() => setLayout('overlay')}
              className={`px-2 py-0.5 text-[10px] font-medium rounded transition-colors whitespace-nowrap ${
                layout === 'overlay' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Overlay
            </button>
            <button
              type="button"
              onClick={() => setLayout('split')}
              className={`px-2 py-0.5 text-[10px] font-medium rounded transition-colors whitespace-nowrap ${
                layout === 'split' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Side-by-Side
            </button>
          </div>
          <div className="flex items-center bg-[#0B0F17] border border-slate-800 rounded p-0.5">
            {[6, 12.5, 25, 60].map((ms) => (
              <button
                key={ms}
                type="button"
                onClick={() => setWindowMs(ms)}
                className={`px-1.5 py-0.5 text-[10px] font-mono rounded transition-colors whitespace-nowrap ${
                  windowMs === ms ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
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
