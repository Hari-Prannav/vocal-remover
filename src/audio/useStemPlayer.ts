import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createDemoStems,
  extractWaveformPeaks,
  separateUploadedAudio,
  type StemBuffers,
  type StemPeaks,
} from './stemEngine';
import type {
  RemoverChannelState,
  SplitterStemKey,
  SplitterStemState,
  StudioView,
  TrackMetadata,
} from '../types/studio';

interface ActiveGraph {
  ctx: AudioContext;
  masterGain: GainNode;
  removerNodes?: {
    music: { src: AudioBufferSourceNode; gain: GainNode };
    vocals: { src: AudioBufferSourceNode; gain: GainNode };
  };
  splitterNodes?: Record<
    SplitterStemKey,
    { src: AudioBufferSourceNode; gain: GainNode }
  >;
}

const DEFAULT_MUSIC_PEAKS = Array.from({ length: 120 }, (_, i) => {
  const base = Math.sin(i * 0.18) * 34 + Math.cos(i * 0.43) * 20;
  return Math.min(96, Math.max(16, Math.round(36 + Math.abs(base))));
});

const DEFAULT_VOCAL_PEAKS = Array.from({ length: 120 }, (_, i) => {
  const phraseRest = (i >= 18 && i <= 25) || (i >= 52 && i <= 62);
  if (phraseRest) return 6;
  const base = Math.sin(i * 0.27) * 44 + Math.cos(i * 0.61) * 20;
  return Math.min(96, Math.max(8, Math.round(22 + Math.abs(base))));
});

const DEFAULT_BASS_PEAKS = Array.from({ length: 120 }, (_, i) =>
  Math.min(95, Math.max(18, Math.round(32 + Math.abs(Math.sin(i * 0.16) * 50)))),
);

const DEFAULT_DRUM_PEAKS = Array.from({ length: 120 }, (_, i) =>
  i % 6 === 0 ? 92 : i % 6 === 3 ? 76 : 22 + ((i * 7) % 22),
);

const DEFAULT_OTHER_PEAKS = Array.from({ length: 120 }, (_, i) =>
  Math.min(88, Math.max(16, Math.round(28 + Math.abs(Math.cos(i * 0.22) * 46)))),
);

export const DEFAULT_TRACK_META: TrackMetadata = {
  name: 'Neon_Mirage_Studio_Master.wav',
  sampleRate: 44100,
  bitDepth: 24,
  durationSeconds: 225,
  isDemo: true,
  engineLabel: 'HTDemucs v4 AI',
};

