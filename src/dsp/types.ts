export const SIM_FS = 32768; // 32.768 kHz -> exact 8 Hz bin resolution for N = 4096
export const SIM_N = 4096;   // 125 ms frame duration, alias-free up to 16.384 kHz

export type InputSourceType = 'sine' | 'multitone' | 'triangle' | 'pulse' | 'audio' | 'video';

export type ModulationScheme =
  | 'AM'
  | 'DSB-SC'
  | 'SSB-USB'
  | 'SSB-LSB'
  | 'VSB'
  | 'FM'
  | 'PM';

export type DemodulatorType = 'envelope' | 'coherent' | 'fm-atan' | 'pm-phase';

export type SignalStageId =
  | 'source'
  | 'preemphasis'
  | 'modulated'
  | 'channel'
  | 'tuner'
  | 'demodulated'
  | 'deemphasis'
  | 'recovered';

export type LabTabId =
  | 'transceiver'
  | 'bessel'
  | 'superhet'
  | 'snr'
  | 'linkbudget';

export type WindowType = 'rect' | 'hann' | 'hamming' | 'blackman';

export interface SimParams {
  // Source parameters
  sourceType: InputSourceType;
  messageAmp: number;       // A_m (V)
  messageFreq: number;      // f_m or f_m1 (Hz)
  messageFreq2?: number;    // Optional f_m2 for multi-tone (Hz)
  pulseDuty: number;        // 0.1 to 0.9

  // Modulation parameters
  scheme: ModulationScheme;
  carrierAmp: number;       // A_c (V)
  carrierFreq: number;      // f_c (Hz)
  amModIndex: number;       // mu (0 to 1.8)
  fmBeta: number;           // beta (0.1 to 12)
  pmKp: number;             // k_p (rad/V)

  // Demodulation & impairments
  amDemodMode: 'envelope' | 'coherent';
  loPhaseErrorDeg: number;  // delta_phi (0 to 90 deg)
  loFreqOffsetHz: number;   // delta_f (-50 to +50 Hz)

  // Pre/De-Emphasis
  emphasisEnabled: boolean;
  emphasisTauUs: number;    // 50, 75, or custom (us)

  // Channel parameters
  channelAttenDb: number;   // Attenuation (0 to 30 dB)
  awgnEnabled: boolean;
  inputCnrDb: number;       // Pre-detection CNR / SNR (-5 to +45 dB)
  channelBwEnabled: boolean;
  channelBwHz: number;      // Optional RF channel bandwidth limit (Hz)
  noiseSeed: number;        // Deterministic seed option or refreshed on demand
}

export const DEFAULT_SIM_PARAMS: SimParams = {
  sourceType: 'sine',
  messageAmp: 1.0,
  messageFreq: 400,
  messageFreq2: 800,
  pulseDuty: 0.5,

  scheme: 'AM',
  carrierAmp: 1.0,
  carrierFreq: 4000,
  amModIndex: 0.8,
  fmBeta: 3.0,
  pmKp: 2.0,

  amDemodMode: 'envelope',
  loPhaseErrorDeg: 0,
  loFreqOffsetHz: 0,

  emphasisEnabled: false,
  emphasisTauUs: 75,

  channelAttenDb: 0,
  awgnEnabled: true,
  inputCnrDb: 25,
  channelBwEnabled: false,
  channelBwHz: 6000,
  noiseSeed: 1337,
};

export interface StageSignals {
  source: Float64Array;
  preemphasis: Float64Array;
  hilbert?: Float64Array;
  modulated: Float64Array;
  channel: Float64Array;
  tuner: Float64Array;
  demodulated: Float64Array;
  deemphasis: Float64Array;
  recovered: Float64Array;
}

export interface TelemetryReadout {
  signalPowerW: number;
  signalPowerDbm: number;
  noisePowerW: number;
  noisePowerDbm: number;
  measuredBwHz: number;
  theoreticalBwHz: number;
  messageBwHz: number;
  powerEfficiencyPct: number;
  theoreticalEfficiencyPct: number;
  preDetectionSnrDb: number;
  theoreticalPreSnrDb: number;
  gammaDb: number;
  postDetectionSnrDb: number;
  theoreticalPostSnrDb: number;
  mse: number;
  correlation: number;
  nyquistWarning: string | null;
  overModulated: boolean;
  fmThresholdWarning: boolean;
}

export interface PipelineResult {
  fs: number;
  n: number;
  time: Float64Array;
  stages: StageSignals;
  telemetry: TelemetryReadout;
  effectiveCarrierFreq: number;
  effectiveMessageFreq: number;
  effectiveRfBw: number;
}
