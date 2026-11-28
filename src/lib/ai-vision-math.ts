/**
 * Pure TypeScript vision, tracking, speech-cadence synthesis, and spectral audio DSP engines
 * shared by AI workers as both fast local processors and offline/WebGPU-unavailable fallbacks.
 */

export interface BoundingBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Inward boundary-propagating Telea/Navier-Stokes-style RGBA inpainting for painted brush masks
 * or watermark bounding boxes, preserving natural gradients and avoiding harsh seams.
 */
export function inpaintMaskedRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  maskBinary: Uint8Array,
  iterations = 14
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const total = width * height;
  const known = new Uint8Array(total);
  const frontier: number[] = [];

  for (let i = 0; i < total; i++) {
    if (maskBinary[i] === 0) {
      known[i] = 1;
    }
  }

  const dx = [-1, 0, 1, -1, 1, -1, 0, 1];
  const dy = [-1, -1, -1, 0, 0, 1, 1, 1];
  const weights = [0.7, 1.0, 0.7, 1.0, 1.0, 0.7, 1.0, 0.7];

  // Phase 1: Inward onion-peel synthesis from known perimeter pixels
  let remaining = 0;
  for (let i = 0; i < total; i++) {
    if (known[i] === 0) remaining++;
  }

  let safety = 0;
  while (remaining > 0 && safety < Math.max(width, height) * 2) {
    safety++;
    frontier.length = 0;

    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const idx = row + x;
        if (known[idx] !== 0) continue;
        let hasKnownNeighbor = false;
        for (let k = 0; k < 8; k++) {
          const nx = x + dx[k];
          const ny = y + dy[k];
          if (nx >= 0 && nx < width && ny >= 0 && ny < height && known[ny * width + nx] === 1) {
            hasKnownNeighbor = true;
            break;
          }
        }
        if (hasKnownNeighbor) frontier.push(idx);
      }
    }

    if (frontier.length === 0) break;

    for (let f = 0; f < frontier.length; f++) {
      const idx = frontier[f];
      const x = idx % width;
      const y = (idx - x) / width;

      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;
      let wSum = 0;

      for (let k = 0; k < 8; k++) {
        const nx = x + dx[k];
        const ny = y + dy[k];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (known[nIdx] !== 1) continue;
        const w = weights[k];
        const p = nIdx * 4;
        rSum += out[p] * w;
        gSum += out[p + 1] * w;
        bSum += out[p + 2] * w;
        aSum += out[p + 3] * w;
        wSum += w;
      }

      if (wSum > 0) {
        const p = idx * 4;
        out[p] = Math.round(rSum / wSum);
        out[p + 1] = Math.round(gSum / wSum);
        out[p + 2] = Math.round(bSum / wSum);
        out[p + 3] = Math.round(aSum / wSum);
      }
    }

    for (let f = 0; f < frontier.length; f++) {
      known[frontier[f]] = 1;
      remaining--;
    }
  }

  // Phase 2: Iterative Laplace harmonic smoothing only inside masked region
  const maskedIndices: number[] = [];
  for (let i = 0; i < total; i++) {
    if (maskBinary[i] > 0) maskedIndices.push(i);
  }

  for (let it = 0; it < iterations; it++) {
    for (let m = 0; m < maskedIndices.length; m++) {
      const idx = maskedIndices[m];
      const x = idx % width;
      const y = (idx - x) / width;
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      if (x > 0) {
        const p = (idx - 1) * 4;
        r += out[p];
        g += out[p + 1];
        b += out[p + 2];
        count++;
      }
      if (x + 1 < width) {
        const p = (idx + 1) * 4;
        r += out[p];
        g += out[p + 1];
        b += out[p + 2];
        count++;
      }
      if (y > 0) {
        const p = (idx - width) * 4;
        r += out[p];
        g += out[p + 1];
        b += out[p + 2];
        count++;
      }
      if (y + 1 < height) {
        const p = (idx + width) * 4;
        r += out[p];
        g += out[p + 1];
        b += out[p + 2];
        count++;
      }
      if (count > 0) {
        const p = idx * 4;
        out[p] = Math.round(r / count);
        out[p + 1] = Math.round(g / count);
        out[p + 2] = Math.round(b / count);
      }
    }
  }

  return out;
}

