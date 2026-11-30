import { useRef, useState } from 'react';
import type {
  SplitterStemKey,
  SplitterStemState,
  TrackMetadata,
} from '../types/studio';
import { SimpleStemMixer, type SimpleStemLane } from './SimpleStemMixer';

interface SplitterViewProps {
  trackMeta: TrackMetadata;
  stemsState: SplitterStemState[];
  stemPeaks: Record<SplitterStemKey, number[]>;
  currentTime: number;
  isPlaying: boolean;
  isAnalyzing: boolean;
  analysisProgress: number | null;
  statusMessage: string | null;
  pitchSemitones: number;
  tempo: number;
  onUpdateStem: (key: SplitterStemKey, patch: Partial<SplitterStemState>) => void;
  onPitchChange: (semitones: number) => void;
  onTempoChange: (tempo: number) => void;
  onUploadFile: (file: File) => Promise<void>;
  onTogglePlay: () => Promise<void>;
  onSkipBy: (delta: number) => void;
  onSeek: (seconds: number) => void;
  onExportSingleStem: (key: SplitterStemKey) => Promise<void>;
  onExportAllZip: () => Promise<void>;
}

const STEM_COLORS: Record<SplitterStemKey, string> = {
  vocals: '#8b7dff',
  bass: '#00c4d4',
  drums: '#f472b6',
  other: '#a78bfa',
};

const STEM_SUBLABELS: Record<SplitterStemKey, string> = {
  vocals: 'Lead + Chorus',
  bass: 'Low-End',
  drums: 'Percussion',
  other: 'Instruments',
};

export function SplitterView({
  trackMeta,
  stemsState,
  stemPeaks,
  currentTime,
  isPlaying,
  isAnalyzing,
  analysisProgress,
  statusMessage,
  pitchSemitones,
  tempo,
  onUpdateStem,
  onPitchChange,
  onTempoChange,
  onUploadFile,
  onTogglePlay,
  onSkipBy,
  onSeek,
  onExportSingleStem,
  onExportAllZip,
}: SplitterViewProps) {
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [selectedExport, setSelectedExport] = useState<'all' | SplitterStemKey>('all');
  const [isExporting, setIsExporting] = useState(false);

  const lanes: SimpleStemLane[] = stemsState.map((stem) => ({
    id: stem.key,
    label: stem.label,
    sublabel: STEM_SUBLABELS[stem.key],
    gain: stem.gain,
    muted: stem.muted,
    peaks: stemPeaks[stem.key],
    accentHex: STEM_COLORS[stem.key],
    onGainChange: (gain) => onUpdateStem(stem.key, { gain, muted: gain === 0 }),
    onToggleMute: () => onUpdateStem(stem.key, { muted: !stem.muted }),
  }));

  const handleDownload = async () => {
    setIsExporting(true);
    try {
      if (selectedExport === 'all') {
        await onExportAllZip();
      } else {
        await onExportSingleStem(selectedExport);
      }
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="w-full max-w-6xl mx-auto px-4 md:px-6 py-7 flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
            <span className="font-label-sm text-label-sm text-primary tracking-widest uppercase">
              {trackMeta.engineLabel} • 4-Stem Separation
            </span>
          </div>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
            4-Stem Audio Splitter
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Isolate lead &amp; chorus Vocals separately from Bass, Drums, and Other
            accompaniment.
          </p>
        </div>

        <div>
          <input
            ref={replaceInputRef}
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
            onClick={() => replaceInputRef.current?.click()}
            className="px-4 py-2 rounded-lg bg-primary-container text-on-primary-container hover:bg-primary font-label-md text-label-md font-semibold flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[18px]">sync_alt</span>
            <span>Replace Track</span>
          </button>
        </div>
      </div>

      {/* Dropzone / Active Track Bar */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => !isAnalyzing && replaceInputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !isAnalyzing) {
            e.preventDefault();
            replaceInputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void onUploadFile(file);
        }}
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

      {/* Simplified 4-Stem Splitter Mixer */}
      <SimpleStemMixer
        lanes={lanes}
        durationSeconds={trackMeta.durationSeconds}
        currentTime={currentTime}
        isPlaying={isPlaying}
        pitchSemitones={pitchSemitones}
        tempo={tempo}
        exportOptions={[
          { value: 'all', label: 'All 4 Stems (.ZIP)' },
          { value: 'vocals', label: 'Vocals (.WAV)' },
          { value: 'bass', label: 'Bass (.WAV)' },
          { value: 'drums', label: 'Drums (.WAV)' },
          { value: 'other', label: 'Other (.WAV)' },
        ]}
        selectedExport={selectedExport}
        isExporting={isExporting}
        onSelectExport={(val) =>
          setSelectedExport(val as 'all' | SplitterStemKey)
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
