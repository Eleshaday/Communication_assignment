import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RefreshCw,
  Volume2,
  X,
} from 'lucide-react';
import { ComparisonPlot } from '../components/plots/ComparisonPlot';
import { FrequencyPlot } from '../components/plots/FrequencyPlot';
import { TimeDomainPlot } from '../components/plots/TimeDomainPlot';
import { TRACE_COLORS } from '../components/plots/canvasUtils';
import { measureOccupiedBandwidth } from '../dsp/fft';
import { processAudioThroughTransceiver } from '../dsp/media';
import { runTransceiverPipeline } from '../dsp/pipeline';
import { computeSignalPower, wattsToDbm } from '../dsp/signals';
import { computeEmphasisImprovement } from '../dsp/theory';
import { DEFAULT_SIM_PARAMS, PipelineResult, SIM_FS, SIM_N, SimParams } from '../dsp/types';

interface SignalStoryOverlayProps {
  open: boolean;
  onClose: () => void;
  liveParams: SimParams;
  externalFrame: Float64Array | null;
  audioSamples: Float32Array;
  onApplyParamsToApp: (patch: Partial<SimParams>) => void;
}

interface StoryPreset {
  id: string;
  label: string;
  patch: Partial<SimParams> | null;
}

const STORY_PRESETS: StoryPreset[] = [
  { id: 'current', label: 'Current Active', patch: null },
  {
    id: 'am-overmod',
    label: 'AM Over-Mod μ=1.5',
    patch: {
      ...DEFAULT_SIM_PARAMS,
      sourceType: 'sine',
      scheme: 'AM',
      amModIndex: 1.5,
      amDemodMode: 'envelope',
      awgnEnabled: false,
    },
  },
  {
    id: 'ssb-phase',
    label: 'SSB LO Error 45°',
    patch: {
      ...DEFAULT_SIM_PARAMS,
      sourceType: 'multitone',
      messageFreq: 320,
      messageFreq2: 640,
      scheme: 'SSB-USB',
      loPhaseErrorDeg: 45,
      loFreqOffsetHz: 0,
      awgnEnabled: false,
    },
  },
  {
    id: 'fm-threshold',
    label: 'FM Threshold CNR=6 dB',
    patch: {
      ...DEFAULT_SIM_PARAMS,
      sourceType: 'sine',
      scheme: 'FM',
      carrierFreq: 5120,
      fmBeta: 4.0,
      awgnEnabled: true,
      inputCnrDb: 6.0,
      emphasisEnabled: false,
    },
  },
  {
    id: 'fm-emphasis',
    label: 'FM + Pre-Emphasis',
    patch: {
      ...DEFAULT_SIM_PARAMS,
      sourceType: 'multitone',
      messageFreq: 400,
      messageFreq2: 1200,
      scheme: 'FM',
      carrierFreq: 6000,
      fmBeta: 3.0,
      emphasisEnabled: true,
      emphasisTauUs: 75,
      awgnEnabled: true,
      inputCnrDb: 18.0,
    },
  },
];

interface DeltaMetric {
  label: string;
  value: string;
  detail: string;
  tone?: 'default' | 'good' | 'warn';
}

interface StoryChapter {
  id:
    | 'source'
    | 'preemphasis'
    | 'hilbert'
    | 'modulated'
    | 'channel'
    | 'demodulated'
    | 'deemphasis'
    | 'verdict';
  title: string;
  symbol: string;
  equation: string;
  color: string;
  isBandpass: boolean;
  signal: Float64Array;
  overlayDefault?: Float64Array | null;
  overlayDefaultLabel?: string;
  prevComparableSignal?: Float64Array | null;
  prevLabel?: string;
  deltas: DeltaMetric[];
  diagnosis: { text: string; tone: 'default' | 'good' | 'warn' };
  timeWindowMs: number;
  bwMarkerHz?: number;
}

function formatWatts(w: number): string {
  return w < 0.001 ? `${w.toExponential(2)} W` : `${w.toFixed(3)} W`;
}

function formatPowerDeltaDb(curW: number, prevW: number): string {
  const db = 10 * Math.log10(Math.max(curW, 1e-12) / Math.max(prevW, 1e-12));
  return `${db >= 0 ? '+' : ''}${db.toFixed(2)} dB`;
}

/**
 * Build the dynamic Story chapters strictly matching active parameters and real DSP buffers.
 */
