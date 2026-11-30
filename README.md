# Across The Tracks — AI Vocal Remover & 4-Stem Audio Splitter

A 100% client-side AI vocal remover and 4-stem audio splitter running directly in the browser using **Meta HTDemucs v4** (`demucs-web` + `onnxruntime-web` via WebGPU / SIMD WASM), paired with a real-time Web Audio mixer and WAV/ZIP exporter.

**Live App:** https://vocal-remover-silk.vercel.app

---

## Features

- **2-Stem Vocal Remover (`Vocal Remover` tab)**
  - Separates **lead & chorus vocals** into the `Vocal` stem while preserving all accompaniment (drums, bass, guitars, synths) in the `Music` stem.
- **4-Stem Audio Splitter (`Splitter` tab)**
  - Decomposes mixed audio into **Vocals**, **Bass**, **Drums**, and **Other** stems.
- **100% Client-Side Neural AI + Offline Fallback**
  - Runs **HTDemucs v4** (`htdemucs_embedded.onnx`) locally in your browser via **WebGPU** (with **WASM SIMD** fallback) — your audio files never leave your device.
  - Downloads the ~172 MB ONNX model **once** and caches it locally in browser **IndexedDB** (`track-split-ai-models`) for instant reuse across sessions.
  - Automatically falls back to a built-in **STFT Mid/Side + Morphological HPSS** spectral separator (`src/audio/spectralSeparator.ts`) if offline or if model download fails.
- **Clean Studio Mixer & Live DSP Controls**
  - Per-stem mute toggle and volume slider aligned alongside synchronized mirrored waveforms with click-to-seek playhead scrubbing.
  - Real-time **Pitch** (`-12` to `+12` semitones) and **Speed/Tempo** (`0.50x` to `1.50x`) playback controls powered by the Web Audio API.
  - Built-in synthesized multi-stem **Demo Track** for instant playback and export testing.
- **Lossless WAV & Multi-Stem ZIP Export**
  - Export individual stems as 16-bit PCM `.wav` files or bundle all stems into a single `.zip` archive via `jszip`.

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4
- **Neural Audio Engine:** `demucs-web`, `onnxruntime-web` (WebGPU & SIMD WASM)
- **Fallback DSP Engine:** Custom 2048-point STFT + Mid/Side Spectral Subtraction + Morphological HPSS
- **Audio Playback & Export:** Web Audio API (`AudioContext`, `OfflineAudioContext`, `AudioBufferSourceNode`), PCM WAV encoder, `jszip`
- **Linting:** `oxlint`

---

## Project Structure

```text
├── public/
│   ├── favicon.svg
│   └── ort/                          # Auto-populated ONNX Runtime WASM (gitignored)
├── scripts/
│   └── copy-ort-wasm.mjs             # Copies ort-wasm-simd-threaded.jsep.wasm into public/ort/
├── src/
│   ├── audio/
│   │   ├── demucsEngine.ts           # HTDemucs v4 ONNX loader, IndexedDB cache & 44.1kHz resampler
│   │   ├── spectralSeparator.ts      # Chunked STFT + Mid/Side + HPSS fallback separator
│   │   ├── stemEngine.ts             # Orchestration, demo stem synth, WAV & ZIP exporters
│   │   └── useStemPlayer.ts          # Synchronized multi-stem Web Audio player & Pitch/Tempo hook
│   ├── components/
│   │   ├── Footer.tsx                # Engine status strip
│   │   ├── Header.tsx                # Navigation (Vocal Remover / Splitter) & settings trigger
│   │   ├── SettingsModal.tsx         # Sample rate, bit depth, and DSP engine configuration
│   │   ├── SimpleStemMixer.tsx       # Unified stem cards, mirrored waveforms, Pitch/Tempo & transport
│   │   ├── SplitterView.tsx          # 4-stem splitter view
│   │   └── VocalRemoverView.tsx      # 2-stem vocal remover view
│   ├── types/
│   │   ├── demucs-web.d.ts           # TypeScript declarations for demucs-web
│   │   └── studio.ts                 # Studio state & stem interfaces
│   ├── App.tsx
│   ├── index.css                     # Obsidian Spectral DAW theme tokens & slider styles
│   └── main.tsx
├── index.html
├── package.json
├── vercel.json                       # COOP/COEP & WASM headers for Vercel deployment
└── vite.config.ts                    # Vite dev/preview COOP/COEP headers & chunk splitting
```

---

## Local Development

### Prerequisites
- Node.js 20+ (tested on Node 24) and npm

### Setup & Run

```bash
# Install dependencies (postinstall automatically copies ONNX WASM to public/ort/)
npm install

# Start the development server (http://localhost:5173)
npm run dev
```

### Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Copies ONNX Runtime WASM (via `predev`) and starts Vite dev server |
| `npm run build` | Copies ONNX Runtime WASM (`prebuild`), type-checks with `tsc -b`, and builds `dist/` |
| `npm run lint` | Runs `oxlint src` |
| `npm run preview` | Previews the production `dist/` build locally with COOP/COEP headers |

---

## Deployment (Vercel)

This repository includes [vercel.json](vercel.json) configured for Vite static builds and ONNX Runtime WebGPU/WASM execution:

- **Cross-Origin Isolation Headers:**
  - `Cross-Origin-Opener-Policy: same-origin`
  - `Cross-Origin-Embedder-Policy: credentialless`
- **WASM Delivery:**
  - `scripts/copy-ort-wasm.mjs` copies `ort-wasm-simd-threaded.jsep.wasm` into `public/ort/` during `postinstall` and `prebuild` so large binaries stay out of Git history.
  - `/ort/*.wasm` responses are served with `Content-Type: application/wasm` and `Cache-Control: public, max-age=31536000, immutable`.
- **Single-Bundle Worker Safety:**
  - `demucsEngine.ts` pre-fetches the WASM binary into `ort.env.wasm.wasmBinary` with `numThreads = 1` and `simd = true`, while `vite.config.ts` splits `onnxruntime-web` into its own chunk for clean production execution.

---

## How Audio Separation Works

1. Uploaded tracks (`MP3`, `WAV`, `FLAC`, `OGG`, `AIFF`) are decoded via the browser's `AudioContext.decodeAudioData` and resampled to **44.1 kHz stereo** via `OfflineAudioContext`.
2. **HTDemucs v4** processes overlapping segments in the browser (using WebGPU when available, or SIMD WASM otherwise) to output `vocals`, `drums`, `bass`, and `other`.
3. In **Vocal Remover**, `Music` is synthesized from `drums + bass + other` while `Vocal` contains the isolated lead and chorus track.
4. If the neural model cannot be downloaded (e.g., offline environments), `spectralSeparator.ts` runs a chunked 2048-point STFT separator combining Mid/Side azimuth spectral subtraction with linear-time morphological HPSS.
