import { DEFAULT_SIM_PARAMS, LabTabId, SimParams } from '../dsp/types';
import type { TransceiverViewId } from '../modules/TransceiverModule';
import type { SuperhetConfig } from '../modules/SuperhetModule';
import type { CascadeStage, LinkBudgetInput } from '../dsp/theory';

export type TheoryNoteId =
  | 'am'
  | 'dsb-sc'
  | 'ssb'
  | 'vsb'
  | 'fm'
  | 'pm'
  | 'transforms'
  | 'bessel'
  | 'superhet'
  | 'snr'
  | 'linkbudget';

export interface TheoryEquation {
  label?: string;
  formula: string;
}

export interface TheorySubBlock {
  id: string;
  title: string;
  summary: string;
  equation: string;
  note: string;
}

export interface TheoryVerifyAction {
  label: string;
  paramsPatch?: Partial<SimParams>;
  superhetPatch?: Partial<SuperhetConfig>;
  linkBudgetPatch?: Partial<LinkBudgetInput>;
  /** Custom stage ordering demo for Link Budget Friis comparison */
  swapLinkBudgetStages?: CascadeStage[];
}

export interface TheoryNote {
  id: TheoryNoteId;
  sectionName: string;
  physical: string;
  equations: TheoryEquation[];
  tradeoffs: string[];
  verifyPoints: string[];
  verifyAction: TheoryVerifyAction;
  realWorld: string;
}

export interface ResolvedTheory {
  note: TheoryNote;
  subBlocks: TheorySubBlock[];
}

/**
 * Pure communication systems theory notes (B.P. Lathi / Haykin & Moher conventions).
 * Strictly free of software or programming terminology.
 */
