import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { HelpCircle, PlayCircle, RotateCcw } from 'lucide-react';
import { decodeUploadedAudio, generateBuiltInAudioSample } from './dsp/media';
import { runTransceiverPipeline } from './dsp/pipeline';
import {
  DEFAULT_SIM_PARAMS,
  LabTabId,
  SignalStageId,
  SIM_FS,
  SimParams,
} from './dsp/types';
import { resolveActiveTheory, TheoryVerifyAction } from './data/theoryNotes';
import { CascadeStage } from './dsp/theory';
import { BesselExplorerModule } from './modules/BesselExplorerModule';
import { BlockDiagramStrip } from './modules/BlockDiagramStrip';
import { ControlSidebar, VideoQualityPreset } from './modules/ControlSidebar';
import { GuidedPreset, HelpPresetsDrawer } from './modules/HelpPresetsDrawer';
import { LinkBudgetModule } from './modules/LinkBudgetModule';
import { SignalStoryOverlay } from './modules/SignalStoryOverlay';
import { SnrEmphasisModule } from './modules/SnrEmphasisModule';
import { SuperhetConfig, SuperhetModule } from './modules/SuperhetModule';
import { TheoryDrawer } from './modules/TheoryDrawer';
import { TransceiverModule, TransceiverViewId } from './modules/TransceiverModule';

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
  const [activeView, setActiveView] = useState<TransceiverViewId>('overview');
  const [activeStage, setActiveStage] = useState<SignalStageId>('modulated');
  const [isHilbertFilterSelected, setIsHilbertFilterSelected] = useState(false);
  const [params, setParams] = useState<SimParams>(DEFAULT_SIM_PARAMS);
  const [superhetConfig, setSuperhetConfig] = useState<SuperhetConfig>(DEFAULT_SUPERHET);
  const [helpOpen, setHelpOpen] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const [theoryOpen, setTheoryOpen] = useState(false);
  const [linkBudgetVerifyStages, setLinkBudgetVerifyStages] = useState<{
    nonce: number;
    stages: CascadeStage[];
  } | null>(null);

  // Audio state (built-in sample always preserved for Sample Selector switching)
  const builtInAudio = useMemo(() => generateBuiltInAudioSample(SIM_FS, 4.0), []);
  const [uploadedAudioSamples, setUploadedAudioSamples] = useState<Float32Array | null>(null);
  const [uploadedAudioLabel, setUploadedAudioLabel] = useState<string>('');
  const [audioFileName, setAudioFileName] = useState<string | null>(null);
  const [audioSampleMode, setAudioSampleMode] = useState<'builtin' | 'uploaded'>('builtin');
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioAbMode, setAudioAbMode] = useState<'original' | 'recovered'>('recovered');

  // Video state
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoLabel, setVideoLabel] = useState<string>('Built-In Animated Broadcast Test Pattern');
  const [videoFileName, setVideoFileName] = useState<string | null>(null);
  const [videoPlaying, setVideoPlaying] = useState(true);
  const [videoQuality, setVideoQuality] = useState<VideoQualityPreset>('standard');
  const [mediaError, setMediaError] = useState<string | null>(null);

  const [externalFrame, setExternalFrame] = useState<Float64Array | null>(null);

  const activeAudioSamples =
    audioSampleMode === 'uploaded' && uploadedAudioSamples
      ? uploadedAudioSamples
      : builtInAudio;
  const activeAudioLabel =
    audioSampleMode === 'uploaded' && uploadedAudioSamples
      ? uploadedAudioLabel
      : 'Built-In Speech/Chord Sample (4.0s)';

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  const handleParamsChange = useCallback((patch: Partial<SimParams>) => {
    setParams((prev) => {
      const next: SimParams = { ...prev, ...patch };

      // Keep hidden controls from silently altering the active scheme's signal
      if (patch.scheme && patch.scheme !== prev.scheme) {
        if (patch.scheme !== 'FM') {
          next.emphasisEnabled = false;
        }
        if (patch.scheme === 'FM' || patch.scheme === 'PM') {
          next.loPhaseErrorDeg = 0;
          next.loFreqOffsetHz = 0;
        }
        if (patch.scheme === 'SSB-USB' || patch.scheme === 'SSB-LSB' || patch.scheme === 'VSB') {
          // keep Hilbert filter selection valid
        } else {
          setIsHilbertFilterSelected(false);
        }
      }

      // Sync activeStage if a dynamic block disappears
      const emphasisNowActive = next.scheme === 'FM' && next.emphasisEnabled;
      if (!emphasisNowActive) {
        setActiveStage((st) =>
          st === 'preemphasis' ? 'modulated' : st === 'deemphasis' ? 'recovered' : st
        );
      }

      // Auto-select View D (Audio & Video Lab) when choosing Audio/Video, return to Overview otherwise
      if (patch.sourceType && patch.sourceType !== prev.sourceType) {
        if (patch.sourceType === 'audio' || patch.sourceType === 'video') {
          setActiveView('media');
          if (patch.sourceType !== 'audio') setAudioPlaying(false);
        } else {
          setAudioPlaying(false);
          setActiveView((v) => (v === 'media' ? 'overview' : v));
        }
      }

      return next;
    });
  }, []);

  const handleResetDefaults = useCallback(() => {
    setParams(DEFAULT_SIM_PARAMS);
    setSuperhetConfig(DEFAULT_SUPERHET);
    setActiveTab('transceiver');
    setActiveView('overview');
    setActiveStage('modulated');
    setIsHilbertFilterSelected(false);
    setAudioPlaying(false);
    setAudioAbMode('recovered');
    setAudioSampleMode('builtin');
    setVideoPlaying(true);
    setVideoQuality('standard');
    setExternalFrame(null);
    setMediaError(null);
  }, []);

  const handleAudioFileSelected = useCallback(async (file: File) => {
    setMediaError(null);
    try {
      const decoded = await decodeUploadedAudio(file, SIM_FS, 20);
      setUploadedAudioSamples(decoded.samples);
      setAudioFileName(decoded.name);
      setUploadedAudioLabel(`${decoded.name} (${decoded.durationSec.toFixed(1)}s @ 32.8 kHz)`);
      setAudioSampleMode('uploaded');
      setAudioPlaying(false);
      setParams((prev) => ({ ...prev, sourceType: 'audio' }));
      setActiveView('media');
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
        setVideoPlaying(true);
        setParams((prev) => ({ ...prev, sourceType: 'video' }));
        setActiveView('media');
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
      if (
        preset.paramsPatch.sourceType === 'video' ||
        preset.paramsPatch.sourceType === 'audio'
      ) {
        setActiveView('media');
      } else {
        setActiveView('overview');
        setAudioPlaying(false);
      }
    }
    if (preset.superhetPatch) {
      setSuperhetConfig((prev) => ({ ...prev, ...preset.superhetPatch }));
    }
    if (preset.targetStage) {
      setActiveStage(preset.targetStage);
      setIsHilbertFilterSelected(false);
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
    setActiveView('overview');
    setActiveStage('channel');
    setIsHilbertFilterSelected(false);
  }, []);

  const pipeline = useMemo(
    () => runTransceiverPipeline(params, externalFrame),
    [params, externalFrame]
  );

  const resolvedTheory = useMemo(
    () => resolveActiveTheory(activeTab, activeView, params),
    [activeTab, activeView, params]
  );

  const handleToggleTheory = useCallback(() => {
    setTheoryOpen((prev) => !prev);
  }, []);

  const handleVerifyTheoryNow = useCallback(
    (action: TheoryVerifyAction) => {
      if (action.paramsPatch) {
        handleParamsChange(action.paramsPatch);
      }
      if (action.superhetPatch) {
        setSuperhetConfig((prev) => ({ ...prev, ...action.superhetPatch }));
      }
      if (action.swapLinkBudgetStages) {
        setLinkBudgetVerifyStages({
          nonce: Date.now(),
          stages: action.swapLinkBudgetStages,
        });
      }
    },
    [handleParamsChange]
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0F17] text-slate-200">
      {/* TOP BAR */}
      <header className="h-12 bg-[#0F1522] border-b border-slate-800 px-4 flex items-center justify-between gap-6 shrink-0">
        <div className="text-sm font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          CommLab
        </div>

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

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setAudioPlaying(false);
              setStoryOpen(true);
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-sky-300 bg-sky-500/15 border border-sky-500/40 rounded hover:bg-sky-500/20 transition-colors whitespace-nowrap shrink-0"
          >
            <PlayCircle className="w-3.5 h-3.5" />
            <span>Signal Story</span>
          </button>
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

      {/* TAB 1: DYNAMIC BLOCK DIAGRAM + EXPLAINER BANNER + TRANSCEIVER SIDEBAR + 4-VIEW WORKSPACE */}
      {activeTab === 'transceiver' && (
        <>
          <BlockDiagramStrip
            activeStage={activeStage}
            isHilbertFilterSelected={isHilbertFilterSelected}
            onSelectStage={(stage, isHilbert) => {
              setActiveStage(stage);
              setIsHilbertFilterSelected(Boolean(isHilbert));
            }}
            params={params}
          />

          <div className="flex-1 flex flex-col lg:flex-row min-h-0">
            <ControlSidebar
              params={params}
              onChange={handleParamsChange}
              onAudioFileSelected={handleAudioFileSelected}
              onVideoFileSelected={handleVideoFileSelected}
              audioFileName={audioFileName}
              audioSampleMode={audioSampleMode}
              onSelectAudioSampleMode={(mode) => {
                setAudioSampleMode(mode);
                setAudioPlaying(false);
              }}
              audioPlaying={audioPlaying}
              onToggleAudioPlay={() => setAudioPlaying((p) => !p)}
              audioAbMode={audioAbMode}
              onChangeAudioAbMode={setAudioAbMode}
              videoFileName={videoFileName}
              videoPlaying={videoPlaying}
              onToggleVideoPlay={() => setVideoPlaying((p) => !p)}
              videoQuality={videoQuality}
              onChangeVideoQuality={setVideoQuality}
              mediaError={mediaError}
              theoryOpen={theoryOpen}
              onToggleTheory={handleToggleTheory}
            />

            <main className="flex-1 min-w-0 p-3.5 overflow-y-auto">
              <TransceiverModule
                params={params}
                pipeline={pipeline}
                activeStage={activeStage}
                isHilbertFilterSelected={isHilbertFilterSelected}
                activeView={activeView}
                onChangeView={setActiveView}
                audioSamples={activeAudioSamples}
                audioLabel={activeAudioLabel}
                audioPlaying={audioPlaying}
                onAudioPlayingChange={setAudioPlaying}
                audioAbMode={audioAbMode}
                onChangeAudioAbMode={setAudioAbMode}
                videoUrl={videoUrl}
                videoLabel={videoLabel}
                videoPlaying={videoPlaying}
                onVideoPlayingChange={setVideoPlaying}
                videoQuality={videoQuality}
                onChangeVideoQuality={setVideoQuality}
                onLiveFrameUpdate={setExternalFrame}
                onSwitchSource={(src) => handleParamsChange({ sourceType: src })}
              />
            </main>
          </div>
        </>
      )}

      {/* TABS 2–5: DEDICATED TAB-SPECIFIC SIDEBARS (FULL BREATHING ROOM FOR PLOTS) */}
      {activeTab === 'bessel' && (
        <BesselExplorerModule
          params={params}
          onChange={handleParamsChange}
          theoryOpen={theoryOpen}
          onToggleTheory={handleToggleTheory}
        />
      )}

      {activeTab === 'superhet' && (
        <SuperhetModule
          config={superhetConfig}
          onChangeConfig={(patch) =>
            setSuperhetConfig((prev) => ({ ...prev, ...patch }))
          }
          theoryOpen={theoryOpen}
          onToggleTheory={handleToggleTheory}
        />
      )}

      {activeTab === 'snr' && (
        <SnrEmphasisModule
          params={params}
          pipeline={pipeline}
          onChange={handleParamsChange}
          theoryOpen={theoryOpen}
          onToggleTheory={handleToggleTheory}
        />
      )}

      {activeTab === 'linkbudget' && (
        <LinkBudgetModule
          onSendCnrToSimulator={handleSendCnrFromLinkBudget}
          theoryOpen={theoryOpen}
          onToggleTheory={handleToggleTheory}
          verifyStagesPatch={linkBudgetVerifyStages}
        />
      )}

      {/* HELP & GUIDED EXPERIMENTS DRAWER */}
      <HelpPresetsDrawer
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onApplyPreset={handleApplyPreset}
      />

      {/* SECTION-SCOPED NON-BLOCKING THEORY DRAWER */}
      <TheoryDrawer
        open={theoryOpen}
        resolved={resolvedTheory}
        onClose={() => setTheoryOpen(false)}
        onVerifyNow={handleVerifyTheoryNow}
      />

      {/* SIGNAL STORY STEP-BY-STEP WALKTHROUGH OVERLAY */}
      <SignalStoryOverlay
        open={storyOpen}
        onClose={() => setStoryOpen(false)}
        liveParams={params}
        externalFrame={externalFrame}
        audioSamples={activeAudioSamples}
        onApplyParamsToApp={handleParamsChange}
      />
    </div>
  );
}
