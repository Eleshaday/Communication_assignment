export const TRACE_COLORS = {
  original: '#38BDF8',    // Sky / Cyan: Original message m(t)
  preemphasis: '#60A5FA', // Light blue: Pre-emphasized
  modulated: '#F59E0B',   // Amber: Modulated TX s(t)
  channel: '#F43F5E',     // Rose: Noisy channel r(t)
  tuner: '#FB923C',       // Orange: RF/IF tuned
  demodulated: '#34D399', // Mint: Raw demodulated
  recovered: '#10B981',   // Emerald: Final recovered output
  theory: '#A78BFA',      // Violet: Analytical / Reference / Hilbert
  error: '#F43F5E',       // Rose: Residual error
  grid: '#1E293B',
  gridZero: '#334155',
  axisText: '#94A3B8',
  titleText: '#E2E8F0',
  bg: '#0D131F',
} as const;

export interface PlotRect {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export interface LegendItem {
  label: string;
  color: string;
  dashed?: boolean;
}

/**
 * Configure a canvas for crisp HiDPI rendering matching its CSS container.
 */
export function setupHiDpiCanvas(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number
): CanvasRenderingContext2D | null {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(100, Math.floor(cssWidth));
  const h = Math.max(100, Math.floor(cssHeight));

  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/**
 * Generate clean human-friendly numeric tick values for an axis range.
 */
export function computeNiceTicks(min: number, max: number, approxCount = 5): number[] {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) return [min];

  const rawStep = span / Math.max(2, approxCount);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const norm = rawStep / mag;
  let step: number;
  if (norm <= 1.5) step = 1 * mag;
  else if (norm <= 3) step = 2 * mag;
  else if (norm <= 7) step = 5 * mag;
  else step = 10 * mag;

  const first = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = first; v <= max + step * 1e-6; v += step) {
    // Eliminate -0.0 floating artifact
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(8)));
    if (ticks.length > 20) break;
  }
  return ticks;
}

export function formatAxisNumber(val: number): string {
  if (Math.abs(val) < 1e-9) return '0';
  if (Math.abs(val) >= 1000) return val.toFixed(0);
  if (Math.abs(val) >= 10) return Number(val.toFixed(1)).toString();
  if (Math.abs(val) >= 1) return Number(val.toFixed(2)).toString();
  return Number(val.toFixed(3)).toString();
}

/**
 * Draw standard engineering coordinate axes, gridlines, ticks, and unit-labeled X/Y axes.
 */
