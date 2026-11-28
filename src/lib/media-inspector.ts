export interface MediaTrackReport {
  type: "video" | "audio" | "subtitle" | "other";
  codec: string;
  width?: number;
  height?: number;
  fps?: number;
  vfrDetected?: boolean;
  sampleRate?: number;
  channels?: number;
  bitDepth?: number;
}

export interface MediaInspectReport {
  fileName: string;
  fileSizeBytes: number;
  container: string;
  majorBrand?: string;
  durationSec?: number;
  overallBitrateKbps?: number;
  tracks: MediaTrackReport[];
}

function ascii(bytes: Uint8Array, start: number, len: number): string {
  let s = "";
  const end = Math.min(bytes.length, start + len);
  for (let i = start; i < end; i++) {
    const c = bytes[i];
    s += c >= 32 && c <= 126 ? String.fromCharCode(c) : ".";
  }
  return s;
}

function u64(view: DataView, off: number): number {
  const hi = view.getUint32(off);
  const lo = view.getUint32(off + 4);
  return hi * 4294967296 + lo;
}

function parseMp4Container(bytes: Uint8Array, fileName: string): MediaInspectReport {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let majorBrand = "";
  let durationSec: number | undefined;
  const tracks: MediaTrackReport[] = [];

  function walkBoxes(start: number, end: number, currentTrack?: Partial<MediaTrackReport> & { timescale?: number }) {
    let off = start;
    while (off + 8 <= end) {
      let size = view.getUint32(off);
      const type = ascii(bytes, off + 4, 4);
      let hdr = 8;
      if (size === 1 && off + 16 <= end) {
        size = u64(view, off + 8);
        hdr = 16;
      } else if (size === 0) {
        size = end - off;
      }
      if (size < hdr || off + size > end) break;
      const bodyStart = off + hdr;
      const bodyEnd = off + size;

      if (type === "ftyp" && bodyStart + 4 <= bodyEnd) {
        majorBrand = ascii(bytes, bodyStart, 4).trim();
      } else if (type === "mvhd" && bodyStart + 20 <= bodyEnd) {
        const version = bytes[bodyStart];
        const ts = version === 1 ? view.getUint32(bodyStart + 20) : view.getUint32(bodyStart + 12);
        const dur = version === 1 ? u64(view, bodyStart + 24) : view.getUint32(bodyStart + 16);
        if (ts > 0) durationSec = Number((dur / ts).toFixed(3));
      } else if (type === "moov" || type === "mdia" || type === "minf" || type === "stbl") {
        walkBoxes(bodyStart, bodyEnd, currentTrack);
      } else if (type === "trak") {
        const tr: Partial<MediaTrackReport> & { timescale?: number } = { type: "other", codec: "unknown" };
        walkBoxes(bodyStart, bodyEnd, tr);
        if (tr.codec !== "unknown" || tr.type !== "other") {
          tracks.push({
            type: tr.type ?? "other",
            codec: tr.codec ?? "unknown",
            width: tr.width,
            height: tr.height,
            fps: tr.fps,
            vfrDetected: tr.vfrDetected,
            sampleRate: tr.sampleRate,
            channels: tr.channels,
          });
        }
      } else if (type === "tkhd" && currentTrack && bodyStart + 84 <= bodyEnd) {
        const version = bytes[bodyStart];
        const wOff = version === 1 ? bodyStart + 88 : bodyStart + 76;
        if (wOff + 8 <= bodyEnd) {
          const w = view.getUint32(wOff) >>> 16;
          const h = view.getUint32(wOff + 4) >>> 16;
          if (w > 0 && h > 0) {
            currentTrack.width = w;
            currentTrack.height = h;
          }
        }
      } else if (type === "mdhd" && currentTrack && bodyStart + 20 <= bodyEnd) {
        const version = bytes[bodyStart];
        currentTrack.timescale = version === 1 ? view.getUint32(bodyStart + 20) : view.getUint32(bodyStart + 12);
      } else if (type === "hdlr" && currentTrack && bodyStart + 12 <= bodyEnd) {
        const sub = ascii(bytes, bodyStart + 8, 4);
        currentTrack.type = sub === "vide" ? "video" : sub === "soun" ? "audio" : sub === "sbtl" || sub === "text" ? "subtitle" : "other";
      } else if (type === "stsd" && currentTrack && bodyStart + 16 <= bodyEnd) {
        const entryFmt = ascii(bytes, bodyStart + 12, 4).trim();
        currentTrack.codec = entryFmt;
        if (currentTrack.type === "audio" && bodyStart + 40 <= bodyEnd) {
          currentTrack.channels = view.getUint16(bodyStart + 32);
          currentTrack.sampleRate = view.getUint16(bodyStart + 40);
        }
      } else if (type === "stts" && currentTrack && bodyStart + 8 <= bodyEnd) {
        const count = view.getUint32(bodyStart + 4);
        const deltas = new Set<number>();
        let totalSamples = 0;
        let totalUnits = 0;
        const limit = Math.min(count, Math.floor((bodyEnd - (bodyStart + 8)) / 8));
        for (let i = 0; i < limit; i++) {
          const sCount = view.getUint32(bodyStart + 8 + i * 8);
          const sDelta = view.getUint32(bodyStart + 12 + i * 8);
          if (sDelta > 0) deltas.add(sDelta);
          totalSamples += sCount;
          totalUnits += sCount * sDelta;
        }
        if (currentTrack.type === "video" && currentTrack.timescale && totalUnits > 0) {
          currentTrack.fps = Number(((totalSamples * currentTrack.timescale) / totalUnits).toFixed(3));
          currentTrack.vfrDetected = deltas.size > 2;
        }
      }

      off += size;
    }
  }

  walkBoxes(0, bytes.length);
  return {
    fileName,
    fileSizeBytes: bytes.length,
    container: majorBrand.startsWith("qt") ? "QuickTime MOV" : "ISO Base Media / MP4",
    majorBrand: majorBrand || undefined,
    durationSec,
    overallBitrateKbps: durationSec && durationSec > 0 ? Math.round((bytes.length * 8) / durationSec / 1000) : undefined,
    tracks,
  };
}

