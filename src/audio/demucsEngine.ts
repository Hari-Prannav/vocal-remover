import * as ort from 'onnxruntime-web';
import { CONSTANTS, DemucsProcessor, type DemucsProgressInfo } from 'demucs-web';

const MODEL_DB_NAME = 'track-split-ai-models';
const MODEL_STORE_NAME = 'onnx-models';
const MODEL_KEY = 'htdemucs_embedded_v4';

export interface DemucsRunCallbacks {
  onStatus?: (message: string, progressPct?: number) => void;
}

export interface DemucsSeparatedOutput {
  instrumentalL: Float32Array;
  instrumentalR: Float32Array;
  vocalsL: Float32Array;
  vocalsR: Float32Array;
  bassL: Float32Array;
  bassR: Float32Array;
  drumsL: Float32Array;
  drumsR: Float32Array;
  otherL: Float32Array;
  otherR: Float32Array;
  sampleRate: number;
  backend: 'webgpu' | 'wasm';
}

function openModelDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(MODEL_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MODEL_STORE_NAME)) {
        db.createObjectStore(MODEL_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readCachedModel(): Promise<ArrayBuffer | null> {
  try {
    const db = await openModelDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(MODEL_STORE_NAME, 'readonly');
      const req = tx.objectStore(MODEL_STORE_NAME).get(MODEL_KEY);
      req.onsuccess = () => {
        resolve(req.result instanceof ArrayBuffer ? req.result : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function writeCachedModel(buffer: ArrayBuffer): Promise<void> {
  try {
    const db = await openModelDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MODEL_STORE_NAME, 'readwrite');
      const req = tx.objectStore(MODEL_STORE_NAME).put(buffer, MODEL_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore IndexedDB quota/private-mode errors
  }
}

async function fetchModelWithProgress(
  url: string,
  onDownloadProgress: (loaded: number, total: number) => void,
): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Model download failed (${response.status})`);
  }

  const contentLength = response.headers.get('Content-Length');
  const total = contentLength ? parseInt(contentLength, 10) : 0;

  if (!response.body || !total) {
    const buf = await response.arrayBuffer();
    onDownloadProgress(buf.byteLength, buf.byteLength);
    return buf;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onDownloadProgress(loaded, total);
  }

  const combined = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }
  return combined.buffer;
}

let cachedProcessor: DemucsProcessor | null = null;
let cachedBackend: 'webgpu' | 'wasm' = 'wasm';
let activeProgressHandler: ((info: DemucsProgressInfo) => void) | null = null;
let initPromise: Promise<{ processor: DemucsProcessor; backend: 'webgpu' | 'wasm' }> | null =
  null;

async function detectPreferredBackend(): Promise<'webgpu' | 'wasm'> {
  if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
    try {
      const gpu = navigator.gpu as { requestAdapter: () => Promise<unknown | null> };
      const adapter = await gpu.requestAdapter();
      if (adapter) return 'webgpu';
    } catch {
      // Fallback to WASM
    }
  }
  return 'wasm';
}

async function getDemucsProcessor(
  onStatus?: (msg: string, pct?: number) => void,
): Promise<{ processor: DemucsProcessor; backend: 'webgpu' | 'wasm' }> {
  if (cachedProcessor) {
    return { processor: cachedProcessor, backend: cachedBackend };
  }
  if (initPromise) return initPromise;

  initPromise = (async () => {
    // Load WASM binary once via ArrayBuffer and keep numThreads=1 so Vite's single-bundle
    // entry never executes inside a pthread WebWorker (where `document` is undefined).
    // WebGPU handles heavy model ops on GPU; WASM fallback retains full SIMD.
    const wasmUrl = `${window.location.origin}/ort/ort-wasm-simd-threaded.jsep.wasm`;
    const wasmRes = await fetch(wasmUrl);
    if (!wasmRes.ok) {
      throw new Error(`Failed to fetch ORT WASM (${wasmRes.status})`);
    }
    ort.env.wasm.wasmBinary = await wasmRes.arrayBuffer();
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.simd = true;

    const backend = await detectPreferredBackend();
    cachedBackend = backend;

    const processor = new DemucsProcessor({
      ort,
      sessionOptions: {
        executionProviders: backend === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm'],
        graphOptimizationLevel: 'basic',
      },
      onProgress: (info) => activeProgressHandler?.(info),
    });

    onStatus?.('Checking local HTDemucs v4 AI model cache...', 2);
    let modelBuffer = await readCachedModel();

    if (!modelBuffer) {
      onStatus?.('Downloading HTDemucs v4 AI model (first run only)...', 4);
      modelBuffer = await fetchModelWithProgress(
        CONSTANTS.DEFAULT_MODEL_URL,
        (loaded, total) => {
          const pct = total > 0 ? Math.round((loaded / total) * 100) : 0;
          const mbLoaded = (loaded / 1024 / 1024).toFixed(0);
          const mbTotal = total > 0 ? (total / 1024 / 1024).toFixed(0) : '172';
          onStatus?.(
            `Downloading HTDemucs AI model: ${mbLoaded}/${mbTotal} MB (${pct}%)`,
            pct,
          );
        },
      );
      onStatus?.('Caching HTDemucs model locally...', 99);
      await writeCachedModel(modelBuffer);
    }

    onStatus?.(
      `Initializing HTDemucs AI (${backend === 'webgpu' ? 'WebGPU' : 'WASM'})...`,
      10,
    );
    await processor.loadModel(modelBuffer);

    cachedProcessor = processor;
    return { processor, backend };
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

/**
 * Resamples an AudioBuffer to 44,100 Hz stereo as required by HTDemucs.
 */
async function resampleTo44100Stereo(
  sourceBuffer: AudioBuffer,
): Promise<{ left: Float32Array; right: Float32Array }> {
  const targetSr = CONSTANTS.SAMPLE_RATE;

  if (sourceBuffer.sampleRate === targetSr) {
    const left = new Float32Array(sourceBuffer.getChannelData(0));
    const right =
      sourceBuffer.numberOfChannels > 1
        ? new Float32Array(sourceBuffer.getChannelData(1))
        : new Float32Array(left);
    return { left, right };
  }

  const targetLength = Math.max(1, Math.round(sourceBuffer.duration * targetSr));
  const offline = new OfflineAudioContext(2, targetLength, targetSr);
  const src = offline.createBufferSource();
  src.buffer = sourceBuffer;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();

  return {
    left: new Float32Array(rendered.getChannelData(0)),
    right: new Float32Array(rendered.getChannelData(1)),
  };
}

/**
 * Runs Meta's HTDemucs v4 neural network in the browser via ONNX Runtime Web.
 * Isolates lead + chorus into `vocals`, and places all accompaniment into `drums`, `bass`, `other`
 * (and combined `instrumental = drums + bass + other`).
 */
export async function separateWithDemucs(
  sourceBuffer: AudioBuffer,
  callbacks?: DemucsRunCallbacks,
): Promise<DemucsSeparatedOutput> {
  const { processor, backend } = await getDemucsProcessor(callbacks?.onStatus);

  activeProgressHandler = ({ progress, currentSegment, totalSegments }) => {
    const pct = Math.min(99, Math.max(1, Math.round(progress * 100)));
    callbacks?.onStatus?.(
      `HTDemucs AI separating lead/chorus & stems... ${pct}% (${currentSegment}/${totalSegments})`,
      pct,
    );
  };

  callbacks?.onStatus?.('Preparing 44.1kHz stereo audio...', 5);
  const { left, right } = await resampleTo44100Stereo(sourceBuffer);

  let result;
  try {
    result = await processor.separate(left, right);
  } finally {
    activeProgressHandler = null;
  }

  const len = result.vocals.left.length;
  const instrumentalL = new Float32Array(len);
  const instrumentalR = new Float32Array(len);

  for (let i = 0; i < len; i++) {
    instrumentalL[i] =
      result.drums.left[i] + result.bass.left[i] + result.other.left[i];
    instrumentalR[i] =
      result.drums.right[i] + result.bass.right[i] + result.other.right[i];
  }

  callbacks?.onStatus?.('HTDemucs AI stem separation complete', 100);

  return {
    instrumentalL,
    instrumentalR,
    vocalsL: result.vocals.left,
    vocalsR: result.vocals.right,
    bassL: result.bass.left,
    bassR: result.bass.right,
    drumsL: result.drums.left,
    drumsR: result.drums.right,
    otherL: result.other.left,
    otherR: result.other.right,
    sampleRate: CONSTANTS.SAMPLE_RATE,
    backend,
  };
}
