import { inspectMediaContainer } from "@/lib/media-inspector";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface PcmPayload {
  action: string;
  fileName: string;
  sampleRate?: number;
  channels?: ArrayBuffer[];
  rawBuffer?: ArrayBuffer;
  [key: string]: unknown;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PcmPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8");

function respondJson(fileName: string, data: unknown, meta?: Record<string, string | number>) {
  const bytes = enc.encode(JSON.stringify(data, null, 2) + "\n");
  const buf = toTransferableBuffer(bytes);
  workerScope.postMessage({ type: "success", fileName, mimeType: "application/json", buffer: buf, meta }, [buf]);
}

function encodeWav(channels: Float32Array[], sampleRate: number): ArrayBuffer {
  const numCh = channels.length;
  const numSamples = channels[0]?.length ?? 0;
  const blockAlign = numCh * 2;
  const dataBytes = numSamples * blockAlign;
  const out = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(out);

  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  let off = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let ch = 0; ch < numCh; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] ?? 0));
      view.setInt16(off, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      off += 2;
    }
  }
  return out;
}

function respondWav(base: string, suffix: string, channels: Float32Array[], sampleRate: number, meta?: Record<string, string | number>) {
  const buf = encodeWav(channels, sampleRate);
  workerScope.postMessage(
    { type: "success", fileName: `${base}-${suffix}.wav`, mimeType: "audio/wav", buffer: buf, meta },
    [buf]
  );
}

/* ---------- RBJ Biquad Filter Cascade for EQ ---------- */
interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function makeBiquad(
  type: "lowshelf" | "peaking" | "highshelf",
  freq: number,
  sampleRate: number,
  gainDb: number,
  q = 0.9
): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cosw = Math.cos(w0);
  const sinw = Math.sin(w0);
  const alpha = sinw / (2 * q);

  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (type === "lowshelf") {
    const sqA = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 - (A - 1) * cosw + sqA);
    b1 = 2 * A * (A - 1 - (A + 1) * cosw);
    b2 = A * (A + 1 - (A - 1) * cosw - sqA);
    a0 = A + 1 + (A - 1) * cosw + sqA;
    a1 = -2 * (A - 1 + (A + 1) * cosw);
    a2 = A + 1 + (A - 1) * cosw - sqA;
  } else if (type === "highshelf") {
    const sqA = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 + (A - 1) * cosw + sqA);
    b1 = -2 * A * (A - 1 + (A + 1) * cosw);
    b2 = A * (A + 1 + (A - 1) * cosw - sqA);
    a0 = A + 1 - (A - 1) * cosw + sqA;
    a1 = 2 * (A - 1 - (A + 1) * cosw);
    a2 = A + 1 - (A - 1) * cosw - sqA;
  } else {
    b0 = 1 + alpha * A;
    b1 = -2 * cosw;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosw;
    a2 = 1 - alpha / A;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function applyBiquad(samples: Float32Array, c: BiquadCoeffs) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x0 = samples[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    samples[i] = y0;
  }
}

/* ---------- ID3v2 / ID3v1 Helpers ---------- */
function decodeId3Text(frameBytes: Uint8Array): string {
  if (frameBytes.length === 0) return "";
  const encoding = frameBytes[0];
  const body = frameBytes.subarray(1);
  let text = "";
  if (encoding === 0) {
    text = new TextDecoder("iso-8859-1").decode(body);
  } else if (encoding === 1 || encoding === 2) {
    text = new TextDecoder(encoding === 2 ? "utf-16be" : "utf-16le").decode(body);
  } else {
    text = dec.decode(body);
  }
  return text.replace(/\0+$/g, "").replace(/^\uFEFF/, "").trim();
}

