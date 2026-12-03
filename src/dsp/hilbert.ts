import { fft, ifft, isPowerOfTwo, nextPowerOfTwo } from './fft';

export interface HilbertResult {
  hilbert: Float64Array;       // Imaginary part m_hat(t) = H{x(t)}
  analyticRe: Float64Array;    // Real part x(t)
  analyticIm: Float64Array;    // Imaginary part x_hat(t)
  envelope: Float64Array;      // Instantaneous amplitude |z(t)|
  instPhase: Float64Array;     // Wrapped instantaneous phase arg(z(t)) in [-pi, pi]
  unwrappedPhase: Float64Array;
  instFreqHz: Float64Array;    // Instantaneous frequency (Hz)
  basebandI: Float64Array;     // Complex envelope I(t) relative to carrierFreq
  basebandQ: Float64Array;     // Complex envelope Q(t) relative to carrierFreq
}

/**
 * Exact frequency-domain Hilbert transform and analytic signal z(t) = x(t) + j*H{x(t)}.
 * Multiplies positive frequencies (1..N/2-1) by 2, DC & Nyquist by 1, negative frequencies by 0.
 */
export function computeHilbert(
  signal: Float64Array,
  fs: number,
  carrierFreqHz = 0
): HilbertResult {
  const origLen = signal.length;
  const n = isPowerOfTwo(origLen) ? origLen : nextPowerOfTwo(origLen);

  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < origLen; i++) {
    re[i] = signal[i];
  }

  fft(re, im);

  // Analytic signal spectrum Z[k]
  const half = n >> 1;
  // k = 0 (DC) and k = N/2 (Nyquist) unchanged (* 1)
  for (let k = 1; k < half; k++) {
    re[k] *= 2;
    im[k] *= 2;
  }
  for (let k = half + 1; k < n; k++) {
    re[k] = 0;
    im[k] = 0;
  }

  ifft(re, im);

  const analyticRe = new Float64Array(origLen);
  const analyticIm = new Float64Array(origLen);
  const hilbert = new Float64Array(origLen);
  const envelope = new Float64Array(origLen);
  const instPhase = new Float64Array(origLen);
  const unwrappedPhase = new Float64Array(origLen);
  const instFreqHz = new Float64Array(origLen);
  const basebandI = new Float64Array(origLen);
  const basebandQ = new Float64Array(origLen);

  let unwrapOffset = 0;
  let prevPhase = 0;

  for (let i = 0; i < origLen; i++) {
    const r = re[i];
    const m = im[i];
    analyticRe[i] = r;
    analyticIm[i] = m;
    hilbert[i] = m;
    envelope[i] = Math.hypot(r, m);

    const ph = Math.atan2(m, r);
    instPhase[i] = ph;

    if (i > 0) {
      let dp = ph - prevPhase;
      while (dp > Math.PI) {
        dp -= 2 * Math.PI;
        unwrapOffset -= 2 * Math.PI;
      }
      while (dp < -Math.PI) {
        dp += 2 * Math.PI;
        unwrapOffset += 2 * Math.PI;
      }
      instFreqHz[i] = (dp * fs) / (2 * Math.PI);
    }
    unwrappedPhase[i] = ph + unwrapOffset;
    prevPhase = ph;

    // Complex envelope relative to carrier frequency: z(t) * exp(-j 2*pi*f_c*t)
    if (carrierFreqHz > 0) {
      const ang = (-2 * Math.PI * carrierFreqHz * i) / fs;
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      basebandI[i] = r * c - m * s;
      basebandQ[i] = r * s + m * c;
    } else {
      basebandI[i] = r;
      basebandQ[i] = m;
    }
  }

  if (origLen > 1) {
    instFreqHz[0] = instFreqHz[1];
  }

  return {
    hilbert,
    analyticRe,
    analyticIm,
    envelope,
    instPhase,
    unwrappedPhase,
    instFreqHz,
    basebandI,
    basebandQ,
  };
}

/**
 * Fast helper returning only the Hilbert transform H{x(t)}.
 */
export function hilbertTransform(signal: Float64Array): Float64Array {
  const origLen = signal.length;
  const n = isPowerOfTwo(origLen) ? origLen : nextPowerOfTwo(origLen);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < origLen; i++) {
    re[i] = signal[i];
  }
  fft(re, im);

  const half = n >> 1;
  // H(f) = -j * sgn(f): for positive freqs (1..half-1), (r + j*m)*(-j) = m - j*r
  // for negative freqs (half+1..n-1), (r + j*m)*(+j) = -m + j*r
  re[0] = 0;
  im[0] = 0;
  re[half] = 0;
  im[half] = 0;
  for (let k = 1; k < half; k++) {
    const r = re[k];
    const m = im[k];
    re[k] = m;
    im[k] = -r;
  }
  for (let k = half + 1; k < n; k++) {
    const r = re[k];
    const m = im[k];
    re[k] = -m;
    im[k] = r;
  }

  ifft(re, im);
  return re.subarray(0, origLen);
}