/**
 * Generates a binary pixel mask from a bounding box plus optional feather padding.
 */
export function boxToBinaryMask(
  width: number,
  height: number,
  box: BoundingBox,
  padPx = 2
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const x0 = Math.max(0, Math.floor(box.x - padPx));
  const y0 = Math.max(0, Math.floor(box.y - padPx));
  const x1 = Math.min(width - 1, Math.ceil(box.x + box.w + padPx));
  const y1 = Math.min(height - 1, Math.ceil(box.y + box.h + padPx));
  for (let y = y0; y <= y1; y++) {
    const row = y * width;
    for (let x = x0; x <= x1; x++) {
      mask[row + x] = 1;
    }
  }
  return mask;
}

/**
 * Computes luma grayscale buffer from RGBA pixels for optical template matching.
 */
export function rgbaToLuma(rgba: Uint8ClampedArray, width: number, height: number): Float32Array {
  const luma = new Float32Array(width * height);
  for (let i = 0; i < luma.length; i++) {
    const p = i * 4;
    luma[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  }
  return luma;
}

/**
 * Tracks a bounding box from template luma onto target frame luma via coarse-to-fine
 * Normalized Cross-Correlation (NCC) within a local motion search radius.
 */
export function trackBoxNcc(
  templateLuma: Float32Array,
  frameW: number,
  frameH: number,
  prevBox: BoundingBox,
  nextLuma: Float32Array,
  searchRadius = 36
): { box: BoundingBox; score: number } {
  const bw = Math.max(8, Math.min(frameW, Math.round(prevBox.w)));
  const bh = Math.max(8, Math.min(frameH, Math.round(prevBox.h)));
  const tx0 = Math.max(0, Math.min(frameW - bw, Math.round(prevBox.x)));
  const ty0 = Math.max(0, Math.min(frameH - bh, Math.round(prevBox.y)));

  // Stride sample inside large templates to keep JS CPU tracking real-time
  const stepX = bw > 64 ? 3 : bw > 32 ? 2 : 1;
  const stepY = bh > 64 ? 3 : bh > 32 ? 2 : 1;

  let tMean = 0;
  let count = 0;
  for (let y = 0; y < bh; y += stepY) {
    const row = (ty0 + y) * frameW;
    for (let x = 0; x < bw; x += stepX) {
      tMean += templateLuma[row + tx0 + x];
      count++;
    }
  }
  tMean /= Math.max(1, count);

  let tVar = 0;
  for (let y = 0; y < bh; y += stepY) {
    const row = (ty0 + y) * frameW;
    for (let x = 0; x < bw; x += stepX) {
      const d = templateLuma[row + tx0 + x] - tMean;
      tVar += d * d;
    }
  }
  const tStd = Math.sqrt(Math.max(1e-6, tVar));

  const minX = Math.max(0, tx0 - searchRadius);
  const maxX = Math.min(frameW - bw, tx0 + searchRadius);
  const minY = Math.max(0, ty0 - searchRadius);
  const maxY = Math.min(frameH - bh, ty0 + searchRadius);

  let bestX = tx0;
  let bestY = ty0;
  let bestScore = -1;

  const evalCandidate = (cx: number, cy: number): number => {
    let cMean = 0;
    for (let y = 0; y < bh; y += stepY) {
      const row = (cy + y) * frameW;
      for (let x = 0; x < bw; x += stepX) {
        cMean += nextLuma[row + cx + x];
      }
    }
    cMean /= Math.max(1, count);

    let num = 0;
    let cVar = 0;
    for (let y = 0; y < bh; y += stepY) {
      const tRow = (ty0 + y) * frameW;
      const cRow = (cy + y) * frameW;
      for (let x = 0; x < bw; x += stepX) {
        const dt = templateLuma[tRow + tx0 + x] - tMean;
        const dc = nextLuma[cRow + cx + x] - cMean;
        num += dt * dc;
        cVar += dc * dc;
      }
    }
    return num / (tStd * Math.sqrt(Math.max(1e-6, cVar)));
  };

  // Coarse pass (step 3px)
  for (let cy = minY; cy <= maxY; cy += 3) {
    for (let cx = minX; cx <= maxX; cx += 3) {
      const s = evalCandidate(cx, cy);
      if (s > bestScore) {
        bestScore = s;
        bestX = cx;
        bestY = cy;
      }
    }
  }

  // Fine pass (+-3px refinement)
  const fx0 = Math.max(minX, bestX - 3);
  const fx1 = Math.min(maxX, bestX + 3);
  const fy0 = Math.max(minY, bestY - 3);
  const fy1 = Math.min(maxY, bestY + 3);
  for (let cy = fy0; cy <= fy1; cy++) {
    for (let cx = fx0; cx <= fx1; cx++) {
      const s = evalCandidate(cx, cy);
      if (s > bestScore) {
        bestScore = s;
        bestX = cx;
        bestY = cy;
      }
    }
  }

  return {
    box: { x: bestX, y: bestY, w: bw, h: bh },
    score: bestScore,
  };
}

/**
 * Bicubic Catmull-Rom upscaler + edge-aware unsharp sharpening (2x or 4x) fallback.
 */
export function upscaleRgbaBicubicSharp(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  scale: 2 | 4
): { data: Uint8ClampedArray; width: number; height: number } {
  const dstW = srcW * scale;
  const dstH = srcH * scale;
  const out = new Uint8ClampedArray(dstW * dstH * 4);

  const cubicWeight = (t: number) => {
    const a = -0.5;
    const x = Math.abs(t);
    if (x <= 1) return (a + 2) * x * x * x - (a + 3) * x * x + 1;
    if (x < 2) return a * x * x * x - 5 * a * x * x + 8 * a * x - 4 * a;
    return 0;
  };

  const sampleChannel = (sx: number, sy: number, ch: number): number => {
    const cx = Math.max(0, Math.min(srcW - 1, sx));
    const cy = Math.max(0, Math.min(srcH - 1, sy));
    return src[(cy * srcW + cx) * 4 + ch];
  };

  for (let y = 0; y < dstH; y++) {
    const fy = (y + 0.5) / scale - 0.5;
    const iy = Math.floor(fy);
    const ty = fy - iy;
    const wy = [cubicWeight(ty + 1), cubicWeight(ty), cubicWeight(ty - 1), cubicWeight(ty - 2)];

    for (let x = 0; x < dstW; x++) {
      const fx = (x + 0.5) / scale - 0.5;
      const ix = Math.floor(fx);
      const tx = fx - ix;
      const wx = [cubicWeight(tx + 1), cubicWeight(tx), cubicWeight(tx - 1), cubicWeight(tx - 2)];

      const p = (y * dstW + x) * 4;
      for (let ch = 0; ch < 4; ch++) {
        let val = 0;
        for (let m = 0; m < 4; m++) {
          let rowSum = 0;
          for (let n = 0; n < 4; n++) {
            rowSum += sampleChannel(ix + n - 1, iy + m - 1, ch) * wx[n];
          }
          val += rowSum * wy[m];
        }
        out[p + ch] = Math.max(0, Math.min(255, Math.round(val)));
      }
    }
  }

  // Light unsharp mask for crisp edges
  const copy = new Uint8ClampedArray(out);
  const amount = 0.35;
  for (let y = 1; y < dstH - 1; y++) {
    for (let x = 1; x < dstW - 1; x++) {
      const p = (y * dstW + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const blur =
          (copy[p - 4 + ch] +
            copy[p + 4 + ch] +
            copy[p - dstW * 4 + ch] +
            copy[p + dstW * 4 + ch]) *
          0.25;
        const sharp = copy[p + ch] + (copy[p + ch] - blur) * amount;
        out[p + ch] = Math.max(0, Math.min(255, Math.round(sharp)));
      }
    }
  }

  return { data: out, width: dstW, height: dstH };
}

/**
 * Separates stereo audio PCM into center-band vocal stem and side/sub+air instrumental stem
 * using mid/side decomposition + biquad vocal bandpass + adaptive spectral attenuation.
 */
export function separateVocalsMidSide(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  isolationStrength = 0.85
): { vocals: Float32Array; instrumental: Float32Array } {
  const n = left.length;
  const vocals = new Float32Array(n);
  const instrumental = new Float32Array(n);

  // One-pole HPF at 180 Hz and LPF at 4600 Hz on mid signal for vocal core isolation
  const dt = 1 / sampleRate;
  const rcHp = 1 / (2 * Math.PI * 180);
  const alphaHp = rcHp / (rcHp + dt);
  const rcLp = 1 / (2 * Math.PI * 4600);
  const alphaLp = dt / (rcLp + dt);

  let hpPrevIn = 0;
  let hpPrevOut = 0;
  let lpPrevOut = 0;

  for (let i = 0; i < n; i++) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    const mid = 0.5 * (l + r);
    const side = 0.5 * (l - r);

    const hp = alphaHp * (hpPrevOut + mid - hpPrevIn);
    hpPrevIn = mid;
    hpPrevOut = hp;

    const band = lpPrevOut + alphaLp * (hp - lpPrevOut);
    lpPrevOut = band;

    // Attenuate vocal when stereo width (side energy) dominates
    const midMag = Math.abs(band);
    const sideMag = Math.abs(side);
    const centerRatio = midMag / (midMag + sideMag * 1.35 + 1e-5);
    const mask = Math.pow(centerRatio, 1.4);

    const vocalSample = band * mask * 1.15;
    const instSample = (l + r) * 0.5 - vocalSample * isolationStrength + side * 0.85;

    vocals[i] = Math.max(-1, Math.min(1, vocalSample));
    instrumental[i] = Math.max(-1, Math.min(1, instSample));
  }

  return { vocals, instrumental };
}