function buildStoryChapters(params: SimParams, pipeline: PipelineResult): StoryChapter[] {
  const { stages, telemetry, fs, effectiveCarrierFreq } = pipeline;
  const chapters: StoryChapter[] = [];

  const showEmphasis = params.scheme === 'FM' && params.emphasisEnabled;
  const isSsb = params.scheme === 'SSB-USB' || params.scheme === 'SSB-LSB';
  const showHilbert = isSsb || params.scheme === 'VSB';
  const isCoherent =
    params.scheme === 'DSB-SC' ||
    showHilbert ||
    (params.scheme === 'AM' && params.amDemodMode === 'coherent');

  const srcPower = computeSignalPower(stages.source);
  const srcBw = measureOccupiedBandwidth(stages.source, fs, undefined, 0.98);
  const emphInfo = computeEmphasisImprovement(
    Math.max(1000, telemetry.messageBwHz),
    params.emphasisTauUs
  );

  // 1. Message Source
  chapters.push({
    id: 'source',
    title: 'Message Source',
    symbol: 'm(t)',
    equation:
      params.sourceType === 'sine'
        ? `m(t) = ${params.messageAmp.toFixed(2)} cos(2π · ${params.messageFreq} t)`
        : params.sourceType === 'multitone'
        ? `m(t) = A_m [a₁cos(2π·${params.messageFreq}t) + a₂cos(2π·${params.messageFreq2 ?? params.messageFreq * 2}t) + ...]`
        : params.sourceType === 'triangle'
        ? `m(t) = Σ (8 / π²h²) cos(2π h · ${params.messageFreq} t), odd h`
        : params.sourceType === 'pulse'
        ? `m(t) = Σ (2 / πk) sin(πk · ${params.pulseDuty.toFixed(2)}) cos(2πk · ${params.messageFreq} t)`
        : params.sourceType === 'audio'
        ? 'm(t) = x_audio(t)  (F_s = 32.768 kHz)'
        : 'Y(t) = 0.299R + 0.587G + 0.114B  (Scanline Luma)',
    color: TRACE_COLORS.original,
    isBandpass: false,
    signal: stages.source,
    deltas: [
      {
        label: 'Baseband Power P_m',
        value: formatWatts(srcPower),
        detail: `${wattsToDbm(srcPower).toFixed(1)} dBm (1 Ω)`,
      },
      {
        label: 'Occupied BW (98%)',
        value: `${srcBw.toFixed(0)} Hz`,
        detail: `Nominal W ≈ ${Math.round(telemetry.messageBwHz)} Hz`,
      },
      {
        label: 'Peak Amplitude',
        value: `${Math.max(...Array.from(stages.source.subarray(0, 512), Math.abs)).toFixed(2)} V`,
        detail: `Source: ${params.sourceType.toUpperCase()}`,
      },
      {
        label: 'Sample Rate / Frame',
        value: `${(fs / 1000).toFixed(2)} kHz`,
        detail: `N = ${stages.source.length} (Δf = 8 Hz)`,
      },
    ],
    diagnosis: {
      text:
        params.sourceType === 'audio' || params.sourceType === 'video'
          ? 'Real media frame loaded into the 4,096-sample baseband buffer. Use the audio controls below or compare side-by-side at the final Verdict slide.'
          : `Clean baseband signal m(t) occupies ~${Math.round(srcBw)} Hz. All subsequent modulation, noise, and filtering stages operate on this exact sample array.`,
      tone: 'default',
    },
    timeWindowMs: 10,
    bwMarkerHz: telemetry.messageBwHz,
  });

  let prevBaseband: Float64Array = stages.source;
  let prevBasebandLabel = 'm(t)';
  let prevBasebandPower = srcPower;

  // 2. Pre-Emphasis (FM + Emphasis ON only)
  if (showEmphasis) {
    const prePower = computeSignalPower(stages.preemphasis);
    const preBw = measureOccupiedBandwidth(stages.preemphasis, fs, undefined, 0.98);
    chapters.push({
      id: 'preemphasis',
      title: 'Pre-Emphasis Filter',
      symbol: 'm_pe(t)',
      equation: `H_pe(f) = (1 + j·f/${(emphInfo.f1Hz / 1000).toFixed(2)}k) / (1 + j·f/12k),  τ = ${params.emphasisTauUs} µs`,
      color: TRACE_COLORS.preemphasis,
      isBandpass: false,
      signal: stages.preemphasis,
      prevComparableSignal: prevBaseband,
      prevLabel: prevBasebandLabel,
      deltas: [
        {
          label: 'Signal Power P_pe',
          value: formatWatts(prePower),
          detail: `${formatPowerDeltaDb(prePower, prevBasebandPower)} vs m(t)`,
        },
        {
          label: 'Corner Frequency f_1',
          value: `${(emphInfo.f1Hz / 1000).toFixed(2)} kHz`,
          detail: `f_1 = 1 / (2π · ${params.emphasisTauUs} µs)`,
        },
        {
          label: 'Occupied BW (98%)',
          value: `${preBw.toFixed(0)} Hz`,
          detail: `HF components boosted`,
        },
        {
          label: 'Expected De-Emph Gain',
          value: `+${emphInfo.improvementDb.toFixed(2)} dB`,
          detail: 'After matched receiver filter',
          tone: 'good',
        },
      ],
      diagnosis: {
        text: `High-frequency content above ${(emphInfo.f1Hz / 1000).toFixed(2)} kHz is boosted before FM modulation so the matched de-emphasis filter can attenuate high-frequency f² discriminator noise.`,
        tone: 'default',
      },
      timeWindowMs: 10,
      bwMarkerHz: telemetry.messageBwHz,
    });
    prevBaseband = stages.preemphasis;
    prevBasebandLabel = 'm_pe(t)';
    prevBasebandPower = prePower;
  }

  // 3. Hilbert Transform / Sideband Shaping (SSB / VSB only)
  if (showHilbert && stages.hilbert) {
    const hPower = computeSignalPower(stages.hilbert);
    const hBw = measureOccupiedBandwidth(stages.hilbert, fs, undefined, 0.98);
    chapters.push({
      id: 'hilbert',
      title: params.scheme === 'VSB' ? 'Hilbert / VSB Sideband Shaping' : 'Hilbert Transform',
      symbol: 'm̂(t) = H{m(t)}',
      equation:
        params.scheme === 'VSB'
          ? 'H_VSB(f_c + f) + H_VSB(f_c − f) = 1  (Vestigial Symmetry)'
          : params.scheme === 'SSB-USB'
          ? 'H(f) = −j·sgn(f)  →  s_USB = ½A_c [m·cos ω_c t − m̂·sin ω_c t]'
          : 'H(f) = −j·sgn(f)  →  s_LSB = ½A_c [m·cos ω_c t + m̂·sin ω_c t]',
      color: TRACE_COLORS.theory,
      isBandpass: false,
      signal: stages.hilbert,
      overlayDefault: prevBaseband,
      overlayDefaultLabel: prevBasebandLabel,
      prevComparableSignal: prevBaseband,
      prevLabel: prevBasebandLabel,
      deltas: [
        {
          label: 'Hilbert Power P_m̂',
          value: formatWatts(hPower),
          detail: `${formatPowerDeltaDb(hPower, prevBasebandPower)} vs ${prevBasebandLabel}`,
          tone: 'good',
        },
        {
          label: 'Phase Shift Applied',
          value: '−90° / +90°',
          detail: 'All positive / negative freqs',
        },
        {
          label: 'Occupied BW (98%)',
          value: `${hBw.toFixed(0)} Hz`,
          detail: 'Unchanged in baseband',
        },
        {
          label: 'RF BW Savings',
          value: params.scheme === 'VSB' ? '~32%' : '50.0%',
          detail: `vs DSB-SC (2W = ${(2 * telemetry.messageBwHz / 1000).toFixed(2)} kHz)`,
          tone: 'good',
        },
      ],
      diagnosis: {
        text: `The frequency-domain Hilbert transform preserves exact signal power while shifting every frequency component by ±90°, allowing destructive cancellation of the ${
          params.scheme === 'SSB-USB' ? 'lower' : params.scheme === 'SSB-LSB' ? 'upper' : 'unwanted'
        } sideband upon modulation.`,
        tone: 'good',
      },
      timeWindowMs: 10,
      bwMarkerHz: telemetry.messageBwHz,
    });
  }

  // 4. Modulated Signal s(t)
  const modPower = computeSignalPower(stages.modulated);
  const modEq =
    params.scheme === 'AM'
      ? `s(t) = ${params.carrierAmp.toFixed(1)} [1 + ${params.amModIndex.toFixed(2)}·m_n(t)] cos(2π·${(effectiveCarrierFreq / 1000).toFixed(2)}k t)`
      : params.scheme === 'DSB-SC'
      ? `s(t) = ${params.carrierAmp.toFixed(1)}·m(t)·cos(2π·${(effectiveCarrierFreq / 1000).toFixed(2)}k t)`
      : params.scheme === 'SSB-USB'
      ? `s(t) = (${(params.carrierAmp / 2).toFixed(2)})[m(t)cos ω_c t − m̂(t)sin ω_c t]`
      : params.scheme === 'SSB-LSB'
      ? `s(t) = (${(params.carrierAmp / 2).toFixed(2)})[m(t)cos ω_c t + m̂(t)sin ω_c t]`
      : params.scheme === 'VSB'
      ? `S(f) = ½A_c [M(f−f_c) + M(f+f_c)] · H_VSB(f)`
      : params.scheme === 'FM'
      ? `s(t) = ${params.carrierAmp.toFixed(1)} cos(2πf_c t + 2πk_f ∫m(τ)dτ),  β = ${params.fmBeta.toFixed(2)}`
      : `s(t) = ${params.carrierAmp.toFixed(1)} cos(2πf_c t + ${params.pmKp.toFixed(1)}·m(t))`;

  chapters.push({
    id: 'modulated',
    title: `Modulated Signal (${params.scheme})`,
    symbol: 's(t)',
    equation: modEq,
    color: TRACE_COLORS.modulated,
    isBandpass: true,
    signal: stages.modulated,
    deltas: [
      {
        label: 'TX Power P_tx',
        value: formatWatts(modPower),
        detail: `${wattsToDbm(modPower).toFixed(1)} dBm (1 Ω)`,
      },
      {
        label: 'Occupied BW (98%)',
        value: `${(telemetry.measuredBwHz / 1000).toFixed(2)} kHz`,
        detail: `Theory B_T: ${(telemetry.theoreticalBwHz / 1000).toFixed(2)} kHz`,
      },
      {
        label: 'Power Efficiency η',
        value: `${telemetry.powerEfficiencyPct.toFixed(1)}%`,
        detail: `Theory: ${telemetry.theoreticalEfficiencyPct.toFixed(1)}%`,
        tone: telemetry.powerEfficiencyPct >= 95 ? 'good' : 'default',
      },
      {
        label: 'Carrier f_c',
        value: `${(effectiveCarrierFreq / 1000).toFixed(2)} kHz`,
        detail: params.scheme === 'FM' ? `Peak Δf = ${(params.fmBeta * params.messageFreq).toFixed(0)} Hz` : `A_c = ${params.carrierAmp.toFixed(1)} V`,
      },
    ],
    diagnosis:
      params.scheme === 'AM' && params.amModIndex > 1.0
        ? {
            text: `Over-modulation active (μ = ${params.amModIndex.toFixed(2)} > 1.0): the envelope drops below zero and undergoes 180° carrier phase reversals.`,
            tone: 'warn',
          }
        : params.scheme === 'FM'
        ? {
            text: `Constant-envelope angle modulation spreads energy across symmetric Bessel sidebands centered at ${(effectiveCarrierFreq / 1000).toFixed(2)} kHz, matching Carson's rule B_T = ${(telemetry.theoreticalBwHz / 1000).toFixed(2)} kHz.`,
            tone: 'default',
          }
        : {
            text: `Spectrum cleanly translated to f_c = ${(effectiveCarrierFreq / 1000).toFixed(2)} kHz with ${telemetry.powerEfficiencyPct.toFixed(1)}% power in information-bearing sidebands.`,
            tone: 'default',
          },
    timeWindowMs: 5,
    bwMarkerHz: telemetry.theoreticalBwHz,
  });

  // 5. Channel Output r(t)
  const chanPower = computeSignalPower(stages.channel);
  chapters.push({
    id: 'channel',
    title: 'Channel Output',
    symbol: 'r(t)',
    equation: params.awgnEnabled
      ? `r(t) = α·s(t) + n(t),  α = ${Math.pow(10, -params.channelAttenDb / 20).toFixed(3)},  CNR = ${params.inputCnrDb.toFixed(1)} dB`
      : `r(t) = α·s(t),  α = ${Math.pow(10, -params.channelAttenDb / 20).toFixed(3)}  (Noiseless)`,
    color: TRACE_COLORS.channel,
    isBandpass: true,
    signal: stages.channel,
    prevComparableSignal: stages.modulated,
    prevLabel: 's(t)',
    deltas: [
      {
        label: 'Received Power P_r',
        value: formatWatts(chanPower),
        detail: `${formatPowerDeltaDb(chanPower, modPower)} vs s(t)`,
      },
      {
        label: 'Attenuation Loss',
        value: `−${params.channelAttenDb.toFixed(0)} dB`,
        detail: params.channelBwEnabled ? `Bandlimited: ${params.channelBwHz} Hz` : 'Wideband channel',
      },
      {
        label: 'Pre-Detection CNR',
        value: params.awgnEnabled ? `${telemetry.preDetectionSnrDb.toFixed(1)} dB` : '∞ dB',
        detail: `Target: ${params.awgnEnabled ? `${params.inputCnrDb.toFixed(1)} dB` : 'Noiseless'}`,
        tone: telemetry.fmThresholdWarning ? 'warn' : 'default',
      },
      {
        label: 'In-Band Noise P_n',
        value: params.awgnEnabled ? formatWatts(telemetry.noisePowerW) : '0.000 W',
        detail: params.awgnEnabled ? `${telemetry.noisePowerDbm.toFixed(1)} dBm` : 'AWGN Off',
      },
    ],
    diagnosis: telemetry.fmThresholdWarning
      ? {
          text: `Below FM threshold (CNR = ${telemetry.preDetectionSnrDb.toFixed(1)} dB < 12 dB): noise spikes can rotate the resultant phasor around the origin, degrading post-detection SNR sharply.`,
          tone: 'warn',
        }
      : params.channelBwEnabled && params.channelBwHz < telemetry.theoreticalBwHz
      ? {
          text: `Channel bandwidth (${(params.channelBwHz / 1000).toFixed(2)} kHz) is narrower than theoretical B_T (${(telemetry.theoreticalBwHz / 1000).toFixed(2)} kHz), clipping outer sidebands.`,
          tone: 'warn',
        }
      : {
          text: params.awgnEnabled
            ? `Calibrated Box-Muller AWGN raises the flat noise floor across the passband to achieve CNR = ${telemetry.preDetectionSnrDb.toFixed(1)} dB inside B_T.`
            : 'Noiseless channel attenuation scales amplitude uniformly without distorting spectral shape.',
          tone: 'default',
        },
    timeWindowMs: 5,
    bwMarkerHz: telemetry.theoreticalBwHz,
  });

  // 6. Demodulator Output y(t)
  const demodPower = computeSignalPower(stages.demodulated);
  const demodBw = measureOccupiedBandwidth(stages.demodulated, fs, undefined, 0.98);
  const demodEq =
    params.scheme === 'AM' && params.amDemodMode === 'envelope'
      ? 'y(t) = LPF{ |r_f(t) + j·r̂_f(t)| } − DC'
      : params.scheme === 'FM'
      ? 'y(t) = (1 / 2πk_f) · d/dt [ arg(z_bb(t)) ]'
      : params.scheme === 'PM'
      ? 'y(t) = (1 / k_p) · unwrap[ arg(z_bb(t)) ]'
      : `y(t) = LPF{ 2·r_f(t)·cos(2π(f_c+${params.loFreqOffsetHz})t + ${params.loPhaseErrorDeg}°) }`;

  // Dynamic diagnostic callout for demodulator stage
  let demodDiag: { text: string; tone: 'default' | 'good' | 'warn' };
  if (params.scheme === 'AM' && params.amModIndex > 1.0 && params.amDemodMode === 'envelope') {
    demodDiag = {
      text: `Over-modulation detected (μ = ${params.amModIndex.toFixed(2)} > 1): phase reversals in s(t) cause envelope clipping and distortion in the non-coherent detector.`,
      tone: 'warn',
    };
  } else if (isCoherent && params.loPhaseErrorDeg > 0) {
    const cosFactor = Math.cos((params.loPhaseErrorDeg * Math.PI) / 180);
    demodDiag = {
      text: `LO phase offset of ${params.loPhaseErrorDeg}° attenuates recovered amplitude by cos(${params.loPhaseErrorDeg}°) = ${cosFactor.toFixed(3)}${
        showHilbert ? ' and mixes quadrature Hilbert distortion H{m(t)} into the output.' : '.'
      }`,
      tone: 'warn',
    };
  } else if (isCoherent && params.loFreqOffsetHz !== 0) {
    demodDiag = {
      text: `LO frequency offset of ${params.loFreqOffsetHz} Hz introduces a slow cosine beating envelope across the recovered waveform.`,
      tone: 'warn',
    };
  } else if (params.scheme === 'FM' && params.awgnEnabled && telemetry.preDetectionSnrDb < 12) {
    demodDiag = {
      text: `Below FM threshold (CNR = ${telemetry.preDetectionSnrDb.toFixed(1)} dB): impulsive phase-click noise spikes dominate the arctangent discriminator output and sharply degrade SNR_o.`,
      tone: 'warn',
    };
  } else {
    demodDiag = {
      text: `Demodulator successfully translates the tuned RF signal back to baseband${
        showEmphasis ? ', ready for de-emphasis noise suppression.' : ' with high fidelity.'
      }`,
      tone: 'good',
    };
  }

  chapters.push({
    id: 'demodulated',
    title:
      params.scheme === 'AM' && params.amDemodMode === 'envelope'
        ? 'Demodulator Output (Envelope)'
        : params.scheme === 'FM'
        ? 'Demodulator Output (FM Discriminator)'
        : params.scheme === 'PM'
        ? 'Demodulator Output (PM Phase Det.)'
        : 'Demodulator Output (Coherent)',
    symbol: 'y(t)',
    equation: demodEq,
    color: TRACE_COLORS.demodulated,
    isBandpass: false,
    signal: stages.demodulated,
    prevComparableSignal: showEmphasis ? stages.preemphasis : stages.source,
    prevLabel: showEmphasis ? 'm_pe(t)' : 'm(t)',
    deltas: [
      {
        label: 'Output Power P_y',
        value: formatWatts(demodPower),
        detail: `${formatPowerDeltaDb(demodPower, srcPower)} vs m(t)`,
      },
      {
        label: 'Occupied BW (98%)',
        value: `${demodBw.toFixed(0)} Hz`,
        detail: `LPF cutoff ≈ ${Math.round(telemetry.messageBwHz * 1.08)} Hz`,
      },
      {
        label: 'LO Phase / Freq Error',
        value: isCoherent ? `${params.loPhaseErrorDeg}° / ${params.loFreqOffsetHz} Hz` : 'N/A',
        detail: isCoherent
          ? `cos(Δφ) = ${Math.cos((params.loPhaseErrorDeg * Math.PI) / 180).toFixed(3)}`
          : 'Non-coherent / angle',
        tone: isCoherent && (params.loPhaseErrorDeg > 0 || params.loFreqOffsetHz !== 0) ? 'warn' : 'default',
      },
      {
        label: 'Measured SNR_o',
        value: `${telemetry.postDetectionSnrDb.toFixed(1)} dB`,
        detail: `Theory: ${telemetry.theoreticalPostSnrDb.toFixed(1)} dB`,
        tone: telemetry.postDetectionSnrDb > 20 ? 'good' : telemetry.postDetectionSnrDb < 10 ? 'warn' : 'default',
      },
    ],
    diagnosis: demodDiag,
    timeWindowMs: 10,
    bwMarkerHz: telemetry.messageBwHz,
  });

  // 7. De-Emphasis (FM + Emphasis ON only)
  if (showEmphasis) {
    const dePower = computeSignalPower(stages.deemphasis);
    const deBw = measureOccupiedBandwidth(stages.deemphasis, fs, undefined, 0.98);
    chapters.push({
      id: 'deemphasis',
      title: 'De-Emphasis Filter',
      symbol: 'm_rec(t)',
      equation: `H_de(f) = 1 / (1 + j·f/${(emphInfo.f1Hz / 1000).toFixed(2)}k),  τ = ${params.emphasisTauUs} µs`,
      color: TRACE_COLORS.recovered,
      isBandpass: false,
      signal: stages.deemphasis,
      prevComparableSignal: stages.demodulated,
      prevLabel: 'y(t)',
      deltas: [
        {
          label: 'Restored Power P_rec',
          value: formatWatts(dePower),
          detail: `${formatPowerDeltaDb(dePower, demodPower)} vs y(t)`,
        },
        {
          label: 'Occupied BW (98%)',
          value: `${deBw.toFixed(0)} Hz`,
          detail: 'Matches source spectrum',
        },
        {
          label: 'HF Noise Suppression',
          value: `+${emphInfo.improvementDb.toFixed(2)} dB`,
          detail: `Above f_1 = ${(emphInfo.f1Hz / 1000).toFixed(2)} kHz`,
          tone: 'good',
        },
        {
          label: 'Final Post-SNR',
          value: `${telemetry.postDetectionSnrDb.toFixed(1)} dB`,
          detail: `Theory: ${telemetry.theoreticalPostSnrDb.toFixed(1)} dB`,
          tone: 'good',
        },
      ],
      diagnosis: {
        text: `The matched de-emphasis filter reverses the pre-emphasis boost to restore flat signal amplitude while flattening FM's triangular high-frequency noise PSD (+${emphInfo.improvementDb.toFixed(2)} dB theoretical gain).`,
        tone: 'good',
      },
      timeWindowMs: 10,
      bwMarkerHz: telemetry.messageBwHz,
    });
  }

  // 8. Verification Verdict (Original vs. Recovered)
  const snrErr = telemetry.postDetectionSnrDb - telemetry.theoreticalPostSnrDb;
  chapters.push({
    id: 'verdict',
    title: 'Verification Verdict',
    symbol: 'm(t) vs m̂(t)',
    equation: 'e(t) = m̂(t) − m(t),   MSE = E[e²(t)],   SNR_o = 10 log₁₀(P_m / P_err)',
    color: TRACE_COLORS.recovered,
    isBandpass: false,
    signal: stages.recovered,
    deltas: [
      {
        label: 'Correlation (r)',
        value: telemetry.correlation.toFixed(4),
        detail: telemetry.correlation > 0.96 ? 'Excellent match' : telemetry.correlation > 0.8 ? 'Moderate fidelity' : 'Severe distortion',
        tone: telemetry.correlation > 0.96 ? 'good' : telemetry.correlation < 0.75 ? 'warn' : 'default',
      },
      {
        label: 'Reconstruction MSE',
        value: telemetry.mse.toExponential(2),
        detail: 'Interior samples (V²)',
      },
      {
        label: 'Measured vs Theory SNR_o',
        value: `${telemetry.postDetectionSnrDb.toFixed(1)} dB`,
        detail: `Theory: ${telemetry.theoreticalPostSnrDb.toFixed(1)} dB (${snrErr >= 0 ? '+' : ''}${snrErr.toFixed(1)})`,
        tone: telemetry.postDetectionSnrDb > 20 ? 'good' : telemetry.postDetectionSnrDb < 10 ? 'warn' : 'default',
      },
      {
        label: 'Bandwidth Check B_T',
        value: `${(telemetry.measuredBwHz / 1000).toFixed(2)} kHz`,
        detail: `Theory: ${(telemetry.theoreticalBwHz / 1000).toFixed(2)} kHz`,
      },
    ],
    diagnosis:
      telemetry.correlation > 0.96
        ? {
            text: `Verified: recovered waveform closely tracks m(t) (r = ${telemetry.correlation.toFixed(4)}, SNR_o = ${telemetry.postDetectionSnrDb.toFixed(1)} dB) across real DSP processing.`,
            tone: 'good',
          }
        : telemetry.correlation < 0.75
        ? {
            text: `Significant distortion detected (r = ${telemetry.correlation.toFixed(4)}). Step back to the Modulator, Channel, or Demodulator slides to pinpoint the impairment.`,
            tone: 'warn',
          }
        : {
            text: `Partial degradation observed (r = ${telemetry.correlation.toFixed(4)}, MSE = ${telemetry.mse.toExponential(2)}) due to active noise, bandlimiting, or LO error.`,
            tone: 'default',
          },
    timeWindowMs: 12.5,
  });

  return chapters;
}