export function drawAxesAndGrid(
  ctx: CanvasRenderingContext2D,
  rect: PlotRect,
  opts: {
    xMin: number;
    xMax: number;
    yMin: number;
    yMax: number;
    xLabel: string;
    yLabel: string;
    xTickCount?: number;
    yTickCount?: number;
  }
): {
  xToPx: (x: number) => number;
  yToPx: (y: number) => number;
  pxToX: (px: number) => number;
  pxToY: (py: number) => number;
} {
  const { xMin, xMax, yMin, yMax, xLabel, yLabel } = opts;
  const xSpan = Math.max(1e-12, xMax - xMin);
  const ySpan = Math.max(1e-12, yMax - yMin);

  const xToPx = (x: number) => rect.left + ((x - xMin) / xSpan) * rect.width;
  const yToPx = (y: number) => rect.bottom - ((y - yMin) / ySpan) * rect.height;
  const pxToX = (px: number) => xMin + ((px - rect.left) / rect.width) * xSpan;
  const pxToY = (py: number) => yMin + ((rect.bottom - py) / rect.height) * ySpan;

  // Plot area fill
  ctx.fillStyle = TRACE_COLORS.bg;
  ctx.fillRect(rect.left, rect.top, rect.width, rect.height);

  const xTicks = computeNiceTicks(xMin, xMax, opts.xTickCount ?? 6);
  const yTicks = computeNiceTicks(yMin, yMax, opts.yTickCount ?? 5);

  ctx.font = '10px "IBM Plex Mono", monospace';
  ctx.textBaseline = 'middle';

  // Vertical gridlines & X ticks
  ctx.textAlign = 'center';
  for (const xt of xTicks) {
    const px = xToPx(xt);
    if (px < rect.left - 1 || px > rect.right + 1) continue;
    ctx.strokeStyle = Math.abs(xt) < 1e-9 ? TRACE_COLORS.gridZero : TRACE_COLORS.grid;
    ctx.lineWidth = Math.abs(xt) < 1e-9 ? 1 : 0.75;
    ctx.beginPath();
    ctx.moveTo(px, rect.top);
    ctx.lineTo(px, rect.bottom);
    ctx.stroke();

    ctx.fillStyle = TRACE_COLORS.axisText;
    ctx.fillText(formatAxisNumber(xt), px, rect.bottom + 12);
  }

  // Horizontal gridlines & Y ticks
  ctx.textAlign = 'right';
  for (const yt of yTicks) {
    const py = yToPx(yt);
    if (py < rect.top - 1 || py > rect.bottom + 1) continue;
    ctx.strokeStyle = Math.abs(yt) < 1e-9 ? TRACE_COLORS.gridZero : TRACE_COLORS.grid;
    ctx.lineWidth = Math.abs(yt) < 1e-9 ? 1 : 0.75;
    ctx.beginPath();
    ctx.moveTo(rect.left, py);
    ctx.lineTo(rect.right, py);
    ctx.stroke();

    ctx.fillStyle = TRACE_COLORS.axisText;
    ctx.fillText(formatAxisNumber(yt), rect.left - 7, py);
  }

  // Outer frame border
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1;
  ctx.strokeRect(rect.left, rect.top, rect.width, rect.height);

  // X Axis Label
  ctx.font = '10.5px "IBM Plex Sans", sans-serif';
  ctx.fillStyle = '#CBD5E1';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText(xLabel, rect.left + rect.width / 2, rect.bottom + 31);

  // Y Axis Label (rotated)
  ctx.save();
  ctx.translate(13, rect.top + rect.height / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#CBD5E1';
  ctx.fillText(yLabel, 0, 0);
  ctx.restore();

  return { xToPx, yToPx, pxToX, pxToY };
}

/**
 * Draw compact horizontal legend inside top-right of plot area.
 */
export function drawLegend(
  ctx: CanvasRenderingContext2D,
  rect: PlotRect,
  items: LegendItem[]
): void {
  if (items.length === 0) return;
  ctx.save();
  ctx.font = '10px "IBM Plex Sans", sans-serif';
  ctx.textBaseline = 'middle';

  const padX = 8;
  const itemGap = 12;
  const lineLen = 14;
  let totalWidth = padX * 2 - itemGap;
  const widths = items.map((it) => ctx.measureText(it.label).width + lineLen + 5);
  for (const w of widths) totalWidth += w + itemGap;

  const boxH = 20;
  const boxX = Math.max(rect.left + 6, rect.right - totalWidth - 6);
  const boxY = rect.top + 6;

  ctx.fillStyle = 'rgba(11, 15, 23, 0.85)';
  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1;
  ctx.fillRect(boxX, boxY, totalWidth, boxH);
  ctx.strokeRect(boxX, boxY, totalWidth, boxH);

  let curX = boxX + padX;
  const midY = boxY + boxH / 2;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    ctx.strokeStyle = item.color;
    ctx.lineWidth = 2;
    ctx.setLineDash(item.dashed ? [4, 3] : []);
    ctx.beginPath();
    ctx.moveTo(curX, midY);
    ctx.lineTo(curX + lineLen, midY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#E2E8F0';
    ctx.textAlign = 'left';
    ctx.fillText(item.label, curX + lineLen + 5, midY);
    curX += widths[i] + itemGap;
  }

  ctx.restore();
}

/**
 * Draw hairline crosshair and coordinate HUD when pointer hovers inside plot rect.
 */
export function drawCrosshair(
  ctx: CanvasRenderingContext2D,
  rect: PlotRect,
  mouse: { x: number; y: number } | null,
  labelText: string | null
): void {
  if (!mouse) return;
  if (
    mouse.x < rect.left ||
    mouse.x > rect.right ||
    mouse.y < rect.top ||
    mouse.y > rect.bottom
  ) {
    return;
  }

  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(mouse.x, rect.top);
  ctx.lineTo(mouse.x, rect.bottom);
  ctx.moveTo(rect.left, mouse.y);
  ctx.lineTo(rect.right, mouse.y);
  ctx.stroke();
  ctx.setLineDash([]);

  if (labelText) {
    ctx.font = '10px "IBM Plex Mono", monospace';
    const textW = ctx.measureText(labelText).width;
    const boxW = textW + 12;
    const boxH = 18;
    const bx = Math.min(rect.right - boxW - 4, rect.left + 6);
    const by = rect.top + 6;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.strokeStyle = '#334155';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeRect(bx, by, boxW, boxH);
    ctx.fillStyle = '#E2E8F0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, bx + 6, by + boxH / 2);
  }
  ctx.restore();
}

/**
 * Scientific calibrated spectrogram colormap (obsidian -> indigo -> cyan -> amber -> white).
 * t in [0, 1].
 */
export function spectrogramColorRgb(t: number): [number, number, number] {
  const c = Math.max(0, Math.min(1, t));
  if (c < 0.25) {
    const k = c / 0.25;
    return [
      Math.round(11 + k * 14),
      Math.round(15 + k * 24),
      Math.round(28 + k * 68),
    ];
  } else if (c < 0.55) {
    const k = (c - 0.25) / 0.3;
    return [
      Math.round(25 - k * 15),
      Math.round(39 + k * 115),
      Math.round(96 + k * 90),
    ];
  } else if (c < 0.82) {
    const k = (c - 0.55) / 0.27;
    return [
      Math.round(10 + k * 235),
      Math.round(154 + k * 42),
      Math.round(186 - k * 165),
    ];
  } else {
    const k = (c - 0.82) / 0.18;
    return [
      Math.round(245 + k * 10),
      Math.round(196 + k * 55),
      Math.round(21 + k * 215),
    ];
  }
}
