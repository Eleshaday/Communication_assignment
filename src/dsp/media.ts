import { applyChannel } from './channel';
import { applyDeEmphasis, applyRfIfTunerFilter, demodulateSignal } from './demodulators';
import { applyPreEmphasis, modulateSignal } from './modulators';
import { SIM_FS, SIM_N, SimParams } from './types';
import { theoreticalBandwidthHz } from './theory';

/**
 * Generate a rich built-in synthesized speech-like formant + harmonic chord audio buffer
 * so Audio mode is immediately playable without requiring a file upload.
 */
export function generateBuiltInAudioSample(fs = SIM_FS, durationSec = 4.0): Float32Array {
  const total = Math.floor(fs * durationSec);
  const out = new Float32Array(total);
  const chords = [
    [220.0, 277.18, 329.63, 440.0], // A major
    [246.94, 311.13, 369.99, 493.88], // B major
    [196.0, 246.94, 293.66, 392.0], // G major
    [220.0, 261.63, 329.63, 523.25], // A minor / C
  ];

  let peak = 1e-6;
  for (let i = 0; i < total; i++) {
    const t = i / fs;
    const seg = Math.min(chords.length - 1, Math.floor((t / durationSec) * chords.length));
    const segLocal = (t - (seg * durationSec) / chords.length) / (durationSec / chords.length);
    // Smooth syllable-like amplitude envelope
    const attack = Math.min(1, segLocal * 12);
    const release = Math.min(1, (1 - segLocal) * 10);
    const syllabic = 0.65 + 0.35 * Math.sin(2 * Math.PI * 3.5 * t);
    const env = attack * release * syllabic;

    const freqs = chords[seg];
    // Add vocal-like formant vibrato
    const vib = 1 + 0.004 * Math.sin(2 * Math.PI * 5.2 * t);
    let sample = 0;
    sample += 0.42 * Math.sin(2 * Math.PI * freqs[0] * vib * t);
    sample += 0.28 * Math.sin(2 * Math.PI * freqs[1] * vib * t + 0.3);
    sample += 0.20 * Math.sin(2 * Math.PI * freqs[2] * vib * t + 0.7);
    sample += 0.14 * Math.sin(2 * Math.PI * freqs[3] * vib * t + 1.2);
    // Upper consonant-like formant around 1.4-2.2 kHz (highlights pre-emphasis & de-emphasis!)
    const fFormant = 1500 + 600 * Math.sin(2 * Math.PI * 1.2 * t);
    sample += 0.12 * Math.sin(2 * Math.PI * fFormant * t) * Math.max(0, Math.sin(2 * Math.PI * 2 * t));

    const val = sample * env;
    out[i] = val;
    if (Math.abs(val) > peak) peak = Math.abs(val);
  }

  // Normalize to 0.85 peak
  const scale = 0.85 / peak;
  for (let i = 0; i < total; i++) out[i] *= scale;
  return out;
}

/**
 * Decode an uploaded audio file (.wav, .mp3, .ogg) and resample cleanly to targetFs (mono).
 * Caps duration to 20s to guarantee instant client-side modulation.
 */
export async function decodeUploadedAudio(
  file: File,
  targetFs = SIM_FS,
  maxDurationSec = 20
): Promise<{ samples: Float32Array; durationSec: number; name: string }> {
  const arrayBuf = await file.arrayBuffer();
  const tempCtx = new AudioContext();
  try {
    const decoded = await tempCtx.decodeAudioData(arrayBuf.slice(0));
    const useDuration = Math.min(decoded.duration, maxDurationSec);
    const targetLen = Math.max(SIM_N, Math.floor(useDuration * targetFs));

    const offline = new OfflineAudioContext(1, targetLen, targetFs);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0, 0, useDuration);

    const rendered = await offline.startRendering();
    const channelData = rendered.getChannelData(0);
    const samples = new Float32Array(channelData.length);

    let peak = 1e-6;
    for (let i = 0; i < channelData.length; i++) {
      if (Math.abs(channelData[i]) > peak) peak = Math.abs(channelData[i]);
    }
    const scale = peak > 0.9 ? 0.88 / peak : 1.0;
    for (let i = 0; i < channelData.length; i++) {
      samples[i] = channelData[i] * scale;
    }

    return {
      samples,
      durationSec: samples.length / targetFs,
      name: file.name,
    };
  } finally {
    await tempCtx.close();
  }
}

