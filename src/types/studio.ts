export type StudioView = 'vocal-remover' | 'splitter';

export type RemoverStemKey = 'music' | 'vocals';
export type SplitterStemKey = 'vocals' | 'bass' | 'drums' | 'other';

export interface TrackMetadata {
  name: string;
  sampleRate: number;
  bitDepth: number;
  durationSeconds: number;
  isDemo: boolean;
  engineLabel: string;
}

export interface RemoverChannelState {
  gain: number; // 0..100
  muted: boolean;
}

export interface SplitterStemState {
  key: SplitterStemKey;
  label: string;
  accentColor: 'tertiary' | 'primary' | 'secondary' | 'violet';
  gain: number; // 0..100
  muted: boolean;
}

export interface StudioSettings {
  sampleRate: 44100 | 48000 | 96000;
  bitDepth: 16 | 24 | 32;
  latencyMode: 'Zero-Phase Precision' | 'Ultra-Low Latency' | 'Spectral High-Q';
  gpuAccelerated: boolean;
  autoNormalizeExport: boolean;
}