function parseId3Info(bytes: Uint8Array) {
  const tags: Record<string, string> = {};
  let id3v2End = 0;

  if (bytes.length > 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const verMajor = bytes[3];
    const tagSize =
      ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    id3v2End = Math.min(bytes.length, 10 + tagSize);
    let pos = 10;
    while (pos + 10 <= id3v2End) {
      const frameId = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
      if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
      const frameSize =
        verMajor >= 4
          ? ((bytes[pos + 4] & 0x7f) << 21) | ((bytes[pos + 5] & 0x7f) << 14) | ((bytes[pos + 6] & 0x7f) << 7) | (bytes[pos + 7] & 0x7f)
          : (bytes[pos + 4] << 24) | (bytes[pos + 5] << 16) | (bytes[pos + 6] << 8) | bytes[pos + 7];
      if (frameSize <= 0 || pos + 10 + frameSize > id3v2End) break;
      if (frameId.startsWith("T")) {
        tags[frameId] = decodeId3Text(bytes.subarray(pos + 10, pos + 10 + frameSize));
      }
      pos += 10 + frameSize;
    }
  }

  let hasId3v1 = false;
  if (bytes.length >= 128 && bytes[bytes.length - 128] === 0x54 && bytes[bytes.length - 127] === 0x41 && bytes[bytes.length - 126] === 0x47) {
    hasId3v1 = true;
    const latin = new TextDecoder("iso-8859-1");
    const v1Off = bytes.length - 128;
    const clean = (a: number, b: number) => latin.decode(bytes.subarray(a, b)).replace(/\0/g, "").trim();
    if (!tags.TIT2) tags.TIT2 = clean(v1Off + 3, v1Off + 33);
    if (!tags.TPE1) tags.TPE1 = clean(v1Off + 33, v1Off + 63);
    if (!tags.TALB) tags.TALB = clean(v1Off + 63, v1Off + 93);
    if (!tags.TYER) tags.TYER = clean(v1Off + 93, v1Off + 97);
  }

  return { id3v2End, hasId3v1, tags };
}

function buildId3v23Tag(fields: Record<string, string>): Uint8Array {
  const frames: Uint8Array[] = [];
  for (const [id, val] of Object.entries(fields)) {
    if (!val) continue;
    const txt = enc.encode(val);
    const frame = new Uint8Array(10 + 1 + txt.length);
    for (let i = 0; i < 4; i++) frame[i] = id.charCodeAt(i);
    const sz = 1 + txt.length;
    frame[4] = (sz >>> 24) & 0xff;
    frame[5] = (sz >>> 16) & 0xff;
    frame[6] = (sz >>> 8) & 0xff;
    frame[7] = sz & 0xff;
    frame[10] = 3; // UTF-8
    frame.set(txt, 11);
    frames.push(frame);
  }
  const bodySize = frames.reduce((s, f) => s + f.length, 0);
  const tag = new Uint8Array(10 + bodySize);
  tag[0] = 0x49; tag[1] = 0x44; tag[2] = 0x33; tag[3] = 0x03; tag[4] = 0x00;
  tag[6] = (bodySize >>> 21) & 0x7f;
  tag[7] = (bodySize >>> 14) & 0x7f;
  tag[8] = (bodySize >>> 7) & 0x7f;
  tag[9] = bodySize & 0x7f;
  let off = 10;
  for (const f of frames) {
    tag.set(f, off);
    off += f.length;
  }
  return tag;
}

/* ---------- BPM & Chromagram Key Detection ---------- */
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function estimateBpmAndKey(mono: Float32Array, sampleRate: number) {
  const hop = 512;
  const numFrames = Math.floor(mono.length / hop);
  const flux = new Float32Array(numFrames);
  let prevEnergy = 0;

  for (let i = 0; i < numFrames; i++) {
    let e = 0;
    const base = i * hop;
    for (let j = 0; j < hop; j++) e += mono[base + j] * mono[base + j];
    e = Math.sqrt(e / hop);
    flux[i] = Math.max(0, e - prevEnergy);
    prevEnergy = e;
  }

  const fps = sampleRate / hop;
  const minLag = Math.max(1, Math.floor((60 / 180) * fps));
  const maxLag = Math.min(numFrames - 1, Math.ceil((60 / 60) * fps));
  let bestLag = minLag;
  let bestScore = -1;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i < numFrames - lag; i++) {
      sum += flux[i] * flux[i + lag];
    }
    const half = Math.round(lag / 2);
    if (half >= minLag) {
      let harm = 0;
      for (let i = 0; i < numFrames - half; i++) harm += flux[i] * flux[i + half];
      sum += 0.35 * harm;
    }
    if (sum > bestScore) {
      bestScore = sum;
      bestLag = lag;
    }
  }
  const detectedBpm = Math.round((60 * fps) / Math.max(1, bestLag));

  // Goertzel chromagram across first 30 seconds
  const sampleWin = Math.min(mono.length, sampleRate * 30);
  const blockSize = Math.min(4096, sampleWin);
  const chroma = new Float64Array(12);
  const blockCount = Math.max(1, Math.min(12, Math.floor(sampleWin / blockSize)));

  for (let b = 0; b < blockCount; b++) {
    const start = Math.floor((b * (sampleWin - blockSize)) / Math.max(1, blockCount - 1));
    for (let midi = 48; midi < 84; midi++) {
      const freq = 440 * Math.pow(2, (midi - 69) / 12);
      const omega = (2 * Math.PI * freq) / sampleRate;
      const coeff = 2 * Math.cos(omega);
      let s0 = 0, s1 = 0, s2 = 0;
      for (let n = 0; n < blockSize; n++) {
        s0 = mono[start + n] + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
      }
      const power = Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2);
      chroma[midi % 12] += Math.sqrt(power);
    }
  }

  let bestKey = "C Major";
  let bestCorr = -Infinity;
  const correlate = (profile: number[], shift: number) => {
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += chroma[(i + shift) % 12] * profile[i];
    return sum;
  };
  for (let root = 0; root < 12; root++) {
    const maj = correlate(MAJOR_PROFILE, root);
    if (maj > bestCorr) {
      bestCorr = maj;
      bestKey = `${NOTE_NAMES[root]} Major`;
    }
    const min = correlate(MINOR_PROFILE, root);
    if (min > bestCorr) {
      bestCorr = min;
      bestKey = `${NOTE_NAMES[root]} Minor`;
    }
  }

  return {
    detectedBpm,
    estimatedKey: bestKey,
    sampleRate,
    durationSec: Number((mono.length / sampleRate).toFixed(2)),
  };
}

