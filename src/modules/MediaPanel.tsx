import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Volume2 } from 'lucide-react';
import {
  drawBuiltInVideoTestPattern,
  processAudioThroughTransceiver,
  processVideoFrameThroughDsp,
  VIDEO_DSP_HEIGHT,
  VIDEO_DSP_WIDTH,
} from '../dsp/media';
import { SIM_FS, SIM_N, SimParams } from '../dsp/types';

interface MediaPanelProps {
  params: SimParams;
  audioSamples: Float32Array;
  audioLabel: string;
  videoUrl: string | null;
  videoLabel: string;
  onLiveFrameUpdate: (frame: Float64Array) => void;
}

export const MediaPanel: React.FC<MediaPanelProps> = ({
  params,
  audioSamples,
  audioLabel,
  videoUrl,
  videoLabel,
  onLiveFrameUpdate,
}) => {
  // Audio playback state
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [abMode, setAbMode] = useState<'original' | 'recovered'>('recovered');
  const [audioProgress, setAudioProgress] = useState(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const srcNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const startTimeRef = useRef(0);

  // Video state
  const [videoPlaying, setVideoPlaying] = useState(true);
  const origCanvasRef = useRef<HTMLCanvasElement>(null);
  const recCanvasRef = useRef<HTMLCanvasElement>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const frameCounterRef = useRef(0);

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

  // Manage real-time Web Audio playback + A/B switching
  const stopAudio = () => {
    if (srcNodeRef.current) {
      try {
        srcNodeRef.current.stop();
        srcNodeRef.current.disconnect();
      } catch {
        // ignore if already stopped
      }
      srcNodeRef.current = null;
    }
    setAudioPlaying(false);
  };

  const startAudio = (modeOverride?: 'original' | 'recovered') => {
    const activeMode = modeOverride ?? abMode;
    const bufferData = activeMode === 'original' ? audioSamples : recoveredAudio ?? audioSamples;
    if (!bufferData || bufferData.length === 0) return;

    stopAudio();
    const ctx = audioCtxRef.current ?? new AudioContext();
    audioCtxRef.current = ctx;
    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    const audioBuf = ctx.createBuffer(1, bufferData.length, SIM_FS);
    audioBuf.copyToChannel(new Float32Array(bufferData), 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.loop = true;
    src.connect(ctx.destination);
    const offsetSec = (audioProgress * bufferData.length) / SIM_FS;
    src.start(0, offsetSec % audioBuf.duration);

    srcNodeRef.current = src;
    startTimeRef.current = ctx.currentTime - (offsetSec % audioBuf.duration);
    setAudioPlaying(true);
  };

  // Seamless A/B switching or parameter update while playing
  useEffect(() => {
    if (audioPlaying && params.sourceType === 'audio') {
      startAudio(abMode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abMode, recoveredAudio]);

  // Stop audio when leaving audio mode or unmounting
  useEffect(() => {
    if (params.sourceType !== 'audio') {
      stopAudio();
    }
    return () => {
      stopAudio();
    };
  }, [params.sourceType]);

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

  // Video live scanline DSP loop (runs on either uploaded video or built-in animated broadcast test card)
  useEffect(() => {
    if (params.sourceType !== 'video') return;

    if (!offscreenRef.current) {
      const off = document.createElement('canvas');
      off.width = VIDEO_DSP_WIDTH;
      off.height = VIDEO_DSP_HEIGHT;
      offscreenRef.current = off;
    }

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
      // Target ~12 FPS for smooth real-time full-frame DSP scanline modulation without saturating CPU
      if (ts - lastTs >= 85) {
        lastTs = ts;
        const off = offscreenRef.current!;
        const octx = off.getContext('2d', { willReadFrequently: true });
        if (octx) {
          if (videoUrl && vid && vid.readyState >= 2) {
            octx.drawImage(vid, 0, 0, VIDEO_DSP_WIDTH, VIDEO_DSP_HEIGHT);
          } else {
            const elapsedSec = videoPlaying ? (ts - startWall) / 1000 : frameCounterRef.current * 0.085;
            drawBuiltInVideoTestPattern(octx, VIDEO_DSP_WIDTH, VIDEO_DSP_HEIGHT, elapsedSec);
          }

          const srcImg = octx.getImageData(0, 0, VIDEO_DSP_WIDTH, VIDEO_DSP_HEIGHT);
          const { reconstructed, scanlineWaveform } = processVideoFrameThroughDsp(
            srcImg,
            params,
            frameCounterRef.current++
          );

          // Draw Original
          const origCtx = origCanvasRef.current?.getContext('2d');
          if (origCtx) {
            origCtx.putImageData(srcImg, 0, 0);
          }

          // Draw Reconstructed
          const recCtx = recCanvasRef.current?.getContext('2d');
          if (recCtx) {
            recCtx.putImageData(reconstructed, 0, 0);
          }

          // Periodically feed live scanline luma into the main oscilloscope/FFT plots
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
  }, [params, videoUrl, videoPlaying, onLiveFrameUpdate]);

  if (params.sourceType === 'audio') {
    const durSec = audioSamples.length / SIM_FS;
    return (
      <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => (audioPlaying ? stopAudio() : startAudio())}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-sky-500 text-slate-950 font-semibold text-xs hover:bg-sky-400 transition-colors whitespace-nowrap"
          >
            {audioPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {audioPlaying ? 'Pause' : 'Play Audio'}
          </button>

          <div className="flex items-center bg-[#0B0F17] border border-slate-800 rounded p-0.5">
            <button
              type="button"
              onClick={() => setAbMode('original')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                abMode === 'original'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              A: Original Audio
            </button>
            <button
              type="button"
              onClick={() => setAbMode('recovered')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                abMode === 'recovered'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              B: Demodulated Audio
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-400 font-mono tabular-nums flex-1 min-w-[200px]">
          <Volume2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          <span className="truncate text-slate-300">{audioLabel}</span>
          <div className="flex-1 h-1.5 bg-[#0B0F17] rounded overflow-hidden border border-slate-800">
            <div
              className={`h-full transition-[width] duration-75 ${
                abMode === 'original' ? 'bg-sky-400' : 'bg-emerald-400'
              }`}
              style={{ width: `${(audioProgress * 100).toFixed(1)}%` }}
            />
          </div>
          <span className="shrink-0">
            {(audioProgress * durSec).toFixed(1)}s / {durSec.toFixed(1)}s
          </span>
        </div>
      </div>
    );
  }

  if (params.sourceType === 'video') {
    return (
      <div className="bg-[#111827] border border-slate-800 rounded-md p-3 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-200">
              Live Scanline Video Transceiver (Y/U/V DSP)
            </span>
            <span className="text-slate-500" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-[11px] text-slate-400">{videoLabel}</span>
          </div>
          <button
            type="button"
            onClick={() => setVideoPlaying((p) => !p)}
            className="flex items-center gap-1.5 px-3 py-1 rounded bg-sky-500 text-slate-950 font-semibold text-xs hover:bg-sky-400 transition-colors whitespace-nowrap"
          >
            {videoPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {videoPlaying ? 'Pause Video' : 'Resume Video'}
          </button>
        </div>

        {/* Hidden HTMLVideoElement when user uploads an MP4/WebM */}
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-sky-300 font-medium">Original TX Video Frame</span>
              <span className="font-mono text-slate-500">128×72 YUV Scanlines</span>
            </div>
            <canvas
              ref={origCanvasRef}
              width={VIDEO_DSP_WIDTH}
              height={VIDEO_DSP_HEIGHT}
              className="w-full aspect-video bg-[#0B0F17] border border-slate-800 rounded-sm [image-rendering:pixelated]"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-emerald-300 font-medium">
                Demodulated RX Video ({params.scheme}, CNR {params.awgnEnabled ? `${params.inputCnrDb} dB` : '∞'})
              </span>
              <span className="font-mono text-slate-500">Post-Detection Output</span>
            </div>
            <canvas
              ref={recCanvasRef}
              width={VIDEO_DSP_WIDTH}
              height={VIDEO_DSP_HEIGHT}
              className="w-full aspect-video bg-[#0B0F17] border border-slate-800 rounded-sm [image-rendering:pixelated]"
            />
          </div>
        </div>
      </div>
    );
  }

  return null;
};
