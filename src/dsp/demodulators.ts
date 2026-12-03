import { applyBandpassFilter } from './channel';
import { fft, ifft, isPowerOfTwo, nextPowerOfTwo } from './fft';
import { computeHilbert } from './hilbert';
import { ModulationScheme } from './types';

/**
 * Zero-phase FFT low-pass filter with smooth raised-cosine rolloff.
 */
export function applyLowpassFilter(
  signal: Float64Array,
  fs: number,
  cutoffHz: number,
  transitionHz = 60
): Float64Array {
  const origLen = signal.length;
  const n = isPowerOfTwo(origLen) ? origLen : nextPowerOfTwo(origLen);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < origLen; i++) re[i] = signal[i];

  fft(re, im);

  const df = fs / n;
  const half = n >> 1;
  const fc = Math.max(20, Math.min(fs / 2 - 40, cutoffHz));
  const tr = Math.max(df * 2, transitionHz);

  for (let k = 0; k < n; k++) {
    const f = k <= half ? k * df : (n - k) * df;
    let gain = 1.0;
    if (f > fc + tr) {
      gain = 0.0;
    } else if (f > fc - tr) {
      const x = ((fc + tr) - f) / (2 * tr);
      gain = 0.5 * (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, x))));
    }
    re[k] *= gain;
    im[k] *= gain;
  }

  ifft(re, im);
  return re.subarray(0, origLen);
}

/**
 * Complex low-pass filter for complex baseband I/Q signals.
 */
function applyComplexLowpass(
  iSig: Float64Array,
  qSig: Float64Array,
  fs: number,
  cutoffHz: number,
  transitionHz = 80
): { iOut: Float64Array; qOut: Float64Array } {
  const origLen = iSig.length;
  const n = isPowerOfTwo(origLen) ? origLen : nextPowerOfTwo(origLen);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < origLen; i++) {
    re[i] = iSig[i];
    im[i] = qSig[i];
  }

  fft(re, im);

  const df = fs / n;
  const half = n >> 1;
  const fc = Math.max(40, Math.min(fs / 2 - 40, cutoffHz));
  const tr = Math.max(df * 2, transitionHz);

  for (let k = 0; k < n; k++) {
    const f = k <= half ? k * df : (n - k) * df;
    let gain = 1.0;
    if (f > fc + tr) {
      gain = 0.0;
    } else if (f > fc - tr) {
      const x = ((fc + tr) - f) / (2 * tr);
      gain = 0.5 * (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, x))));
    }
    re[k] *= gain;
    im[k] *= gain;
  }

  ifft(re, im);
  return {
    iOut: re.subarray(0, origLen),
    qOut: im.subarray(0, origLen),
  };
}

/**
 * First-order FM De-Emphasis filter H_de(f) = 1 / (1 + j f / f1),
 * exact matched inverse of Pre-Emphasis in the baseband passband.
 */
