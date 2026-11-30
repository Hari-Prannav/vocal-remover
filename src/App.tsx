import { useCallback, useState } from 'react';
import {
  downloadStemsAsZip,
  encodeAudioBufferToWav,
  getBufferForRemoverStem,
  getBufferForSplitterStem,
  triggerBlobDownload,
} from './audio/stemEngine';
import { useStemPlayer } from './audio/useStemPlayer';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { SettingsModal } from './components/SettingsModal';
import { SplitterView } from './components/SplitterView';
import { VocalRemoverView } from './components/VocalRemoverView';
import type {
  RemoverChannelState,
  SplitterStemKey,
  SplitterStemState,
  StudioSettings,
  StudioView,
} from './types/studio';

const INITIAL_REMOVER_MUSIC: RemoverChannelState = {
  gain: 100,
  muted: false,
};

const INITIAL_REMOVER_VOCALS: RemoverChannelState = {
  gain: 100,
  muted: false,
};

const INITIAL_SPLITTER_STEMS: SplitterStemState[] = [
  {
    key: 'vocals',
    label: 'Vocals',
    accentColor: 'tertiary',
    gain: 100,
    muted: false,
  },
  {
    key: 'bass',
    label: 'Bass',
    accentColor: 'primary',
    gain: 100,
    muted: false,
  },
  {
    key: 'drums',
    label: 'Drums',
    accentColor: 'secondary',
    gain: 100,
    muted: false,
  },
  {
    key: 'other',
    label: 'Other',
    accentColor: 'violet',
    gain: 100,
    muted: false,
  },
];