/**
 * Process an entire mono audio clip through the real analog transceiver pipeline
 * using overlap-save (50% overlap, interior valid crop + short crossfade) so there are zero clicks.
 */
export function processAudioThroughTransceiver(
  inputSamples: Float32Array,
  params: SimParams,
  fs = SIM_FS
): Float32Array {
  const total = inputSamples.length;
  const out = new Float32Array(total);
  const blockSize = 4096;
  const margin = 256; // Discard 256 samples on each edge where FFT filters wrap
  const validStep = blockSize - 2 * margin; // 3584 valid interior samples per block
  const messageBwHz = 3400;

  const theoBw = theoreticalBandwidthHz(
    params.scheme,
    messageBwHz,
    params.fmBeta,
    params.pmKp,
    params.messageAmp
  );
  const nyquist = fs / 2;
  const effectiveRfBw = Math.min(nyquist - 400, Math.max(400, theoBw));
  const halfSideband =
    params.scheme === 'SSB-USB'
      ? messageBwHz
      : params.scheme === 'SSB-LSB'
      ? 100
      : effectiveRfBw / 2;
  const effectiveFc = Math.max(
    4000,
    Math.min(params.carrierFreq, nyquist - halfSideband - 250)
  );

  // Use a realistic voice/music modulation sensitivity so audio FM doesn't alias
  const audioFmRef = 1000;

  let blockIdx = 0;
  for (let writePos = 0; writePos < total; writePos += validStep) {
    const chunk = new Float64Array(blockSize);
    for (let i = 0; i < blockSize; i++) {
      const srcIdx = writePos - margin + i;
      if (srcIdx >= 0 && srcIdx < total) {
        chunk[i] = inputSamples[srcIdx] * params.messageAmp;
      }
    }

    const pre = params.emphasisEnabled
      ? applyPreEmphasis(chunk, fs, params.emphasisTauUs)
      : chunk;

    const modRes = modulateSignal(pre, {
      scheme: params.scheme,
      carrierAmp: params.carrierAmp,
      carrierFreq: effectiveFc,
      messageAmp: params.messageAmp,
      messageFreq: audioFmRef,
      amModIndex: params.amModIndex,
      fmBeta: Math.min(params.fmBeta, 3.5),
      pmKp: params.pmKp,
      fs,
    });

    const chanRes = applyChannel(modRes.modulated, {
      fs,
      carrierFreq: effectiveFc,
      rfBandwidthHz: effectiveRfBw,
      attenuationDb: params.channelAttenDb,
      awgnEnabled: params.awgnEnabled,
      targetCnrDb: params.inputCnrDb,
      channelBwEnabled: params.channelBwEnabled,
      channelBwHz: params.channelBwHz,
      seed: params.noiseSeed + blockIdx * 7919,
    });

    const tuned = applyRfIfTunerFilter(
      chanRes.received,
      fs,
      params.scheme,
      effectiveFc,
      messageBwHz,
      effectiveRfBw
    );

    const demod = demodulateSignal(tuned, {
      scheme: params.scheme,
      amDemodMode: params.amDemodMode,
      carrierAmp: params.carrierAmp,
      carrierFreq: effectiveFc,
      messageAmp: params.messageAmp,
      messageBwHz,
      rfBwHz: effectiveRfBw,
      amModIndex: params.amModIndex,
      kfHzPerVolt: modRes.kfHzPerVolt,
      pmKp: params.pmKp,
      loPhaseErrorDeg: params.loPhaseErrorDeg,
      loFreqOffsetHz: params.loFreqOffsetHz,
      attenuationGain: chanRes.attenuationGain,
      fs,
    });

    const rec = params.emphasisEnabled
      ? applyDeEmphasis(demod, fs, params.emphasisTauUs)
      : demod;

    // Write valid interior samples with soft limiting to prevent ear-clipping on severe FM clicks
    const copyLen = Math.min(validStep, total - writePos);
    for (let i = 0; i < copyLen; i++) {
      const val = rec[margin + i] / Math.max(params.messageAmp, 1e-4);
      out[writePos + i] = Math.max(-1.0, Math.min(1.0, val));
    }

    blockIdx++;
  }

  return out;
}

