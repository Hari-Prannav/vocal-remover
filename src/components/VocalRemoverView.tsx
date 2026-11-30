import { useRef, useState } from 'react';
import type { RemoverChannelState, TrackMetadata } from '../types/studio';
import { SimpleStemMixer, type SimpleStemLane } from './SimpleStemMixer';

interface VocalRemoverViewProps {
  trackMeta: TrackMetadata;
  musicChannel: RemoverChannelState;
  vocalsChannel: RemoverChannelState;
  musicPeaks: number[];
  vocalsPeaks: number[];
  currentTime: number;
  isPlaying: boolean;
  isAnalyzing: boolean;
  analysisProgress: number | null;
  statusMessage: string | null;
  pitchSemitones: number;
  tempo: number;
  onUpdateMusic: (patch: Partial<RemoverChannelState>) => void;
  onUpdateVocals: (patch: Partial<RemoverChannelState>) => void;
  onPitchChange: (semitones: number) => void;
  onTempoChange: (tempo: number) => void;
  onLoadDemo: () => Promise<void>;
  onUploadFile: (file: File) => Promise<void>;
  onTogglePlay: () => Promise<void>;
  onSkipBy: (delta: number) => void;
  onSeek: (seconds: number) => void;
  onExportStem: (stem: 'music' | 'vocals' | 'both') => Promise<void>;
}

export function VocalRemoverView({
  trackMeta,
  musicChannel,
  vocalsChannel,
  musicPeaks,
  vocalsPeaks,
  currentTime,
  isPlaying,
  isAnalyzing,
  analysisProgress,
  statusMessage,
  pitchSemitones,
  tempo,
  onUpdateMusic,
  onUpdateVocals,
  onPitchChange,
  onTempoChange,
  onLoadDemo,
  onUploadFile,
  onTogglePlay,
  onSkipBy,
  onSeek,
  onExportStem,
}: VocalRemoverViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedExport, setSelectedExport] = useState<'both' | 'music' | 'vocals'>(
    'both',
  );
  const [isExporting, setIsExporting] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void onUploadFile(file);
  };

  const lanes: SimpleStemLane[] = [
    {
      id: 'music',
      label: 'Music',
      sublabel: 'Instrumental',
      gain: musicChannel.gain,
      muted: musicChannel.muted,
      peaks: musicPeaks,
      accentHex: '#00c4d4',
      onGainChange: (gain) => onUpdateMusic({ gain, muted: gain === 0 }),
      onToggleMute: () => onUpdateMusic({ muted: !musicChannel.muted }),
    },
    {
      id: 'vocals',
      label: 'Vocal',
      sublabel: 'Lead + Chorus',
      gain: vocalsChannel.gain,
      muted: vocalsChannel.muted,
      peaks: vocalsPeaks,
      accentHex: '#8b7dff',
      onGainChange: (gain) => onUpdateVocals({ gain, muted: gain === 0 }),
      onToggleMute: () => onUpdateVocals({ muted: !vocalsChannel.muted }),
    },
  ];

  const handleDownload = async () => {
    setIsExporting(true);
    try {
      await onExportStem(selectedExport);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="w-full px-4 md:px-6 py-7 max-w-6xl mx-auto flex flex-col gap-6">
      {/* Header & Track Status */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span className="font-label-sm text-label-sm text-primary tracking-widest uppercase">
              {trackMeta.engineLabel} • Lead &amp; Chorus Vocal Isolation
            </span>
          </div>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
            Vocal Remover &amp; Isolation
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Isolate lead and chorus vocals into the Vocal track while keeping all
            accompaniment in Music.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void onUploadFile(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={() => void onLoadDemo()}
            className="px-4 py-2 rounded-lg bg-surface-container hover:bg-surface-container-high border border-outline-variant/30 text-on-surface font-label-md text-label-md transition-colors cursor-pointer disabled:opacity-50"
          >
            Load Demo
          </button>
          <button
            type="button"
            disabled={isAnalyzing}
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2 rounded-lg bg-primary-container text-on-primary-container hover:bg-primary font-label-md text-label-md font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[18px]">upload_file</span>
            <span>Browse My Files</span>
          </button>
        </div>
      </div>

      {/* Dropzone / Active File & Progress Banner */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => !isAnalyzing && fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !isAnalyzing) {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl bg-surface-container-lowest border px-5 py-3.5 transition-all cursor-pointer ${
          isDragging
            ? 'border-primary-container shadow-[0_0_24px_rgba(0,210,255,0.2)]'
            : 'border-outline-variant/25 hover:border-primary/40'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <span className="material-symbols-outlined text-primary text-[20px]">
              {isAnalyzing ? 'sync' : 'audiotrack'}
            </span>
            <span className="font-label-md text-label-md text-on-surface truncate">
              {isAnalyzing && statusMessage ? statusMessage : trackMeta.name}
            </span>
          </div>
          <span className="font-label-sm text-label-sm text-on-surface-variant shrink-0">
            {isAnalyzing
              ? `${analysisProgress ?? 0}%`
              : 'Drop MP3, WAV, FLAC, or OGG anywhere here'}
          </span>
        </div>

        {isAnalyzing && analysisProgress !== null && (
          <div className="w-full h-1.5 bg-surface-container-high rounded-full overflow-hidden mt-2.5">
            <div
              className="h-full bg-gradient-to-r from-primary-container to-secondary-container transition-all duration-200"
              style={{ width: `${Math.max(4, analysisProgress)}%` }}
            />
          </div>
        )}
      </div>

      {/* Simplified Vocal Remover Mixer */}
      <SimpleStemMixer
        lanes={lanes}
        durationSeconds={trackMeta.durationSeconds}
        currentTime={currentTime}
        isPlaying={isPlaying}
        pitchSemitones={pitchSemitones}
        tempo={tempo}
        exportOptions={[
          { value: 'both', label: 'Music + Vocal (.ZIP)' },
          { value: 'music', label: 'Music (.WAV)' },
          { value: 'vocals', label: 'Vocal (.WAV)' },
        ]}
        selectedExport={selectedExport}
        isExporting={isExporting}
        onSelectExport={(val) =>
          setSelectedExport(val as 'both' | 'music' | 'vocals')
        }
        onDownload={handleDownload}
        onSeek={onSeek}
        onTogglePlay={onTogglePlay}
        onSkipBy={onSkipBy}
        onPitchChange={onPitchChange}
        onTempoChange={onTempoChange}
      />
    </div>
  );
}