export default function App() {
  const [activeView, setActiveView] = useState<StudioView>('vocal-remover');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<StudioSettings>({
    sampleRate: 44100,
    bitDepth: 24,
    latencyMode: 'Zero-Phase Precision',
    gpuAccelerated: true,
    autoNormalizeExport: true,
  });

  const [musicChannel, setMusicChannel] = useState<RemoverChannelState>(
    INITIAL_REMOVER_MUSIC,
  );
  const [vocalsChannel, setVocalsChannel] = useState<RemoverChannelState>(
    INITIAL_REMOVER_VOCALS,
  );
  const [splitterStems, setSplitterStems] = useState<SplitterStemState[]>(
    INITIAL_SPLITTER_STEMS,
  );
  const [pitchSemitones, setPitchSemitones] = useState(0);
  const [tempo, setTempo] = useState(1);

  const {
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
    seekTo,
    skipBy,
  } = useStemPlayer(
    activeView,
    { music: musicChannel, vocals: vocalsChannel },
    splitterStems,
    pitchSemitones,
    tempo,
  );

  const updateMusic = useCallback((patch: Partial<RemoverChannelState>) => {
    setMusicChannel((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateVocals = useCallback((patch: Partial<RemoverChannelState>) => {
    setVocalsChannel((prev) => ({ ...prev, ...patch }));
  }, []);

  const updateSplitterStem = useCallback(
    (key: SplitterStemKey, patch: Partial<SplitterStemState>) => {
      setSplitterStems((prev) =>
        prev.map((stem) => (stem.key === key ? { ...stem, ...patch } : stem)),
      );
    },
    [],
  );

  const ensureStemsForExport = useCallback(async () => {
    if (stems) return stems;
    return loadDemoSession(trackMeta.name, false);
  }, [loadDemoSession, stems, trackMeta.name]);

  const handleExportRemover = useCallback(
    async (which: 'music' | 'vocals' | 'both') => {
      const readyStems = await ensureStemsForExport();
      const base = trackMeta.name.replace(/\.[^.]+$/, '');

      if (which === 'music') {
        const buf = getBufferForRemoverStem(readyStems, 'music');
        const wav = encodeAudioBufferToWav(
          buf,
          musicChannel.muted ? 0 : musicChannel.gain / 100,
        );
        triggerBlobDownload(wav, `${base}_instrumental.wav`);
        setStatusMessage(`Exported ${base}_instrumental.wav`);
      } else if (which === 'vocals') {
        const buf = getBufferForRemoverStem(readyStems, 'vocals');
        const wav = encodeAudioBufferToWav(
          buf,
          vocalsChannel.muted ? 0 : vocalsChannel.gain / 100,
        );
        triggerBlobDownload(wav, `${base}_vocals.wav`);
        setStatusMessage(`Exported ${base}_vocals.wav`);
      } else {
        await downloadStemsAsZip(trackMeta.name, [
          {
            name: `${base}_instrumental.wav`,
            buffer: readyStems.instrumental,
            gainScale: musicChannel.muted ? 0 : musicChannel.gain / 100,
          },
          {
            name: `${base}_vocals.wav`,
            buffer: readyStems.vocals,
            gainScale: vocalsChannel.muted ? 0 : vocalsChannel.gain / 100,
          },
        ]);
        setStatusMessage(`Exported ${base}_stems.zip`);
      }
      setTimeout(() => setStatusMessage(null), 2400);
    },
    [
      ensureStemsForExport,
      musicChannel.gain,
      musicChannel.muted,
      setStatusMessage,
      trackMeta.name,
      vocalsChannel.gain,
      vocalsChannel.muted,
    ],
  );

  const handleExportSingleSplitter = useCallback(
    async (key: SplitterStemKey) => {
      const readyStems = await ensureStemsForExport();
      const base = trackMeta.name.replace(/\.[^.]+$/, '');
      const stem = splitterStems.find((s) => s.key === key);
      const buf = getBufferForSplitterStem(readyStems, key);
      const gain = stem?.muted ? 0 : (stem?.gain ?? 100) / 100;
      const wav = encodeAudioBufferToWav(buf, gain);
      triggerBlobDownload(wav, `${base}_${key}.wav`);
      setStatusMessage(`Exported ${base}_${key}.wav`);
      setTimeout(() => setStatusMessage(null), 2400);
    },
    [ensureStemsForExport, setStatusMessage, splitterStems, trackMeta.name],
  );

  const handleExportAllSplitter = useCallback(async () => {
    const readyStems = await ensureStemsForExport();
    const base = trackMeta.name.replace(/\.[^.]+$/, '');
    await downloadStemsAsZip(
      trackMeta.name,
      splitterStems.map((s) => ({
        name: `${base}_${s.key}.wav`,
        buffer: getBufferForSplitterStem(readyStems, s.key),
        gainScale: s.muted ? 0 : s.gain / 100,
      })),
    );
    setStatusMessage(`Bundled all 4 stems to ${base}_stems.zip`);
    setTimeout(() => setStatusMessage(null), 2400);
  }, [ensureStemsForExport, setStatusMessage, splitterStems, trackMeta.name]);

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <Header
        activeView={activeView}
        onSelectView={setActiveView}
        onOpenSettings={() => setSettingsOpen(true)}
        isAnalyzing={isAnalyzing}
      />

      {statusMessage && !isAnalyzing && (
        <div className="fixed top-20 right-6 z-50 px-4 py-2.5 rounded-lg bg-surface-container-high border border-primary/40 shadow-[0_0_20px_rgba(0,210,255,0.22)] flex items-center gap-2 font-label-md text-label-md text-primary">
          <span className="w-2 h-2 rounded-full bg-primary-container animate-pulse" />
          <span>{statusMessage}</span>
        </div>
      )}

      <main className="w-full flex-1 pt-16 bg-surface">
        {activeView === 'vocal-remover' ? (
          <VocalRemoverView
            trackMeta={trackMeta}
            musicChannel={musicChannel}
            vocalsChannel={vocalsChannel}
            musicPeaks={peaks.instrumental}
            vocalsPeaks={peaks.vocals}
            currentTime={currentTime}
            isPlaying={isPlaying}
            isAnalyzing={isAnalyzing}
            analysisProgress={analysisProgress}
            statusMessage={statusMessage}
            pitchSemitones={pitchSemitones}
            tempo={tempo}
            onUpdateMusic={updateMusic}
            onUpdateVocals={updateVocals}
            onPitchChange={setPitchSemitones}
            onTempoChange={setTempo}
            onLoadDemo={async () => {
              await loadDemoSession('Spider_Verse_Master_Mix.wav', false);
            }}
            onUploadFile={loadAudioFile}
            onTogglePlay={togglePlayPause}
            onSkipBy={skipBy}
            onSeek={seekTo}
            onExportStem={handleExportRemover}
          />
        ) : (
          <SplitterView
            trackMeta={trackMeta}
            stemsState={splitterStems}
            stemPeaks={{
              vocals: peaks.vocals,
              bass: peaks.bass,
              drums: peaks.drums,
              other: peaks.other,
            }}
            currentTime={currentTime}
            isPlaying={isPlaying}
            isAnalyzing={isAnalyzing}
            analysisProgress={analysisProgress}
            statusMessage={statusMessage}
            pitchSemitones={pitchSemitones}
            tempo={tempo}
            onUpdateStem={updateSplitterStem}
            onPitchChange={setPitchSemitones}
            onTempoChange={setTempo}
            onUploadFile={loadAudioFile}
            onTogglePlay={togglePlayPause}
            onSkipBy={skipBy}
            onSeek={seekTo}
            onExportSingleStem={handleExportSingleSplitter}
            onExportAllZip={handleExportAllSplitter}
          />
        )}
      </main>

      <Footer sampleRate={settings.sampleRate} isAnalyzing={isAnalyzing} />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onChange={setSettings}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