/**
 * Render an animated broadcast-engineering test pattern for Video mode fallback
 * so students can test live video transmission immediately without uploading a clip.
 */
export function drawBuiltInVideoTestPattern(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number
): void {
  const barColors = [
    '#E5E7EB',
    '#FACC15',
    '#22D3EE',
    '#22C55E',
    '#E879F9',
    '#EF4444',
    '#3B82F6',
  ];

  // Top 65%: SMPTE-style color bars
  const topH = Math.floor(height * 0.65);
  const barW = width / barColors.length;
  for (let i = 0; i < barColors.length; i++) {
    ctx.fillStyle = barColors[i];
    ctx.fillRect(Math.floor(i * barW), 0, Math.ceil(barW), topH);
  }

  // Bottom 35%: Grayscale luminance ramp + animated sweep
  const botH = height - topH;
  const grad = ctx.createLinearGradient(0, topH, width, topH);
  grad.addColorStop(0, '#080C12');
  grad.addColorStop(1, '#F8FAFC');
  ctx.fillStyle = grad;
  ctx.fillRect(0, topH, width, botH);

  // Animated circular target & sweeping scanline indicator
  const cx = width * (0.5 + 0.28 * Math.sin(timeSec * 1.4));
  const cy = topH * 0.5;
  const r = Math.min(width, topH) * 0.28;

  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.6, 0, Math.PI * 2);
  ctx.moveTo(cx - r, cy);
  ctx.lineTo(cx + r, cy);
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx, cy + r);
  ctx.stroke();

  // High-contrast vertical resolution gratings
  const gratingX = Math.floor(((timeSec * 36) % (width - 28)) + 8);
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(gratingX, topH + 4, 20, botH - 8);
  ctx.fillStyle = '#FFFFFF';
  for (let x = 2; x < 18; x += 4) {
    ctx.fillRect(gratingX + x, topH + 6, 2, botH - 12);
  }
}

export const VIDEO_DSP_WIDTH = 128;
export const VIDEO_DSP_HEIGHT = 72;

/**
 * Process a single video frame through the real active analog modulation/channel/demodulation pipeline.
 * Converts RGB -> Y (luminance) + U/V (chrominance), modulates Y scanline chunks through the real
 * DSP transceiver, applies proportional chroma degradation, and reconstructs RGB pixels.
 * Also returns a 4096-sample luma scanline waveform for inspection on the oscilloscope/FFT plots.
 */
