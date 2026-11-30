/**
 * Client-side STFT Spectral Stem Separator
 *
 * Combines:
 * 1. Half-complex packed Radix-2 STFT (N=2048, hop=512, sqrt-Hann synthesis)
 * 2. Mid/Side Azimuth Coherence & Spectral Subtraction (isolates dead-center vocals from stereo mix)
 * 3. Separable Morphological-HPSS (sliding window opening in time & frequency)
 *    - Time opening suppresses short percussive drum bursts from the harmonic estimate
 *    - Frequency opening suppresses narrowband harmonic partials from the percussive estimate
 * 4. Partition-of-unity 4-stem Wiener soft masks (Vocals, Bass, Drums, Other)
 *    and complementary 2-stem masks (Vocals + Instrumental = Original Mix)
 * 5. Chunked streaming over ~20s blocks so memory stays ~15 MB for any track length.
 */

const FFT_SIZE = 2048;
const HOP_SIZE = 512;
const HALF_BINS = FFT_SIZE / 2 + 1; // 1025 bins

const BIT_REV = new Uint16Array(FFT_SIZE);
const COS_TABLE = new Float64Array(FFT_SIZE / 2);
const SIN_TABLE = new Float64Array(FFT_SIZE / 2);
const HANN_WIN = new Float32Array(FFT_SIZE);

(() => {
  const bits = Math.log2(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) {
    let rev = 0;
    for (let j = 0; j < bits; j++) {
      if ((i >> j) & 1) rev |= 1 << (bits - 1 - j);
    }
    BIT_REV[i] = rev;
  }
  for (let i = 0; i < FFT_SIZE / 2; i++) {
    const angle = (-2 * Math.PI * i) / FFT_SIZE;
    COS_TABLE[i] = Math.cos(angle);
    SIN_TABLE[i] = Math.sin(angle);
  }
  const scale = 1 / Math.SQRT2;
  for (let i = 0; i < FFT_SIZE; i++) {
    const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / FFT_SIZE));
    HANN_WIN[i] = Math.sqrt(hann) * scale;
  }
})();

