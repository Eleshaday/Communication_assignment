import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { computeStftSlice } from '../../dsp/fft';
import {
  computeNiceTicks,
  formatAxisNumber,
  PlotRect,
  setupHiDpiCanvas,
  spectrogramColorRgb,
  TRACE_COLORS,
} from './canvasUtils';

interface WaterfallPlotProps {
  title: string;
  signal: Float64Array;
  fs: number;
  maxFreqKhz: number;
  height?: number;
}

const STFT_SIZE = 512;
const HISTORY_ROWS = 96;

export const WaterfallPlot: React.FC<WaterfallPlotProps> = ({
  title,
  signal,
  fs,
  maxFreqKhz,
  height = 240,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 420, height });
  const [scrolling, setScrolling] = useState(true);
  const historyRef = useRef<Float64Array[]>([]);
  const cursorRef = useRef(0);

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

  // Seed initial STFT history immediately whenever signal changes so waterfall is never blank
  useEffect(() => {
    const rows: Float64Array[] = [];
    const hop = Math.max(16, Math.floor((signal.length - STFT_SIZE) / Math.max(1, HISTORY_ROWS - 1)));
    for (let r = 0; r < HISTORY_ROWS; r++) {
      const start = (r * hop) % Math.max(1, signal.length - STFT_SIZE);
      rows.push(computeStftSlice(signal, start, STFT_SIZE));
    }
    historyRef.current = rows;
    cursorRef.current = 0;
  }, [signal]);

  useEffect(() => {
    let rafId = 0;
    let frameTick = 0;

    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = setupHiDpiCanvas(canvas, size.width, size.height);
      if (!ctx) return;

      if (scrolling && frameTick % 2 === 0 && signal.length >= STFT_SIZE) {
        cursorRef.current = (cursorRef.current + 96) % signal.length;
        const slice = computeStftSlice(signal, cursorRef.current, STFT_SIZE);
        historyRef.current.unshift(slice);
        if (historyRef.current.length > HISTORY_ROWS) {
          historyRef.current.pop();
        }
      }
      frameTick++;

      ctx.clearRect(0, 0, size.width, size.height);
      ctx.fillStyle = TRACE_COLORS.bg;
      ctx.fillRect(0, 0, size.width, size.height);

      const colorbarWidth = 12;
      const rect: PlotRect = {
        left: 52,
        top: 10,
        width: size.width - 52 - colorbarWidth - 36,
        height: size.height - 46,
        right: size.width - colorbarWidth - 36,
        bottom: size.height - 36,
      };

      const rows = historyRef.current;
      const nyqKhz = fs / 2000;
      const clampedMaxKhz = Math.min(nyqKhz, Math.max(2, maxFreqKhz));
      const dfKhz = fs / STFT_SIZE / 1000;
      const maxBin = Math.min((STFT_SIZE >> 1), Math.ceil(clampedMaxKhz / dfKhz));
      const minDb = -75;
      const maxDb = 0;

      // Render heatmap using an offscreen ImageData scaled smoothly into rect
      if (rows.length > 0 && maxBin > 1) {
        const off = document.createElement('canvas');
        off.width = maxBin;
        off.height = rows.length;
        const octx = off.getContext('2d');
        if (octx) {
          const img = octx.createImageData(maxBin, rows.length);
          const d = img.data;
          for (let y = 0; y < rows.length; y++) {
            const row = rows[y];
            for (let x = 0; x < maxBin; x++) {
              const norm = (row[x] - minDb) / (maxDb - minDb);
              const [r, g, b] = spectrogramColorRgb(norm);
              const idx = (y * maxBin + x) * 4;
              d[idx] = r;
              d[idx + 1] = g;
              d[idx + 2] = b;
              d[idx + 3] = 255;
            }
          }
          octx.putImageData(img, 0, 0);
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(off, rect.left, rect.top, rect.width, rect.height);
        }
      }

      // Frame border
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      ctx.strokeRect(rect.left, rect.top, rect.width, rect.height);

      // Frequency X-axis ticks
      const xTicks = computeNiceTicks(0, clampedMaxKhz, 5);
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillStyle = TRACE_COLORS.axisText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (const f of xTicks) {
        const px = rect.left + (f / clampedMaxKhz) * rect.width;
        ctx.strokeStyle = '#475569';
        ctx.beginPath();
        ctx.moveTo(px, rect.bottom);
        ctx.lineTo(px, rect.bottom + 4);
        ctx.stroke();
        ctx.fillText(formatAxisNumber(f), px, rect.bottom + 6);
      }

      // Time history Y-axis ticks (0 = now at top, -T at bottom)
      const histSec = (HISTORY_ROWS * 96) / fs;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      for (const frac of [0, 0.5, 1.0]) {
        const py = rect.top + frac * rect.height;
        const tLabel = frac === 0 ? '0.0' : `-${(frac * histSec).toFixed(2)}`;
        ctx.fillText(tLabel, rect.left - 6, py);
      }

      // X and Y Axis titles
      ctx.font = '10.5px "IBM Plex Sans", sans-serif';
      ctx.fillStyle = '#CBD5E1';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('Frequency [kHz]', rect.left + rect.width / 2, size.height - 2);

      ctx.save();
      ctx.translate(12, rect.top + rect.height / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('Time [s]', 0, 0);
      ctx.restore();

      // Calibrated Colorbar on right
      const cbX = rect.right + 8;
      for (let y = 0; y < rect.height; y++) {
        const norm = 1 - y / Math.max(1, rect.height - 1);
        const [r, g, b] = spectrogramColorRgb(norm);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(cbX, rect.top + y, colorbarWidth, 1.5);
      }
      ctx.strokeStyle = '#334155';
      ctx.strokeRect(cbX, rect.top, colorbarWidth, rect.height);

      ctx.font = '9px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#94A3B8';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText('0 dB', cbX + colorbarWidth + 3, rect.top);
      ctx.textBaseline = 'middle';
      ctx.fillText('-38', cbX + colorbarWidth + 3, rect.top + rect.height / 2);
      ctx.textBaseline = 'bottom';
      ctx.fillText('-75', cbX + colorbarWidth + 3, rect.bottom);

      if (scrolling) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => cancelAnimationFrame(rafId);
  }, [signal, fs, maxFreqKhz, scrolling, size]);

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-200 tracking-wide whitespace-nowrap">
          {title}
        </h3>
        <button
          type="button"
          onClick={() => setScrolling((s) => !s)}
          aria-label={scrolling ? 'Pause waterfall' : 'Resume waterfall'}
          className="p-1 rounded bg-[#0B0F17] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-600 transition-colors"
        >
          {scrolling ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>
      </div>

      <div ref={containerRef} className="w-full relative">
        <canvas
          ref={canvasRef}
          style={{ width: size.width, height: size.height }}
          className="block"
        />
      </div>
    </div>
  );
};
