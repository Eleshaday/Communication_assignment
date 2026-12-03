import { fft, ifft, isPowerOfTwo, nextPowerOfTwo } from './fft';
import { computeSignalPower } from './signals';

/**
 * Deterministic fast PRNG (Mulberry32) so plots remain crisp while editing unrelated controls
 * and can be re-seeded on demand.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Zero-phase FFT bandpass filter with smooth raised-cosine skirt.
 */
export function applyBandpassFilter(
  signal: Float64Array,
  fs: number,
  lowCutHz: number,
  highCutHz: number,
  transitionHz = 80
): Float64Array {
  const origLen = signal.length;
  const n = isPowerOfTwo(origLen) ? origLen : nextPowerOfTwo(origLen);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < origLen; i++) re[i] = signal[i];

  fft(re, im);

  const df = fs / n;
  const half = n >> 1;
  const lo = Math.max(0, lowCutHz);
  const hi = Math.min(fs / 2, highCutHz);
  const tr = Math.max(df * 2, transitionHz);

  for (let k = 0; k < n; k++) {
    const f = k <= half ? k * df : (n - k) * df;
    let gain = 1.0;

    if (f < lo - tr || f > hi + tr) {
      gain = 0.0;
    } else {
      if (f < lo + tr && lo > 0) {
        const x = (f - (lo - tr)) / (2 * tr);
        gain *= 0.5 * (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, x))));
      }
      if (f > hi - tr && hi < fs / 2) {
        const x = ((hi + tr) - f) / (2 * tr);
        gain *= 0.5 * (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, x))));
      }
    }

    re[k] *= gain;
    im[k] *= gain;
  }

  ifft(re, im);
  return re.subarray(0, origLen);
}

export interface ChannelOptions {
  fs: number;
  carrierFreq: number;
  rfBandwidthHz: number;       // Signal transmission bandwidth B_T used for CNR calibration
  attenuationDb: number;       // Channel attenuation (dB)
  awgnEnabled: boolean;
  targetCnrDb: number;         // Pre-detection CNR = P_s / (N_0 * B_T) in dB
  channelBwEnabled: boolean;
  channelBwHz: number;
  seed: number;
}

export interface ChannelResult {
  received: Float64Array;
  attenuatedClean: Float64Array;
  noiseOnly: Float64Array;
  n0OneSided: number;           // One-sided noise PSD N_0 (W/Hz)
  inBandNoisePowerW: number;   // N_0 * B_T (W)
  totalNoisePowerW: number;    // N_0 * (Fs / 2) (W)
  attenuationGain: number;
}

/**
 * Pass modulated waveform through linear attenuation, optional channel bandlimiting,
 * and Box-Muller AWGN calibrated precisely to target pre-detection CNR (dB) inside B_T.
 */
export function applyChannel(
  modulated: Float64Array,
  opts: ChannelOptions
): ChannelResult {
  const n = modulated.length;
  const gain = Math.pow(10, -opts.attenuationDb / 20);

  let clean: Float64Array = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    clean[i] = modulated[i] * gain;
  }

  if (opts.channelBwEnabled && opts.channelBwHz > 100) {
    const halfBw = opts.channelBwHz / 2;
    clean = applyBandpassFilter(
      clean,
      opts.fs,
      Math.max(20, opts.carrierFreq - halfBw),
      Math.min(opts.fs / 2 - 40, opts.carrierFreq + halfBw),
      Math.min(120, opts.channelBwHz * 0.08)
    );
  }

  const sigPower = Math.max(computeSignalPower(clean), 1e-12);
  const noiseOnly = new Float64Array(n);
  const received = new Float64Array(n);

  if (!opts.awgnEnabled) {
    for (let i = 0; i < n; i++) received[i] = clean[i];
    return {
      received,
      attenuatedClean: clean,
      noiseOnly,
      n0OneSided: 0,
      inBandNoisePowerW: 0,
      totalNoisePowerW: 0,
      attenuationGain: gain,
    };
  }

  // Exact CNR calibration inside transmission passband B_T:
  // CNR_lin = P_s / (N_0 * B_T)  =>  N_0 = P_s / (CNR_lin * B_T)
  // Full Nyquist-band white noise variance = N_0 * (Fs / 2)
  const cnrLin = Math.pow(10, opts.targetCnrDb / 10);
  const bt = Math.max(80, Math.min(opts.fs / 2, opts.rfBandwidthHz));
  const inBandNoisePowerW = sigPower / cnrLin;
  const n0OneSided = inBandNoisePowerW / bt;
  const totalNoisePowerW = n0OneSided * (opts.fs / 2);
  const sigma = Math.sqrt(totalNoisePowerW);

  const rand = mulberry32(opts.seed);
  for (let i = 0; i < n; i += 2) {
    const u1 = Math.max(1e-12, rand());
    const u2 = rand();
    const mag = sigma * Math.sqrt(-2.0 * Math.log(u1));
    const theta = 2.0 * Math.PI * u2;
    const z0 = mag * Math.cos(theta);
    const z1 = mag * Math.sin(theta);

    noiseOnly[i] = z0;
    received[i] = clean[i] + z0;
    if (i + 1 < n) {
      noiseOnly[i + 1] = z1;
      received[i + 1] = clean[i + 1] + z1;
    }
  }

  return {
    received,
    attenuatedClean: clean,
    noiseOnly,
    n0OneSided,
    inBandNoisePowerW,
    totalNoisePowerW,
    attenuationGain: gain,
  };
}
