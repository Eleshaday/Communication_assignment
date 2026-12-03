import { fft, ifft, isPowerOfTwo, nextPowerOfTwo } from './fft';
import { hilbertTransform } from './hilbert';
import { ModulationScheme } from './types';

/**
 * First-order FM Pre-Emphasis filter H_pe(f) = (1 + j f/f1) / (1 + j f/f2)
 * where f1 = 1 / (2*pi*tau) and f2 = 12 kHz upper shelf to bound HF gain.
 * Applied in the frequency domain for zero-ringing exact magnitude & phase response.
 */
export function applyPreEmphasis(
  signal: Float64Array,
  fs: number,
  tauUs: number
): Float64Array {
  const origLen = signal.length;
  const n = isPowerOfTwo(origLen) ? origLen : nextPowerOfTwo(origLen);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < origLen; i++) re[i] = signal[i];

  fft(re, im);

  const tauSec = Math.max(5, tauUs) * 1e-6;
  const f1 = 1.0 / (2 * Math.PI * tauSec);
  const f2 = Math.min(fs * 0.42, Math.max(f1 * 6, 12000));
  const df = fs / n;
  const half = n >> 1;

  for (let k = 0; k < n; k++) {
    const f = k <= half ? k * df : (k - n) * df;
    // H(f) = (1 + j*(f/f1)) / (1 + j*(f/f2))
    const a = 1.0;
    const b = f / f1;
    const c = 1.0;
    const d = f / f2;
    const denom = c * c + d * d;
    const hr = (a * c + b * d) / denom;
    const hi = (b * c - a * d) / denom;

    const xr = re[k];
    const xi = im[k];
    re[k] = xr * hr - xi * hi;
    im[k] = xr * hi + xi * hr;
  }

  ifft(re, im);
  return re.subarray(0, origLen);
}

/**
 * Vestigial Sideband (VSB) shaping filter centered at f_c with vestige width f_v.
 * Satisfies Nyquist vestigial symmetry: H_VSB(f_c + f) + H_VSB(f_c - f) = 1.
 */
function applyVsbFilter(
  dsbSignal: Float64Array,
  fs: number,
  fc: number,
  vestigeWidthHz: number
): Float64Array {
  const origLen = dsbSignal.length;
  const n = isPowerOfTwo(origLen) ? origLen : nextPowerOfTwo(origLen);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < origLen; i++) re[i] = dsbSignal[i];

  fft(re, im);

  const df = fs / n;
  const half = n >> 1;
  const fv = Math.max(40, vestigeWidthHz);

  for (let k = 0; k < n; k++) {
    const fAbs = k <= half ? k * df : (n - k) * df;
    const delta = fAbs - fc;
    let gain: number;
    if (delta <= -fv) {
      gain = 0.0;
    } else if (delta >= fv) {
      gain = 1.0;
    } else {
      // Raised-cosine odd-symmetric transition around f_c: 0.5 at delta=0
      gain = 0.5 + 0.5 * Math.sin((Math.PI * delta) / (2 * fv));
    }
    re[k] *= gain;
    im[k] *= gain;
  }

  ifft(re, im);
  return re.subarray(0, origLen);
}

export interface ModulateOptions {
  scheme: ModulationScheme;
  carrierAmp: number;
  carrierFreq: number;
  messageAmp: number;
  messageFreq: number;
  amModIndex: number;
  fmBeta: number;
  pmKp: number;
  fs: number;
}

/**
 * Modulate baseband message m(t) using the selected analog modulation scheme.
 * Follows B.P. Lathi & Haykin conventions strictly.
 */
export function modulateSignal(
  message: Float64Array,
  opts: ModulateOptions
): {
  modulated: Float64Array;
  kfHzPerVolt: number;
  peakDevHz: number;
  normScale: number;
} {
  const n = message.length;
  const out = new Float64Array(n);
  const { scheme, carrierAmp: Ac, carrierFreq: fc, amModIndex: mu, fmBeta: beta, pmKp: kp, fs } = opts;
  const wc = 2 * Math.PI * fc;
  const dt = 1.0 / fs;

  // Determine normalization amplitude for AM (so mu = 1.0 corresponds to 100% modulation at peak |m(t)| = A_m)
  const amRef = Math.max(opts.messageAmp, 1e-6);

  // For FM: delta_f = beta * f_m -> k_f = delta_f / A_m
  const peakDevHz = beta * Math.max(opts.messageFreq, 50);
  const kfHzPerVolt = peakDevHz / amRef;

  if (scheme === 'AM') {
    for (let i = 0; i < n; i++) {
      const mn = message[i] / amRef;
      out[i] = Ac * (1.0 + mu * mn) * Math.cos(wc * i * dt);
    }
  } else if (scheme === 'DSB-SC') {
    for (let i = 0; i < n; i++) {
      out[i] = Ac * message[i] * Math.cos(wc * i * dt);
    }
  } else if (scheme === 'SSB-USB' || scheme === 'SSB-LSB') {
    const mHat = hilbertTransform(message);
    const sign = scheme === 'SSB-USB' ? -1.0 : 1.0;
    const halfAc = 0.5 * Ac;
    for (let i = 0; i < n; i++) {
      const ang = wc * i * dt;
      out[i] = halfAc * (message[i] * Math.cos(ang) + sign * mHat[i] * Math.sin(ang));
    }
  } else if (scheme === 'VSB') {
    const dsb = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      dsb[i] = Ac * message[i] * Math.cos(wc * i * dt);
    }
    const vestigeHz = Math.max(80, 0.35 * opts.messageFreq);
    const vsb = applyVsbFilter(dsb, fs, fc, vestigeHz);
    for (let i = 0; i < n; i++) out[i] = vsb[i];
  } else if (scheme === 'FM') {
    // Trapezoidal numerical integration of m(t) for accurate phase trajectory
    let integral = 0.0;
    const twoPiKf = 2 * Math.PI * kfHzPerVolt;
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        integral += 0.5 * (message[i - 1] + message[i]) * dt;
      }
      const phase = wc * i * dt + twoPiKf * integral;
      out[i] = Ac * Math.cos(phase);
    }
  } else if (scheme === 'PM') {
    for (let i = 0; i < n; i++) {
      const phase = wc * i * dt + kp * message[i];
      out[i] = Ac * Math.cos(phase);
    }
  }

  return {
    modulated: out,
    kfHzPerVolt,
    peakDevHz,
    normScale: amRef,
  };
}