function readEbmlVint(bytes: Uint8Array, pos: number, maskLeading: boolean): { value: number; length: number } | null {
  if (pos >= bytes.length) return null;
  const first = bytes[pos];
  if (first === 0) return null;
  let mask = 0x80;
  let len = 1;
  while (len <= 8 && (first & mask) === 0) {
    mask >>= 1;
    len++;
  }
  if (len > 8 || pos + len > bytes.length) return null;
  let val = maskLeading ? first & (mask - 1) : first;
  for (let i = 1; i < len; i++) {
    val = val * 256 + bytes[pos + i];
  }
  return { value: val, length: len };
}

function parseEbmlUint(bytes: Uint8Array, start: number, len: number): number {
  let v = 0;
  for (let i = 0; i < len; i++) v = v * 256 + bytes[start + i];
  return v;
}

function parseEbmlFloat(bytes: Uint8Array, start: number, len: number): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset + start, len);
  if (len === 4) return view.getFloat32(0);
  if (len === 8) return view.getFloat64(0);
  return 0;
}

function parseEbmlContainer(bytes: Uint8Array, fileName: string): MediaInspectReport {
  let timecodeScale = 1_000_000;
  let rawDuration = 0;
  let isWebm = false;
  const tracks: MediaTrackReport[] = [];

  function walk(start: number, end: number, currentTrack?: Partial<MediaTrackReport>) {
    let pos = start;
    while (pos < end) {
      const id = readEbmlVint(bytes, pos, false);
      if (!id) break;
      const size = readEbmlVint(bytes, pos + id.length, true);
      if (!size) break;
      const bodyStart = pos + id.length + size.length;
      const bodyEnd = Math.min(end, bodyStart + size.value);
      const eid = id.value;

      if (eid === 0x4282) {
        const docType = ascii(bytes, bodyStart, bodyEnd - bodyStart).toLowerCase();
        if (docType.includes("webm")) isWebm = true;
      } else if (eid === 0x18538067 || eid === 0x1549a966 || eid === 0x1654ae6b || eid === 0xe0 || eid === 0xe1 || eid === 0x1a45dfa3) {
        walk(bodyStart, bodyEnd, currentTrack);
      } else if (eid === 0x2ad7b1) {
        timecodeScale = parseEbmlUint(bytes, bodyStart, bodyEnd - bodyStart);
      } else if (eid === 0x4489) {
        rawDuration = parseEbmlFloat(bytes, bodyStart, bodyEnd - bodyStart);
      } else if (eid === 0xae) {
        const tr: Partial<MediaTrackReport> = { type: "other", codec: "unknown" };
        walk(bodyStart, bodyEnd, tr);
        tracks.push({
          type: tr.type ?? "other",
          codec: tr.codec ?? "unknown",
          width: tr.width,
          height: tr.height,
          fps: tr.fps,
          sampleRate: tr.sampleRate,
          channels: tr.channels,
        });
      } else if (currentTrack) {
        if (eid === 0x83) {
          const tt = parseEbmlUint(bytes, bodyStart, bodyEnd - bodyStart);
          currentTrack.type = tt === 1 ? "video" : tt === 2 ? "audio" : tt === 17 ? "subtitle" : "other";
        } else if (eid === 0x86) {
          currentTrack.codec = ascii(bytes, bodyStart, bodyEnd - bodyStart);
        } else if (eid === 0xb0) {
          currentTrack.width = parseEbmlUint(bytes, bodyStart, bodyEnd - bodyStart);
        } else if (eid === 0xba) {
          currentTrack.height = parseEbmlUint(bytes, bodyStart, bodyEnd - bodyStart);
        } else if (eid === 0x23e383) {
          const ns = parseEbmlUint(bytes, bodyStart, bodyEnd - bodyStart);
          if (ns > 0) currentTrack.fps = Number((1e9 / ns).toFixed(3));
        } else if (eid === 0xb5) {
          currentTrack.sampleRate = Math.round(parseEbmlFloat(bytes, bodyStart, bodyEnd - bodyStart));
        } else if (eid === 0x9f) {
          currentTrack.channels = parseEbmlUint(bytes, bodyStart, bodyEnd - bodyStart);
        }
      }

      if (size.value === 0 && eid !== 0x18538067) break;
      pos = bodyStart + size.value;
    }
  }

  walk(0, Math.min(bytes.length, 4 * 1024 * 1024));
  const durationSec = rawDuration > 0 ? Number(((rawDuration * timecodeScale) / 1e9).toFixed(3)) : undefined;
  return {
    fileName,
    fileSizeBytes: bytes.length,
    container: isWebm ? "WebM" : "Matroska MKV",
    durationSec,
    overallBitrateKbps: durationSec && durationSec > 0 ? Math.round((bytes.length * 8) / durationSec / 1000) : undefined,
    tracks,
  };
}