export const SignalStoryOverlay: React.FC<SignalStoryOverlayProps> = ({
  open,
  onClose,
  liveParams,
  externalFrame,
  audioSamples,
  onApplyParamsToApp,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>('current');
  const [storyParams, setStoryParams] = useState<SimParams>(liveParams);
  const [snapshotNonce, setSnapshotNonce] = useState(0);
  const [stepIdx, setStepIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [durationSec, setDurationSec] = useState<3 | 5 | 8>(5);
  const [progress, setProgress] = useState(0);
  const [overlayPrev, setOverlayPrev] = useState(false);
  const [storyAudioMode, setStoryAudioMode] = useState<'original' | 'recovered' | null>(null);

  const lastTickRef = useRef<number | null>(null);
  const progressRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioSrcRef = useRef<AudioBufferSourceNode | null>(null);

  // Snapshot live parameters cleanly whenever the overlay opens
  useEffect(() => {
    if (open) {
      setSelectedPresetId('current');
      setStoryParams(liveParams);
      setStepIdx(0);
      setProgress(0);
      progressRef.current = 0;
      setIsPlaying(true);
      setOverlayPrev(false);
      setStoryAudioMode(null);
      lastTickRef.current = null;
    } else {
      setStoryAudioMode(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Ensure an active audio frame is always available when Audio source is selected
  const effectiveFrame = useMemo(() => {
    if (externalFrame && externalFrame.length >= SIM_N) return externalFrame;
    if (storyParams.sourceType === 'audio' && audioSamples.length >= SIM_N) {
      const slice = new Float64Array(SIM_N);
      for (let i = 0; i < SIM_N; i++) slice[i] = audioSamples[i];
      return slice;
    }
    return externalFrame;
  }, [externalFrame, storyParams.sourceType, audioSamples]);

  // Compute recovered audio buffer lazily only when Audio playback is actually requested in Story Mode
  const storyRecoveredAudio = useMemo(() => {
    if (!open || storyParams.sourceType !== 'audio' || storyAudioMode !== 'recovered') {
      return null;
    }
    return processAudioThroughTransceiver(audioSamples, storyParams, SIM_FS);
  }, [open, storyParams, storyAudioMode, audioSamples]);

  // Self-contained Web Audio playback lifecycle (works regardless of active tab/view)
  useEffect(() => {
    const stopNode = () => {
      if (audioSrcRef.current) {
        try {
          audioSrcRef.current.stop();
          audioSrcRef.current.disconnect();
        } catch {
          // ignore if already stopped
        }
        audioSrcRef.current = null;
      }
    };

    if (!open || storyParams.sourceType !== 'audio' || !storyAudioMode) {
      stopNode();
      return;
    }

    const data =
      storyAudioMode === 'original' ? audioSamples : storyRecoveredAudio ?? audioSamples;
    if (!data || data.length === 0) return;

    stopNode();
    const ctx = audioCtxRef.current ?? new AudioContext();
    audioCtxRef.current = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const audioBuf = ctx.createBuffer(1, data.length, SIM_FS);
    audioBuf.copyToChannel(new Float32Array(data), 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.loop = true;
    src.connect(ctx.destination);
    src.start(0);
    audioSrcRef.current = src;

    return () => stopNode();
  }, [open, storyParams.sourceType, storyAudioMode, audioSamples, storyRecoveredAudio]);

  // Close AudioContext cleanly on unmount
  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  const handleToggleStoryAudio = useCallback((mode: 'original' | 'recovered') => {
    setStoryAudioMode((prev) => (prev === mode ? null : mode));
  }, []);

  // Compute real intermediate DSP buffers for the active snapshot
  const pipeline = useMemo(
    () => runTransceiverPipeline(storyParams, effectiveFrame),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [storyParams, effectiveFrame, snapshotNonce]
  );

  const chapters = useMemo(
    () => buildStoryChapters(storyParams, pipeline),
    [storyParams, pipeline]
  );

  // Clamp step index safely if dynamic chapter count shrinks
  const safeStep = Math.min(stepIdx, Math.max(0, chapters.length - 1));
  const chapter = chapters[safeStep];

  const goToStep = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(chapters.length - 1, idx));
      setStepIdx(clamped);
      setProgress(0);
      progressRef.current = 0;
      lastTickRef.current = null;
    },
    [chapters.length]
  );

  // Auto-advance timer driving ONLY the top progress bar fill (zero waveform morphing)
  useEffect(() => {
    if (!open || !isPlaying) {
      lastTickRef.current = null;
      return;
    }
    let rafId = 0;
    const durMs = durationSec * 1000;

    const tick = (ts: number) => {
      if (lastTickRef.current === null) {
        lastTickRef.current = ts;
      }
      const dt = ts - lastTickRef.current;
      lastTickRef.current = ts;

      const next = progressRef.current + dt / durMs;
      if (next >= 1) {
        if (safeStep < chapters.length - 1) {
          progressRef.current = 0;
          setProgress(0);
          setStepIdx((s) => Math.min(chapters.length - 1, s + 1));
        } else {
          progressRef.current = 1;
          setProgress(1);
          setIsPlaying(false);
          return;
        }
      } else {
        progressRef.current = next;
        setProgress(next);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [open, isPlaying, durationSec, safeStep, chapters.length]);

  // Keyboard shortcuts: Space (Play/Pause), Left/Right (Prev/Next), Esc (Close)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === ' ') {
        e.preventDefault();
        if (safeStep === chapters.length - 1 && progressRef.current >= 0.99 && !isPlaying) {
          goToStep(0);
          setIsPlaying(true);
        } else {
          setIsPlaying((p) => !p);
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToStep(safeStep + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToStep(safeStep - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, safeStep, chapters.length, isPlaying, goToStep]);

  const handleSelectPreset = (preset: StoryPreset) => {
    setSelectedPresetId(preset.id);
    setStoryAudioMode(null);
    if (preset.patch) {
      setStoryParams((prev) => ({ ...prev, ...preset.patch }));
      onApplyParamsToApp(preset.patch);
    } else {
      setStoryParams(liveParams);
    }
    setSnapshotNonce((n) => n + 1);
    goToStep(0);
    setIsPlaying(true);
  };

  const handleRecalculate = () => {
    setStoryAudioMode(null);
    setStoryParams(liveParams);
    setSelectedPresetId('current');
    setSnapshotNonce((n) => n + 1);
    setProgress(0);
    progressRef.current = 0;
    lastTickRef.current = null;
  };

  if (!open || !chapter) return null;

  const canOverlayPrev = Boolean(chapter.prevComparableSignal) && chapter.id !== 'verdict';
  const effectiveOverlay =
    chapter.id === 'hilbert'
      ? overlayPrev
        ? null
        : chapter.overlayDefault ?? null
      : overlayPrev
      ? chapter.prevComparableSignal ?? null
      : null;

  // On Hilbert slide, show m(t) overlay by default unless toggled off; on others, show when toggled ON
  const showOverlayActive =
    chapter.id === 'hilbert' ? !overlayPrev : overlayPrev;
  const overlayLabel =
    chapter.id === 'hilbert' ? chapter.overlayDefaultLabel : chapter.prevLabel;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B0F17] flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Signal Story Mode"
    >
      {/* TOP BAR: Segmented Progress Bar + Header Controls */}
      <div className="bg-[#0F1522] border-b border-slate-800 px-4 pt-3 pb-2.5 flex flex-col gap-2.5 shrink-0">
        {/* Instagram/Snapchat-style Segmented Progress Bar */}
        <div className="flex items-center gap-1.5" role="tablist" aria-label="Story Chapters">
          {chapters.map((ch, idx) => {
            const pct = idx < safeStep ? 100 : idx === safeStep ? progress * 100 : 0;
            return (
              <button
                key={ch.id}
                type="button"
                role="tab"
                aria-selected={idx === safeStep}
                aria-label={`Jump to Step ${idx + 1}: ${ch.title}`}
                onClick={() => goToStep(idx)}
                className="flex-1 group py-1 cursor-pointer focus-visible:outline-none"
              >
                <div className="h-1.5 w-full rounded bg-slate-800 overflow-hidden group-hover:bg-slate-700 transition-colors">
                  <div
                    className="h-full bg-sky-400"
                    style={{ width: `${pct.toFixed(1)}%` }}
                  />
                </div>
                <span
                  className={`hidden md:block text-[10px] font-mono mt-1 truncate text-left transition-colors ${
                    idx === safeStep ? 'text-sky-300 font-semibold' : 'text-slate-500 group-hover:text-slate-300'
                  }`}
                >
                  {idx + 1}. {ch.symbol}
                </span>
              </button>
            );
          })}
        </div>

        {/* Scenario / Live Recalculate + Playback + Close Row */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span className="text-xs font-bold text-slate-100 whitespace-nowrap">
              Signal Story
            </span>
            <span className="text-slate-600 text-xs" aria-hidden="true">
              ·
            </span>
            <div className="flex items-center gap-1 overflow-x-auto">
              {STORY_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSelectPreset(p)}
                  className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors whitespace-nowrap shrink-0 ${
                    selectedPresetId === p.id
                      ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                      : 'bg-[#111827] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleRecalculate}
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-[#111827] border border-slate-700 text-slate-300 hover:border-sky-400 hover:text-sky-200 transition-colors whitespace-nowrap shrink-0"
              title="Re-snapshot live simulator parameters and noise realization"
            >
              <RefreshCw className="w-3 h-3" />
              Live Recalculate
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Duration per slide */}
            <div className="flex items-center bg-[#0B0F17] border border-slate-800 rounded p-0.5">
              {([3, 5, 8] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setDurationSec(sec)}
                  className={`px-2 py-0.5 text-[10px] font-mono rounded transition-colors ${
                    durationSec === sec ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => goToStep(safeStep - 1)}
              disabled={safeStep === 0}
              aria-label="Previous step"
              className="p-1.5 rounded bg-[#111827] border border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white disabled:opacity-35 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (safeStep === chapters.length - 1 && progress >= 0.99 && !isPlaying) {
                  goToStep(0);
                  setIsPlaying(true);
                } else {
                  setIsPlaying((p) => !p);
                }
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-sky-400 text-slate-950 font-semibold text-xs hover:bg-sky-300 transition-colors whitespace-nowrap"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Pause' : safeStep === chapters.length - 1 && progress >= 0.99 ? 'Replay' : 'Play'}
            </button>

            <button
              type="button"
              onClick={() => goToStep(safeStep + 1)}
              disabled={safeStep === chapters.length - 1}
              aria-label="Next step"
              className="p-1.5 rounded bg-[#111827] border border-slate-800 text-slate-300 hover:border-slate-600 hover:text-white disabled:opacity-35 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-[#111827] border border-slate-800 rounded hover:border-slate-600 hover:text-white transition-colors whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              Close / Esc
            </button>
          </div>
        </div>
      </div>

      {/* MAIN MATH-FIRST ENGINEERING SLIDE */}
      <main className="flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-5">
        <div className="max-w-[1380px] mx-auto flex flex-col gap-4">
          {/* Element 1: Header (Step Badge, Stage Name, Exact Formula) */}
          <div className="bg-[#111827] border border-slate-800 rounded-md px-4 py-3 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3 min-w-0 flex-wrap">
              <span className="text-[11px] font-mono text-sky-300 bg-sky-500/15 border border-sky-500/40 rounded px-2 py-0.5 whitespace-nowrap">
                Step {safeStep + 1} of {chapters.length}
              </span>
              <h2 className="text-base font-semibold text-slate-100 whitespace-nowrap">
                {chapter.title}
              </h2>
              <span
                className="text-xs font-mono whitespace-nowrap"
                style={{ color: chapter.color }}
              >
                {chapter.symbol}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="px-3 py-1 rounded bg-[#0B0F17] border border-slate-800 text-xs font-mono text-sky-300 break-words">
                {chapter.equation}
              </div>

              {canOverlayPrev && (
                <button
                  type="button"
                  onClick={() => setOverlayPrev((v) => !v)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                    showOverlayActive
                      ? 'bg-violet-500/15 border-violet-500/50 text-violet-300'
                      : 'bg-[#0B0F17] border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Overlay Previous Stage ({overlayLabel})
                </button>
              )}
            </div>
          </div>

          {/* Element 2: Dual Real-Data Plots (Side-by-Side) */}
          {chapter.id !== 'verdict' ? (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
              <TimeDomainPlot
                key={`${chapter.id}-${storyParams.scheme}`}
                title={`Time Domain — ${chapter.title} (${chapter.symbol})`}
                signal={chapter.signal}
                fs={pipeline.fs}
                traceColor={chapter.color}
                traceLabel={chapter.symbol}
                showEnvelopeOption={chapter.isBandpass}
                overlaySignal={effectiveOverlay}
                overlayColor="#94A3B8"
                overlayLabel={overlayLabel ? `Prev ${overlayLabel}` : undefined}
                defaultWindowMs={chapter.timeWindowMs}
                height={310}
              />
              <FrequencyPlot
                title={`Frequency Domain (FFT / PSD) — ${chapter.title}`}
                signal={chapter.signal}
                fs={pipeline.fs}
                traceColor={chapter.color}
                traceLabel={chapter.symbol}
                theoreticalBwHz={chapter.bwMarkerHz}
                carrierFreqHz={pipeline.effectiveCarrierFreq}
                isBandpassStage={chapter.isBandpass}
                overlaySignal={effectiveOverlay}
                overlayColor="#94A3B8"
                overlayLabel={overlayLabel ? `Prev ${overlayLabel}` : undefined}
                height={310}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
              <ComparisonPlot
                title="Original m(t) vs. Recovered m̂(t) & Residual Error e(t)"
                original={pipeline.stages.source}
                recovered={pipeline.stages.recovered}
                fs={pipeline.fs}
                height={310}
              />
              <FrequencyPlot
                title="Recovered Spectrum vs. Original Source Spectrum"
                signal={pipeline.stages.recovered}
                fs={pipeline.fs}
                traceColor={TRACE_COLORS.recovered}
                traceLabel="Recovered m̂(t)"
                theoreticalBwHz={pipeline.telemetry.messageBwHz}
                overlaySignal={pipeline.stages.source}
                overlayColor={TRACE_COLORS.original}
                overlayLabel="Original m(t)"
                height={310}
              />
            </div>
          )}

          {/* Element 3: "What Changed Here?" Measured Delta Strip */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-slate-400">
              What Changed Here? (Measured directly from DSP stage buffers)
            </span>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              {chapter.deltas.map((d) => (
                <div
                  key={d.label}
                  className="bg-[#111827] border border-slate-800 rounded-md px-3.5 py-2.5 flex flex-col gap-0.5"
                >
                  <span className="text-[10.5px] text-slate-400">{d.label}</span>
                  <span
                    className={`text-base font-mono font-semibold tabular-nums ${
                      d.tone === 'warn'
                        ? 'text-amber-300'
                        : d.tone === 'good'
                        ? 'text-emerald-300'
                        : 'text-slate-100'
                    }`}
                  >
                    {d.value}
                  </span>
                  <span className="text-[10.5px] font-mono text-slate-500 tabular-nums">
                    {d.detail}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Element 4: Diagnostic Theory Callout + Audio/Video Quick Playback */}
          <div
            className={`rounded-md px-4 py-3 border flex items-center justify-between gap-4 flex-wrap ${
              chapter.diagnosis.tone === 'warn'
                ? 'bg-amber-950/30 border-amber-500/40 text-amber-200'
                : chapter.diagnosis.tone === 'good'
                ? 'bg-[#111827] border-emerald-500/40 text-emerald-200'
                : 'bg-[#111827] border-slate-800 text-slate-200'
            }`}
          >
            <p className="text-xs leading-relaxed flex-1 min-w-[260px]">
              <span className="font-semibold mr-1.5">
                {chapter.diagnosis.tone === 'warn'
                  ? 'Diagnostic Alert:'
                  : chapter.diagnosis.tone === 'good'
                  ? 'Theory Verified:'
                  : 'Stage Insight:'}
              </span>
              {chapter.diagnosis.text}
            </p>

            {/* Audio listening buttons on Source and Verdict slides when Audio source is active */}
            {storyParams.sourceType === 'audio' &&
              (chapter.id === 'source' || chapter.id === 'verdict') && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleStoryAudio('original')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                      storyAudioMode === 'original'
                        ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                        : 'bg-[#0B0F17] border-slate-700 text-slate-200 hover:border-sky-400'
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    {storyAudioMode === 'original' ? 'Stop Original' : 'Play Original'}
                  </button>
                  {chapter.id === 'verdict' && (
                    <button
                      type="button"
                      onClick={() => handleToggleStoryAudio('recovered')}
                      className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                        storyAudioMode === 'recovered'
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                          : 'bg-[#0B0F17] border-slate-700 text-slate-200 hover:border-emerald-400'
                      }`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      {storyAudioMode === 'recovered' ? 'Stop Recovered' : 'Play Recovered'}
                    </button>
                  )}
                </div>
              )}

            {/* Video notice on Source and Verdict slides */}
            {storyParams.sourceType === 'video' &&
              (chapter.id === 'source' || chapter.id === 'verdict') && (
                <span className="text-[11px] font-mono text-sky-300 shrink-0">
                  Showing live YUV scanline slice from View D Video Lab
                </span>
              )}
          </div>
        </div>
      </main>

      {/* Subtle Keyboard Hint Footer */}
      <footer className="bg-[#0F1522] border-t border-slate-800 px-4 py-1.5 flex items-center justify-between text-[10.5px] font-mono text-slate-500 shrink-0">
        <span>
          Space: Play/Pause · ← / →: Prev / Next Step · Esc: Exit
        </span>
        <span>
          Real DSP Snapshot · {storyParams.scheme} · F_s = 32.768 kHz · N = 4096
        </span>
      </footer>
    </div>
  );
};