export function useStemPlayer(
  activeView: StudioView,
  removerChannels: { music: RemoverChannelState; vocals: RemoverChannelState },
  splitterStems: SplitterStemState[],
  pitchSemitones: number,
  tempo: number,
) {
  const [stems, setStems] = useState<StemBuffers | null>(null);
  const [peaks, setPeaks] = useState<StemPeaks>({
    instrumental: DEFAULT_MUSIC_PEAKS,
    vocals: DEFAULT_VOCAL_PEAKS,
    bass: DEFAULT_BASS_PEAKS,
    drums: DEFAULT_DRUM_PEAKS,
    other: DEFAULT_OTHER_PEAKS,
  });
  const [trackMeta, setTrackMeta] = useState<TrackMetadata>(DEFAULT_TRACK_META);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState<number | null>(null);
  const [currentTime, setCurrentTime] = useState(84);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const graphRef = useRef<ActiveGraph | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const playStartWallTimeRef = useRef<number>(0);
  const playStartOffsetRef = useRef<number>(0);
  const rafRef = useRef<number | null>(null);
  const isPlayingRef = useRef(false);
  const durationRef = useRef(DEFAULT_TRACK_META.durationSeconds);
  const tempoRef = useRef(tempo);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    durationRef.current = trackMeta.durationSeconds;
  }, [trackMeta.durationSeconds]);

  useEffect(() => {
    tempoRef.current = tempo;
  }, [tempo]);

  const ensureAudioContext = useCallback((): AudioContext => {
    if (!audioCtxRef.current) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      audioCtxRef.current = new Ctx();
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  const teardownGraph = useCallback(() => {
    isPlayingRef.current = false;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const graph = graphRef.current;
    if (!graph) return;
    try {
      graph.removerNodes?.music.src.stop();
      graph.removerNodes?.vocals.src.stop();
      if (graph.splitterNodes) {
        (Object.keys(graph.splitterNodes) as SplitterStemKey[]).forEach((k) => {
          graph.splitterNodes?.[k].src.stop();
        });
      }
    } catch {
      // Ignore already stopped sources
    }
    try {
      graph.masterGain.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    graphRef.current = null;
  }, []);

  const computeEffectiveDetune = useCallback(
    (pitch: number, rate: number) => {
      // Compensate pitch shift introduced by playbackRate so Pitch and Speed/Tempo act independently
      const rateCents = 1200 * Math.log2(Math.max(0.25, rate));
      return pitch * 100 - rateCents;
    },
    [],
  );

  // Sync volume, mute, pitch, and tempo in real time while playing
  useEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;
    const now = graph.ctx.currentTime;
    const detuneCents = computeEffectiveDetune(pitchSemitones, tempo);

    if (graph.removerNodes) {
      const mGain = removerChannels.music.muted ? 0 : removerChannels.music.gain / 100;
      const vGain = removerChannels.vocals.muted ? 0 : removerChannels.vocals.gain / 100;

      graph.removerNodes.music.gain.gain.setTargetAtTime(mGain, now, 0.02);
      graph.removerNodes.vocals.gain.gain.setTargetAtTime(vGain, now, 0.02);

      graph.removerNodes.music.src.playbackRate.setTargetAtTime(tempo, now, 0.02);
      graph.removerNodes.vocals.src.playbackRate.setTargetAtTime(tempo, now, 0.02);
      graph.removerNodes.music.src.detune.setTargetAtTime(detuneCents, now, 0.02);
      graph.removerNodes.vocals.src.detune.setTargetAtTime(detuneCents, now, 0.02);
    }

    if (graph.splitterNodes) {
      splitterStems.forEach((stem) => {
        const node = graph.splitterNodes?.[stem.key];
        if (!node) return;
        const g = stem.muted ? 0 : stem.gain / 100;
        node.gain.gain.setTargetAtTime(g, now, 0.02);
        node.src.playbackRate.setTargetAtTime(tempo, now, 0.02);
        node.src.detune.setTargetAtTime(detuneCents, now, 0.02);
      });
    }
  }, [
    removerChannels,
    splitterStems,
    pitchSemitones,
    tempo,
    computeEffectiveDetune,
  ]);

  const startPlaybackAt = useCallback(
    async (offsetSeconds: number, providedStems?: StemBuffers) => {
      const targetStems = providedStems ?? stems;
      if (!targetStems) return;

      teardownGraph();
      const ctx = ensureAudioContext();
      const safeOffset = Math.max(
        0,
        Math.min(targetStems.durationSeconds - 0.05, offsetSeconds),
      );

      const masterGain = ctx.createGain();
      masterGain.gain.value = 1;
      masterGain.connect(ctx.destination);

      const detuneCents = computeEffectiveDetune(pitchSemitones, tempo);
      const nextGraph: ActiveGraph = { ctx, masterGain };

      if (activeView === 'vocal-remover') {
        const mSrc = ctx.createBufferSource();
        mSrc.buffer = targetStems.instrumental;
        mSrc.playbackRate.value = tempo;
        mSrc.detune.value = detuneCents;
        const mGain = ctx.createGain();
        mGain.gain.value = removerChannels.music.muted
          ? 0
          : removerChannels.music.gain / 100;
        mSrc.connect(mGain).connect(masterGain);

        const vSrc = ctx.createBufferSource();
        vSrc.buffer = targetStems.vocals;
        vSrc.playbackRate.value = tempo;
        vSrc.detune.value = detuneCents;
        const vGain = ctx.createGain();
        vGain.gain.value = removerChannels.vocals.muted
          ? 0
          : removerChannels.vocals.gain / 100;
        vSrc.connect(vGain).connect(masterGain);

        mSrc.start(0, safeOffset);
        vSrc.start(0, safeOffset);

        nextGraph.removerNodes = {
          music: { src: mSrc, gain: mGain },
          vocals: { src: vSrc, gain: vGain },
        };
      } else {
        const splitterMap = {} as Record<
          SplitterStemKey,
          { src: AudioBufferSourceNode; gain: GainNode }
        >;
        splitterStems.forEach((stem) => {
          const src = ctx.createBufferSource();
          src.buffer = targetStems[stem.key];
          src.playbackRate.value = tempo;
          src.detune.value = detuneCents;
          const gain = ctx.createGain();
          gain.gain.value = stem.muted ? 0 : stem.gain / 100;
          src.connect(gain).connect(masterGain);
          src.start(0, safeOffset);
          splitterMap[stem.key] = { src, gain };
        });
        nextGraph.splitterNodes = splitterMap;
      }

      graphRef.current = nextGraph;
      playStartWallTimeRef.current = ctx.currentTime;
      playStartOffsetRef.current = safeOffset;
      isPlayingRef.current = true;
      setCurrentTime(safeOffset);
      setIsPlaying(true);

      let lastWallTime = ctx.currentTime;
      let accTrackTime = safeOffset;

      const tick = () => {
        if (!isPlayingRef.current || !graphRef.current) return;
        const nowWall = graphRef.current.ctx.currentTime;
        const dt = nowWall - lastWallTime;
        lastWallTime = nowWall;
        accTrackTime += dt * tempoRef.current;

        const dur = targetStems.durationSeconds;
        if (accTrackTime >= dur) {
          setCurrentTime(dur);
          setIsPlaying(false);
          teardownGraph();
          return;
        }
        setCurrentTime(accTrackTime);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [
      activeView,
      stems,
      removerChannels,
      splitterStems,
      pitchSemitones,
      tempo,
      computeEffectiveDetune,
      ensureAudioContext,
      teardownGraph,
    ],
  );

  // Rebuild audio graph when switching between Vocal Remover and Splitter during playback
  useEffect(() => {
    if (isPlayingRef.current && stems) {
      void startPlaybackAt(currentTime, stems);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView]);

  const loadDemoSession = useCallback(
    async (customName?: string, autoPlay = false): Promise<StemBuffers> => {
      setIsAnalyzing(true);
      setAnalysisProgress(40);
      setStatusMessage('Preparing demo stems...');
      const generated = await createDemoStems(44100);
      setStems(generated);
      setPeaks({
        instrumental: extractWaveformPeaks(generated.instrumental, 120),
        vocals: extractWaveformPeaks(generated.vocals, 120),
        bass: extractWaveformPeaks(generated.bass, 120),
        drums: extractWaveformPeaks(generated.drums, 120),
        other: extractWaveformPeaks(generated.other, 120),
      });
      setTrackMeta({
        name: customName ?? 'Spider_Verse_Master_Mix.wav',
        sampleRate: generated.sampleRate,
        bitDepth: 24,
        durationSeconds: generated.durationSeconds,
        isDemo: true,
        engineLabel: 'Demo Studio Stems',
      });
      setCurrentTime(0);
      setIsAnalyzing(false);
      setAnalysisProgress(null);
      setStatusMessage('Demo stems ready');
      setTimeout(() => setStatusMessage(null), 2200);

      if (autoPlay) {
        await startPlaybackAt(0, generated);
      }
      return generated;
    },
    [startPlaybackAt],
  );

  const loadAudioFile = useCallback(
    async (file: File) => {
      teardownGraph();
      setIsPlaying(false);
      setIsAnalyzing(true);
      setAnalysisProgress(2);
      setStatusMessage(`Decoding ${file.name}...`);

      try {
        const ctx = ensureAudioContext();
        const arrayBuf = await file.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrayBuf);
        const separated = await separateUploadedAudio(decoded, (message, pct) => {
          setStatusMessage(message);
          if (typeof pct === 'number') setAnalysisProgress(pct);
        });

        setStems(separated);
        setPeaks({
          instrumental: extractWaveformPeaks(separated.instrumental, 120),
          vocals: extractWaveformPeaks(separated.vocals, 120),
          bass: extractWaveformPeaks(separated.bass, 120),
          drums: extractWaveformPeaks(separated.drums, 120),
          other: extractWaveformPeaks(separated.other, 120),
        });
        setTrackMeta({
          name: file.name,
          sampleRate: separated.sampleRate,
          bitDepth: 24,
          durationSeconds: separated.durationSeconds,
          isDemo: false,
          engineLabel: separated.engineLabel ?? 'HTDemucs v4 AI',
        });
        setCurrentTime(0);
        setStatusMessage(
          `Isolated lead & chorus vocals (${separated.engineLabel ?? 'AI'})`,
        );
        setTimeout(() => setStatusMessage(null), 3200);
      } catch {
        setStatusMessage('Could not decode audio file — try WAV, MP3, or FLAC');
        setTimeout(() => setStatusMessage(null), 3200);
      } finally {
        setIsAnalyzing(false);
        setAnalysisProgress(null);
      }
    },
    [ensureAudioContext, teardownGraph],
  );

  const togglePlayPause = useCallback(async () => {
    if (isPlaying) {
      teardownGraph();
      setIsPlaying(false);
      return;
    }

    if (!stems) {
      const demo = await loadDemoSession(trackMeta.name, false);
      const startAt = currentTime >= demo.durationSeconds ? 0 : currentTime;
      await startPlaybackAt(startAt, demo);
      return;
    }

    const startAt = currentTime >= stems.durationSeconds ? 0 : currentTime;
    await startPlaybackAt(startAt, stems);
  }, [
    currentTime,
    isPlaying,
    loadDemoSession,
    startPlaybackAt,
    stems,
    teardownGraph,
    trackMeta.name,
  ]);

  const stop = useCallback(() => {
    teardownGraph();
    setIsPlaying(false);
    setCurrentTime(0);
  }, [teardownGraph]);

  const seekTo = useCallback(
    (seconds: number) => {
      const clamped = Math.max(0, Math.min(durationRef.current, seconds));
      setCurrentTime(clamped);
      if (isPlayingRef.current && stems) {
        void startPlaybackAt(clamped, stems);
      }
    },
    [startPlaybackAt, stems],
  );

  const skipBy = useCallback(
    (delta: number) => {
      seekTo(currentTime + delta);
    },
    [currentTime, seekTo],
  );

  useEffect(() => {
    return () => {
      teardownGraph();
      if (audioCtxRef.current) {
        void audioCtxRef.current.close();
      }
    };
  }, [teardownGraph]);

  return {
    stems,
    peaks,
    trackMeta,
    isPlaying,
    isAnalyzing,
    analysisProgress,
    currentTime,
    statusMessage,
    setStatusMessage,
    loadDemoSession,
    loadAudioFile,
    togglePlayPause,
    stop,
    seekTo,
    skipBy,
  };
}
