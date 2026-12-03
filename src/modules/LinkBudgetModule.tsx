import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Send, Trash2 } from 'lucide-react';
import {
  drawAxesAndGrid,
  PlotRect,
  setupHiDpiCanvas,
  TRACE_COLORS,
} from '../components/plots/canvasUtils';
import { CascadeStage, computeLinkBudget, LinkBudgetInput } from '../dsp/theory';

interface LinkBudgetModuleProps {
  onSendCnrToSimulator: (cnrDb: number) => void;
}

const DEFAULT_STAGES: CascadeStage[] = [
  { id: 'lna', name: 'Low-Noise Amp (LNA)', gainDb: 18, nfDb: 1.4 },
  { id: 'mixer', name: 'RF Downconv Mixer', gainDb: -6, nfDb: 7.5 },
  { id: 'ifamp', name: 'IF Amplifier', gainDb: 28, nfDb: 4.0 },
];

export const LinkBudgetModule: React.FC<LinkBudgetModuleProps> = ({
  onSendCnrToSimulator,
}) => {
  const [input, setInput] = useState<LinkBudgetInput>({
    txPowerDbm: 30,        // 1 Watt TX
    txGainDbi: 6,
    rxGainDbi: 4,
    carrierFreqMhz: 915,
    distanceKm: 12,
    miscLossDb: 3,
    bandwidthHz: 200000,   // 200 kHz FM broadcast channel
    temperatureK: 290,
    requiredCnrDb: 12,
    stages: DEFAULT_STAGES,
  });
  const [appliedNotice, setAppliedNotice] = useState(false);

  const result = useMemo(() => computeLinkBudget(input), [input]);

  // Cascade power profile canvas
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartCanvasRef = useRef<HTMLCanvasElement>(null);
  const [chartSize, setChartSize] = useState({ width: 700, height: 260 });

  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 50) setChartSize({ width: w, height: 260 });
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const canvas = chartCanvasRef.current;
    if (!canvas) return;
    const ctx = setupHiDpiCanvas(canvas, chartSize.width, chartSize.height);
    if (!ctx) return;

    ctx.clearRect(0, 0, chartSize.width, chartSize.height);

    const levels = result.stageLevelsDbm;
    const minP = Math.min(result.rxNoiseFloorDbm - 15, ...levels.map((l) => l.powerDbm)) - 10;
    const maxP = Math.max(40, ...levels.map((l) => l.powerDbm)) + 12;

    const rect: PlotRect = {
      left: 64,
      top: 16,
      width: chartSize.width - 84,
      height: chartSize.height - 62,
      right: chartSize.width - 20,
      bottom: chartSize.height - 46,
    };

    const { yToPx } = drawAxesAndGrid(ctx, rect, {
      xMin: 0,
      xMax: Math.max(1, levels.length - 1),
      yMin: Math.floor(minP / 20) * 20,
      yMax: Math.ceil(maxP / 20) * 20,
      xLabel: '',
      yLabel: 'Signal / Noise Level [dBm]',
      xTickCount: 2,
      yTickCount: 6,
    });

    // Clear numeric x ticks along bottom and replace with stage names
    ctx.fillStyle = '#111827';
    ctx.fillRect(rect.left - 10, rect.bottom + 2, rect.width + 24, 42);

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.left, rect.top, rect.width, rect.height);
    ctx.clip();

    // Receiver Noise Floor horizontal reference line
    const nfY = yToPx(result.rxNoiseFloorDbm);
    ctx.strokeStyle = TRACE_COLORS.channel;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(rect.left, nfY);
    ctx.lineTo(rect.right, nfY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '10px "IBM Plex Mono", monospace';
    ctx.fillStyle = TRACE_COLORS.channel;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(
      `RX Noise Floor: ${result.rxNoiseFloorDbm.toFixed(1)} dBm`,
      rect.right - 8,
      nfY - 4
    );

    // Draw power cascade trajectory
    const stepX = levels.length > 1 ? rect.width / (levels.length - 1) : rect.width;
    ctx.strokeStyle = TRACE_COLORS.original;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    levels.forEach((lvl, idx) => {
      const px = rect.left + idx * stepX;
      const py = yToPx(lvl.powerDbm);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    // Nodes & dBm value callouts
    levels.forEach((lvl, idx) => {
      const px = rect.left + idx * stepX;
      const py = yToPx(lvl.powerDbm);
      const col =
        lvl.stageType === 'tx'
          ? TRACE_COLORS.modulated
          : lvl.stageType === 'channel'
          ? TRACE_COLORS.channel
          : TRACE_COLORS.recovered;

      ctx.fillStyle = col;
      ctx.strokeStyle = '#0B0F17';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = '10px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#F8FAFC';
      ctx.textAlign = idx === 0 ? 'left' : idx === levels.length - 1 ? 'right' : 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`${lvl.powerDbm.toFixed(1)}`, px, py - 8);
    });

    ctx.restore();

    // Stage X labels
    ctx.font = '10px "IBM Plex Sans", sans-serif';
    ctx.fillStyle = '#CBD5E1';
    ctx.textBaseline = 'top';
    levels.forEach((lvl, idx) => {
      const px = rect.left + idx * stepX;
      ctx.textAlign = idx === 0 ? 'left' : idx === levels.length - 1 ? 'right' : 'center';
      ctx.fillText(lvl.label, px, rect.bottom + 8);
    });
  }, [result, chartSize]);

  const updateStage = (id: string, patch: Partial<CascadeStage>) => {
    setInput((prev) => ({
      ...prev,
      stages: prev.stages.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    }));
  };

  const moveStage = (index: number, dir: -1 | 1) => {
    setInput((prev) => {
      const nextIdx = index + dir;
      if (nextIdx < 0 || nextIdx >= prev.stages.length) return prev;
      const copy = [...prev.stages];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return { ...prev, stages: copy };
    });
  };

  const addStage = () => {
    setInput((prev) => ({
      ...prev,
      stages: [
        ...prev.stages,
        {
          id: `stg-${Date.now()}`,
          name: `Stage ${prev.stages.length + 1}`,
          gainDb: 10,
          nfDb: 4.5,
        },
      ],
    }));
  };

  const removeStage = (id: string) => {
    setInput((prev) => ({
      ...prev,
      stages: prev.stages.length > 1 ? prev.stages.filter((s) => s.id !== id) : prev.stages,
    }));
  };

  const handleSendCnr = () => {
    onSendCnrToSimulator(result.cnrDb);
    setAppliedNotice(true);
    setTimeout(() => setAppliedNotice(false), 2500);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Header + Send to Simulator Action */}
      <div className="bg-[#111827] border border-slate-800 rounded-md p-3.5 flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">
            RF Link Budget &amp; Friis Cascaded Noise Figure Calculator
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            F_total = F_1 + (F_2 − 1)/G_1 + (F_3 − 1)/(G_1·G_2) · Reorder stages to verify why LNA placement dominates system NF.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSendCnr}
          className="flex items-center gap-2 px-3.5 py-2 rounded bg-sky-500 text-slate-950 font-semibold text-xs hover:bg-sky-400 transition-colors whitespace-nowrap"
        >
          <Send className="w-3.5 h-3.5" />
          {appliedNotice
            ? `Applied ${Math.max(-5, Math.min(45, result.cnrDb)).toFixed(1)} dB CNR`
            : `Send CNR (${result.cnrDb.toFixed(1)} dB) to Simulator Channel`}
        </button>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
        <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
          <span className="text-[10px] text-slate-400 block">FSPL</span>
          <span className="text-sm font-mono font-semibold text-rose-300 tabular-nums">
            {result.fsplDb.toFixed(1)} dB
          </span>
          <span className="text-[10px] font-mono text-slate-500 block">Free-Space Loss</span>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
          <span className="text-[10px] text-slate-400 block">Received Power P_rx</span>
          <span className="text-sm font-mono font-semibold text-slate-100 tabular-nums">
            {result.rxPowerDbm.toFixed(1)} dBm
          </span>
          <span className="text-[10px] font-mono text-slate-500 block">EIRP {result.eirpDbm.toFixed(1)} dBm</span>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
          <span className="text-[10px] text-slate-400 block">Cascaded NF_total</span>
          <span className="text-sm font-mono font-semibold text-amber-300 tabular-nums">
            {result.totalNfDb.toFixed(2)} dB
          </span>
          <span className="text-[10px] font-mono text-slate-500 block tabular-nums">
            F = {result.totalNoiseFactor.toFixed(2)} · T_e={result.equivalentNoiseTempK.toFixed(0)}K
          </span>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
          <span className="text-[10px] text-slate-400 block">RX Noise Floor</span>
          <span className="text-sm font-mono font-semibold text-slate-100 tabular-nums">
            {result.rxNoiseFloorDbm.toFixed(1)} dBm
          </span>
          <span className="text-[10px] font-mono text-slate-500 block tabular-nums">
            kTB = {result.thermalNoiseFloorDbm.toFixed(1)} dBm
          </span>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
          <span className="text-[10px] text-slate-400 block">Resulting CNR</span>
          <span
            className={`text-sm font-mono font-semibold tabular-nums ${
              result.cnrDb >= input.requiredCnrDb ? 'text-emerald-300' : 'text-rose-400'
            }`}
          >
            {result.cnrDb.toFixed(1)} dB
          </span>
          <span className="text-[10px] font-mono text-slate-500 block">At Demod Input</span>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
          <span className="text-[10px] text-slate-400 block">RX Sensitivity</span>
          <span className="text-sm font-mono font-semibold text-sky-300 tabular-nums">
            {result.sensitivityDbm.toFixed(1)} dBm
          </span>
          <span className="text-[10px] font-mono text-slate-500 block">
            For {input.requiredCnrDb} dB CNR
          </span>
        </div>
        <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
          <span className="text-[10px] text-slate-400 block">Link Margin</span>
          <span
            className={`text-sm font-mono font-semibold tabular-nums ${
              result.linkMarginDb >= 0 ? 'text-emerald-300' : 'text-rose-400'
            }`}
          >
            {result.linkMarginDb >= 0 ? `+${result.linkMarginDb.toFixed(1)}` : result.linkMarginDb.toFixed(1)} dB
          </span>
          <span className="text-[10px] font-mono text-slate-500 block">
            {result.linkMarginDb >= 0 ? 'Link Closed' : 'Below Sensitivity'}
          </span>
        </div>
      </div>

      {/* Inputs + Receiver Cascade Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        {/* RF Propagation & Link Parameters */}
        <div className="xl:col-span-5 bg-[#111827] border border-slate-800 rounded-md p-3.5 flex flex-col gap-3">
          <h3 className="text-xs font-semibold text-slate-200">
            Transmitter, Propagation &amp; Channel Parameters
          </h3>

          <div className="grid grid-cols-2 gap-3">
            {[
              { label: 'TX Power P_tx (dBm)', key: 'txPowerDbm', step: 1 },
              { label: 'TX Antenna Gain G_tx (dBi)', key: 'txGainDbi', step: 0.5 },
              { label: 'RX Antenna Gain G_rx (dBi)', key: 'rxGainDbi', step: 0.5 },
              { label: 'Carrier Frequency (MHz)', key: 'carrierFreqMhz', step: 10 },
              { label: 'Link Distance d (km)', key: 'distanceKm', step: 0.5 },
              { label: 'Misc / Cable Losses (dB)', key: 'miscLossDb', step: 0.5 },
              { label: 'Channel Bandwidth B (Hz)', key: 'bandwidthHz', step: 1000 },
              { label: 'Noise Temp T (K)', key: 'temperatureK', step: 10 },
            ].map((field) => (
              <label key={field.key} className="flex flex-col gap-1 text-xs">
                <span className="text-slate-400 text-[11px]">{field.label}</span>
                <input
                  type="number"
                  step={field.step}
                  value={input[field.key as keyof LinkBudgetInput] as number}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (!Number.isNaN(val)) {
                      setInput((prev) => ({ ...prev, [field.key]: val }));
                    }
                  }}
                  className="bg-[#0B0F17] border border-slate-700 rounded px-2.5 py-1.5 text-xs font-mono text-slate-100 tabular-nums focus:outline-none focus:border-sky-400"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Multi-Stage Receiver Cascade Table (Friis Formula) */}
        <div className="xl:col-span-7 bg-[#111827] border border-slate-800 rounded-md p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-200">
              Receiver Front-End Cascade (Friis Noise Figure)
            </h3>
            <button
              type="button"
              onClick={addStage}
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-[#0B0F17] border border-slate-700 text-slate-200 hover:border-sky-400 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Stage
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] text-slate-400 font-mono">
                  <th className="py-1.5 px-2">#</th>
                  <th className="py-1.5 px-2">Stage Name</th>
                  <th className="py-1.5 px-2">Gain G_i [dB]</th>
                  <th className="py-1.5 px-2">Noise Fig NF_i [dB]</th>
                  <th className="py-1.5 px-2">NF Contrib</th>
                  <th className="py-1.5 px-2 text-right">Order</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {input.stages.map((stage, idx) => {
                  // Compute individual Friis noise factor contribution for educational clarity
                  let prevGainLin = 1;
                  for (let k = 0; k < idx; k++) {
                    prevGainLin *= Math.pow(10, input.stages[k].gainDb / 10);
                  }
                  const fLin = Math.pow(10, stage.nfDb / 10);
                  const contrib = idx === 0 ? fLin : (fLin - 1) / Math.max(prevGainLin, 1e-12);
                  const contribPct = (contrib / Math.max(result.totalNoiseFactor, 1e-9)) * 100;

                  return (
                    <tr key={stage.id}>
                      <td className="py-2 px-2 font-mono text-slate-400">{idx + 1}</td>
                      <td className="py-2 px-2">
                        <input
                          type="text"
                          value={stage.name}
                          onChange={(e) => updateStage(stage.id, { name: e.target.value })}
                          className="w-full bg-[#0B0F17] border border-slate-800 rounded px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-sky-400"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          step={0.5}
                          value={stage.gainDb}
                          onChange={(e) =>
                            updateStage(stage.id, { gainDb: parseFloat(e.target.value) || 0 })
                          }
                          className="w-20 bg-[#0B0F17] border border-slate-800 rounded px-2 py-1 text-xs font-mono tabular-nums text-emerald-300 focus:outline-none focus:border-sky-400"
                        />
                      </td>
                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          value={stage.nfDb}
                          onChange={(e) =>
                            updateStage(stage.id, {
                              nfDb: Math.max(0, parseFloat(e.target.value) || 0),
                            })
                          }
                          className="w-20 bg-[#0B0F17] border border-slate-800 rounded px-2 py-1 text-xs font-mono tabular-nums text-amber-300 focus:outline-none focus:border-sky-400"
                        />
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] text-slate-300 tabular-nums">
                        {contribPct.toFixed(1)}%
                      </td>
                      <td className="py-2 px-2">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => moveStage(idx, -1)}
                            disabled={idx === 0}
                            aria-label="Move stage earlier"
                            className="p-1 rounded bg-[#0B0F17] border border-slate-800 text-slate-400 hover:text-white disabled:opacity-30"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveStage(idx, 1)}
                            disabled={idx === input.stages.length - 1}
                            aria-label="Move stage later"
                            className="p-1 rounded bg-[#0B0F17] border border-slate-800 text-slate-400 hover:text-white disabled:opacity-30"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeStage(stage.id)}
                            disabled={input.stages.length <= 1}
                            aria-label="Remove stage"
                            className="p-1 rounded bg-[#0B0F17] border border-slate-800 text-slate-400 hover:text-rose-400 disabled:opacity-30"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-slate-400 font-mono">
            Total Receiver Chain Gain: {result.totalGainDb.toFixed(1)} dB · Swap LNA and Mixer using the arrow buttons to verify Friis first-stage dominance.
          </p>
        </div>
      </div>

      {/* Power-Level Cascade Chart */}
      <div className="bg-[#111827] border border-slate-800 rounded-md p-3.5 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-200">
            End-to-End Link Power Cascade (TX Output → Propagation → RX Front-End → Demodulator)
          </h3>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            Demod Input: {result.stageLevelsDbm[result.stageLevelsDbm.length - 1]?.powerDbm.toFixed(1)} dBm
          </span>
        </div>
        <div ref={chartContainerRef} className="w-full">
          <canvas
            ref={chartCanvasRef}
            style={{ width: chartSize.width, height: chartSize.height }}
            className="block"
          />
        </div>
      </div>
    </div>
  );
};
