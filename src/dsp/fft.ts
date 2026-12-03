import { WindowType } from './types';

/**
 * Check if n is a power of two.
 */
export function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

/**
 * Return smallest power of 2 >= n.
 */
export function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/**
 * In-place iterative Radix-2 Cooley-Tukey FFT.
 * re and im must be Float64Arrays of equal power-of-2 length.
 */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n <= 1) return;

  // Bit-reversal permutation
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tmpRe = re[i];
      re[i] = re[j];
      re[j] = tmpRe;
      const tmpIm = im[i];
      im[i] = im[j];
      im[j] = tmpIm;
    }
  }

  // Butterfly stages
  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >> 1;
    const angle = (-2 * Math.PI) / len;
    const wStepRe = Math.cos(angle);
    const wStepIm = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let wRe = 1.0;
      let wIm = 0.0;
      for (let k = 0; k < halfLen; k++) {
        const idx1 = i + k;
        const idx2 = idx1 + halfLen;
        const tRe = wRe * re[idx2] - wIm * im[idx2];
        const tIm = wRe * im[idx2] + wIm * re[idx2];

        re[idx2] = re[idx1] - tRe;
        im[idx2] = im[idx1] - tIm;
        re[idx1] += tRe;
        im[idx1] += tIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }
}

/**
 * In-place Inverse FFT using conjugate symmetry: IFFT(X) = conj(FFT(conj(X))) / N.
 */
export function ifft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 0; i < n; i++) {
    im[i] = -im[i];
  }
  fft(re, im);
  const invN = 1.0 / n;
  for (let i = 0; i < n; i++) {
    re[i] *= invN;
    im[i] = -im[i] * invN;
  }
}

/**
 * Generate window coefficients and coherent/noise gain factors.
 */
export function getWindow(n: number, type: WindowType): {
  coeffs: Float64Array;
  coherentGain: number;
  powerGain: number;
} {
  const coeffs = new Float64Array(n);
  let sum = 0;
  let sumSq = 0;

  for (let i = 0; i < n; i++) {
    let w = 1.0;
    const ratio = i / (n - 1);
    if (type === 'hann') {
      w = 0.5 * (1 - Math.cos(2 * Math.PI * ratio));
    } else if (type === 'hamming') {
      w = 0.54 - 0.46 * Math.cos(2 * Math.PI * ratio);
    } else if (type === 'blackman') {
      w = 0.42 - 0.5 * Math.cos(2 * Math.PI * ratio) + 0.08 * Math.cos(4 * Math.PI * ratio);
    }
    coeffs[i] = w;
    sum += w;
    sumSq += w * w;
  }

  return {
    coeffs,
    coherentGain: sum / n,
    powerGain: sumSq / n,
  };
}

export interface SpectrumResult {
  freqs: Float64Array;       // Hz (0 to Fs/2)
  magLinear: Float64Array;   // Peak amplitude (V)
  magDb: Float64Array;       // 20*log10(magLinear) (dBV)
  phaseRad: Float64Array;    // Phase angle (rad)
  psdLinear: Float64Array;   // One-sided PSD (W/Hz, 1 ohm)
  psdDb: Float64Array;       // 10*log10(psdLinear) (dBW/Hz)
  df: number;
}

/**
 * Compute single-sided magnitude spectrum, phase, and Parseval-calibrated PSD.
 */
export function computeSpectrum(
  signal: Float64Array,
  fs: number,
  windowType: WindowType = 'hann'
): SpectrumResult {
  const n = isPowerOfTwo(signal.length) ? signal.length : nextPowerOfTwo(signal.length);
  const { coeffs, coherentGain, powerGain } = getWindow(signal.length, windowType);

  const re = new Float64Array(n);
  const im = new Float64Array(n);

  for (let i = 0; i < signal.length; i++) {
    re[i] = signal[i] * coeffs[i];
  }

  fft(re, im);

  const half = (n >> 1) + 1;
  const freqs = new Float64Array(half);
  const magLinear = new Float64Array(half);
  const magDb = new Float64Array(half);
  const phaseRad = new Float64Array(half);
  const psdLinear = new Float64Array(half);
  const psdDb = new Float64Array(half);

  const df = fs / n;
  const ampNorm = signal.length * coherentGain;
  const psdNorm = fs * signal.length * powerGain;

  for (let k = 0; k < half; k++) {
    freqs[k] = k * df;
    const r = re[k];
    const m = im[k];
    const rawMag = Math.hypot(r, m);
    const scale = k === 0 || k === n >> 1 ? 1.0 : 2.0;

    const amp = (scale * rawMag) / ampNorm;
    magLinear[k] = amp;
    magDb[k] = 20 * Math.log10(Math.max(amp, 1e-9));
    phaseRad[k] = rawMag > 1e-6 * ampNorm ? Math.atan2(m, r) : 0;

    const psd = (scale * (r * r + m * m)) / psdNorm;
    psdLinear[k] = psd;
    psdDb[k] = 10 * Math.log10(Math.max(psd, 1e-14));
  }

  return { freqs, magLinear, magDb, phaseRad, psdLinear, psdDb, df };
}