export function applyDeEmphasis(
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
    // Exact inverse of (1 + j f/f1)/(1 + j f/f2) -> (1 + j f/f2)/(1 + j f/f1)
    // which behaves as 1/(1 + j f/f1) across the entire baseband (f << f2)
    const a = 1.0;
    const b = f / f2;
    const c = 1.0;
    const d = f / f1;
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
 * RF / IF Front-End Bandpass Tuner Filter tailored to the active modulation passband.
 */
export function applyRfIfTunerFilter(
  received: Float64Array,
  fs: number,
  scheme: ModulationScheme,
  fc: number,
  messageBwHz: number,
  rfBwHz: number
): Float64Array {
  let lo: number;
  let hi: number;
  const margin = Math.max(40, messageBwHz * 0.08);

  if (scheme === 'SSB-USB') {
    lo = Math.max(20, fc - 24);
    hi = Math.min(fs / 2 - 40, fc + messageBwHz + margin);
  } else if (scheme === 'SSB-LSB') {
    lo = Math.max(20, fc - messageBwHz - margin);
    hi = Math.min(fs / 2 - 40, fc + 24);
  } else if (scheme === 'VSB') {
    const vestige = Math.max(80, 0.35 * messageBwHz);
    lo = Math.max(20, fc - vestige - margin);
    hi = Math.min(fs / 2 - 40, fc + messageBwHz + margin);
  } else {
    const halfBw = rfBwHz / 2;
    lo = Math.max(20, fc - halfBw - margin);
    hi = Math.min(fs / 2 - 40, fc + halfBw + margin);
  }

  return applyBandpassFilter(received, fs, lo, hi, Math.min(100, Math.max(32, (hi - lo) * 0.05)));
}

export interface DemodulateOptions {
  scheme: ModulationScheme;
  amDemodMode: 'envelope' | 'coherent';
  carrierAmp: number;
  carrierFreq: number;
  messageAmp: number;
  messageBwHz: number;
  rfBwHz: number;
  amModIndex: number;
  kfHzPerVolt: number;
  pmKp: number;
  loPhaseErrorDeg: number;
  loFreqOffsetHz: number;
  attenuationGain: number;
  fs: number;
}

/**
 * Demodulate tuned RF/IF signal back to baseband message estimate.
 */
export function demodulateSignal(
  tuned: Float64Array,
  opts: DemodulateOptions
): Float64Array {
  const n = tuned.length;
  const {
    scheme,
    amDemodMode,
    carrierAmp: Ac,
    carrierFreq: fc,
    messageAmp: Am,
    messageBwHz: W,
    rfBwHz,
    amModIndex: mu,
    kfHzPerVolt,
    pmKp: kp,
    loPhaseErrorDeg,
    loFreqOffsetHz,
    attenuationGain,
    fs,
  } = opts;

  const dt = 1.0 / fs;
  const invGain = 1.0 / Math.max(attenuationGain, 1e-6);
  const lpfCut = Math.min(fs / 2 - 120, Math.max(W * 1.08, 120));
  const lpfTrans = Math.min(120, Math.max(24, W * 0.1));

  // 1. AM Envelope Detector
  if (scheme === 'AM' && amDemodMode === 'envelope') {
    const hilb = computeHilbert(tuned, fs, fc);
    const env = hilb.envelope;
    const filtered = applyLowpassFilter(env, fs, lpfCut, lpfTrans);

    // DC blocking (AC coupling) + AGC scaling back to original message amplitude
    const out = new Float64Array(n);
    const expectedCarrier = Ac * attenuationGain;
    const denom = Math.max(expectedCarrier * Math.max(mu, 1e-4), 1e-6);

    // Measure DC mean to simulate real diode/capacitor DC blocker
    let dc = 0;
    for (let i = 0; i < n; i++) dc += filtered[i];
    dc /= n;

    // When mu <= 1, mean(envelope) = A_c * gain; when mu > 1, envelope folds upward so DC shifts slightly
    const refDc = mu <= 1.0 ? expectedCarrier : dc;
    for (let i = 0; i < n; i++) {
      out[i] = ((filtered[i] - refDc) / denom) * Am;
    }
    return out;
  }

  // 2. Coherent / Synchronous Detector (AM coherent, DSB-SC, SSB-USB, SSB-LSB, VSB)
  if (
    scheme === 'AM' ||
    scheme === 'DSB-SC' ||
    scheme === 'SSB-USB' ||
    scheme === 'SSB-LSB' ||
    scheme === 'VSB'
  ) {
    const phiRad = (loPhaseErrorDeg * Math.PI) / 180;
    const fLo = fc + loFreqOffsetHz;
    const wLo = 2 * Math.PI * fLo;
    const mixed = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      mixed[i] = tuned[i] * 2.0 * Math.cos(wLo * i * dt + phiRad);
    }

    const lpf = applyLowpassFilter(mixed, fs, lpfCut, lpfTrans);
    const out = new Float64Array(n);
    const acEff = Math.max(Ac * attenuationGain, 1e-6);

    if (scheme === 'AM') {
      const denom = Math.max(acEff * Math.max(mu, 1e-4), 1e-6);
      // Remove carrier DC term A_c * gain * cos(phi)
      const dcOffset = acEff * Math.cos(phiRad);
      for (let i = 0; i < n; i++) {
        out[i] = ((lpf[i] - dcOffset) / denom) * Am;
      }
    } else if (scheme === 'DSB-SC') {
      for (let i = 0; i < n; i++) {
        out[i] = lpf[i] / acEff;
      }
    } else if (scheme === 'SSB-USB' || scheme === 'SSB-LSB') {
      // SSB has 0.5*Ac scale in modulator -> multiply by 2/Ac
      for (let i = 0; i < n; i++) {
        out[i] = (2.0 * lpf[i]) / acEff;
      }
    } else if (scheme === 'VSB') {
      // VSB odd-symmetric filter has sum = 1 across carrier -> factor of 2/Ac
      for (let i = 0; i < n; i++) {
        out[i] = (2.0 * lpf[i]) / acEff;
      }
    }
    return out;
  }

  // 3. FM Digital Arctangent / Conjugate Phase-Difference Discriminator
  if (scheme === 'FM') {
    const fLo = fc + loFreqOffsetHz;
    const wLo = 2 * Math.PI * fLo;
    const iRaw = new Float64Array(n);
    const qRaw = new Float64Array(n);

    // Quadrature downconversion to complex baseband
    for (let i = 0; i < n; i++) {
      const ang = wLo * i * dt;
      iRaw[i] = tuned[i] * 2.0 * Math.cos(ang);
      qRaw[i] = -tuned[i] * 2.0 * Math.sin(ang);
    }

    const bbCut = Math.min(fs / 2 - 120, Math.max(rfBwHz * 0.55, W * 1.5));
    const { iOut, qOut } = applyComplexLowpass(iRaw, qRaw, fs, bbCut, Math.min(120, bbCut * 0.1));

    const rawFreq = new Float64Array(n);
    const scale = fs / (2 * Math.PI * Math.max(kfHzPerVolt, 1e-6));

    for (let i = 1; i < n; i++) {
      // Conjugate product z[n] * conj(z[n-1])
      const reProd = iOut[i] * iOut[i - 1] + qOut[i] * qOut[i - 1];
      const imProd = qOut[i] * iOut[i - 1] - iOut[i] * qOut[i - 1];
      const dTheta = Math.atan2(imProd, reProd);
      rawFreq[i] = dTheta * scale;
    }
    rawFreq[0] = rawFreq[1];

    // Baseband post-detection LPF at W
    const lpf = applyLowpassFilter(rawFreq, fs, lpfCut, lpfTrans);
    // Remove tiny DC offset if LO offset = 0
    if (Math.abs(loFreqOffsetHz) < 1e-6) {
      let mean = 0;
      for (let i = 64; i < n - 64; i++) mean += lpf[i];
      mean /= Math.max(1, n - 128);
      for (let i = 0; i < n; i++) lpf[i] -= mean;
    }
    return lpf;
  }

  // 4. PM Phase Detector
  if (scheme === 'PM') {
    const fLo = fc + loFreqOffsetHz;
    const phiRad = (loPhaseErrorDeg * Math.PI) / 180;
    const wLo = 2 * Math.PI * fLo;
    const iRaw = new Float64Array(n);
    const qRaw = new Float64Array(n);

    for (let i = 0; i < n; i++) {
      const ang = wLo * i * dt + phiRad;
      iRaw[i] = tuned[i] * 2.0 * Math.cos(ang);
      qRaw[i] = -tuned[i] * 2.0 * Math.sin(ang);
    }

    const bbCut = Math.min(fs / 2 - 120, Math.max(rfBwHz * 0.55, W * 1.5));
    const { iOut, qOut } = applyComplexLowpass(iRaw, qRaw, fs, bbCut, Math.min(120, bbCut * 0.1));

    const phase = new Float64Array(n);
    let prev = Math.atan2(qOut[0], iOut[0]);
    let offset = 0;
    phase[0] = prev;
    for (let i = 1; i < n; i++) {
      const cur = Math.atan2(qOut[i], iOut[i]);
      let dp = cur - prev;
      while (dp > Math.PI) {
        dp -= 2 * Math.PI;
        offset -= 2 * Math.PI;
      }
      while (dp < -Math.PI) {
        dp += 2 * Math.PI;
        offset += 2 * Math.PI;
      }
      phase[i] = cur + offset;
      prev = cur;
    }

    // Remove DC mean and scale by 1/k_p
    let mean = 0;
    for (let i = 64; i < n - 64; i++) mean += phase[i];
    mean /= Math.max(1, n - 128);

    const scaled = new Float64Array(n);
    const invKp = 1.0 / Math.max(kp, 1e-6);
    for (let i = 0; i < n; i++) {
      scaled[i] = (phase[i] - mean) * invKp;
    }

    return applyLowpassFilter(scaled, fs, lpfCut, lpfTrans);
  }

  // Fallback
  const fallback = new Float64Array(n);
  for (let i = 0; i < n; i++) fallback[i] = tuned[i] * invGain;
  return fallback;
}
