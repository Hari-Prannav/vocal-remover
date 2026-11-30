declare module 'demucs-web' {
  import type * as ort from 'onnxruntime-web';

  export const CONSTANTS: {
    SAMPLE_RATE: number;
    FFT_SIZE: number;
    HOP_SIZE: number;
    TRAINING_SAMPLES: number;
    MODEL_SPEC_BINS: number;
    MODEL_SPEC_FRAMES: number;
    SEGMENT_OVERLAP: number;
    TRACKS: readonly ['drums', 'bass', 'other', 'vocals'];
    DEFAULT_MODEL_URL: string;
  };

  export interface DemucsProgressInfo {
    progress: number;
    currentSegment: number;
    totalSegments: number;
  }

  export interface DemucsStemChannel {
    left: Float32Array;
    right: Float32Array;
  }

  export interface DemucsSeparationResult {
    drums: DemucsStemChannel;
    bass: DemucsStemChannel;
    other: DemucsStemChannel;
    vocals: DemucsStemChannel;
  }

  export interface DemucsProcessorOptions {
    ort: typeof ort;
    modelPath?: string;
    sessionOptions?: ort.InferenceSession.SessionOptions;
    onProgress?: (info: DemucsProgressInfo) => void;
    onLog?: (phase: string, message: string) => void;
    onDownloadProgress?: (loaded: number, total: number) => void;
  }

  export class DemucsProcessor {
    constructor(options: DemucsProcessorOptions);
    loadModel(modelPathOrBuffer?: string | ArrayBuffer): Promise<ort.InferenceSession>;
    separate(
      leftChannel: Float32Array,
      rightChannel: Float32Array,
    ): Promise<DemucsSeparationResult>;
  }
}