workerScope.onmessage = (event) => {
  try {
    const payload = event.data;
    const { action, fileName } = payload;
    const base = (fileName || "audio").replace(/\.[^/.]+$/, "");
    workerScope.postMessage({ type: "progress", percent: 35, stage: `Running ${action} in worker RAM...` });

    if (action === "mediainfo-inspect") {
      if (!payload.rawBuffer) throw new Error("Missing media file buffer.");
      const report = inspectMediaContainer(fileName, payload.rawBuffer);
      respondJson(`${base}-mediainfo.json`, report, {
        container: report.container,
        tracks: report.tracks.length,
      });
      return;
    }

    if (action === "audio-id3-meta") {
      if (!payload.rawBuffer) throw new Error("Missing audio file buffer.");
      const bytes = new Uint8Array(payload.rawBuffer);
      const isMp3 = fileName.toLowerCase().endsWith(".mp3") || (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33);
      const mode = String(payload.mode || "inspect");
      const info = parseId3Info(bytes);

      if (mode === "inspect" || !isMp3) {
        respondJson(
          `${base}-tags.json`,
          {
            fileName,
            format: isMp3 ? "MP3 / ID3" : "Container Inspect",
            tags: {
              title: info.tags.TIT2 || "",
              artist: info.tags.TPE1 || "",
              album: info.tags.TALB || "",
              year: info.tags.TYER || info.tags.TDRC || "",
              genre: info.tags.TCON || "",
            },
            rawFrames: info.tags,
            containerMeta: isMp3 ? undefined : inspectMediaContainer(fileName, payload.rawBuffer),
          },
          { framesFound: Object.keys(info.tags).length }
        );
        return;
      }

      const audioEnd = info.hasId3v1 ? bytes.length - 128 : bytes.length;
      const coreMp3 = bytes.subarray(info.id3v2End, audioEnd);

      if (mode === "strip") {
        const buf = toTransferableBuffer(coreMp3);
        workerScope.postMessage(
          { type: "success", fileName: `${base}-notags.mp3`, mimeType: "audio/mpeg", buffer: buf, meta: { tagsStripped: "true" } },
          [buf]
        );
        return;
      }

      const tagBytes = buildId3v23Tag({
        TIT2: String(payload.title || info.tags.TIT2 || ""),
        TPE1: String(payload.artist || info.tags.TPE1 || ""),
        TALB: String(payload.album || info.tags.TALB || ""),
        TYER: String(payload.year || info.tags.TYER || ""),
      });
      const out = new Uint8Array(tagBytes.length + coreMp3.length);
      out.set(tagBytes, 0);
      out.set(coreMp3, tagBytes.length);
      const buf = toTransferableBuffer(out);
      workerScope.postMessage(
        { type: "success", fileName: `${base}-tagged.mp3`, mimeType: "audio/mpeg", buffer: buf, meta: { id3Version: "2.3" } },
        [buf]
      );
      return;
    }

    const sampleRate = payload.sampleRate || 44100;
    const channels = (payload.channels ?? []).map((buf) => new Float32Array(buf));
    if (channels.length === 0) throw new Error("No decoded PCM audio channels received.");

    switch (action) {
      case "audio-trim": {
        const total = channels[0].length;
        const startIdx = Math.max(0, Math.min(total - 1, Math.floor(Number(payload.startSec || 0) * sampleRate)));
        const rawEnd = Number(payload.endSec || 0);
        const endIdx = rawEnd > 0 ? Math.max(startIdx + 1, Math.min(total, Math.floor(rawEnd * sampleRate))) : total;
        const sliced = channels.map((ch) => ch.slice(startIdx, endIdx));
        respondWav(base, "trimmed", sliced, sampleRate, {
          durationSec: ((endIdx - startIdx) / sampleRate).toFixed(2),
        });
        return;
      }

      case "audio-eq-bass": {
        const lowDb = Number(payload.lowGainDb ?? 6);
        const midDb = Number(payload.midGainDb ?? 0);
        const highDb = Number(payload.highGainDb ?? 3);
        const low = makeBiquad("lowshelf", 100, sampleRate, lowDb);
        const mid = makeBiquad("peaking", 1000, sampleRate, midDb);
        const high = makeBiquad("highshelf", 8000, sampleRate, highDb);

        for (const ch of channels) {
          if (Math.abs(lowDb) > 0.05) applyBiquad(ch, low);
          if (Math.abs(midDb) > 0.05) applyBiquad(ch, mid);
          if (Math.abs(highDb) > 0.05) applyBiquad(ch, high);
        }
        respondWav(base, "eq", channels, sampleRate, { lowDb, midDb, highDb });
        return;
      }

      case "audio-fade": {
        const total = channels[0].length;
        const fadeIn = Math.min(total, Math.max(0, Math.round(Number(payload.fadeInSec ?? 2) * sampleRate)));
        const fadeOut = Math.min(total, Math.max(0, Math.round(Number(payload.fadeOutSec ?? 2) * sampleRate)));
        for (const ch of channels) {
          for (let i = 0; i < fadeIn; i++) ch[i] *= i / fadeIn;
          for (let i = 0; i < fadeOut; i++) {
            const idx = total - 1 - i;
            if (idx >= 0) ch[idx] *= i / fadeOut;
          }
        }
        respondWav(base, "faded", channels, sampleRate, {
          fadeInSec: (fadeIn / sampleRate).toFixed(2),
          fadeOutSec: (fadeOut / sampleRate).toFixed(2),
        });
        return;
      }

      case "audio-reverse": {
        for (const ch of channels) ch.reverse();
        respondWav(base, "reversed", channels, sampleRate, { reversed: "true" });
        return;
      }

      case "audio-censor-bleep": {
        const total = channels[0].length;
        const startIdx = Math.max(0, Math.min(total, Math.floor(Number(payload.startSec ?? 1) * sampleRate)));
        const endIdx = Math.max(startIdx, Math.min(total, Math.floor(Number(payload.endSec ?? 2) * sampleRate)));
        const mode = String(payload.censorMode || "bleep");
        const freq = Number(payload.toneHz ?? 1000);

        for (const ch of channels) {
          for (let i = startIdx; i < endIdx; i++) {
            ch[i] = mode === "mute" ? 0 : 0.25 * Math.sin((2 * Math.PI * freq * (i - startIdx)) / sampleRate);
          }
        }
        respondWav(base, mode === "mute" ? "muted" : "bleeped", channels, sampleRate, {
          rangeSec: `${(startIdx / sampleRate).toFixed(2)}-${(endIdx / sampleRate).toFixed(2)}`,
        });
        return;
      }

      case "audio-bpm-key": {
        const len = channels[0].length;
        const mono = new Float32Array(len);
        const inv = 1 / channels.length;
        for (let i = 0; i < len; i++) {
          let s = 0;
          for (let c = 0; c < channels.length; c++) s += channels[c][i];
          mono[i] = s * inv;
        }
        const analysis = estimateBpmAndKey(mono, sampleRate);
        respondJson(`${base}-bpm-key.json`, analysis, {
          bpm: analysis.detectedBpm,
          key: analysis.estimatedKey,
        });
        return;
      }

      default:
        throw new Error(`Unsupported audio-dsp action: ${action}`);
    }
  } catch (err) {
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "Audio DSP processing failed.",
    });
  }
};
