import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Pause, Play, Volume2 } from 'lucide-react';
import {
  drawBuiltInVideoTestPattern,
  processAudioThroughTransceiver,
  processVideoFrameThroughDsp,
} from '../dsp/media';
import { SIM_FS, SIM_N, SimParams } from '../dsp/types';
import { VIDEO_QUALITY_DIMENSIONS, VideoQualityPreset } from './ControlSidebar';

interface MediaPanelProps {
  params: SimParams;
  audioSamples: Float32Array;
  audioLabel: string;
  audioPlaying: boolean;
  onAudioPlayingChange: (playing: boolean) => void;
  audioAbMode: 'original' | 'recovered';
  onChangeAudioAbMode: (mode: 'original' | 'recovered') => void;
  videoUrl: string | null;
  videoLabel: string;
  videoPlaying: boolean;
  onVideoPlayingChange: (playing: boolean) => void;
  videoQuality: VideoQualityPreset;
  onChangeVideoQuality: (q: VideoQualityPreset) => void;
  onLiveFrameUpdate: (frame: Float64Array) => void;
  onSwitchSource?: (src: 'audio' | 'video') => void;
  expanded?: boolean;
}

export const MediaPanel: React.FC<MediaPanelProps> = ({
  params,
  audioSamples,
  audioLabel,
  audioPlaying,
  onAudioPlayingChange,
  audioAbMode,
  onChangeAudioAbMode,
  videoUrl,
  videoLabel,
  videoPlaying,
  onVideoPlayingChange,
  videoQuality,
  onChangeVideoQuality,
  onLiveFrameUpdate,
  onSwitchSource,
  expanded = false,
}) => {
  const [audioProgress, setAudioProgress] = useState(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const srcNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const startTimeRef = useRef(0);
  const progressRef = useRef(0);

  const origCanvasRef = useRef<HTMLCanvasElement>(null);
  const recCanvasRef = useRef<HTMLCanvasElement>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const frameCounterRef = useRef(0);

  const { width: dspW, height: dspH } = VIDEO_QUALITY_DIMENSIONS[videoQuality];

  // Process audio through the real transceiver whenever parameters or audio track change
  const recoveredAudio = useMemo(() => {
    if (params.sourceType !== 'audio') return null;
    return processAudioThroughTransceiver(audioSamples, params, SIM_FS);
  }, [audioSamples, params]);

  // Seed initial audio frame into main plots
  useEffect(() => {
    if (params.sourceType === 'audio' && audioSamples.length >= SIM_N) {
      const slice = new Float64Array(SIM_N);
      for (let i = 0; i < SIM_N; i++) slice[i] = audioSamples[i];
      onLiveFrameUpdate(slice);
    }
  }, [params.sourceType, audioSamples, onLiveFrameUpdate]);

  // Audio playback lifecycle driven cleanly by audioPlaying + audioAbMode + recoveredAudio
  useEffect(() => {
    const stopNode = () => {
      if (srcNodeRef.current) {
        try {
          srcNodeRef.current.stop();
          srcNodeRef.current.disconnect();
        } catch {
          // ignore if already stopped
        }
        srcNodeRef.current = null;
      }
    };

    if (params.sourceType !== 'audio' || !audioPlaying) {
      stopNode();
      return;
    }

    const bufferData =
      audioAbMode === 'original' ? audioSamples : recoveredAudio ?? audioSamples;
    if (!bufferData || bufferData.length === 0) return;

    stopNode();
    const ctx = audioCtxRef.current ?? new AudioContext();
    audioCtxRef.current = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const audioBuf = ctx.createBuffer(1, bufferData.length, SIM_FS);
    audioBuf.copyToChannel(new Float32Array(bufferData), 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.loop = true;
    src.connect(ctx.destination);
    const offsetSec = (progressRef.current * bufferData.length) / SIM_FS;
    src.start(0, offsetSec % audioBuf.duration);

    srcNodeRef.current = src;
    startTimeRef.current = ctx.currentTime - (offsetSec % audioBuf.duration);

    return () => stopNode();
  }, [audioPlaying, audioAbMode, audioSamples, recoveredAudio, params.sourceType]);

  // Reset progress if audio buffer changes identity
  useEffect(() => {
    progressRef.current = 0;
    setAudioProgress(0);
  }, [audioSamples]);

  // Track audio progress and push live playing frame to main plots
  useEffect(() => {
    if (!audioPlaying || params.sourceType !== 'audio') return;
    let rafId = 0;
    let tick = 0;
    const durSec = audioSamples.length / SIM_FS;

    const update = () => {
      const ctx = audioCtxRef.current;
      if (ctx) {
        const elapsed = (ctx.currentTime - startTimeRef.current) % durSec;
        const frac = Math.max(0, Math.min(1, elapsed / durSec));
        progressRef.current = frac;
        setAudioProgress(frac);

        if (tick % 6 === 0) {
          const startSample = Math.floor(frac * Math.max(0, audioSamples.length - SIM_N));
          const frame = new Float64Array(SIM_N);
          for (let i = 0; i < SIM_N; i++) {
            frame[i] = audioSamples[(startSample + i) % audioSamples.length];
          }
          onLiveFrameUpdate(frame);
        }
        tick++;
      }
      rafId = requestAnimationFrame(update);
    };
    rafId = requestAnimationFrame(update);
    return () => cancelAnimationFrame(rafId);
  }, [audioPlaying, params.sourceType, audioSamples, onLiveFrameUpdate]);

  // Video live scanline DSP loop (runs at user-selected frame quality/resolution)
  useEffect(() => {
    if (params.sourceType !== 'video') return;

    const off = document.createElement('canvas');
    off.width = dspW;
    off.height = dspH;
    offscreenRef.current = off;

    const vid = videoElRef.current;
    if (vid && videoUrl) {
      if (videoPlaying) {
        vid.play().catch(() => {});
      } else {
        vid.pause();
      }
    }

    let rafId = 0;
    let lastTs = 0;
    const startWall = performance.now();

    const step = (ts: number) => {
      const intervalMs = videoQuality === 'high' ? 115 : videoQuality === 'standard' ? 85 : 65;
      if (ts - lastTs >= intervalMs) {
        lastTs = ts;
        const octx = offscreenRef.current?.getContext('2d', { willReadFrequently: true });
        if (octx) {
          if (videoUrl && vid && vid.readyState >= 2) {
            octx.drawImage(vid, 0, 0, dspW, dspH);
          } else {
            const elapsedSec = videoPlaying
              ? (ts - startWall) / 1000
              : frameCounterRef.current * 0.085;
            drawBuiltInVideoTestPattern(octx, dspW, dspH, elapsedSec);
          }

          const srcImg = octx.getImageData(0, 0, dspW, dspH);
          const { reconstructed, scanlineWaveform } = processVideoFrameThroughDsp(
            srcImg,
            params,
            frameCounterRef.current++
          );

          const origCtx = origCanvasRef.current?.getContext('2d');
          if (origCtx) origCtx.putImageData(srcImg, 0, 0);

          const recCtx = recCanvasRef.current?.getContext('2d');
          if (recCtx) recCtx.putImageData(reconstructed, 0, 0);

          if (frameCounterRef.current % 4 === 1) {
            onLiveFrameUpdate(scanlineWaveform);
          }
        }
      }

      if (videoPlaying) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [params, videoUrl, videoPlaying, dspW, dspH, videoQuality, onLiveFrameUpdate]);

  // Empty prompt when user opens View D while a synthetic waveform is active
  if (params.sourceType !== 'audio' && params.sourceType !== 'video') {
    return (
      <div className="bg-[#111827] border border-slate-800 rounded-md p-8 flex flex-col items-center justify-center text-center gap-4 min-h-[360px]">
        <div className="max-w-md flex flex-col gap-2">
          <h3 className="text-sm font-semibold text-slate-100">
            Audio &amp; Video Transceiver Lab
          </h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            Select <span className="text-slate-200 font-medium">Audio File</span> or{' '}
            <span className="text-slate-200 font-medium">Video (≤30s)</span> as your Input Source to run real audio A/B demodulation playback or live Y/U/V scanline video reconstruction.
          </p>
        </div>
        {onSwitchSource && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSwitchSource('audio')}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded bg-sky-500 text-slate-950 font-semibold text-xs hover:bg-sky-400 transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Open Audio Lab
            </button>
            <button
              type="button"
              onClick={() => onSwitchSource('video')}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded bg-[#0B0F17] border border-slate-700 text-slate-200 font-medium text-xs hover:border-sky-400 hover:text-sky-200 transition-colors"
            >
              <Film className="w-3.5 h-3.5" />
              Open Video Lab
            </button>
          </div>
        )}
      </div>
    );
  }

  if (params.sourceType === 'audio') {
    const durSec = audioSamples.length / SIM_FS;
    return (
      <div className="bg-[#111827] border border-slate-800 rounded-md p-5 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              Real-Time Audio Modulation &amp; A/B Listening Lab
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 font-mono">
              {audioLabel} · {params.scheme} ·{' '}
              {params.awgnEnabled ? `CNR ${params.inputCnrDb.toFixed(1)} dB` : 'Noiseless'}
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            {(audioProgress * durSec).toFixed(1)}s / {durSec.toFixed(1)}s
          </span>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => onAudioPlayingChange(!audioPlaying)}
            className="flex items-center gap-2 px-4 py-2 rounded bg-sky-500 text-slate-950 font-semibold text-xs hover:bg-sky-400 transition-colors whitespace-nowrap"
          >
            {audioPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {audioPlaying ? 'Pause Playback' : 'Play Audio'}
          </button>

          <div className="flex items-center bg-[#0B0F17] border border-slate-800 rounded p-1">
            <button
              type="button"
              onClick={() => onChangeAudioAbMode('original')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                audioAbMode === 'original'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              A: Original Audio
            </button>
            <button
              type="button"
              onClick={() => onChangeAudioAbMode('recovered')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                audioAbMode === 'recovered'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              B: Recovered Audio
            </button>
          </div>
        </div>

        <div className="w-full h-2.5 bg-[#0B0F17] rounded overflow-hidden border border-slate-800">
          <div
            className={`h-full transition-[width] duration-75 ${
              audioAbMode === 'original' ? 'bg-sky-400' : 'bg-emerald-400'
            }`}
            style={{ width: `${(audioProgress * 100).toFixed(1)}%` }}
          />
        </div>

        {expanded && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t border-slate-800/80">
            <div className="bg-[#0B0F17] border border-slate-800 rounded p-3">
              <div className="text-sky-300 font-semibold mb-1">Channel A — Original TX Audio</div>
              <p className="text-slate-400 leading-relaxed">
                Unmodulated mono baseband signal resampled cleanly to 32,768 Hz. Compare directly against Channel B to hear bandwidth limiting, over-modulation distortion, and FM de-emphasis noise reduction.
              </p>
            </div>
            <div className="bg-[#0B0F17] border border-slate-800 rounded p-3">
              <div className="text-emerald-300 font-semibold mb-1">Channel B — Demodulated RX Audio</div>
              <p className="text-slate-400 leading-relaxed">
                Processed block-by-block through the live {params.scheme} modulator, calibrated AWGN channel, matched RF/IF bandpass filter, and demodulator with soft limiting against extreme FM clicks.
              </p>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-[#111827] border border-slate-800 rounded-md p-4 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-slate-100">
            Live Scanline Video Transceiver (Y/U/V DSP)
          </span>
          <span className="text-slate-500" aria-hidden="true">
            ·
          </span>
          <span className="font-mono text-[11px] text-slate-400">{videoLabel}</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-[#0B0F17] border border-slate-800 rounded p-0.5">
            {(['low', 'standard', 'high'] as VideoQualityPreset[]).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onChangeVideoQuality(q)}
                className={`px-2 py-1 text-[10px] font-mono rounded transition-colors whitespace-nowrap ${
                  videoQuality === q
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {VIDEO_QUALITY_DIMENSIONS[q].label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onVideoPlayingChange(!videoPlaying)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-sky-500 text-slate-950 font-semibold text-xs hover:bg-sky-400 transition-colors whitespace-nowrap"
          >
            {videoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {videoPlaying ? 'Pause Video' : 'Resume Video'}
          </button>
        </div>
      </div>

      {videoUrl && (
        <video
          ref={videoElRef}
          src={videoUrl}
          loop
          muted
          playsInline
          className="hidden"
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-sky-300 font-medium">Original TX Video Frame</span>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              {dspW}×{dspH} YUV
            </span>
          </div>
          <canvas
            ref={origCanvasRef}
            width={dspW}
            height={dspH}
            className="w-full aspect-video bg-[#0B0F17] border border-slate-800 rounded-sm [image-rendering:pixelated]"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-emerald-300 font-medium">
              Recovered RX Video ({params.scheme}, CNR {params.awgnEnabled ? `${params.inputCnrDb} dB` : '∞'})
            </span>
            <span className="font-mono text-[11px] text-slate-500">Post-Detection Output</span>
          </div>
          <canvas
            ref={recCanvasRef}
            width={dspW}
            height={dspH}
            className="w-full aspect-video bg-[#0B0F17] border border-slate-800 rounded-sm [image-rendering:pixelated]"
          />
        </div>
      </div>
    </div>
  );
};