function parseWavContainer(bytes: Uint8Array, fileName: string): MediaInspectReport {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let channels = 0;
  let sampleRate = 0;
  let bitDepth = 0;
  let dataSize = 0;
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const id = ascii(bytes, pos, 4);
    const sz = view.getUint32(pos + 4, true);
    if (id === "fmt " && pos + 24 <= bytes.length) {
      channels = view.getUint16(pos + 10, true);
      sampleRate = view.getUint32(pos + 12, true);
      bitDepth = view.getUint16(pos + 22, true);
    } else if (id === "data") {
      dataSize = sz;
    }
    pos += 8 + sz + (sz % 2);
  }
  const bytesPerSec = sampleRate * channels * (bitDepth / 8);
  const durationSec = bytesPerSec > 0 ? Number((dataSize / bytesPerSec).toFixed(3)) : undefined;
  return {
    fileName,
    fileSizeBytes: bytes.length,
    container: "RIFF / WAV",
    durationSec,
    overallBitrateKbps: bytesPerSec > 0 ? Math.round((bytesPerSec * 8) / 1000) : undefined,
    tracks: [{ type: "audio", codec: `PCM ${bitDepth}-bit`, sampleRate, channels, bitDepth }],
  };
}

function parseMp3Header(bytes: Uint8Array, fileName: string): MediaInspectReport {
  let off = 0;
  if (bytes.length > 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const id3Len =
      ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    off = 10 + id3Len;
  }
  const bitrates = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
  const srates = [44100, 48000, 32000, 0];
  let bitrate = 0;
  let sampleRate = 0;
  let channels = 2;

  for (let i = off; i < Math.min(bytes.length - 4, off + 16384); i++) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
      const b2 = bytes[i + 2];
      const b3 = bytes[i + 3];
      bitrate = bitrates[(b2 >> 4) & 0x0f] ?? 0;
      sampleRate = srates[(b2 >> 2) & 0x03] ?? 44100;
      channels = ((b3 >> 6) & 0x03) === 3 ? 1 : 2;
      break;
    }
  }
  const audioBytes = Math.max(0, bytes.length - off);
  const durationSec = bitrate > 0 ? Number(((audioBytes * 8) / (bitrate * 1000)).toFixed(3)) : undefined;
  return {
    fileName,
    fileSizeBytes: bytes.length,
    container: "MPEG Audio / MP3",
    durationSec,
    overallBitrateKbps: bitrate || undefined,
    tracks: [{ type: "audio", codec: "MPEG-1 Layer III (MP3)", sampleRate: sampleRate || undefined, channels }],
  };
}

/**
 * Parses MP4/MOV, MKV/WebM, WAV, FLAC, and MP3 binary headers to extract codecs, dimensions, FPS/VFR status, and bitrates.
 */
export function inspectMediaContainer(fileName: string, buffer: ArrayBuffer): MediaInspectReport {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
    return parseMp4Container(bytes, fileName);
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return parseEbmlContainer(bytes, fileName);
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WAVE") {
    return parseWavContainer(bytes, fileName);
  }
  if (bytes.length >= 26 && ascii(bytes, 0, 4) === "fLaC") {
    const sr = (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >> 4);
    const ch = ((bytes[20] >> 1) & 0x07) + 1;
    const bps = (((bytes[20] & 0x01) << 4) | (bytes[21] >> 4)) + 1;
    return {
      fileName,
      fileSizeBytes: bytes.length,
      container: "FLAC",
      tracks: [{ type: "audio", codec: "FLAC Lossless", sampleRate: sr, channels: ch, bitDepth: bps }],
    };
  }
  return parseMp3Header(bytes, fileName);
}
