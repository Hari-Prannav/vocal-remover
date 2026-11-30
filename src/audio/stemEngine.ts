import JSZip from 'jszip';
import { separateWithDemucs } from './demucsEngine';
import { separateStereoSpectral } from './spectralSeparator';
import type { RemoverStemKey, SplitterStemKey } from '../types/studio';

export interface StemBuffers {
  instrumental: AudioBuffer;
  vocals: AudioBuffer;
  bass: AudioBuffer;
  drums: AudioBuffer;
  other: AudioBuffer;
  durationSeconds: number;
  sampleRate: number;
  engineLabel?: string;
}

export interface StemPeaks {
  instrumental: number[];
  vocals: number[];
  bass: number[];
  drums: number[];
  other: number[];
}

export function formatTimecode(seconds: number, includeMs = true): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = Math.floor(clamped % 60);
  const cs = Math.floor((clamped % 1) * 100);
  const base = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return includeMs ? `${base}.${String(cs).padStart(2, '0')}` : base;
}

export function percentToDb(percent: number): string {
  if (percent <= 0) return '-∞ dB';
  const db = 20 * Math.log10(percent / 100);
  return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

export function formatPan(pan: number): string {
  if (Math.abs(pan) < 2) return 'C (0.0)';
  const dir = pan < 0 ? 'L' : 'R';
  return `${dir} (${Math.abs(pan).toFixed(1)})`;
}

/**
 * Generates deterministic, realistic waveform bar heights (0..100) from an AudioBuffer
 */
export function extractWaveformPeaks(buffer: AudioBuffer, barCount: number): number[] {
  const channelData = buffer.getChannelData(0);
  const totalSamples = channelData.length;
  const blockSize = Math.max(1, Math.floor(totalSamples / barCount));
  const peaks: number[] = [];
  let maxPeak = 0.001;

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = Math.min(totalSamples, start + blockSize);
    let peak = 0;
    const step = Math.max(1, Math.floor((end - start) / 64));
    for (let j = start; j < end; j += step) {
      const abs = Math.abs(channelData[j]);
      if (abs > peak) peak = abs;
    }
    peaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  return peaks.map((p) => {
    const normalized = (p / maxPeak) * 92;
    return Math.min(98, Math.max(10, Math.round(normalized)));
  });
}

/**
 * Synthesizes a multi-stem 124 BPM D-minor musical demo session using OfflineAudioContext
 * so Play, Solo, Mute, Gain, Pan, Phase Invert, and WAV Export all produce real audio.
 */
export async function createDemoStems(sampleRate = 44100): Promise<StemBuffers> {
  const durationSeconds = 32; // Crisp 16-bar loopable demo session
  const length = Math.floor(sampleRate * durationSeconds);

  const renderStem = async (
    renderFn: (ctx: OfflineAudioContext) => void,
  ): Promise<AudioBuffer> => {
    const offline = new OfflineAudioContext(2, length, sampleRate);
    renderFn(offline);
    return offline.startRendering();
  };

  const bpm = 124;
  const beat = 60 / bpm;
  const sixteenth = beat / 4;

  // D minor progression: Dm - Bb - C - Am (Hz)
  const bassNotes = [73.42, 58.27, 65.41, 55.0];
  const padChords = [
    [293.66, 349.23, 440.0],
    [233.08, 293.66, 349.23],
    [261.63, 329.63, 392.0],
    [220.0, 261.63, 329.63],
  ];
  const vocalMelody = [587.33, 659.25, 698.46, 587.33, 523.25, 440.0, 523.25, 587.33];

  const [bass, drums, other, vocals] = await Promise.all([
    // 1. BASS STEM (Sub 808 + warm saw)
    renderStem((ctx) => {
      const totalSteps = Math.floor(durationSeconds / (beat / 2));
      for (let i = 0; i < totalSteps; i++) {
        const t = i * (beat / 2);
        const barIdx = Math.floor((t / (beat * 4)) % bassNotes.length);
        const freq = bassNotes[barIdx];
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const filter = ctx.createBiquadFilter();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(i % 4 === 3 ? freq * 1.5 : freq, t);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(240, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.exponentialRampToValueAtTime(0.36, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, t + beat * 0.45);
        osc.connect(filter).connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + beat * 0.48);
      }
    }),

    // 2. DRUMS STEM (Kick + Snare + Hi-Hat)
    renderStem((ctx) => {
      const noiseBuffer = ctx.createBuffer(1, sampleRate * 0.25, sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      const totalSixteenths = Math.floor(durationSeconds / sixteenth);
      for (let s = 0; s < totalSixteenths; s++) {
        const t = s * sixteenth;
        const stepInBar = s % 16;

        // Kick on 0, 6, 8, 10
        if (stepInBar === 0 || stepInBar === 6 || stepInBar === 8 || stepInBar === 10) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(135, t);
          osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
          gain.gain.setValueAtTime(0.55, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
          osc.connect(gain).connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.22);
        }

        // Snare on 4, 12
        if (stepInBar === 4 || stepInBar === 12) {
          const src = ctx.createBufferSource();
          src.buffer = noiseBuffer;
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(1800, t);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.32, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
          src.connect(bp).connect(g).connect(ctx.destination);
          src.start(t);
          src.stop(t + 0.2);
        }

        // Hat on off-beats
        if (s % 2 === 1) {
          const src = ctx.createBufferSource();
          src.buffer = noiseBuffer;
          const hp = ctx.createBiquadFilter();
          hp.type = 'highpass';
          hp.frequency.setValueAtTime(7500, t);
          const g = ctx.createGain();
          g.gain.setValueAtTime(stepInBar % 4 === 2 ? 0.16 : 0.08, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
          src.connect(hp).connect(g).connect(ctx.destination);
          src.start(t);
          src.stop(t + 0.06);
        }
      }
    }),

    // 3. OTHER STEM (Wide stereo synth pad / arpeggio)
    renderStem((ctx) => {
      const barDur = beat * 4;
      const bars = Math.floor(durationSeconds / barDur);
      for (let b = 0; b < bars; b++) {
        const t = b * barDur;
        const chord = padChords[b % padChords.length];
        chord.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const pan = ctx.createStereoPanner();
          const filter = ctx.createBiquadFilter();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, t);
          pan.pan.setValueAtTime((idx - 1) * 0.45, t);
          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(1600, t);
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(0.12, t + 0.15);
          gain.gain.linearRampToValueAtTime(0.08, t + barDur - 0.15);
          gain.gain.exponentialRampToValueAtTime(0.001, t + barDur);
          osc.connect(filter).connect(pan).connect(gain).connect(ctx.destination);
          osc.start(t);
          osc.stop(t + barDur);
        });
      }
    }),

    // 4. VOCALS STEM (Formant-like harmonic lead phrase with pauses)
    renderStem((ctx) => {
      const stepDur = beat;
      const totalBeats = Math.floor(durationSeconds / stepDur);
      for (let i = 0; i < totalBeats; i++) {
        // Leave natural vocal phrasing rests
        if (i % 8 === 6 || i % 8 === 7) continue;
        const t = i * stepDur;
        const freq = vocalMelody[i % vocalMelody.length];
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const formant = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc1.type = 'sawtooth';
        osc1.frequency.setValueAtTime(freq, t);
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(freq * 1.004, t);

        formant.type = 'bandpass';
        formant.frequency.setValueAtTime(1350, t);
        formant.Q.setValueAtTime(2.2, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.24, t + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, t + stepDur * 0.85);

        osc1.connect(formant);
        osc2.connect(formant);
        formant.connect(gain).connect(ctx.destination);
        osc1.start(t);
        osc2.start(t);
        osc1.stop(t + stepDur * 0.9);
        osc2.stop(t + stepDur * 0.9);
      }
    }),
  ]);

  // Combine Bass + Drums + Other into Instrumental buffer
  const instrumental = await renderStem((ctx) => {
    [bass, drums, other].forEach((buf) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    });
  });

  return {
    instrumental,
    vocals,
    bass,
    drums,
    other,
    durationSeconds,
    sampleRate,
  };
}

