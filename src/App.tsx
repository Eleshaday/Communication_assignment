import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { HelpCircle, RotateCcw } from 'lucide-react';
import { decodeUploadedAudio, generateBuiltInAudioSample } from './dsp/media';
import { runTransceiverPipeline } from './dsp/pipeline';
import {
  DEFAULT_SIM_PARAMS,
  LabTabId,
  SignalStageId,
  SIM_FS,
  SimParams,
} from './dsp/types';
import { BesselExplorerModule } from './modules/BesselExplorerModule';
import { BlockDiagramStrip } from './modules/BlockDiagramStrip';
import { ControlSidebar } from './modules/ControlSidebar';
import { GuidedPreset, HelpPresetsDrawer } from './modules/HelpPresetsDrawer';
import { LinkBudgetModule } from './modules/LinkBudgetModule';
import { SnrEmphasisModule } from './modules/SnrEmphasisModule';
import { SuperhetConfig, SuperhetModule } from './modules/SuperhetModule';
import { TransceiverModule } from './modules/TransceiverModule';

const LAB_TABS: Array<{ id: LabTabId; label: string }> = [
  { id: 'transceiver', label: '1. Complete Transceiver' },
  { id: 'bessel', label: '2. FM & Bessel Explorer' },
  { id: 'superhet', label: '3. Superheterodyne Tuner' },
  { id: 'snr', label: '4. SNR & Pre/De-Emphasis' },
  { id: 'linkbudget', label: '5. Link Budget & NF' },
];