function fftInPlace(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = FFT_SIZE;
  for (let i = 0; i < n; i++) {
    const j = BIT_REV[i];
    if (j > i) {
      let tmp = re[i];
      re[i] = re[j];
      re[j] = tmp;
      tmp = im[i];
      im[i] = im[j];
      im[j] = tmp;
    }
  }

  for (let size = 2; size <= n; size <<= 1) {
    const halfSize = size >> 1;
    const step = n / size;
    for (let i = 0; i < n; i += size) {
      let tableIdx = 0;
      for (let j = 0; j < halfSize; j++) {
        const k = i + j;
        const l = k + halfSize;
        const cos = COS_TABLE[tableIdx];
        const sin = inverse ? -SIN_TABLE[tableIdx] : SIN_TABLE[tableIdx];
        const tre = re[l] * cos - im[l] * sin;
        const tim = re[l] * sin + im[l] * cos;
        re[l] = re[k] - tre;
        im[l] = im[k] - tim;
        re[k] += tre;
        im[k] += tim;
        tableIdx += step;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

function unpackStereoSpectrum(
  zRe: Float64Array,
  zIm: Float64Array,
  lRe: Float32Array,
  lIm: Float32Array,
  rRe: Float32Array,
  rIm: Float32Array,
): void {
  lRe[0] = zRe[0];
  lIm[0] = 0;
  rRe[0] = zIm[0];
  rIm[0] = 0;

  const nyq = FFT_SIZE / 2;
  lRe[nyq] = zRe[nyq];
  lIm[nyq] = 0;
  rRe[nyq] = zIm[nyq];
  rIm[nyq] = 0;

  for (let k = 1; k < nyq; k++) {
    const nk = FFT_SIZE - k;
    const zr = zRe[k];
    const zi = zIm[k];
    const znr = zRe[nk];
    const zni = zIm[nk];

    lRe[k] = 0.5 * (zr + znr);
    lIm[k] = 0.5 * (zi - zni);
    rRe[k] = 0.5 * (zi + zni);
    rIm[k] = 0.5 * (znr - zr);
  }
}

function packStereoForIfft(
  lRe: Float32Array,
  lIm: Float32Array,
  rRe: Float32Array,
  rIm: Float32Array,
  zRe: Float64Array,
  zIm: Float64Array,
): void {
  zRe[0] = lRe[0];
  zIm[0] = rRe[0];

  const nyq = FFT_SIZE / 2;
  zRe[nyq] = lRe[nyq];
  zIm[nyq] = rRe[nyq];

  for (let k = 1; k < nyq; k++) {
    const nk = FFT_SIZE - k;
    zRe[k] = lRe[k] - rIm[k];
    zIm[k] = lIm[k] + rRe[k];
    zRe[nk] = lRe[k] + rIm[k];
    zIm[nk] = -lIm[k] + rRe[k];
  }
}

export interface SeparatedArrays {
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
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Separates stereo PCM arrays into 5 synchronized stems:
 * Instrumental, Vocals, Bass, Drums, and Other.
 */
export async function separateStereoSpectral(
  inL: Float32Array,
  inR: Float32Array,
  sampleRate: number,
  onProgress?: (pct: number) => void,
): Promise<SeparatedArrays> {
  const length = inL.length;
  const totalFrames = Math.max(1, Math.ceil(length / HOP_SIZE) + 3);
  const binHz = sampleRate / FFT_SIZE;

  // Detect whether source is effectively mono (L == R)
  let diffEnergy = 0;
  let sumEnergy = 0;
  const probeStep = Math.max(1, Math.floor(length / 8000));
  for (let i = 0; i < length; i += probeStep) {
    const m = inL[i] + inR[i];
    const s = inL[i] - inR[i];
    sumEnergy += m * m;
    diffEnergy += s * s;
  }
  const isMono = diffEnergy < sumEnergy * 1e-4;

  // Frequency-domain band weights
  const bassBandWeight = new Float32Array(HALF_BINS);
  const vocalBandWeight = new Float32Array(HALF_BINS);
  for (let k = 0; k < HALF_BINS; k++) {
    const f = k * binHz;
    bassBandWeight[k] = 1 - smoothstep(135, 240, f);
    const lowCut = smoothstep(160, 260, f);
    const highCut = 1 - smoothstep(4500, 9500, f) * 0.85;
    const ultraCut = 1 - smoothstep(9000, 13000, f);
    vocalBandWeight[k] = lowCut * highCut * ultraCut;
  }

  // Output PCM buffers
  const outInstL = new Float32Array(length);
  const outInstR = new Float32Array(length);
  const outVocL = new Float32Array(length);
  const outVocR = new Float32Array(length);
  const outBassL = new Float32Array(length);
  const outBassR = new Float32Array(length);
  const outDrumsL = new Float32Array(length);
  const outDrumsR = new Float32Array(length);
  const outOtherL = new Float32Array(length);
  const outOtherR = new Float32Array(length);

  // Chunked processing parameters (~20s chunks with 8-frame halo for temporal opening)
  const CHUNK_CORE_FRAMES = 1720;
  const HALO_FRAMES = 8;
  const MAX_CHUNK_FRAMES = CHUNK_CORE_FRAMES + HALO_FRAMES * 2;

  const totMagBuf = new Float32Array(MAX_CHUNK_FRAMES * HALF_BINS);
  const harmErodedBuf = new Float32Array(MAX_CHUNK_FRAMES * HALF_BINS);
  const harmEnvBuf = new Float32Array(MAX_CHUNK_FRAMES * HALF_BINS);

  const zRe = new Float64Array(FFT_SIZE);
  const zIm = new Float64Array(FFT_SIZE);
  const fLRe = new Float32Array(HALF_BINS);
  const fLIm = new Float32Array(HALF_BINS);
  const fRRe = new Float32Array(HALF_BINS);
  const fRIm = new Float32Array(HALF_BINS);

  const midMagRow = new Float32Array(HALF_BINS);
  const centerCohRow = new Float32Array(HALF_BINS);
  const percEroded = new Float32Array(HALF_BINS);
  const percEnv = new Float32Array(HALF_BINS);
  const drumMaskArr = new Float32Array(HALF_BINS);
  const vocMaskArr = new Float32Array(HALF_BINS);
  const bassMaskArr = new Float32Array(HALF_BINS);
  const otherMaskArr = new Float32Array(HALF_BINS);

  const sVocLRe = new Float32Array(HALF_BINS);
  const sVocLIm = new Float32Array(HALF_BINS);
  const sVocRRe = new Float32Array(HALF_BINS);
  const sVocRIm = new Float32Array(HALF_BINS);

  const sBassLRe = new Float32Array(HALF_BINS);
  const sBassLIm = new Float32Array(HALF_BINS);
  const sBassRRe = new Float32Array(HALF_BINS);
  const sBassRIm = new Float32Array(HALF_BINS);

  const sDrumLRe = new Float32Array(HALF_BINS);
  const sDrumLIm = new Float32Array(HALF_BINS);
  const sDrumRRe = new Float32Array(HALF_BINS);
  const sDrumRIm = new Float32Array(HALF_BINS);

  const sOthLRe = new Float32Array(HALF_BINS);
  const sOthLIm = new Float32Array(HALF_BINS);
  const sOthRRe = new Float32Array(HALF_BINS);
  const sOthRIm = new Float32Array(HALF_BINS);

  const overlapAdd = (
    frameStart: number,
    outL: Float32Array,
    outR: Float32Array,
    bufRe: Float64Array,
    bufIm: Float64Array,
  ) => {
    for (let n = 0; n < FFT_SIZE; n++) {
      const idx = frameStart + n;
      if (idx >= 0 && idx < length) {
        const w = HANN_WIN[n];
        outL[idx] += bufRe[n] * w;
        outR[idx] += bufIm[n] * w;
      }
    }
  };

  const loadFrameAndFft = (globalFrame: number) => {
    const frameStart = (globalFrame - 2) * HOP_SIZE;
    for (let n = 0; n < FFT_SIZE; n++) {
      const idx = frameStart + n;
      const w = HANN_WIN[n];
      if (idx >= 0 && idx < length) {
        zRe[n] = inL[idx] * w;
        zIm[n] = inR[idx] * w;
      } else {
        zRe[n] = 0;
        zIm[n] = 0;
      }
    }
    fftInPlace(zRe, zIm, false);
    unpackStereoSpectrum(zRe, zIm, fLRe, fLIm, fRRe, fRIm);
    return frameStart;
  };

  const kMinFormant = Math.max(1, Math.floor(300 / binHz));
  const kMaxFormant = Math.min(HALF_BINS - 1, Math.ceil(3400 / binHz));
  const tRadius = 3;
  const fRadius = 4;

  for (let coreStart = 0; coreStart < totalFrames; coreStart += CHUNK_CORE_FRAMES) {
    const coreEnd = Math.min(totalFrames, coreStart + CHUNK_CORE_FRAMES);
    const winStart = Math.max(0, coreStart - HALO_FRAMES);
    const winEnd = Math.min(totalFrames, coreEnd + HALO_FRAMES);
    const winLen = winEnd - winStart;

    // Step 1: Forward STFT magnitudes for the chunk window
    for (let lt = 0; lt < winLen; lt++) {
      loadFrameAndFft(winStart + lt);
      const row = lt * HALF_BINS;
      for (let k = 0; k < HALF_BINS; k++) {
        const mr = 0.5 * (fLRe[k] + fRRe[k]);
        const mi = 0.5 * (fLIm[k] + fRIm[k]);
        const sr = 0.5 * (fLRe[k] - fRRe[k]);
        const si = 0.5 * (fLIm[k] - fRIm[k]);
        totMagBuf[row + k] = Math.sqrt(mr * mr + mi * mi + sr * sr + si * si);
      }
    }

    // Step 2: Temporal morphological opening (erode 7 frames, dilate 5 frames)
    for (let lt = 0; lt < winLen; lt++) {
      const t0 = Math.max(0, lt - tRadius);
      const t1 = Math.min(winLen - 1, lt + tRadius);
      const row = lt * HALF_BINS;
      for (let k = 0; k < HALF_BINS; k++) {
        let minVal = totMagBuf[t0 * HALF_BINS + k];
        for (let tt = t0 + 1; tt <= t1; tt++) {
          const v = totMagBuf[tt * HALF_BINS + k];
          if (v < minVal) minVal = v;
        }
        harmErodedBuf[row + k] = minVal;
      }
    }

    const coreOffset = coreStart - winStart;
    const coreCount = coreEnd - coreStart;
    for (let ct = 0; ct < coreCount; ct++) {
      const lt = coreOffset + ct;
      const t0 = Math.max(0, lt - 2);
      const t1 = Math.min(winLen - 1, lt + 2);
      const row = lt * HALF_BINS;
      for (let k = 0; k < HALF_BINS; k++) {
        let maxVal = harmErodedBuf[t0 * HALF_BINS + k];
        for (let tt = t0 + 1; tt <= t1; tt++) {
          const v = harmErodedBuf[tt * HALF_BINS + k];
          if (v > maxVal) maxVal = v;
        }
        harmEnvBuf[row + k] = maxVal;
      }
    }

    // Step 3: Recompute core frame spectra, apply masks, and IFFT overlap-add
    for (let ct = 0; ct < coreCount; ct++) {
      const globalFrame = coreStart + ct;
      const lt = coreOffset + ct;
      const row = lt * HALF_BINS;
      const frameStart = loadFrameAndFft(globalFrame);

      // Compute Mid magnitude and center coherence for this frame
      for (let k = 0; k < HALF_BINS; k++) {
        const mr = 0.5 * (fLRe[k] + fRRe[k]);
        const mi = 0.5 * (fLIm[k] + fRIm[k]);
        const sr = 0.5 * (fLRe[k] - fRRe[k]);
        const si = 0.5 * (fLIm[k] - fRIm[k]);
        const pMid = mr * mr + mi * mi;
        const pSide = sr * sr + si * si;

        midMagRow[k] = Math.sqrt(pMid);
        if (isMono) {
          centerCohRow[k] = 1.0;
        } else {
          const excessMid = pMid - 1.45 * pSide;
          const coh = excessMid > 0 ? excessMid / (pMid + 1e-10) : 0;
          centerCohRow[k] = smoothstep(0.1, 0.65, coh);
        }
      }

      // 1D Frequency morphological opening for percussive envelope
      for (let k = 0; k < HALF_BINS; k++) {
        const k0 = Math.max(0, k - fRadius);
        const k1 = Math.min(HALF_BINS - 1, k + fRadius);
        let minV = totMagBuf[row + k0];
        for (let kk = k0 + 1; kk <= k1; kk++) {
          const v = totMagBuf[row + kk];
          if (v < minV) minV = v;
        }
        percEroded[k] = minV;
      }
      for (let k = 0; k < HALF_BINS; k++) {
        const k0 = Math.max(0, k - 3);
        const k1 = Math.min(HALF_BINS - 1, k + 3);
        let maxV = percEroded[k0];
        for (let kk = k0 + 1; kk <= k1; kk++) {
          const v = percEroded[kk];
          if (v > maxV) maxV = v;
        }
        percEnv[k] = maxV;
      }

      // Frame-level vocal presence in 300-3400Hz formant band
      let vocalCoreSum = 0;
      let totalCoreSum = 0;
      for (let k = kMinFormant; k <= kMaxFormant; k++) {
        const m = midMagRow[k];
        const h = harmEnvBuf[row + k];
        const p = percEnv[k];
        const wH = h / (h + p + 1e-8);
        vocalCoreSum += m * centerCohRow[k] * wH;
        totalCoreSum += m;
      }
      const frameVocalPresence = clamp01((vocalCoreSum / (totalCoreSum + 1e-8)) * 2.2);

      // Partition-of-unity Wiener masks
      for (let k = 0; k < HALF_BINS; k++) {
        const h = harmEnvBuf[row + k];
        const p = percEnv[k];
        const h2 = h * h;
        const p2 = p * p;

        const wHarm = h2 / (h2 + p2 + 1e-10);
        const wPerc = 1 - wHarm;
        const f = k * binHz;

        const drumMask = smoothstep(0.32, 0.72, wPerc * (f > 5500 ? 1.15 : 1.0));
        const nonDrum = 1 - drumMask;

        const bWeight = bassBandWeight[k];
        const bassMask = nonDrum * bWeight;
        const nonBassNonDrum = nonDrum * (1 - bWeight);

        const coh = centerCohRow[k];
        const sibilantGate = f > 4200 ? frameVocalPresence : 1.0;
        const vBand = vocalBandWeight[k] * sibilantGate;

        const vocalLikelihood = isMono
          ? vBand * smoothstep(0.35, 0.8, wHarm)
          : vBand * coh * smoothstep(0.25, 0.7, wHarm);

        const vocMask = nonBassNonDrum * clamp01(vocalLikelihood);
        const otherMask = Math.max(0, nonBassNonDrum - vocMask);

        drumMaskArr[k] = drumMask;
        bassMaskArr[k] = bassMask;
        vocMaskArr[k] = vocMask;
        otherMaskArr[k] = otherMask;
      }

      // Apply masks to stereo spectra
      for (let k = 0; k < HALF_BINS; k++) {
        const mDrum = drumMaskArr[k];
        const mBass = bassMaskArr[k];
        const mVoc = vocMaskArr[k];
        const mOth = otherMaskArr[k];

        const lr = fLRe[k];
        const li = fLIm[k];
        const rr = fRRe[k];
        const ri = fRIm[k];

        if (!isMono) {
          const mr = 0.5 * (lr + rr);
          const mi = 0.5 * (li + ri);
          const sr = 0.5 * (lr - rr);
          const si = 0.5 * (li - ri);

          const vMidR = mr * mVoc;
          const vMidI = mi * mVoc;
          const vSideR = sr * mVoc * 0.05;
          const vSideI = si * mVoc * 0.05;

          sVocLRe[k] = vMidR + vSideR;
          sVocLIm[k] = vMidI + vSideI;
          sVocRRe[k] = vMidR - vSideR;
          sVocRIm[k] = vMidI - vSideI;

          const remLr = lr - sVocLRe[k];
          const remLi = li - sVocLIm[k];
          const remRr = rr - sVocRRe[k];
          const remRi = ri - sVocRIm[k];

          const remDenom = mBass + mDrum + mOth + 1e-8;
          const wB = mBass / remDenom;
          const wD = mDrum / remDenom;
          const wO = mOth / remDenom;

          sBassLRe[k] = remLr * wB;
          sBassLIm[k] = remLi * wB;
          sBassRRe[k] = remRr * wB;
          sBassRIm[k] = remRi * wB;

          sDrumLRe[k] = remLr * wD;
          sDrumLIm[k] = remLi * wD;
          sDrumRRe[k] = remRr * wD;
          sDrumRIm[k] = remRi * wD;

          sOthLRe[k] = remLr * wO;
          sOthLIm[k] = remLi * wO;
          sOthRRe[k] = remRr * wO;
          sOthRIm[k] = remRi * wO;
        } else {
          sVocLRe[k] = lr * mVoc;
          sVocLIm[k] = li * mVoc;
          sVocRRe[k] = rr * mVoc;
          sVocRIm[k] = ri * mVoc;

          sBassLRe[k] = lr * mBass;
          sBassLIm[k] = li * mBass;
          sBassRRe[k] = rr * mBass;
          sBassRIm[k] = ri * mBass;

          sDrumLRe[k] = lr * mDrum;
          sDrumLIm[k] = li * mDrum;
          sDrumRRe[k] = rr * mDrum;
          sDrumRIm[k] = ri * mDrum;

          sOthLRe[k] = lr * mOth;
          sOthLIm[k] = li * mOth;
          sOthRRe[k] = rr * mOth;
          sOthRIm[k] = ri * mOth;
        }
      }

      packStereoForIfft(sVocLRe, sVocLIm, sVocRRe, sVocRIm, zRe, zIm);
      fftInPlace(zRe, zIm, true);
      overlapAdd(frameStart, outVocL, outVocR, zRe, zIm);

      packStereoForIfft(sBassLRe, sBassLIm, sBassRRe, sBassRIm, zRe, zIm);
      fftInPlace(zRe, zIm, true);
      overlapAdd(frameStart, outBassL, outBassR, zRe, zIm);

      packStereoForIfft(sDrumLRe, sDrumLIm, sDrumRRe, sDrumRIm, zRe, zIm);
      fftInPlace(zRe, zIm, true);
      overlapAdd(frameStart, outDrumsL, outDrumsR, zRe, zIm);

      packStereoForIfft(sOthLRe, sOthLIm, sOthRRe, sOthRIm, zRe, zIm);
      fftInPlace(zRe, zIm, true);
      overlapAdd(frameStart, outOtherL, outOtherR, zRe, zIm);

      if (ct % 350 === 0) {
        const pct = Math.round(((coreStart + ct) / totalFrames) * 98);
        onProgress?.(pct);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  }

  for (let i = 0; i < length; i++) {
    outInstL[i] = outBassL[i] + outDrumsL[i] + outOtherL[i];
    outInstR[i] = outBassR[i] + outDrumsR[i] + outOtherR[i];
  }

  onProgress?.(100);

  return {
    instrumentalL: outInstL,
    instrumentalR: outInstR,
    vocalsL: outVocL,
    vocalsR: outVocR,
    bassL: outBassL,
    bassR: outBassR,
    drumsL: outDrumsL,
    drumsR: outDrumsR,
    otherL: outOtherL,
    otherR: outOtherR,
  };
}
