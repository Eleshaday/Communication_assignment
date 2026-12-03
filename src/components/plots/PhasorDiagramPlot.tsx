import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { computeHilbert } from '../../dsp/hilbert';
import { ModulationScheme } from '../../dsp/types';
import { setupHiDpiCanvas, TRACE_COLORS } from './canvasUtils';

interface PhasorDiagramPlotProps {
  title: string;
  signal: Float64Array;
  fs: number;
  carrierFreqHz: number;
  scheme: ModulationScheme;
  isBandpassStage: boolean;
  amModIndex: number;
  carrierAmp: number;
  height?: number;
}

export const PhasorDiagramPlot: React.FC<PhasorDiagramPlotProps> = ({
  title,
  signal,
  fs,
  carrierFreqHz,
  scheme,
  isBandpassStage,
  amModIndex,
  carrierAmp,
  height = 240,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 380, height });
  const [playing, setPlaying] = useState(true);
  const [frameMode, setFrameMode] = useState<'baseband' | 'analytic'>('baseband');
  const idxRef = useRef(0);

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

  const hilb = useMemo(
    () => computeHilbert(signal, fs, isBandpassStage ? carrierFreqHz : 0),
    [signal, fs, carrierFreqHz, isBandpassStage]
  );

  // Compute max radius for stable scaling
  const maxRadius = useMemo(() => {
    let peak = 0.25;
    for (let i = 64; i < hilb.envelope.length - 64; i++) {
      if (hilb.envelope[i] > peak) peak = hilb.envelope[i];
    }
    return peak * 1.15;
  }, [hilb]);

  useEffect(() => {
    let rafId = 0;

    const drawArrow = (
      ctx: CanvasRenderingContext2D,
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      color: string,
      width = 2
    ) => {
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len = Math.hypot(dx, dy);
      if (len < 1) return;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      const ang = Math.atan2(dy, dx);
      const head = Math.min(8, len * 0.35);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x1 - head * Math.cos(ang - 0.42), y1 - head * Math.sin(ang - 0.42));
      ctx.lineTo(x1 - head * Math.cos(ang + 0.42), y1 - head * Math.sin(ang + 0.42));
      ctx.closePath();
      ctx.fill();
    };

    const render = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = setupHiDpiCanvas(canvas, size.width, size.height);
      if (!ctx) return;

      ctx.clearRect(0, 0, size.width, size.height);
      ctx.fillStyle = TRACE_COLORS.bg;
      ctx.fillRect(0, 0, size.width, size.height);

      const cx = size.width * 0.5;
      const cy = size.height * 0.52;
      const radiusPx = Math.min(size.width, size.height) * 0.37;
      const scale = radiusPx / maxRadius;

      // Polar reference rings
      ctx.strokeStyle = '#1E293B';
      ctx.lineWidth = 1;
      for (const frac of [0.33, 0.66, 1.0]) {
        ctx.beginPath();
        ctx.arc(cx, cy, radiusPx * frac, 0, Math.PI * 2);
        ctx.stroke();
      }

      // I/Q or Re/Im Axes
      ctx.strokeStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(cx - radiusPx - 14, cy);
      ctx.lineTo(cx + radiusPx + 14, cy);
      ctx.moveTo(cx, cy - radiusPx - 14);
      ctx.lineTo(cx, cy + radiusPx + 14);
      ctx.stroke();

      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#94A3B8';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(frameMode === 'baseband' ? '+I (Re) [V]' : '+Re(z) [V]', cx + radiusPx + 6, cy - 10);
      ctx.textAlign = 'center';
      ctx.fillText(frameMode === 'baseband' ? '+Q (Im) [V]' : '+jH{x} [V]', cx, cy - radiusPx - 12);

      // Radius scale tick
      ctx.fillStyle = '#64748B';
      ctx.textAlign = 'left';
      ctx.fillText(`${maxRadius.toFixed(2)}V`, cx + 4, cy - radiusPx + 10);

      const useRe = frameMode === 'baseband' && isBandpassStage ? hilb.basebandI : hilb.analyticRe;
      const useIm = frameMode === 'baseband' && isBandpassStage ? hilb.basebandQ : hilb.analyticIm;

      // Advance index smoothly across interior window (avoid FFT edges)
      const minIdx = 128;
      const maxIdx = Math.max(minIdx + 10, signal.length - 128);
      if (playing) {
        idxRef.current += frameMode === 'baseband' ? 4 : 1;
        if (idxRef.current < minIdx || idxRef.current >= maxIdx) {
          idxRef.current = minIdx;
        }
      }
      const curIdx = Math.min(maxIdx - 1, Math.max(minIdx, idxRef.current));

      // Draw complex envelope trajectory trail
      const trailLen = Math.min(360, curIdx - minIdx);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let k = 0; k < trailLen; k++) {
        const i = curIdx - trailLen + k;
        const px = cx + useRe[i] * scale;
        const py = cy - useIm[i] * scale;
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      const curI = useRe[curIdx];
      const curQ = useIm[curIdx];
      const tipX = cx + curI * scale;
      const tipY = cy - curQ * scale;

      // For AM in baseband rotating carrier frame, decompose into Carrier + USB + LSB counter-rotating phasors!
      if (frameMode === 'baseband' && isBandpassStage && scheme === 'AM') {
        const cX = cx + carrierAmp * scale;
        const cY = cy;
        drawArrow(ctx, cx, cy, cX, cY, '#94A3B8', 2);

        // Sideband perturbation around carrier tip
        const sideRe = curI - carrierAmp;
        const sideIm = curQ;
        const usbRe = 0.5 * sideRe;
        const usbIm = 0.5 * Math.sqrt(Math.max(0, (carrierAmp * amModIndex) ** 2 - sideRe * sideRe));
        const sbMidX = cX + usbRe * scale;
        const sbMidY = cY - (usbIm + 0.5 * sideIm) * scale;

        drawArrow(ctx, cX, cY, sbMidX, sbMidY, TRACE_COLORS.original, 1.5);
        drawArrow(ctx, sbMidX, sbMidY, tipX, tipY, TRACE_COLORS.recovered, 1.5);
      }

      // Resultant analytic / complex envelope vector
      drawArrow(ctx, cx, cy, tipX, tipY, TRACE_COLORS.modulated, 2.25);

      // Tip dot
      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 3, 0, Math.PI * 2);
      ctx.fill();

      // Live polar telemetry readout in bottom corners
      const mag = Math.hypot(curI, curQ);
      const deg = (Math.atan2(curQ, curI) * 180) / Math.PI;
      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#CBD5E1';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`|z| = ${mag.toFixed(3)} V  ∠ = ${deg.toFixed(1)}°`, 10, size.height - 6);

      // Compact legend
      ctx.textAlign = 'right';
      ctx.fillStyle = TRACE_COLORS.modulated;
      ctx.fillText('Resultant z(t)', size.width - 10, size.height - 6);

      if (playing) {
        rafId = requestAnimationFrame(render);
      }
    };

    render();
    return () => cancelAnimationFrame(rafId);
  }, [hilb, signal.length, maxRadius, playing, frameMode, isBandpassStage, scheme, amModIndex, carrierAmp, size]);

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-200 tracking-wide whitespace-nowrap">
          {title}
        </h3>
        <div className="flex items-center gap-1.5">
          {isBandpassStage && (
            <div className="flex items-center bg-[#0B0F17] border border-slate-800 rounded p-0.5">
              <button
                type="button"
                onClick={() => setFrameMode('baseband')}
                className={`px-2 py-0.5 text-[10px] font-medium rounded transition-colors whitespace-nowrap ${
                  frameMode === 'baseband' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Carrier Ref
              </button>
              <button
                type="button"
                onClick={() => setFrameMode('analytic')}
                className={`px-2 py-0.5 text-[10px] font-medium rounded transition-colors whitespace-nowrap ${
                  frameMode === 'analytic' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                RF Analytic
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause phasor animation' : 'Play phasor animation'}
            className="p-1 rounded bg-[#0B0F17] border border-slate-800 text-slate-300 hover:text-white hover:border-slate-600 transition-colors"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      <div ref={containerRef} className="w-full relative">
        <canvas
          ref={canvasRef}
          style={{ width: size.width, height: size.height }}
          className="block border border-slate-800/80 rounded-sm"
        />
      </div>
    </div>
  );
};