const DEFAULT_SUPERHET: SuperhetConfig = {
  fcHz: 4000,
  fIfHz: 2000,
  rfFilterQ: 3.0,
  imageEnabled: true,
  imageRelDb: 0,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<LabTabId>('transceiver');
  const [activeStage, setActiveStage] = useState<SignalStageId>('modulated');
  const [params, setParams] = useState<SimParams>(DEFAULT_SIM_PARAMS);
  const [superhetConfig, setSuperhetConfig] = useState<SuperhetConfig>(DEFAULT_SUPERHET);
  const [helpOpen, setHelpOpen] = useState(false);

  // Media assets state (built-in synthesized speech/chord sample ready out-of-the-box)
  const [audioSamples, setAudioSamples] = useState<Float32Array>(() =>
    generateBuiltInAudioSample(SIM_FS, 4.0)
  );
  const [audioLabel, setAudioLabel] = useState<string>('Built-In Speech/Chord Sample (4.0s)');
  const [audioFileName, setAudioFileName] = useState<string | null>(null);

  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoLabel, setVideoLabel] = useState<string>('Built-In Animated Broadcast Test Pattern');
  const [videoFileName, setVideoFileName] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);

  // Live external baseband frame pushed by Audio playback or Video scanline DSP
  const [externalFrame, setExternalFrame] = useState<Float64Array | null>(null);

  // Clean up object URL on unmount
  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  const handleParamsChange = useCallback((patch: Partial<SimParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetDefaults = useCallback(() => {
    setParams(DEFAULT_SIM_PARAMS);
    setSuperhetConfig(DEFAULT_SUPERHET);
    setActiveStage('modulated');
    setMediaError(null);
  }, []);

  const handleAudioFileSelected = useCallback(async (file: File) => {
    setMediaError(null);
    try {
      const decoded = await decodeUploadedAudio(file, SIM_FS, 20);
      setAudioSamples(decoded.samples);
      setAudioFileName(decoded.name);
      setAudioLabel(`${decoded.name} (${decoded.durationSec.toFixed(1)}s @ 32.8 kHz)`);
      setParams((prev) => ({ ...prev, sourceType: 'audio' }));
    } catch {
      setMediaError('Unable to decode audio file. Please upload a valid .wav, .mp3, or .ogg file.');
    }
  }, []);

  const handleVideoFileSelected = useCallback(
    (file: File) => {
      setMediaError(null);
      const url = URL.createObjectURL(file);
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        if (probe.duration > 30.5) {
          URL.revokeObjectURL(url);
          setMediaError(
            `Video duration is ${probe.duration.toFixed(1)}s. Please upload a clip of 30 seconds or less.`
          );
          return;
        }
        if (videoUrl) URL.revokeObjectURL(videoUrl);
        setVideoUrl(url);
        setVideoFileName(file.name);
        setVideoLabel(`${file.name} (${probe.duration.toFixed(1)}s)`);
        setParams((prev) => ({ ...prev, sourceType: 'video' }));
      };
      probe.onerror = () => {
        URL.revokeObjectURL(url);
        setMediaError('Unable to read video metadata. Please upload an .mp4 or .webm clip.');
      };
      probe.src = url;
    },
    [videoUrl]
  );

  const handleApplyPreset = useCallback((preset: GuidedPreset) => {
    if (Object.keys(preset.paramsPatch).length > 0) {
      setParams((prev) => ({ ...prev, ...preset.paramsPatch }));
    }
    if (preset.superhetPatch) {
      setSuperhetConfig((prev) => ({ ...prev, ...preset.superhetPatch }));
    }
    if (preset.targetStage) {
      setActiveStage(preset.targetStage);
    }
    setActiveTab(preset.targetTab);
  }, []);

  const handleSendCnrFromLinkBudget = useCallback((cnrDb: number) => {
    const clamped = Math.max(-5, Math.min(45, Math.round(cnrDb * 2) / 2));
    setParams((prev) => ({
      ...prev,
      awgnEnabled: true,
      inputCnrDb: clamped,
    }));
    setActiveTab('transceiver');
    setActiveStage('channel');
  }, []);

  // Run real client-side 8-stage DSP pipeline whenever parameters or live media frame update
  const pipeline = useMemo(
    () => runTransceiverPipeline(params, externalFrame),
    [params, externalFrame]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0F17] text-slate-200">
      {/* TOP BAR (Single Row, Clean Engineering Instrument Header) */}
      <header className="h-12 bg-[#0F1522] border-b border-slate-800 px-4 flex items-center justify-between gap-6 shrink-0">
        {/* Zone 1: Single-line Brand Title */}
        <div className="text-sm font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          CommLab
        </div>

        {/* Zone 2: 5 Mode Tabs (Single-Line, Scrollable on Narrow Viewports) */}
        <nav
          aria-label="Simulation Modules"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          {LAB_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-100 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Utility Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-[#111827] border border-slate-800 rounded hover:border-slate-600 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset Defaults</span>
          </button>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 rounded hover:bg-sky-300 transition-colors whitespace-nowrap shrink-0"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Quick Help</span>
          </button>
        </div>
      </header>

      {/* PERSISTENT INTERACTIVE SYSTEM BLOCK DIAGRAM STRIP */}
      <BlockDiagramStrip
        activeStage={activeStage}
        onSelectStage={(stage) => {
          setActiveStage(stage);
          if (activeTab !== 'transceiver') {
            setActiveTab('transceiver');
          }
        }}
        params={params}
      />

      {/* MAIN WORKSPACE: LEFT CONTROL SIDEBAR + RIGHT DISPLAY STAGE */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0">
        <ControlSidebar
          params={params}
          onChange={handleParamsChange}
          onAudioFileSelected={handleAudioFileSelected}
          onVideoFileSelected={handleVideoFileSelected}
          audioFileName={audioFileName}
          videoFileName={videoFileName}
          mediaError={mediaError}
        />

        <main className="flex-1 min-w-0 p-3.5 overflow-y-auto">
          {activeTab === 'transceiver' && (
            <TransceiverModule
              params={params}
              pipeline={pipeline}
              activeStage={activeStage}
              audioSamples={audioSamples}
              audioLabel={audioLabel}
              videoUrl={videoUrl}
              videoLabel={videoLabel}
              onLiveFrameUpdate={setExternalFrame}
            />
          )}

          {activeTab === 'bessel' && (
            <BesselExplorerModule params={params} onChange={handleParamsChange} />
          )}

          {activeTab === 'superhet' && (
            <SuperhetModule
              config={superhetConfig}
              onChangeConfig={(patch) =>
                setSuperhetConfig((prev) => ({ ...prev, ...patch }))
              }
            />
          )}

          {activeTab === 'snr' && (
            <SnrEmphasisModule
              params={params}
              pipeline={pipeline}
              onChange={handleParamsChange}
            />
          )}

          {activeTab === 'linkbudget' && (
            <LinkBudgetModule onSendCnrToSimulator={handleSendCnrFromLinkBudget} />
          )}
        </main>
      </div>

      {/* HELP & GUIDED EXPERIMENTS DRAWER */}
      <HelpPresetsDrawer
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onApplyPreset={handleApplyPreset}
      />
    </div>
  );
}
