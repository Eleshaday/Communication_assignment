import React, { useEffect, useMemo, useRef, useState } from 'react';
import { computeSpectrum } from '../../dsp/fft';
import {
  drawAxesAndGrid,
  drawCrosshair,
  drawLegend,
  PlotRect,
  setupHiDpiCanvas,
  TRACE_COLORS,
} from './canvasUtils';

interface FrequencyPlotProps {
  title: string;
  signal: Float64Array;
  fs: number;
  traceColor: string;
  traceLabel: string;
  theoreticalBwHz?: number;
  carrierFreqHz?: number;
  isBandpassStage?: boolean;
  overlaySignal?: Float64Array | null;
  overlayColor?: string;
  overlayLabel?: string;
  height?: number;
}

export const FrequencyPlot: React.FC<FrequencyPlotProps> = ({
  title,
  signal,
  fs,
  traceColor,
  traceLabel,
  theoreticalBwHz,
  carrierFreqHz,
  isBandpassStage = false,
  overlaySignal = null,
  overlayColor = '#94A3B8',
  overlayLabel,
  height = 220,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 520, height });
  const [scaleMode, setScaleMode] = useState<'db' | 'linear'>('db');
  const [viewType, setViewType] = useState<'mag' | 'psd'>('mag');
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

  const spec = useMemo(() => computeSpectrum(signal, fs, 'hann'), [signal, fs]);
  const overlaySpec = useMemo(
    () => (overlaySignal ? computeSpectrum(overlaySignal, fs, 'hann') : null),
    [overlaySignal, fs]
  );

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

    const maxFreqKhz = isBandpassStage
      ? Math.min(fs / 2000, Math.max((carrierFreqHz ?? 4000) / 1000 + Math.max(4, ((theoreticalBwHz ?? 2000) / 1000) * 0.9), 10))
      : Math.min(fs / 2000, 6.0);

    const yData =
      viewType === 'mag'
        ? scaleMode === 'db'
          ? spec.magDb
          : spec.magLinear
        : scaleMode === 'db'
        ? spec.psdDb
        : spec.psdLinear;

    let yMin: number;
    let yMax: number;
    if (scaleMode === 'db') {
      yMin = viewType === 'mag' ? -80 : -110;
      yMax = viewType === 'mag' ? 10 : -10;
      let peak = -120;
      for (let i = 0; i < spec.freqs.length; i++) {
        if (spec.freqs[i] / 1000 > maxFreqKhz) break;
        if (yData[i] > peak) peak = yData[i];
      }
      yMax = Math.ceil((peak + 6) / 10) * 10;
      yMin = yMax - 80;
    } else {
      let peak = 1e-6;
      for (let i = 0; i < spec.freqs.length; i++) {
        if (spec.freqs[i] / 1000 > maxFreqKhz) break;
        if (yData[i] > peak) peak = yData[i];
      }
      yMin = 0;
      yMax = peak * 1.15;
    }

    const yLabel =
      viewType === 'mag'
        ? scaleMode === 'db'
          ? 'Magnitude [dBV]'
          : 'Amplitude [V]'
        : scaleMode === 'db'
        ? 'PSD [dBW/Hz]'
        : 'PSD [W/Hz]';

    const { xToPx, yToPx, pxToX, pxToY } = drawAxesAndGrid(ctx, rect, {
      xMin: 0,
      xMax: maxFreqKhz,
      yMin,
      yMax,
      xLabel: 'Frequency [kHz]',
      yLabel,
      xTickCount: 6,
      yTickCount: 5,
    });

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.left, rect.top, rect.width, rect.height);
    ctx.clip();

    // Theoretical bandwidth shaded marker region
    if (theoreticalBwHz && theoreticalBwHz > 0) {
      let loKhz: number;
      let hiKhz: number;
      if (isBandpassStage && carrierFreqHz) {
        loKhz = Math.max(0, (carrierFreqHz - theoreticalBwHz / 2) / 1000);
        hiKhz = Math.min(maxFreqKhz, (carrierFreqHz + theoreticalBwHz / 2) / 1000);
      } else {
        loKhz = 0;
        hiKhz = Math.min(maxFreqKhz, theoreticalBwHz / 1000);
      }
      const pxLo = xToPx(loKhz);
      const pxHi = xToPx(hiKhz);
      ctx.fillStyle = 'rgba(167, 139, 250, 0.08)';
      ctx.fillRect(pxLo, rect.top, Math.max(1, pxHi - pxLo), rect.height);

      ctx.strokeStyle = 'rgba(167, 139, 250, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      if (loKhz > 0) {
        ctx.moveTo(pxLo, rect.top);
        ctx.lineTo(pxLo, rect.bottom);
      }
      ctx.moveTo(pxHi, rect.top);
      ctx.lineTo(pxHi, rect.bottom);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Optional previous-stage spectrum overlay
    if (overlaySpec) {
      const ovYData =
        viewType === 'mag'
          ? scaleMode === 'db'
            ? overlaySpec.magDb
            : overlaySpec.magLinear
          : scaleMode === 'db'
          ? overlaySpec.psdDb
          : overlaySpec.psdLinear;
      ctx.save();
      ctx.strokeStyle = overlayColor;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      let ovStarted = false;
      for (let i = 0; i < overlaySpec.freqs.length; i++) {
        const fKhz = overlaySpec.freqs[i] / 1000;
        if (fKhz > maxFreqKhz) break;
        const px = xToPx(fKhz);
        const val = Math.max(yMin, Math.min(yMax, ovYData[i]));
        const py = yToPx(val);
        if (!ovStarted) {
          ctx.moveTo(px, py);
          ovStarted = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // Spectrum fill + crisp stroke
    ctx.strokeStyle = traceColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    let started = false;
    let lastPx = rect.left;
    for (let i = 0; i < spec.freqs.length; i++) {
      const fKhz = spec.freqs[i] / 1000;
      if (fKhz > maxFreqKhz) break;
      const px = xToPx(fKhz);
      const val = Math.max(yMin, Math.min(yMax, yData[i]));
      const py = yToPx(val);
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
      lastPx = px;
    }
    ctx.stroke();

    // Subtle area under spectrum
    if (started) {
      ctx.lineTo(lastPx, rect.bottom);
      ctx.lineTo(rect.left, rect.bottom);
      ctx.closePath();
      ctx.fillStyle = `${traceColor}18`;
      ctx.fill();
    }

    ctx.restore();

    const legend: Array<{ label: string; color: string; dashed?: boolean }> = [
      { label: traceLabel, color: traceColor },
    ];
    if (overlaySpec && overlayLabel) {
      legend.push({ label: overlayLabel, color: overlayColor, dashed: true });
    }
    if (theoreticalBwHz) {
      legend.push({
        label: `B_T = ${(theoreticalBwHz / 1000).toFixed(2)} kHz`,
        color: TRACE_COLORS.theory,
        dashed: true,
      });
    }
    drawLegend(ctx, rect, legend);

    const unit = viewType === 'mag' ? (scaleMode === 'db' ? 'dBV' : 'V') : scaleMode === 'db' ? 'dBW/Hz' : 'W/Hz';
    const crosshairText = mouse
      ? `f = ${pxToX(mouse.x).toFixed(2)} kHz | ${pxToY(mouse.y).toFixed(2)} ${unit}`
      : null;
    drawCrosshair(ctx, rect, mouse, crosshairText);
  }, [spec, overlaySpec, overlayColor, overlayLabel, fs, traceColor, traceLabel, scaleMode, viewType, theoreticalBwHz, carrierFreqHz, isBandpassStage, size, mouse]);

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-xs font-semibold text-slate-200 tracking-wide whitespace-nowrap">
          {title}
        </h3>
        <div className="flex items-center gap-1.5">
          <div className="flex items-center bg-[#0B0F17] border border-slate-800 rounded p-0.5">
            <button
              type="button"
              onClick={() => setViewType('mag')}
              className={`px-2 py-0.5 text-[10px] font-medium rounded transition-colors whitespace-nowrap ${
                viewType === 'mag' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              FFT Mag
            </button>
            <button
              type="button"
              onClick={() => setViewType('psd')}
              className={`px-2 py-0.5 text-[10px] font-medium rounded transition-colors whitespace-nowrap ${
                viewType === 'psd' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              PSD
            </button>
          </div>
          <div className="flex items-center bg-[#0B0F17] border border-slate-800 rounded p-0.5">
            <button
              type="button"
              onClick={() => setScaleMode('db')}
              className={`px-2 py-0.5 text-[10px] font-mono rounded transition-colors whitespace-nowrap ${
                scaleMode === 'db' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              dB
            </button>
            <button
              type="button"
              onClick={() => setScaleMode('linear')}
              className={`px-2 py-0.5 text-[10px] font-mono rounded transition-colors whitespace-nowrap ${
                scaleMode === 'linear' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Lin
            </button>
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
