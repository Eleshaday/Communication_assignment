import { SimParams } from './types';

/**
 * Create normalized time vector t = [0, 1/Fs, ..., (N-1)/Fs].
 */
export function createTimeVector(n: number, fs: number): Float64Array {
  const t = new Float64Array(n);
  const dt = 1.0 / fs;
  for (let i = 0; i < n; i++) {
    t[i] = i * dt;
  }
  return t;
}

/**
 * Generate baseband message waveform m(t) for synthetic sources.
 * For audio/video sources, externalFrame overrides synthetic generation.
 */
export function generateMessageSignal(
  params: SimParams,
  n: number,
  fs: number,
  externalFrame?: Float64Array | null
): Float64Array {
  if (
    (params.sourceType === 'audio' || params.sourceType === 'video') &&
    externalFrame &&
    externalFrame.length >= n
  ) {
    const out = new Float64Array(n);
    const amp = params.messageAmp;
    for (let i = 0; i < n; i++) {
      out[i] = externalFrame[i] * amp;
    }
    return out;
  }

  const out = new Float64Array(n);
  const fm = params.messageFreq;
  const am = params.messageAmp;
  const duty = Math.min(0.9, Math.max(0.1, params.pulseDuty));

  if (params.sourceType === 'sine') {
    const w = 2 * Math.PI * fm;
    for (let i = 0; i < n; i++) {
      out[i] = am * Math.cos((w * i) / fs);
    }
  } else if (params.sourceType === 'multitone') {
    // Three harmonically clean tones normalized so peak <= A_m
    const f1 = fm;
    const f2 = params.messageFreq2 ?? fm * 2.0;
    const f3 = fm * 3.0;
    let peak = 1e-9;
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      const v =
        0.55 * Math.cos(2 * Math.PI * f1 * t) +
        0.30 * Math.cos(2 * Math.PI * f2 * t + 0.4) +
        0.18 * Math.cos(2 * Math.PI * f3 * t + 1.1);
      out[i] = v;
      if (Math.abs(v) > peak) peak = Math.abs(v);
    }
    const scale = am / peak;
    for (let i = 0; i < n; i++) out[i] *= scale;
  } else if (params.sourceType === 'triangle') {
    // Bandlimited Fourier series (up to 7th odd harmonic) to keep Nyquist clean & authentic
    const maxHarm = Math.min(9, Math.floor((fs * 0.25) / Math.max(fm, 1)));
    let peak = 1e-9;
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      let sum = 0;
      for (let h = 1; h <= maxHarm; h += 2) {
        sum += (8 / (Math.PI * Math.PI * h * h)) * Math.cos(2 * Math.PI * h * fm * t);
      }
      out[i] = sum;
      if (Math.abs(sum) > peak) peak = Math.abs(sum);
    }
    const scale = am / peak;
    for (let i = 0; i < n; i++) out[i] *= scale;
  } else if (params.sourceType === 'pulse') {
    // Bandlimited periodic pulse wave (zero-mean, configurable duty cycle)
    const maxHarm = Math.min(9, Math.floor((fs * 0.25) / Math.max(fm, 1)));
    let peak = 1e-9;
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      let sum = 0;
      for (let k = 1; k <= maxHarm; k++) {
        const coeff = (2 / (Math.PI * k)) * Math.sin(Math.PI * k * duty);
        sum += coeff * Math.cos(2 * Math.PI * k * fm * t);
      }
      out[i] = sum;
      if (Math.abs(sum) > peak) peak = Math.abs(sum);
    }
    const scale = am / peak;
    for (let i = 0; i < n; i++) out[i] *= scale;
  } else {
    // Fallback speech-like composite chord when audio/video frame not yet loaded
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      const env = 0.65 + 0.35 * Math.sin(2 * Math.PI * 6 * t);
      out[i] =
        am *
        env *
        (0.5 * Math.sin(2 * Math.PI * 261.63 * t) +
          0.3 * Math.sin(2 * Math.PI * 523.25 * t) +
          0.2 * Math.sin(2 * Math.PI * 784.0 * t));
    }
  }

  return out;
}

/**
 * Determine effective message baseband bandwidth W (Hz) for filter sizing and theory equations.
 */
export function getMessageBandwidthHz(params: SimParams): number {
  switch (params.sourceType) {
    case 'sine':
      return Math.max(80, params.messageFreq);
    case 'multitone':
      return Math.max(
        240,
        Math.max(params.messageFreq * 3.2, (params.messageFreq2 ?? params.messageFreq * 2.0) * 1.15)
      );
    case 'triangle':
      return Math.min(3600, Math.max(240, params.messageFreq * 5));
    case 'pulse':
      return Math.min(4000, Math.max(240, params.messageFreq * 6));
    case 'audio':
      return 3400; // Standard voice/audio channel bandwidth
    case 'video':
      return 3200; // Scaled scanline luma baseband bandwidth
    default:
      return params.messageFreq;
  }
}

/**
 * Compute mean-square signal power P_x = (1/N) * sum(x[n]^2) in Watts (1 Ohm load).
 */
export function computeSignalPower(signal: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < signal.length; i++) {
    sum += signal[i] * signal[i];
  }
  return sum / Math.max(1, signal.length);
}

/**
 * Convert power in Watts (1 Ohm) to dBm.
 */
export function wattsToDbm(watts: number): number {
  return 10 * Math.log10(Math.max(watts, 1e-15) * 1000);
}

/**
 * Compute reconstruction MSE, Pearson correlation coefficient, and measured Post-Detection SNR (dB).
 * Uses interior slice [margin .. N - margin] to eliminate FFT edge transients.
 */
export function computeReconstructionMetrics(
  original: Float64Array,
  recovered: Float64Array
): {
  mse: number;
  correlation: number;
  measuredSnrDb: number;
} {
  const n = Math.min(original.length, recovered.length);
  const margin = Math.min(128, Math.floor(n * 0.05));
  const start = margin;
  const end = n - margin;
  const len = Math.max(1, end - start);

  let meanOrig = 0;
  let meanRec = 0;
  for (let i = start; i < end; i++) {
    meanOrig += original[i];
    meanRec += recovered[i];
  }
  meanOrig /= len;
  meanRec /= len;

  let sigPower = 0;
  let errPower = 0;
  let numCorr = 0;
  let varOrig = 0;
  let varRec = 0;

  for (let i = start; i < end; i++) {
    const o = original[i];
    const r = recovered[i];
    const e = r - o;
    sigPower += o * o;
    errPower += e * e;

    const do_ = o - meanOrig;
    const dr = r - meanRec;
    numCorr += do_ * dr;
    varOrig += do_ * do_;
    varRec += dr * dr;
  }

  sigPower /= len;
  errPower /= len;

  const mse = errPower;
  const denom = Math.sqrt(varOrig * varRec);
  const correlation = denom > 1e-12 ? Math.max(-1, Math.min(1, numCorr / denom)) : 0;

  // True signal-to-noise-plus-distortion ratio
  const measuredSnrDb = 10 * Math.log10(Math.max(sigPower, 1e-12) / Math.max(errPower, 1e-12));

  return {
    mse,
    correlation,
    measuredSnrDb: Math.min(80, Math.max(-20, measuredSnrDb)),
  };
}