/**
 * Generates clean formant-voiced speech cadence PCM as an offline zero-download fallback
 * when neural TTS models are offline or blocked by CORS/cache limits.
 */
export function synthesizeFormantCadencePcm(
  text: string,
  sampleRate = 16000,
  rateFactor = 1.0
): Float32Array {
  const clean = text.replace(/\s+/g, " ").trim().slice(0, 1200) || "Hello from Creative Tools.";
  const tokens = clean.split(/(\s+|[.,!?;:])/).filter(Boolean);
  const charDurSec = Math.max(0.04, Math.min(0.11, 0.068 / Math.max(0.6, rateFactor)));

  const vowels: Record<string, [number, number]> = {
    a: [730, 1090],
    e: [530, 1840],
    i: [310, 2290],
    o: [570, 840],
    u: [370, 950],
  };

  let estSamples = Math.round(sampleRate * 0.2);
  for (const tok of tokens) {
    if (/^[.,!?;:]$/.test(tok)) estSamples += Math.round(sampleRate * 0.22);
    else if (/^\s+$/.test(tok)) estSamples += Math.round(sampleRate * 0.06);
    else estSamples += Math.round(tok.length * charDurSec * sampleRate);
  }

  const out = new Float32Array(Math.min(sampleRate * 60, estSamples));
  let cursor = Math.round(sampleRate * 0.08);
  let phase = 0;

  for (let tIdx = 0; tIdx < tokens.length && cursor < out.length - 1; tIdx++) {
    const tok = tokens[tIdx];
    if (/^[.,!?;:]$/.test(tok)) {
      cursor += Math.round(sampleRate * 0.22);
      continue;
    }
    if (/^\s+$/.test(tok)) {
      cursor += Math.round(sampleRate * 0.05);
      continue;
    }

    const basePitch = 132 + ((tIdx % 5) - 2) * 5;
    for (let c = 0; c < tok.length && cursor < out.length - 1; c++) {
      const ch = tok[c].toLowerCase();
      const dur = Math.round(charDurSec * sampleRate);
      const [f1, f2] = vowels[ch] ?? [460, 1450];
      const isVowel = Boolean(vowels[ch]);

      for (let i = 0; i < dur && cursor < out.length; i++) {
        const env = Math.sin((Math.PI * i) / dur);
        const f0 = basePitch * (1 - 0.08 * (cursor / Math.max(1, out.length)));
        phase += (2 * Math.PI * f0) / sampleRate;
        const harm =
          0.55 * Math.sin((f1 / f0) * phase) * 0.45 +
          0.35 * Math.sin((f2 / f0) * phase) * 0.25 +
          Math.sin(phase) * 0.55;
        const sample = (isVowel ? harm : harm * 0.35) * env * 0.22;
        out[cursor++] = sample;
      }
    }
  }

  return out;
}