export interface AutocorrelationResult {
  lagsMs: Float64Array;
  values: Float64Array;
  normalized: Float64Array;
}

/**
 * Compute linear autocorrelation R_xx(tau) via Wiener-Khinchin theorem:
 * R_xx = IFFT(|FFT(x_padded)|^2) / N
 */
export function computeAutocorrelation(
  signal: Float64Array,
  fs: number,
  maxLagSamples = 512
): AutocorrelationResult {
  const origLen = signal.length;
  const fftLen = nextPowerOfTwo(origLen * 2);

  const re = new Float64Array(fftLen);
  const im = new Float64Array(fftLen);
  for (let i = 0; i < origLen; i++) {
    re[i] = signal[i];
  }

  fft(re, im);

  // Power spectrum |X(f)|^2
  for (let i = 0; i < fftLen; i++) {
    re[i] = re[i] * re[i] + im[i] * im[i];
    im[i] = 0;
  }

  ifft(re, im);

  const clampedLag = Math.min(maxLagSamples, Math.floor(origLen / 2));
  const totalOut = clampedLag * 2 + 1;
  const lagsMs = new Float64Array(totalOut);
  const values = new Float64Array(totalOut);
  const normalized = new Float64Array(totalOut);

  const r0 = Math.max(re[0] / origLen, 1e-12);

  for (let lag = -clampedLag; lag <= clampedLag; lag++) {
    const outIdx = lag + clampedLag;
    lagsMs[outIdx] = (lag / fs) * 1000;
    const srcIdx = lag >= 0 ? lag : fftLen + lag;
    const val = re[srcIdx] / origLen;
    values[outIdx] = val;
    normalized[outIdx] = val / r0;
  }

  return { lagsMs, values, normalized };
}

/**
 * Measure 98%-power occupied bandwidth of a real signal from its single-sided PSD.
 * Centered around centerFreqHz if provided, or across [0, Fs/2] for baseband.
 */
export function measureOccupiedBandwidth(
  signal: Float64Array,
  fs: number,
  centerFreqHz?: number,
  powerFraction = 0.98
): number {
  const spec = computeSpectrum(signal, fs, 'hann');
  const { freqs, psdLinear, df } = spec;

  if (centerFreqHz === undefined || centerFreqHz <= 0) {
    // Baseband signal: accumulate from DC upward
    let totalPower = 0;
    for (let i = 0; i < psdLinear.length; i++) totalPower += psdLinear[i] * df;
    if (totalPower <= 1e-15) return 0;

    let acc = 0;
    for (let i = 0; i < psdLinear.length; i++) {
      acc += psdLinear[i] * df;
      if (acc >= totalPower * powerFraction) {
        return freqs[i];
      }
    }
    return freqs[freqs.length - 1];
  }

  // Bandpass signal: accumulate symmetrically around centerFreqHz
  const centerBin = Math.round(centerFreqHz / df);
  let totalPower = 0;
  // Ignore DC / ultra-low bins below 20 Hz for bandpass measurement
  const minBin = Math.max(1, Math.round(40 / df));
  for (let i = minBin; i < psdLinear.length; i++) {
    totalPower += psdLinear[i] * df;
  }
  if (totalPower <= 1e-15) return 0;

  let acc = psdLinear[Math.min(Math.max(centerBin, minBin), psdLinear.length - 1)] * df;
  let offset = 1;
  while (acc < totalPower * powerFraction && (centerBin - offset >= minBin || centerBin + offset < psdLinear.length)) {
    if (centerBin - offset >= minBin) acc += psdLinear[centerBin - offset] * df;
    if (centerBin + offset < psdLinear.length) acc += psdLinear[centerBin + offset] * df;
    offset++;
  }
  return 2 * offset * df;
}

/**
 * Compute single STFT magnitude frame (in dB) for waterfall display.
 */
export function computeStftSlice(
  signal: Float64Array,
  startIdx: number,
  fftSize: number
): Float64Array {
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  const { coeffs, coherentGain } = getWindow(fftSize, 'hann');

  for (let i = 0; i < fftSize; i++) {
    const idx = (startIdx + i) % signal.length;
    re[i] = signal[idx] * coeffs[i];
  }
  fft(re, im);

  const half = (fftSize >> 1) + 1;
  const out = new Float64Array(half);
  const norm = fftSize * coherentGain;

  for (let k = 0; k < half; k++) {
    const scale = k === 0 || k === fftSize >> 1 ? 1.0 : 2.0;
    const amp = (scale * Math.hypot(re[k], im[k])) / norm;
    out[k] = 20 * Math.log10(Math.max(amp, 1e-6));
  }
  return out;
}
