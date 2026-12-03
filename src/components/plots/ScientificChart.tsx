import React, { useEffect, useRef, useState } from 'react';
import {
  drawAxesAndGrid,
  drawCrosshair,
  drawLegend,
  LegendItem,
  PlotRect,
  setupHiDpiCanvas,
} from './canvasUtils';

export interface ChartSeries {
  label: string;
  color: string;
  x: number[] | Float64Array;
  y: number[] | Float64Array;
  type?: 'line' | 'stem' | 'area';
  dashed?: boolean;
  lineWidth?: number;
}

export interface VerticalMarker {
  x: number;
  label: string;
  color: string;
}

export interface PointHighlight {
  x: number;
  y: number;
  label: string;
  color: string;
}

interface ScientificChartProps {
  title: string;
  subtitle?: string;
  series: ChartSeries[];
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xLabel: string;
  yLabel: string;
  xUnit?: string;
  yUnit?: string;
  verticalMarkers?: VerticalMarker[];
  highlights?: PointHighlight[];
  shadedBand?: { xStart: number; xEnd: number; color: string; label?: string };
  height?: number;
  headerRight?: React.ReactNode;
}

export const ScientificChart: React.FC<ScientificChartProps> = ({
  title,
  subtitle,
  series,
  xMin,
  xMax,
  yMin,
  yMax,
  xLabel,
  yLabel,
  xUnit = '',
  yUnit = '',
  verticalMarkers = [],
  highlights = [],
  shadedBand,
  height = 280,
  headerRight,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 600, height });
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
      left: 60,
      top: 12,
      width: size.width - 76,
      height: size.height - 48,
      right: size.width - 16,
      bottom: size.height - 36,
    };

    const { xToPx, yToPx, pxToX, pxToY } = drawAxesAndGrid(ctx, rect, {
      xMin,
      xMax,
      yMin,
      yMax,
      xLabel,
      yLabel,
      xTickCount: 7,
      yTickCount: 6,
    });

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.left, rect.top, rect.width, rect.height);
    ctx.clip();

    // Optional shaded passband / Carson's rule region
    if (shadedBand) {
      const px0 = xToPx(shadedBand.xStart);
      const px1 = xToPx(shadedBand.xEnd);
      ctx.fillStyle = shadedBand.color;
      ctx.fillRect(px0, rect.top, Math.max(1, px1 - px0), rect.height);
    }

    // Vertical reference markers
    for (const m of verticalMarkers) {
      if (m.x < xMin || m.x > xMax) continue;
      const px = xToPx(m.x);
      ctx.strokeStyle = m.color;
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(px, rect.top);
      ctx.lineTo(px, rect.bottom);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillStyle = m.color;
      ctx.textAlign = px > rect.right - 80 ? 'right' : 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(m.label, px > rect.right - 80 ? px - 4 : px + 4, rect.top + 28);
    }

    // Render all series
    for (const s of series) {
      const len = Math.min(s.x.length, s.y.length);
      if (len === 0) continue;

      if (s.type === 'stem') {
        const yZero = Math.min(rect.bottom, Math.max(rect.top, yToPx(Math.max(yMin, 0))));
        ctx.strokeStyle = s.color;
        ctx.fillStyle = s.color;
        ctx.lineWidth = s.lineWidth ?? 2;
        for (let i = 0; i < len; i++) {
          if (s.x[i] < xMin || s.x[i] > xMax) continue;
          const px = xToPx(s.x[i]);
          const py = yToPx(Math.max(yMin, Math.min(yMax, s.y[i])));
          ctx.beginPath();
          ctx.moveTo(px, yZero);
          ctx.lineTo(px, py);
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(px, py, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.lineWidth ?? 1.75;
        ctx.setLineDash(s.dashed ? [5, 4] : []);
        ctx.beginPath();
        let started = false;
        let firstPx = rect.left;
        let lastPx = rect.left;
        for (let i = 0; i < len; i++) {
          const xv = s.x[i];
          if (xv < xMin - (xMax - xMin) * 0.05 || xv > xMax + (xMax - xMin) * 0.05) continue;
          const px = xToPx(xv);
          const py = yToPx(Math.max(yMin - 50, Math.min(yMax + 50, s.y[i])));
          if (!started) {
            ctx.moveTo(px, py);
            firstPx = px;
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
          lastPx = px;
        }
        ctx.stroke();
        ctx.setLineDash([]);

        if (s.type === 'area' && started) {
          ctx.lineTo(lastPx, rect.bottom);
          ctx.lineTo(firstPx, rect.bottom);
          ctx.closePath();
          ctx.fillStyle = `${s.color}22`;
          ctx.fill();
        }
      }
    }

    // Highlighted live operating point markers
    for (const h of highlights) {
      const px = xToPx(h.x);
      const py = yToPx(Math.max(yMin, Math.min(yMax, h.y)));
      ctx.fillStyle = `${h.color}33`;
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = h.color;
      ctx.strokeStyle = '#0B0F17';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#F8FAFC';
      ctx.textAlign = px > rect.right - 130 ? 'right' : 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(h.label, px > rect.right - 130 ? px - 10 : px + 10, py - 6);
    }

    ctx.restore();

    const legendItems: LegendItem[] = series.map((s) => ({
      label: s.label,
      color: s.color,
      dashed: s.dashed,
    }));
    drawLegend(ctx, rect, legendItems);

    const crosshairText = mouse
      ? `${pxToX(mouse.x).toFixed(2)}${xUnit ? ' ' + xUnit : ''} | ${pxToY(mouse.y).toFixed(2)}${yUnit ? ' ' + yUnit : ''}`
      : null;
    drawCrosshair(ctx, rect, mouse, crosshairText);
  }, [series, xMin, xMax, yMin, yMax, xLabel, yLabel, xUnit, yUnit, verticalMarkers, highlights, shadedBand, size, mouse]);

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-baseline gap-2 min-w-0">
          <h3 className="text-xs font-semibold text-slate-200 tracking-wide whitespace-nowrap">
            {title}
          </h3>
          {subtitle && (
            <span className="text-[11px] text-slate-400 truncate">{subtitle}</span>
          )}
        </div>
        {headerRight}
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