export const THEORY_NOTES: Record<TheoryNoteId, TheoryNote> = {
  am: {
    id: 'am',
    sectionName: 'AM (DSB-LC)',
    physical:
      'In conventional Amplitude Modulation, a strong unmodulated carrier is added to the message-weighted carrier so the composite signal envelope stays strictly positive and traces the exact shape of m(t). Because the carrier carries the polarity reference, a simple diode-capacitor envelope detector can recover the message without knowing the carrier phase.',
    equations: [
      { label: 'Transmitted Signal', formula: 's(t) = A_c [1 + μ · m_n(t)] cos(2π f_c t)' },
      { label: 'Bandwidth & Efficiency', formula: 'B_T = 2W,   η = μ² / (2 + μ²)   (tone, ≤ 33.3%)' },
      { label: 'Over-Modulation Rule', formula: 'μ ≤ 1.0  (no phase reversal in envelope)' },
    ],
    tradeoffs: [
      'Low power efficiency: at least two-thirds of total transmitted power sits in the constant carrier (for a single tone at μ = 1).',
      'Occupies twice the message bandwidth (B_T = 2W) because identical upper and lower sidebands are both transmitted.',
      'Receiver simplicity is the major payoff: inexpensive non-coherent envelope detectors work well at high carrier-to-noise ratios.',
    ],
    verifyPoints: [
      'Raise Modulation Index (μ) past 1.0 with Envelope detection active: watch the modulated envelope cross zero with 180° carrier phase flips and fold upward in the recovered output.',
      'Switch AM Demodulator between Envelope and Coherent while μ = 1.4 to see how synchronous multiplication recovers the undistorted message even during over-modulation.',
      'Watch Measured Efficiency (η) climb toward 33.3% as μ approaches 1.0 for a single sinusoid.',
    ],
    verifyAction: {
      label: 'Verify Now',
      paramsPatch: {
        ...DEFAULT_SIM_PARAMS,
        sourceType: 'sine',
        scheme: 'AM',
        amModIndex: 1.4,
        amDemodMode: 'envelope',
        awgnEnabled: false,
      },
    },
    realWorld: 'Standard medium-wave AM broadcast radio (535–1705 kHz) and VHF aviation voice communications (118–137 MHz).',
  },

  'dsb-sc': {
    id: 'dsb-sc',
    sectionName: 'DSB-SC',
    physical:
      'Double-Sideband Suppressed-Carrier removes the wasted carrier term and multiplies the baseband message directly with the RF cosine. Whenever m(t) crosses zero, the carrier flips phase by 180°, so the message information lives in both the amplitude and the sign of the carrier rather than its positive envelope alone.',
    equations: [
      { label: 'Transmitted Signal', formula: 's(t) = A_c · m(t) cos(2π f_c t)' },
      { label: 'Spectrum', formula: 'S(f) = ½ A_c [M(f − f_c) + M(f + f_c)]' },
      { label: 'Bandwidth & Efficiency', formula: 'B_T = 2W,   η = 100%,   SNR_o / CNR = 2' },
    ],
    tradeoffs: [
      '100% power efficiency: every watt of transmitted power goes into the information-bearing sidebands rather than an unmodulated carrier.',
      'Still requires twice the message bandwidth (B_T = 2W), sending redundant upper and lower sidebands.',
      'Requires a phase- and frequency-locked coherent local oscillator at the receiver; an envelope detector would rectify and distort the signal.',
    ],
    verifyPoints: [
      'Inspect the Frequency Spectrum: confirm there is no discrete carrier spike at f_c—only symmetric upper and lower sidebands separated by 2f_m.',
      'Observe the Time Domain plot at message zero-crossings to spot the 180° carrier phase reversals.',
      'Adjust LO Phase Error (Δφ) away from 0° and watch the recovered amplitude shrink directly by cos(Δφ).',
    ],
    verifyAction: {
      label: 'Verify Now',
      paramsPatch: {
        ...DEFAULT_SIM_PARAMS,
        sourceType: 'sine',
        scheme: 'DSB-SC',
        loPhaseErrorDeg: 45,
        loFreqOffsetHz: 0,
        awgnEnabled: false,
      },
    },
    realWorld: 'Stereo difference (L − R) subcarrier in FM broadcast and analog color difference signals (I/Q or U/V) in television.',
  },

  ssb: {
    id: 'ssb',
    sectionName: 'SSB-USB / SSB-LSB',
    physical:
      'Because a real message has Hermitian-symmetric spectrum, either sideband alone contains the entire message. Single-Sideband uses the Hilbert transform—a 90° phase shifter across all frequencies—to cancel one sideband constructively in the time domain while preserving the other.',
    equations: [
      { label: 'Phasing-Method Signal', formula: 's_SSB(t) = ½ A_c [m(t) cos(2πf_c t) ∓ m̂(t) sin(2πf_c t)]' },
      { label: 'Hilbert Transform', formula: 'H(f) = −j · sgn(f),   m̂(t) = H{m(t)}' },
      { label: 'Bandwidth & Efficiency', formula: 'B_T = W,   η = 100%,   SNR_o = CNR (same S/N_0)' },
    ],
    tradeoffs: [
      'Maximum spectral efficiency: cuts required RF bandwidth in half (B_T = W) compared with AM and DSB-SC.',
      '100% power efficiency with zero wasted carrier and no redundant sideband energy.',
      'Most demanding receiver: demands sharp filtering or accurate broadband 90° phasing plus coherent demodulation; even slight LO phase errors distort multi-tone waveshapes.',
    ],
    verifyPoints: [
      'Compare the Occupied Bandwidth readout and spectrum plot with DSB-SC: only the upper (or lower) sideband remains, halving B_T to W.',
      'Switch between USB and LSB to observe the surviving sideband mirror across f_c.',
      'With a Multi-Tone input and LO Phase Error at 45°, notice the recovered waveform distorts (not just scales) because Hilbert quadrature terms leak into the output.',
    ],
    verifyAction: {
      label: 'Verify Now',
      paramsPatch: {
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
    realWorld: 'Long-range HF maritime and aviation voice links, amateur radio DXing, and legacy analog frequency-division telephony.',
  },

  vsb: {
    id: 'vsb',
    sectionName: 'VSB',
    physical:
      'Sharp brick-wall filtering at f_c is physically impossible when a message contains strong DC or very low-frequency components (such as video brightness). Vestigial-Sideband relaxes the filter roll-off by keeping a small shaped vestige of the unwanted sideband and trimming the main sideband symmetrically so both halves add back to unity upon coherent detection.',
    equations: [
      { label: 'Vestigial Symmetry', formula: 'H_VSB(f_c + f) + H_VSB(f_c − f) = 1   for |f| ≤ f_v' },
      { label: 'Bandwidth', formula: 'B_T = W + f_v   (typically 1.1W to 1.35W)' },
      { label: 'Coherent Output', formula: 'y(t) = LPF{ 2 s_VSB(t) cos(2πf_c t) } ∝ m(t)' },
    ],
    tradeoffs: [
      'Preserves low-frequency and DC message content cleanly without requiring unattainable ideal high-pass sideband filters.',
      'Uses only slightly more bandwidth than SSB (W + f_v) while staying far more compact than DSB-SC (2W).',
      'Requires coherent detection to combine the partial vestiges cleanly; adding a carrier enables simpler envelope detection at a modest power cost.',
    ],
    verifyPoints: [
      'Inspect the Frequency Spectrum around f_c: notice the smooth, asymmetric transition slope keeping a small vestige of the lower sideband.',
      'Check Occupied Bandwidth versus DSB-SC and SSB: VSB sits cleanly between W and 2W.',
      'Switch to a Pulse / Square or Multi-Tone source and confirm low-frequency flat tops recover cleanly with minimal ringing.',
    ],
    verifyAction: {
      label: 'Verify Now',
      paramsPatch: {
        ...DEFAULT_SIM_PARAMS,
        sourceType: 'pulse',
        messageFreq: 320,
        pulseDuty: 0.5,
        scheme: 'VSB',
        loPhaseErrorDeg: 0,
        loFreqOffsetHz: 0,
        awgnEnabled: false,
      },
    },
    realWorld: 'Legacy analog broadcast television (NTSC/PAL) video carriers and modern digital TV 8-VSB (ATSC) transmission.',
  },

  fm: {
    id: 'fm',
    sectionName: 'FM',
    physical:
      'Frequency Modulation encodes the message in the instantaneous frequency deviation around f_c rather than in signal amplitude. Because the carrier envelope remains strictly constant, amplitude noise and nonlinear power-amplifier saturation do not directly corrupt the transmitted information.',
    equations: [
      { label: 'FM Waveform', formula: 's(t) = A_c cos[ 2πf_c t + 2π k_f ∫ m(τ) dτ ]' },
      { label: 'Modulation Index', formula: 'β = Δf / W,   Δf = k_f · max|m(t)|' },
      { label: "Carson's Rule & SNR", formula: 'B_T ≈ 2(β + 1)W,   SNR_o / CNR = 3 β² (β + 1)  (above threshold)' },
    ],
    tradeoffs: [
      'Trades extra RF bandwidth for strong wideband noise immunity: post-detection SNR grows quadratically with β above the FM threshold.',
      'Constant envelope allows power-efficient Class-C/nonlinear RF amplifiers and hard-limiting receivers.',
      'Exhibits a sharp threshold effect around 10–13 dB CNR where noise spikes rapidly overwhelm the discriminator.',
    ],
    verifyPoints: [
      'Increase Modulation Index (β) and watch the Time Domain waveform compress/stretch in frequency while its peak envelope stays perfectly flat.',
      'Check the Frequency Spectrum to verify sideband energy spreading outward to Carson’s Rule width 2(β + 1)W.',
      'Open Phasor & Waterfall view to see the signal vector sweep continuously around a fixed-radius circle.',
    ],
    verifyAction: {
      label: 'Verify Now',
      paramsPatch: {
        ...DEFAULT_SIM_PARAMS,
        sourceType: 'sine',
        messageFreq: 320,
        carrierFreq: 6000,
        scheme: 'FM',
        fmBeta: 3.5,
        emphasisEnabled: false,
        awgnEnabled: false,
      },
    },
    realWorld: 'Commercial VHF FM broadcast radio (88–108 MHz), analog two-way land mobile radio, and legacy analog satellite TV links.',
  },

  pm: {
    id: 'pm',
    sectionName: 'PM',
    physical:
      'Phase Modulation varies the instantaneous carrier phase directly in proportion to the message amplitude m(t). Unlike FM, where frequency changes track m(t) itself, PM causes instantaneous frequency deviation to track the time derivative dm(t)/dt—giving PM a naturally steeper response to sharp message transitions.',
    equations: [
      { label: 'PM Waveform', formula: 's(t) = A_c cos[ 2πf_c t + k_p · m(t) ]' },
      { label: 'Instantaneous Frequency', formula: 'f_i(t) = f_c + (k_p / 2π) · dm(t)/dt' },
      { label: 'Bandwidth Estimate', formula: 'B_T ≈ 2(β_p + 1)W,   β_p = k_p · max|m(t)|' },
    ],
    tradeoffs: [
      'Constant-envelope signal that shares FM’s tolerance for nonlinear amplification and amplitude limiting.',
      'Because deviation scales with dm(t)/dt, higher baseband frequencies occupy more phase deviation—acting like built-in high-frequency emphasis.',
      'For a pure sinusoid, PM and FM produce identical spectral envelopes when β_p = β, differing only in a 90° modulation phase shift.',
    ],
    verifyPoints: [
      'Select a Triangle or Pulse input and watch the Time Domain plot: PM frequency shifts concentrate right at the steep edges where dm/dt is largest.',
      'Raise Phase Sensitivity (k_p) and verify the spectral width expands outward symmetrically around f_c.',
      'Inspect the Phasor view to watch the vector swing through an angular arc of ±k_p·A_m radians at constant radius.',
    ],
    verifyAction: {
      label: 'Verify Now',
      paramsPatch: {
        ...DEFAULT_SIM_PARAMS,
        sourceType: 'triangle',
        messageFreq: 320,
        carrierFreq: 6000,
        scheme: 'PM',
        pmKp: 3.0,
        awgnEnabled: false,
      },
    },
    realWorld: 'Core building block of indirect (Armstrong) FM transmitters, telemetry uplinks, and digital phase-shift keying (BPSK/QPSK).',
  },

  transforms: {
    id: 'transforms',
    sectionName: 'Math Transforms',
    physical:
      'Every communication signal can be analyzed from three complementary physical views: its Fourier spectrum reveals the exact frequency tones and phase alignment; its Hilbert analytic form exposes the true instantaneous envelope and phase of a carrier; and its autocorrelation measures how strongly the signal resembles a time-shifted copy of itself, linking directly to Power Spectral Density.',
    equations: [
      { label: 'Fourier Transform', formula: 'X(f) = ∫ x(t) e^(−j2πft) dt   (Magnitude & Phase)' },
      { label: 'Analytic Signal', formula: 'z(t) = x(t) + j · x̂(t),   Env(t) = |z(t)|' },
      { label: 'Wiener–Khinchin Theorem', formula: 'R_x(τ) = E[x(t)x(t+τ)]  ⟷  S_x(f) = |X(f)|²' },
    ],
    tradeoffs: [
      'Fourier magnitude alone hides phase alignment; phase distortion alters transient pulse shapes even when the power spectrum looks unchanged.',
      'The analytic signal removes negative frequencies so envelope |z(t)| and instantaneous phase arg[z(t)] are uniquely defined without carrier ripple.',
      'Autocorrelation separates periodic components (repeating peaks) from wideband noise (a sharp impulse spike strictly at lag τ = 0).',
    ],
    verifyPoints: [
      'On the Hilbert plot, check how the traced envelope |z(t)| hugs the exact upper contour of the modulated waveform.',
      'Toggle noise ON and examine Autocorrelation R(τ): a sharp narrow peak jumps up right at τ = 0 while periodic cosine ripples stay smooth across all other lags.',
      'Switch from Sinusoid to Pulse/Square and inspect the Fourier Magnitude/Phase view to watch discrete harmonic lines decay as 1/k.',
    ],
    verifyAction: {
      label: 'Verify Now',
      paramsPatch: {
        ...DEFAULT_SIM_PARAMS,
        sourceType: 'sine',
        scheme: 'AM',
        amModIndex: 0.85,
        awgnEnabled: true,
        inputCnrDb: 12,
      },
    },
    realWorld: 'Spectral estimation, single-sideband phasing networks, radar matched-filter ranging, and noise-floor diagnostics.',
  },

  bessel: {
    id: 'bessel',
    sectionName: 'FM & Bessel Explorer',
    physical:
      'Modulating a carrier with a pure tone creates an infinite family of symmetric sidebands spaced by f_m around f_c. Their amplitudes are governed by Bessel functions of the first kind, J_n(β). As β rises, power redistributes from the carrier into higher-order sidebands—and at exact mathematical zeros of J_0(β), the carrier vanishes completely.',
    equations: [
      { label: 'Tone-Modulated FM', formula: 's(t) = A_c Σ J_n(β) cos[2π(f_c + n f_m)t]' },
      { label: 'Carrier Nulls (J_0 = 0)', formula: 'β = 2.405,  5.520,  8.654,  …' },
      { label: "Carson's Rule", formula: 'B_T ≈ 2(Δf + f_m) = 2(β + 1) f_m' },
    ],
    tradeoffs: [
      'Narrowband FM (β ≪ 1) resembles AM in bandwidth (B_T ≈ 2f_m) because only J_0 and J_±1 are significant, though its upper/lower sidebands differ by 180°.',
      'Wideband FM (β > 1) requires far wider bandwidth, yet delivers dramatic SNR improvement by spreading signal energy across many sideband pairs.',
      'Carson’s Rule captures roughly 98% or more of total signal power for large β, balancing spectrum conservation against low distortion.',
    ],
    verifyPoints: [
      'Click the 1st Null (β = 2.405) preset: watch the center carrier line at f_c disappear while sideband pairs carry 100% of total power.',
      'Step through β = 5.520 and β = 8.654 to observe the second and third carrier nulls crossing zero on the J_n(β) curve.',
      'Compare Narrowband (β = 0.3) against Wideband (β = 5.0) and verify that the 98% power bandwidth tracks Carson’s Rule markers.',
    ],
    verifyAction: {
      label: 'Verify Now',
      paramsPatch: {
        ...DEFAULT_SIM_PARAMS,
        sourceType: 'sine',
        messageFreq: 400,
        carrierFreq: 6000,
        scheme: 'FM',
        fmBeta: 2.405,
        awgnEnabled: false,
      },
    },
    realWorld: 'Calibrating FM broadcast deviation meters via the Crosby carrier-null method and planning adjacent-channel spacing.',
  },

  superhet: {
    id: 'superhet',
    sectionName: 'Superheterodyne Tuner',
    physical:
      'Building a razor-sharp bandpass filter that tunes across an entire radio band is impractical. The superheterodyne receiver mixes every incoming station with a tunable local oscillator so the desired station always lands at one fixed Intermediate Frequency (f_IF), where inexpensive high-selectivity filters perform almost all adjacent-channel rejection.',
    equations: [
      { label: 'High-Side LO Tuning', formula: 'f_LO = f_c + f_IF' },
      { label: 'Image Frequency', formula: 'f_im = f_LO + f_IF = f_c + 2 f_IF' },
      { label: 'RF Image Rejection', formula: 'IRR(dB) = 10 log₁₀[ 1 + Q² (f_im/f_c − f_c/f_im)² ]' },
    ],
    tradeoffs: [
      'Fixed IF enables steep, repeatable channel selectivity and uniform gain across every station in the band.',
      'Introduces an image vulnerability: any signal at f_im = f_c + 2f_IF also mixes down directly onto f_IF and overlaps the desired station.',
      'Choosing a higher f_IF pushes the image farther away (improving rejection), while a lower f_IF makes steep IF channel filtering easier to build.',
    ],
    verifyPoints: [
      'Enable the Image Interferer and watch the unwanted station at f_im mix straight into the IF passband alongside the desired carrier at f_IF.',
      'Raise RF Preselector Q to narrow the front-end filter curve and watch the Image Rejection Ratio (IRR) climb while the recovered message cleans up.',
      'Increase Intermediate Frequency (f_IF) and observe f_im push farther right away from the tuned station f_c.',
    ],
    verifyAction: {
      label: 'Verify Now',
      superhetPatch: {
        fcHz: 4000,
        fIfHz: 1800,
        rfFilterQ: 2.0,
        imageEnabled: true,
        imageRelDb: 3,
      },
    },
    realWorld: 'Virtually every AM/FM radio, cellular handset front-end, satellite downconverter, and spectrum analyzer architecture.',
  },

  snr: {
    id: 'snr',
    sectionName: 'SNR, Threshold & Pre/De-Emphasis',
    physical:
      'Additive white Gaussian noise (AWGN) adds equal noise power per hertz across the receiver passband. Linear detectors preserve a proportional relationship between input CNR and output SNR, whereas FM discriminators shape noise power proportionally to f² and experience a sharp nonlinear threshold knee below ~10–13 dB CNR when noise vectors encircle the carrier phasor.',
    equations: [
      { label: 'Linear Post-SNR', formula: 'SNR_SSB = SNR_DSB = P_s / (N_0 W),   SNR_AM = [η/(2+μ²)] · CNR_B' },
      { label: 'FM Above Threshold', formula: 'SNR_o = 3 β² (β + 1) · CNR   (quadratic FM gain)' },
      { label: 'Emphasis Corner', formula: 'f_1 = 1 / (2π τ)   (τ = 75 µs → 2.12 kHz)' },
    ],
    tradeoffs: [
      'Wideband FM dominates AM, DSB-SC, and SSB at high CNR thanks to its cubic-like expansion with β, at the expense of larger bandwidth B_T.',
      'Below the FM threshold knee (~10–13 dB CNR), impulsive phase-click noise causes output SNR to collapse steeply below linear systems.',
      'Pre-emphasis boosts high audio frequencies at the transmitter so matched de-emphasis at the receiver slices down the upper end of FM’s triangular f² noise PSD.',
    ],
    verifyPoints: [
      'Slide Channel CNR down past 11 dB in FM mode to watch the live operating marker plunge down the threshold knee.',
      'Increase β to observe the vertical separation between the FM curve and the SSB/DSB-SC reference lines grow rapidly.',
      'Switch τ between 50 µs (Europe/global) and 75 µs (North America) and compare the raw f² FM noise PSD against the flattened de-emphasized curve.',
    ],
    verifyAction: {
      label: 'Verify Now',
      paramsPatch: {
        ...DEFAULT_SIM_PARAMS,
        sourceType: 'sine',
        scheme: 'FM',
        carrierFreq: 5600,
        fmBeta: 4.0,
        emphasisEnabled: true,
        emphasisTauUs: 75,
        awgnEnabled: true,
        inputCnrDb: 6.5,
      },
    },
    realWorld: 'Deep-space probes, FM stereo broadcast standards (75 µs / 50 µs), and microwave relay link margin planning.',
  },

  linkbudget: {
    id: 'linkbudget',
    sectionName: 'Link Budget & Noise Figure',
    physical:
      'A link budget tracks signal power in decibels from transmitter output through free-space spreading loss to the receiver noise floor. Because thermal noise sets an unavoidable baseline (kTB), total link quality depends on both received signal strength and how much internal noise the first receiver stages add—governed by Friis’ cascaded Noise Figure formula.',
    equations: [
      { label: 'Free-Space Path Loss', formula: 'FSPL(dB) = 20 log₁₀(d_km) + 20 log₁₀(f_MHz) + 32.45' },
      { label: 'Noise Floor & Sensitivity', formula: 'N_floor = −174 + 10 log₁₀(B) + NF_tot  (at 290 K)' },
      { label: 'Friis Cascaded Noise Factor', formula: 'F_tot = F_1 + (F_2 − 1)/G_1 + (F_3 − 1)/(G_1 G_2) + …' },
    ],
    tradeoffs: [
      'The very first receiver stage dominates system noise figure: a high-gain, low-noise amplifier (LNA) suppresses the noise contributions of all downstream mixers and amplifiers.',
      'Wider receiver bandwidth raises the thermal noise floor (10 log₁₀ B) and worsens sensitivity, requiring more transmit power or antenna gain.',
      'Higher carrier frequencies incur larger free-space path loss for fixed isotropic antennas because effective capture area shrinks as λ².',
    ],
    verifyPoints: [
      'Move the noisy RF Downconv Mixer ahead of the LNA using the Up/Down stage buttons and watch total NF_tot jump sharply while Link Margin falls.',
      'Double Distance (km) or Carrier Frequency (MHz) and verify FSPL climbs by exactly 6 dB per doubling.',
      'Increase Bandwidth (Hz) by 10× and watch the Thermal Noise Floor rise by exactly +10 dB.',
    ],
    verifyAction: {
      label: 'Verify Now',
      swapLinkBudgetStages: [
        { id: 'mixer', name: 'RF Downconv Mixer', gainDb: -6, nfDb: 7.5 },
        { id: 'lna', name: 'Low-Noise Amp (LNA)', gainDb: 18, nfDb: 1.4 },
        { id: 'ifamp', name: 'IF Amplifier', gainDb: 28, nfDb: 4.0 },
      ],
    },
    realWorld: 'Satellite GEO/LEO link design, cellular base-station RF planning, Wi-Fi range estimation, and radar receiver front ends.',
  },
};

const SUB_BLOCK_FM_EMPHASIS: TheorySubBlock = {
  id: 'fm-emphasis',
  title: 'Active Sub-Block: Pre- / De-Emphasis Filtering',
  summary:
    'Because FM demodulator noise rises proportionally to f², high baseband frequencies suffer worse SNR than low ones. Pre-emphasis intentionally boosts signal highs above corner f₁ before modulation so the receiver’s matched de-emphasis filter restores flat signal response while cutting high-frequency noise.',
  equation: 'f₁ = 1 / (2πτ)   ·   H_pe(f)·H_de(f) = 1   (τ = 50 µs or 75 µs)',
  note: 'De-emphasis trades a small increase in high-frequency deviation headroom for substantial perceived audio SNR improvement above 1–2 kHz.',
};

const SUB_BLOCK_COHERENT: TheorySubBlock = {
  id: 'coherent-err',
  title: 'Active Sub-Block: Coherent LO Phase & Frequency Error',
  summary:
    'Synchronous demodulation multiplies the incoming signal by a local cosine replica of the carrier. A constant phase error Δφ scales DSB/AM recovery by cos(Δφ) and mixes quadrature distortion into SSB, while a frequency offset Δf causes slow amplitude beating at the offset rate.',
  equation: 'y_DSB(t) = cos(2πΔf·t + Δφ) · m(t),   y_SSB(t) = m(t)cos(Δφ) ± m̂(t)sin(Δφ)',
  note: 'A 90° phase error completely nulls DSB-SC output (cos 90° = 0). Practical receivers use a Costas loop or pilot tone to keep Δφ ≈ 0°.',
};

const SUB_BLOCK_ENVELOPE: TheorySubBlock = {
  id: 'envelope-det',
  title: 'Active Sub-Block: Envelope Detection & Over-Modulation',
  summary:
    'A diode-RC envelope detector tracks the positive outer contour of the AM wave without needing a synchronized local oscillator. It remains distortion-free only when carrier power keeps the envelope strictly above zero (μ ≤ 1.0) and the RC time constant follows 1/f_c ≪ RC ≪ 1/W.',
  equation: 'Env(t) = |A_c [1 + μ · m_n(t)]|   →   distorts whenever μ > 1.0',
  note: 'During over-modulation (μ > 1), negative envelope troughs fold upward, generating strong harmonic distortion that only coherent detection can undo.',
};

/**
 * Resolve ONLY the theory entry and conditional sub-blocks matching the user's exact active state.
 */
export function resolveActiveTheory(
  activeTab: LabTabId,
  activeView: TransceiverViewId,
  params: SimParams
): ResolvedTheory {
  if (activeTab === 'bessel') {
    return { note: THEORY_NOTES.bessel, subBlocks: [] };
  }
  if (activeTab === 'superhet') {
    return { note: THEORY_NOTES.superhet, subBlocks: [] };
  }
  if (activeTab === 'snr') {
    return { note: THEORY_NOTES.snr, subBlocks: [] };
  }
  if (activeTab === 'linkbudget') {
    return { note: THEORY_NOTES.linkbudget, subBlocks: [] };
  }

  // Tab 1 — View C (Math Transforms)
  if (activeView === 'transforms') {
    return { note: THEORY_NOTES.transforms, subBlocks: [] };
  }

  // Tab 1 — Core Overview / Phasor & Waterfall / Media
  const subBlocks: TheorySubBlock[] = [];
  let note: TheoryNote;

  switch (params.scheme) {
    case 'AM':
      note = THEORY_NOTES.am;
      subBlocks.push(
        params.amDemodMode === 'envelope' ? SUB_BLOCK_ENVELOPE : SUB_BLOCK_COHERENT
      );
      break;
    case 'DSB-SC':
      note = THEORY_NOTES['dsb-sc'];
      subBlocks.push(SUB_BLOCK_COHERENT);
      break;
    case 'SSB-USB':
    case 'SSB-LSB':
      note = THEORY_NOTES.ssb;
      subBlocks.push(SUB_BLOCK_COHERENT);
      break;
    case 'VSB':
      note = THEORY_NOTES.vsb;
      subBlocks.push(SUB_BLOCK_COHERENT);
      break;
    case 'FM':
      note = THEORY_NOTES.fm;
      if (params.emphasisEnabled) {
        subBlocks.push(SUB_BLOCK_FM_EMPHASIS);
      }
      break;
    case 'PM':
      note = THEORY_NOTES.pm;
      break;
  }

  return { note, subBlocks };
}