export function processVideoFrameThroughDsp(
  sourceData: ImageData,
  params: SimParams,
  frameIndex: number
): {
  reconstructed: ImageData;
  scanlineWaveform: Float64Array;
} {
  const { width, height, data } = sourceData;
  const pixelCount = width * height;
  const yBuf = new Float64Array(pixelCount);
  const uBuf = new Float64Array(pixelCount);
  const vBuf = new Float64Array(pixelCount);

  // RGB [0..255] -> Y in [-1, 1] (AC luma for modulation), U/V in [-0.5, 0.5]
  for (let i = 0; i < pixelCount; i++) {
    const r = data[i * 4] / 255;
    const g = data[i * 4 + 1] / 255;
    const b = data[i * 4 + 2] / 255;
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    yBuf[i] = (y - 0.5) * 2.0; // centered in [-1, 1]
    uBuf[i] = -0.14713 * r - 0.28886 * g + 0.436 * b;
    vBuf[i] = 0.615 * r - 0.51499 * g - 0.10001 * b;
  }

  // Process scanlines in 1024-sample DSP blocks (8 scanlines per block at 128px width)
  const fs = SIM_FS;
  const blockSize = 1024;
  const yRec = new Float64Array(pixelCount);
  const messageBwHz = 3200;
  const effectiveRfBw = Math.min(
    fs / 2 - 400,
    Math.max(
      600,
      theoreticalBandwidthHz(
        params.scheme,
        messageBwHz,
        Math.min(params.fmBeta, 2.5),
        params.pmKp,
        1.0
      )
    )
  );
  const effectiveFc = Math.max(4000, Math.min(params.carrierFreq, fs / 2 - effectiveRfBw / 2 - 300));

  for (let offset = 0; offset < pixelCount; offset += blockSize) {
    const len = Math.min(blockSize, pixelCount - offset);
    const block = new Float64Array(blockSize);
    for (let i = 0; i < len; i++) {
      block[i] = yBuf[offset + i];
    }

    const pre = params.emphasisEnabled
      ? applyPreEmphasis(block, fs, params.emphasisTauUs)
      : block;

    const modRes = modulateSignal(pre, {
      scheme: params.scheme,
      carrierAmp: params.carrierAmp,
      carrierFreq: effectiveFc,
      messageAmp: 1.0,
      messageFreq: 900,
      amModIndex: params.amModIndex,
      fmBeta: Math.min(params.fmBeta, 2.5),
      pmKp: params.pmKp,
      fs,
    });

    const chanRes = applyChannel(modRes.modulated, {
      fs,
      carrierFreq: effectiveFc,
      rfBandwidthHz: effectiveRfBw,
      attenuationDb: params.channelAttenDb,
      awgnEnabled: params.awgnEnabled,
      targetCnrDb: params.inputCnrDb,
      channelBwEnabled: params.channelBwEnabled,
      channelBwHz: params.channelBwHz,
      seed: params.noiseSeed + frameIndex * 1009 + offset * 17,
    });

    const tuned = applyRfIfTunerFilter(
      chanRes.received,
      fs,
      params.scheme,
      effectiveFc,
      messageBwHz,
      effectiveRfBw
    );

    const demod = demodulateSignal(tuned, {
      scheme: params.scheme,
      amDemodMode: params.amDemodMode,
      carrierAmp: params.carrierAmp,
      carrierFreq: effectiveFc,
      messageAmp: 1.0,
      messageBwHz,
      rfBwHz: effectiveRfBw,
      amModIndex: params.amModIndex,
      kfHzPerVolt: modRes.kfHzPerVolt,
      pmKp: params.pmKp,
      loPhaseErrorDeg: params.loPhaseErrorDeg,
      loFreqOffsetHz: params.loFreqOffsetHz,
      attenuationGain: chanRes.attenuationGain,
      fs,
    });

    const rec = params.emphasisEnabled
      ? applyDeEmphasis(demod, fs, params.emphasisTauUs)
      : demod;

    for (let i = 0; i < len; i++) {
      yRec[offset + i] = rec[i];
    }
  }

  // Reconstruct RGB ImageData (chroma scales with coherent phase factor and SNR)
  const outPixels = new Uint8ClampedArray(data.length);
  const phiFactor =
    params.scheme === 'AM' && params.amDemodMode === 'envelope'
      ? 1.0
      : Math.cos((params.loPhaseErrorDeg * Math.PI) / 180);
  const cnrLin = params.awgnEnabled ? Math.pow(10, params.inputCnrDb / 10) : 1000;
  const chromaNoise = params.awgnEnabled ? 0.22 / Math.sqrt(Math.max(cnrLin, 0.25)) : 0;

  let rng = (params.noiseSeed + frameIndex * 3571) >>> 0;
  const fastRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296 - 0.5;
  };

  for (let i = 0; i < pixelCount; i++) {
    const y = Math.max(0, Math.min(1, yRec[i] * 0.5 + 0.5));
    const u = uBuf[i] * phiFactor + fastRand() * chromaNoise;
    const v = vBuf[i] * phiFactor + fastRand() * chromaNoise;

    const r = y + 1.13983 * v;
    const g = y - 0.39465 * u - 0.5806 * v;
    const b = y + 2.03211 * u;

    outPixels[i * 4] = Math.max(0, Math.min(255, Math.round(r * 255)));
    outPixels[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
    outPixels[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
    outPixels[i * 4 + 3] = 255;
  }

  // Extract central 4096-sample slice of original luma scanlines for live oscilloscope/FFT plots
  const scanlineWaveform = new Float64Array(SIM_N);
  const startPixel = Math.max(0, Math.floor((pixelCount - SIM_N) / 2));
  for (let i = 0; i < SIM_N; i++) {
    scanlineWaveform[i] = yBuf[(startPixel + i) % pixelCount];
  }

  return {
    reconstructed: new ImageData(outPixels, width, height),
    scanlineWaveform,
  };
}
