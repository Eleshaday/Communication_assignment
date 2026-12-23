import { applyChannel } from './channel';
import { applyDeEmphasis, applyRfIfTunerFilter, demodulateSignal } from './demodulators';
import { measureOccupiedBandwidth } from './fft';
import { hilbertTransform } from './hilbert';
import { applyPreEmphasis, modulateSignal } from './modulators';
import {
  computeReconstructionMetrics,
  computeSignalPower,
  createTimeVector,
  generateMessageSignal,
  getMessageBandwidthHz,
  wattsToDbm,
} from './signals';
import {
  theoreticalBandwidthHz,
  theoreticalPostDetectionSnrDb,
  theoreticalPowerEfficiencyPct,
} from './theory';
import { PipelineResult, SIM_FS, SIM_N, SimParams } from './types';

/**
 * Run the complete 8-stage Analog Communication Transceiver DSP pipeline:
 * Source -> Pre-Emphasis -> Modulator -> AWGN Channel -> RF/IF Tuner -> Demodulator -> De-Emphasis -> Recovered Output
 */
export function runTransceiverPipeline(
  params: SimParams,
  externalMessageFrame?: Float64Array | null,
  fs = SIM_FS,
  n = SIM_N
): PipelineResult {
  const time = createTimeVector(n, fs);
  const nyquist = fs / 2;

  // Enforce Nyquist guard automatically
  const messageBwHz = getMessageBandwidthHz(params);
  const rawTheoBw = theoreticalBandwidthHz(
    params.scheme,
    messageBwHz,
    params.fmBeta,
    params.pmKp,
    params.messageAmp
  );

  let effectiveCarrierFreq = params.carrierFreq;
  let nyquistWarning: string | null = null;

  const halfSideband =
    params.scheme === 'SSB-USB'
      ? messageBwHz
      : params.scheme === 'SSB-LSB'
      ? 100
      : rawTheoBw / 2;

  const minCarrier = Math.max(messageBwHz * 1.15, 1000);
  const maxCarrier = nyquist - Math.min(halfSideband, nyquist * 0.45) - 200;

  if (effectiveCarrierFreq + halfSideband > nyquist - 150) {
    nyquistWarning = `Upper sideband (${((effectiveCarrierFreq + halfSideband) / 1000).toFixed(2)} kHz) approaches Nyquist (${(nyquist / 1000).toFixed(2)} kHz); RF guard clamped.`;
    effectiveCarrierFreq = Math.max(1200, Math.min(effectiveCarrierFreq, maxCarrier));
  } else if (effectiveCarrierFreq < minCarrier) {
    nyquistWarning = `Carrier f_c (${effectiveCarrierFreq} Hz) is too close to message bandwidth W (${Math.round(messageBwHz)} Hz); spectral overlap risk.`;
  }

  // Stage 1: Source
  const source = generateMessageSignal(params, n, fs, externalMessageFrame);

  // Stage 2: Pre-Emphasis (active when toggled on)
  const preemphasis = params.emphasisEnabled
    ? applyPreEmphasis(source, fs, params.emphasisTauUs)
    : source;

  // Tap-point export: exact Hilbert transform H{m(t)} used for SSB/VSB sideband shaping
  const hilbert =
    params.scheme === 'SSB-USB' || params.scheme === 'SSB-LSB' || params.scheme === 'VSB'
      ? hilbertTransform(preemphasis)
      : undefined;

  // Stage 3: Modulator
  const modRes = modulateSignal(preemphasis, {
    scheme: params.scheme,
    carrierAmp: params.carrierAmp,
    carrierFreq: effectiveCarrierFreq,
    messageAmp: params.messageAmp,
    messageFreq: params.messageFreq,
    amModIndex: params.amModIndex,
    fmBeta: params.fmBeta,
    pmKp: params.pmKp,
    fs,
  });
  const modulated = modRes.modulated;

  const effectiveRfBw = Math.min(nyquist - 400, Math.max(200, rawTheoBw));

  // Stage 4: AWGN + Attenuation + Bandlimit Channel
  const channelRes = applyChannel(modulated, {
    fs,
    carrierFreq: effectiveCarrierFreq,
    rfBandwidthHz: effectiveRfBw,
    attenuationDb: params.channelAttenDb,
    awgnEnabled: params.awgnEnabled,
    targetCnrDb: params.inputCnrDb,
    channelBwEnabled: params.channelBwEnabled,
    channelBwHz: params.channelBwHz,
    seed: params.noiseSeed,
  });
  const channel = channelRes.received;

  // Stage 5: RF/IF Bandpass Tuner
  const tuner = applyRfIfTunerFilter(
    channel,
    fs,
    params.scheme,
    effectiveCarrierFreq,
    messageBwHz,
    effectiveRfBw
  );

  // Also pass clean attenuated signal through identical tuner to measure true in-band signal vs noise power
  const tunerClean = applyRfIfTunerFilter(
    channelRes.attenuatedClean,
    fs,
    params.scheme,
    effectiveCarrierFreq,
    messageBwHz,
    effectiveRfBw
  );

  // Stage 6: Demodulator
  const demodulated = demodulateSignal(tuner, {
    scheme: params.scheme,
    amDemodMode: params.amDemodMode,
    carrierAmp: params.carrierAmp,
    carrierFreq: effectiveCarrierFreq,
    messageAmp: params.messageAmp,
    messageBwHz,
    rfBwHz: effectiveRfBw,
    amModIndex: params.amModIndex,
    kfHzPerVolt: modRes.kfHzPerVolt,
    pmKp: params.pmKp,
    loPhaseErrorDeg: params.loPhaseErrorDeg,
    loFreqOffsetHz: params.loFreqOffsetHz,
    attenuationGain: channelRes.attenuationGain,
    fs,
  });

  // Stage 7: De-Emphasis
  const deemphasis = params.emphasisEnabled
    ? applyDeEmphasis(demodulated, fs, params.emphasisTauUs)
    : demodulated;

  // Stage 8: Recovered Output (final baseband output)
  const recovered = deemphasis;

  // --- Telemetry & Theory Verification ---
  const signalPowerW = computeSignalPower(tunerClean);
  let noisePowerW = 0;
  for (let i = 0; i < n; i++) {
    const d = tuner[i] - tunerClean[i];
    noisePowerW += d * d;
  }
  noisePowerW /= n;

  const preDetectionSnrDb = params.awgnEnabled
    ? 10 * Math.log10(Math.max(signalPowerW, 1e-12) / Math.max(noisePowerW, 1e-12))
    : 60.0;

  // Normalized message power P(m_n)
  const msgPower = computeSignalPower(source);
  const normMsgPower = msgPower / Math.max(params.messageAmp * params.messageAmp, 1e-6);

  // Measured AM efficiency from modulated signal vs carrier component
  const theoreticalEfficiencyPct = theoreticalPowerEfficiencyPct(
    params.scheme,
    params.amModIndex,
    normMsgPower
  );
  let powerEfficiencyPct = theoreticalEfficiencyPct;
  if (params.scheme === 'AM') {
    const carrierPower = 0.5 * params.carrierAmp * params.carrierAmp;
    const totalModPower = computeSignalPower(modulated);
    const sidebandPower = Math.max(0, totalModPower - carrierPower);
    powerEfficiencyPct = totalModPower > 1e-12 ? (sidebandPower / totalModPower) * 100 : 0;
  }

  // Occupied bandwidth measured on clean modulated signal
  const centerForBw =
    params.scheme === 'SSB-USB'
      ? effectiveCarrierFreq + messageBwHz / 2
      : params.scheme === 'SSB-LSB'
      ? effectiveCarrierFreq - messageBwHz / 2
      : effectiveCarrierFreq;
  const measuredBwHz = measureOccupiedBandwidth(modulated, fs, centerForBw, 0.98);

  const metrics = computeReconstructionMetrics(source, recovered);

  const theoSnr = theoreticalPostDetectionSnrDb({
    scheme: params.scheme,
    amDemodMode: params.amDemodMode,
    cnrDb: params.awgnEnabled ? params.inputCnrDb : 60,
    amModIndex: params.amModIndex,
    fmBeta: params.fmBeta,
    pmKp: params.pmKp,
    messageAmp: params.messageAmp,
    normalizedMsgPower: normMsgPower,
    messageBwHz,
    emphasisEnabled: params.emphasisEnabled,
    emphasisTauUs: params.emphasisTauUs,
  });

  return {
    fs,
    n,
    time,
    stages: {
      source,
      preemphasis,
      hilbert,
      modulated,
      channel,
      tuner,
      demodulated,
      deemphasis,
      recovered,
    },
    telemetry: {
      signalPowerW,
      signalPowerDbm: wattsToDbm(signalPowerW),
      noisePowerW,
      noisePowerDbm: wattsToDbm(Math.max(noisePowerW, 1e-15)),
      measuredBwHz,
      theoreticalBwHz: rawTheoBw,
      messageBwHz,
      powerEfficiencyPct,
      theoreticalEfficiencyPct,
      preDetectionSnrDb,
      theoreticalPreSnrDb: params.awgnEnabled ? params.inputCnrDb : 60,
      gammaDb: theoSnr.gammaDb,
      postDetectionSnrDb: metrics.measuredSnrDb,
      theoreticalPostSnrDb: theoSnr.postSnrDb,
      mse: metrics.mse,
      correlation: metrics.correlation,
      nyquistWarning,
      overModulated: params.scheme === 'AM' && params.amModIndex > 1.0,
      fmThresholdWarning:
        params.scheme === 'FM' && params.awgnEnabled && params.inputCnrDb < 12.0,
    },
    effectiveCarrierFreq,
    effectiveMessageFreq: params.messageFreq,
    effectiveRfBw,
  };
}