function arraysToAudioBuffer(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
): AudioBuffer {
  const buf = new AudioBuffer({
    length: left.length,
    numberOfChannels: 2,
    sampleRate,
  });
  buf.getChannelData(0).set(left);
  buf.getChannelData(1).set(right);
  return buf;
}

/**
 * Separates a user-uploaded AudioBuffer into 5 synchronized stems using
 * Meta HTDemucs v4 ONNX (WebGPU/WASM) for lead + chorus vocal isolation,
 * with automatic fallback to client-side STFT Spectral + HPSS separation if offline.
 */
export async function separateUploadedAudio(
  sourceBuffer: AudioBuffer,
  onStatus?: (message: string, pct?: number) => void,
): Promise<StemBuffers> {
  const durationSeconds = sourceBuffer.duration;

  try {
    const demucsOut = await separateWithDemucs(sourceBuffer, { onStatus });
    const sr = demucsOut.sampleRate;
    return {
      instrumental: arraysToAudioBuffer(
        demucsOut.instrumentalL,
        demucsOut.instrumentalR,
        sr,
      ),
      vocals: arraysToAudioBuffer(demucsOut.vocalsL, demucsOut.vocalsR, sr),
      bass: arraysToAudioBuffer(demucsOut.bassL, demucsOut.bassR, sr),
      drums: arraysToAudioBuffer(demucsOut.drumsL, demucsOut.drumsR, sr),
      other: arraysToAudioBuffer(demucsOut.otherL, demucsOut.otherR, sr),
      durationSeconds,
      sampleRate: sr,
      engineLabel: `HTDemucs v4 (${demucsOut.backend.toUpperCase()})`,
    };
  } catch (err) {
    console.warn('HTDemucs neural model unavailable, falling back to STFT DSP:', err);
    onStatus?.('Neural model offline — running STFT Spectral DSP...', 5);
  }

  const sampleRate = sourceBuffer.sampleRate;
  const inL = sourceBuffer.getChannelData(0);
  const inR =
    sourceBuffer.numberOfChannels >= 2 ? sourceBuffer.getChannelData(1) : inL;

  const separated = await separateStereoSpectral(inL, inR, sampleRate, (pct) => {
    onStatus?.(`Spectral STFT separation... ${pct}%`, pct);
  });

  return {
    instrumental: arraysToAudioBuffer(
      separated.instrumentalL,
      separated.instrumentalR,
      sampleRate,
    ),
    vocals: arraysToAudioBuffer(separated.vocalsL, separated.vocalsR, sampleRate),
    bass: arraysToAudioBuffer(separated.bassL, separated.bassR, sampleRate),
    drums: arraysToAudioBuffer(separated.drumsL, separated.drumsR, sampleRate),
    other: arraysToAudioBuffer(separated.otherL, separated.otherR, sampleRate),
    durationSeconds,
    sampleRate,
    engineLabel: 'Spectral STFT + HPSS',
  };
}

/**
 * Encodes an AudioBuffer into a standard 16-bit PCM WAV Blob.
 */
export function encodeAudioBufferToWav(buffer: AudioBuffer, gainScale = 1): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] * gainScale));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function downloadStemsAsZip(
  baseName: string,
  entries: Array<{ name: string; buffer: AudioBuffer; gainScale?: number }>,
): Promise<void> {
  const zip = new JSZip();
  for (const entry of entries) {
    const wav = encodeAudioBufferToWav(entry.buffer, entry.gainScale ?? 1);
    zip.file(entry.name, wav);
  }
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const cleanBase = baseName.replace(/\.[^.]+$/, '');
  triggerBlobDownload(zipBlob, `${cleanBase}_stems.zip`);
}

export function getBufferForRemoverStem(stems: StemBuffers, key: RemoverStemKey): AudioBuffer {
  return key === 'music' ? stems.instrumental : stems.vocals;
}

export function getBufferForSplitterStem(stems: StemBuffers, key: SplitterStemKey): AudioBuffer {
  return stems[key];
}
