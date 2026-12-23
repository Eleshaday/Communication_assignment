import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Send, Trash2 } from 'lucide-react';
import { InfoTooltip } from '../components/InfoTooltip';
import { TheoryButton } from '../components/TheoryButton';
import {
  drawAxesAndGrid,
  PlotRect,
  setupHiDpiCanvas,
  TRACE_COLORS,
} from '../components/plots/canvasUtils';
import { CascadeStage, computeLinkBudget, LinkBudgetInput } from '../dsp/theory';

interface LinkBudgetModuleProps {
  onSendCnrToSimulator: (cnrDb: number) => void;
  theoryOpen: boolean;
  onToggleTheory: () => void;
  verifyStagesPatch?: { nonce: number; stages: CascadeStage[] } | null;
}

const DEFAULT_STAGES: CascadeStage[] = [
  { id: 'lna', name: 'Low-Noise Amp (LNA)', gainDb: 18, nfDb: 1.4 },
  { id: 'mixer', name: 'RF Downconv Mixer', gainDb: -6, nfDb: 7.5 },
  { id: 'ifamp', name: 'IF Amplifier', gainDb: 28, nfDb: 4.0 },
];

export const LinkBudgetModule: React.FC<LinkBudgetModuleProps> = ({
  onSendCnrToSimulator,
  theoryOpen,
  onToggleTheory,
  verifyStagesPatch,
}) => {
  const [input, setInput] = useState<LinkBudgetInput>({
    txPowerDbm: 30,
    txGainDbi: 6,
    rxGainDbi: 4,
    carrierFreqMhz: 915,
    distanceKm: 12,
    miscLossDb: 3,
    bandwidthHz: 200000,
    temperatureK: 290,
    requiredCnrDb: 12,
    stages: DEFAULT_STAGES,
  });
  const [appliedNotice, setAppliedNotice] = useState(false);

  const result = useMemo(() => computeLinkBudget(input), [input]);

  useEffect(() => {
    if (verifyStagesPatch) {
      setInput((prev) => ({
        ...prev,
        stages: verifyStagesPatch.stages.map((s) => ({ ...s })),
      }));
    }
  }, [verifyStagesPatch]);

  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartCanvasRef = useRef<HTMLCanvasElement>(null);
  const [chartSize, setChartSize] = useState({ width: 700, height: 265 });

  useEffect(() => {
    const el = chartContainerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 50) setChartSize({ width: w, height: 265 });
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

    ctx.fillStyle = '#111827';
    ctx.fillRect(rect.left - 10, rect.bottom + 2, rect.width + 24, 42);

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.left, rect.top, rect.width, rect.height);
    ctx.clip();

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
    <div className="flex flex-col lg:flex-row flex-1 min-h-0">
      {/* Compact Tab-Specific Sidebar */}
      <aside className="w-full lg:w-[290px] shrink-0 bg-[#0F1522] border-b lg:border-b-0 lg:border-r border-slate-800 p-3 flex flex-col gap-3 lg:overflow-y-auto">
        <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold text-slate-100">Link Budget Parameters</h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                FSPL = 20log₁₀(d) + 20log₁₀(f) + 32.45
              </p>
            </div>
            <TheoryButton active={theoryOpen} onClick={onToggleTheory} />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {[
              { label: 'P_tx (dBm)', key: 'txPowerDbm', step: 1 },
              { label: 'G_tx (dBi)', key: 'txGainDbi', step: 0.5 },
              { label: 'G_rx (dBi)', key: 'rxGainDbi', step: 0.5 },
              { label: 'Freq (MHz)', key: 'carrierFreqMhz', step: 10 },
              { label: 'Dist (km)', key: 'distanceKm', step: 0.5 },
              { label: 'Loss (dB)', key: 'miscLossDb', step: 0.5 },
              { label: 'BW (Hz)', key: 'bandwidthHz', step: 1000 },
              { label: 'Temp (K)', key: 'temperatureK', step: 10 },
            ].map((field) => (
              <label key={field.key} className="flex flex-col gap-1">
                <span className="text-slate-400 text-[10.5px]">{field.label}</span>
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
                  className="bg-[#0B0F17] border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-100 tabular-nums focus:outline-none focus:border-sky-400"
                />
              </label>
            ))}
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-slate-400 text-[10.5px] inline-flex items-center gap-1">
              Required CNR (dB)
              <InfoTooltip text="Minimum CNR needed at the demodulator input to determine receiver sensitivity and link margin." />
            </span>
            <input
              type="number"
              step={0.5}
              value={input.requiredCnrDb}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                if (!Number.isNaN(val)) setInput((prev) => ({ ...prev, requiredCnrDb: val }));
              }}
              className="bg-[#0B0F17] border border-slate-700 rounded px-2 py-1 text-xs font-mono text-slate-100 tabular-nums focus:outline-none focus:border-sky-400"
            />
          </label>

          <button
            type="button"
            onClick={handleSendCnr}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-sky-500 text-slate-950 font-semibold text-xs hover:bg-sky-400 transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            {appliedNotice
              ? `Applied ${Math.max(-5, Math.min(45, result.cnrDb)).toFixed(1)} dB CNR`
              : `Send CNR (${result.cnrDb.toFixed(1)} dB) to Transceiver`}
          </button>
        </div>
      </aside>

      {/* Main Stage */}
      <main className="flex-1 min-w-0 p-3.5 overflow-y-auto flex flex-col gap-3">
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2">
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">FSPL</span>
            <span className="text-sm font-mono font-semibold text-rose-300 tabular-nums">
              {result.fsplDb.toFixed(1)} dB
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">P_rx</span>
            <span className="text-sm font-mono font-semibold text-slate-100 tabular-nums">
              {result.rxPowerDbm.toFixed(1)} dBm
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Cascaded NF</span>
            <span className="text-sm font-mono font-semibold text-amber-300 tabular-nums">
              {result.totalNfDb.toFixed(2)} dB
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Noise Floor</span>
            <span className="text-sm font-mono font-semibold text-slate-100 tabular-nums">
              {result.rxNoiseFloorDbm.toFixed(1)} dBm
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
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Sensitivity</span>
            <span className="text-sm font-mono font-semibold text-sky-300 tabular-nums">
              {result.sensitivityDbm.toFixed(1)} dBm
            </span>
          </div>
          <div className="bg-[#111827] border border-slate-800 rounded-md px-3 py-2">
            <span className="text-[10px] text-slate-400 block">Link Margin</span>
            <span
              className={`text-sm font-mono font-semibold tabular-nums ${
                result.linkMarginDb >= 0 ? 'text-emerald-300' : 'text-rose-400'
              }`}
            >
              {result.linkMarginDb >= 0
                ? `+${result.linkMarginDb.toFixed(1)}`
                : result.linkMarginDb.toFixed(1)}{' '}
              dB
            </span>
          </div>
        </div>

        {/* Power-Level Cascade Chart */}
        <div className="bg-[#111827] border border-slate-800 rounded-md p-3.5 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-xs font-semibold text-slate-200">
              End-to-End Link Power Cascade (TX → Propagation → RX Front-End → Demodulator)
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

        {/* Multi-Stage Receiver Cascade Table (Friis Formula) */}
        <div className="bg-[#111827] border border-slate-800 rounded-md p-3.5 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5">
              Receiver Front-End Cascade — Friis Noise Figure
              <InfoTooltip text="F_total = F_1 + (F_2−1)/G_1 + (F_3−1)/(G_1·G_2). Move the LNA after the mixer to watch total NF jump dramatically." />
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
            Total Receiver Gain: {result.totalGainDb.toFixed(1)} dB · T_e = {result.equivalentNoiseTempK.toFixed(0)} K · kTB = {result.thermalNoiseFloorDbm.toFixed(1)} dBm
          </p>
        </div>
      </main>
    </div>
  );
};
