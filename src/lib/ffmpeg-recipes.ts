export interface FfmpegInputSpec {
  fsPath: string;
  originalName: string;
  ext: string;
}

export interface FfmpegSingleJob {
  kind: "single";
  args: string[];
  fallbackArgs?: string[];
  outPath: string;
  outName: string;
  mimeType: string;
  needsFonts?: boolean;
  concatListText?: string;
}

export interface FfmpegSegmentJob {
  kind: "segments";
  args: string[];
  outPrefix: string;
  outExt: string;
  zipName: string;
}

export interface FfmpegBatchAudioJob {
  kind: "batch-audio";
  items: { args: string[]; outPath: string; outName: string; mimeType: string }[];
  zipName: string;
}

export interface FfmpegCropDetectJob {
  kind: "cropdetect";
  probeArgs: string[];
  inputPath: string;
  outPath: string;
  outName: string;
  mimeType: string;
}

export interface FfmpegSceneDetectJob {
  kind: "scene-detect";
  args: string[];
  outName: string;
}

export interface FfmpegSplitChannelsJob {
  kind: "multi-outputs";
  runs: { args: string[]; outPath: string; archiveEntryName: string }[];
  zipName: string;
}

export type FfmpegRecipePlan =
  | FfmpegSingleJob
  | FfmpegSegmentJob
  | FfmpegBatchAudioJob
  | FfmpegCropDetectJob
  | FfmpegSceneDetectJob
  | FfmpegSplitChannelsJob;

const VIDEO_EXTS = new Set(["mp4", "mov", "webm", "mkv", "avi", "flv", "ts"]);
const AUDIO_EXTS = new Set(["mp3", "wav", "flac", "m4a", "ogg", "aac", "caf", "m4r"]);
const SUB_EXTS = new Set(["srt", "vtt", "ass", "ssa"]);
const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "bmp"]);

const AUDIO_FORMAT_MAP: Record<
  string,
  { ext: string; mime: string; codecArgs: string[]; containerArgs?: string[] }
> = {
  mp3: { ext: "mp3", mime: "audio/mpeg", codecArgs: ["-c:a", "libmp3lame", "-q:a", "2"] },
  wav: { ext: "wav", mime: "audio/wav", codecArgs: ["-c:a", "pcm_s16le"] },
  flac: { ext: "flac", mime: "audio/flac", codecArgs: ["-c:a", "flac"] },
  m4a: { ext: "m4a", mime: "audio/mp4", codecArgs: ["-c:a", "aac", "-b:a", "192k"] },
  aac: { ext: "aac", mime: "audio/aac", codecArgs: ["-c:a", "aac", "-b:a", "192k"] },
  ogg: { ext: "ogg", mime: "audio/ogg", codecArgs: ["-c:a", "libvorbis", "-q:a", "5"] },
  caf: {
    ext: "caf",
    mime: "audio/x-caf",
    codecArgs: ["-c:a", "pcm_s16le"],
    containerArgs: ["-f", "caf"],
  },
};

const CONTAINER_MIME_MAP: Record<string, string> = {
  mp4: "video/mp4",
  mkv: "video/x-matroska",
  mov: "video/quicktime",
  webm: "video/webm",
  gif: "image/gif",
  m4r: "audio/x-m4r",
};

export function baseName(fileName: string): string {
  return fileName.replace(/\.[^/.]+$/, "") || "output";
}

function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, "\\\\\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/%/g, "\\%");
}

/** Chains atempo filters so any factor in [0.25, 4.0] fits FFmpeg's [0.5, 2.0] per-stage limit. */
export function buildAtempoChain(speed: number): string {
  const clamped = Math.max(0.25, Math.min(4, speed));
  const stages: string[] = [];
  let remaining = clamped;
  while (remaining > 2.0) {
    stages.push("atempo=2.0");
    remaining /= 2.0;
  }
  while (remaining < 0.5) {
    stages.push("atempo=0.5");
    remaining /= 0.5;
  }
  stages.push(`atempo=${remaining.toFixed(4)}`);
  return stages.join(",");
}

function pickVideo(inputs: FfmpegInputSpec[]): FfmpegInputSpec {
  return inputs.find((f) => VIDEO_EXTS.has(f.ext)) ?? inputs[0];
}

function numOpt(opts: Record<string, unknown>, key: string, fallback: number): number {
  const n = Number(opts[key]);
  return Number.isFinite(n) ? n : fallback;
}

function strOpt(opts: Record<string, unknown>, key: string, fallback: string): string {
  const v = opts[key];
  return v === undefined || v === null || v === "" ? fallback : String(v);
}

/**
 * Builds the declarative FFmpeg execution plan for a supported Video, Audio, or MKV tool.
 */
export function buildFfmpegRecipe(
  action: string,
  inputs: FfmpegInputSpec[],
  options: Record<string, unknown>
): FfmpegRecipePlan {
  const f0 = inputs[0];
  const base = baseName(f0.originalName);

  switch (action) {
    /* =========================== VIDEO TOOLS =========================== */
    case "video-compress": {
      const v = pickVideo(inputs);
      const crf = strOpt(options, "crf", "28");
      const preset = strOpt(options, "preset", "veryfast");
      const maxH = String(options.maxHeight ?? "");
      const vfArgs = maxH ? ["-vf", `scale=-2:${maxH}`] : [];
      return {
        kind: "single",
        args: [
          "-i",
          v.fsPath,
          ...vfArgs,
          "-c:v",
          "libx264",
          "-crf",
          crf,
          "-preset",
          preset,
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "128k",
          "-movflags",
          "+faststart",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${base}-compressed.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-extract-audio": {
      const v = pickVideo(inputs);
      const fmtKey = strOpt(options, "audioFormat", "mp3");
      const spec = AUDIO_FORMAT_MAP[fmtKey] ?? AUDIO_FORMAT_MAP.mp3;
      const outPath = `/out.${spec.ext}`;
      return {
        kind: "single",
        args: ["-i", v.fsPath, "-vn", ...spec.codecArgs, ...(spec.containerArgs ?? []), outPath],
        outPath,
        outName: `${base}.${spec.ext}`,
        mimeType: spec.mime,
      };
    }

    case "video-remux": {
      const v = pickVideo(inputs);
      const container = strOpt(options, "targetContainer", "mp4");
      const outPath = `/out.${container}`;
      const faststart = container === "mp4" || container === "mov" ? ["-movflags", "+faststart"] : [];
      const fallbackCodec =
        container === "mkv" || container === "mp4" || container === "mov"
          ? ["-c:v", "libx264", "-crf", "20", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", ...faststart]
          : [];
      return {
        kind: "single",
        args: ["-i", v.fsPath, "-c", "copy", ...faststart, outPath],
        fallbackArgs: fallbackCodec.length ? ["-i", v.fsPath, ...fallbackCodec, outPath] : undefined,
        outPath,
        outName: `${base}.${container}`,
        mimeType: CONTAINER_MIME_MAP[container] ?? "video/mp4",
      };
    }

    case "video-trim": {
      const v = pickVideo(inputs);
      const start = strOpt(options, "startTime", "00:00:00");
      const end = String(options.endTime ?? "").trim();
      const fastCopy = options.fastCopy !== false;
      const endArgs = end ? ["-to", end] : [];
      const codecArgs = fastCopy
        ? ["-c", "copy"]
        : ["-c:v", "libx264", "-crf", "20", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac"];
      return {
        kind: "single",
        args: ["-ss", start, ...endArgs, "-i", v.fsPath, ...codecArgs, "-movflags", "+faststart", "/out.mp4"],
        outPath: "/out.mp4",
        outName: `${base}-trimmed.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-to-gif": {
      const v = pickVideo(inputs);
      const fps = strOpt(options, "fps", "15");
      const width = strOpt(options, "width", "480");
      const scaleExpr = width === "-1" ? "iw" : width;
      return {
        kind: "single",
        args: [
          "-i",
          v.fsPath,
          "-filter_complex",
          `fps=${fps},scale=${scaleExpr}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`,
          "/out.gif",
        ],
        outPath: "/out.gif",
        outName: `${base}.gif`,
        mimeType: "image/gif",
      };
    }

    case "video-remove-watermark-static": {
      const v = pickVideo(inputs);
      const x = Math.max(0, Math.round(numOpt(options, "x", 20)));
      const y = Math.max(0, Math.round(numOpt(options, "y", 20)));
      const w = Math.max(4, Math.round(numOpt(options, "w", 160)));
      const h = Math.max(4, Math.round(numOpt(options, "h", 50)));
      return {
        kind: "single",
        args: [
          "-i",
          v.fsPath,
          "-vf",
          `delogo=x=${x}:y=${y}:w=${w}:h=${h}`,
          "-c:v",
          "libx264",
          "-crf",
          "20",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "copy",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${base}-delogo.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-burn-subs": {
      const vid = inputs.find((f) => VIDEO_EXTS.has(f.ext));
      const sub = inputs.find((f) => SUB_EXTS.has(f.ext));
      if (!vid || !sub) {
        throw new Error("Drop both a video file (.mp4/.mov/.webm) and a subtitle file (.srt/.vtt/.ass).");
      }
      const subFilter =
        sub.ext === "ass" || sub.ext === "ssa"
          ? `ass=${sub.fsPath}:fontsdir=/fonts`
          : `subtitles=${sub.fsPath}:fontsdir=/fonts:force_style='FontName=Liberation Sans,FontSize=20'`;
      return {
        kind: "single",
        needsFonts: true,
        args: [
          "-i",
          vid.fsPath,
          "-vf",
          subFilter,
          "-c:v",
          "libx264",
          "-crf",
          "21",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "copy",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${baseName(vid.originalName)}-hardsub.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-aspect-crop": {
      const v = pickVideo(inputs);
      const ratio = strOpt(options, "aspectRatio", "9:16");
      const [rw, rh] = ratio.split(":").map(Number);
      const a = Number.isFinite(rw) && rw > 0 ? rw : 9;
      const b = Number.isFinite(rh) && rh > 0 ? rh : 16;
      const vf = `crop=w='min(iw\\,ih*${a}/${b})':h='min(ih\\,iw*${b}/${a})',scale=trunc(iw/2)*2:trunc(ih/2)*2`;
      return {
        kind: "single",
        args: [
          "-i",
          v.fsPath,
          "-vf",
          vf,
          "-c:v",
          "libx264",
          "-crf",
          "20",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "copy",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${base}-${a}x${b}.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-resize-res": {
      const v = pickVideo(inputs);
      const h = strOpt(options, "targetHeight", "1080");
      return {
        kind: "single",
        args: [
          "-i",
          v.fsPath,
          "-vf",
          `scale=-2:${h}`,
          "-c:v",
          "libx264",
          "-crf",
          "21",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "copy",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${base}-${h}p.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-add-audio": {
      const vid = inputs.find((f) => VIDEO_EXTS.has(f.ext));
      const aud = inputs.find((f) => AUDIO_EXTS.has(f.ext));
      if (!vid || !aud) {
        throw new Error("Drop both a video file and an audio track (.mp3, .wav, .m4a, .aac, .ogg).");
      }
      const mode = strOpt(options, "mode", "replace");
      const vol = (numOpt(options, "audioVolume", 100) / 100).toFixed(2);
      if (mode === "mix") {
        return {
          kind: "single",
          args: [
            "-i",
            vid.fsPath,
            "-i",
            aud.fsPath,
            "-filter_complex",
            `[1:a]volume=${vol}[a1];[0:a][a1]amix=inputs=2:duration=first:dropout_transition=2[aout]`,
            "-map",
            "0:v:0",
            "-map",
            "[aout]",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-shortest",
            "/out.mp4",
          ],
          outPath: "/out.mp4",
          outName: `${baseName(vid.originalName)}-mixed.mp4`,
          mimeType: "video/mp4",
        };
      }
      return {
        kind: "single",
        args: [
          "-i",
          vid.fsPath,
          "-i",
          aud.fsPath,
          "-map",
          "0:v:0",
          "-map",
          "1:a:0",
          "-af",
          `volume=${vol}`,
          "-c:v",
          "copy",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-shortest",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${baseName(vid.originalName)}-dubbed.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-add-watermark": {
      const vid = inputs.find((f) => VIDEO_EXTS.has(f.ext)) ?? f0;
      const logo = inputs.find((f) => IMAGE_EXTS.has(f.ext));
      const pos = strOpt(options, "position", "bottom-right");
      const overlayXY =
        pos === "top-left" ? "24:24" : pos === "center" ? "(W-w)/2:(H-h)/2" : "W-w-24:H-h-24";
      const textXY =
        pos === "top-left"
          ? "x=24:y=24"
          : pos === "center"
            ? "x=(w-tw)/2:y=(h-th)/2"
            : "x=w-tw-24:y=h-th-24";

      if (logo) {
        return {
          kind: "single",
          args: [
            "-i",
            vid.fsPath,
            "-i",
            logo.fsPath,
            "-filter_complex",
            `overlay=${overlayXY}`,
            "-c:v",
            "libx264",
            "-crf",
            "21",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "copy",
            "/out.mp4",
          ],
          outPath: "/out.mp4",
          outName: `${baseName(vid.originalName)}-watermarked.mp4`,
          mimeType: "video/mp4",
        };
      }

      const txt = escapeDrawtext(strOpt(options, "watermarkText", "Creative Tools"));
      return {
        kind: "single",
        needsFonts: true,
        args: [
          "-i",
          vid.fsPath,
          "-vf",
          `drawtext=fontfile=/fonts/LiberationSans-Regular.ttf:text='${txt}':fontcolor=white@0.85:fontsize=28:box=1:boxcolor=black@0.35:boxborderw=8:${textXY}`,
          "-c:v",
          "libx264",
          "-crf",
          "21",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "copy",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${baseName(vid.originalName)}-watermarked.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-mute": {
      const v = pickVideo(inputs);
      return {
        kind: "single",
        args: ["-i", v.fsPath, "-c:v", "copy", "-an", "-movflags", "+faststart", "/out.mp4"],
        outPath: "/out.mp4",
        outName: `${base}-muted.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-merge": {
      if (inputs.length < 2) throw new Error("Drop at least 2 video clips to merge.");
      const reencode = options.reencode === true;
      if (reencode) {
        const inputArgs = inputs.flatMap((i) => ["-i", i.fsPath]);
        const vChains = inputs
          .map(
            (_, idx) =>
              `[${idx}:v]scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v${idx}]`
          )
          .join(";");
        const pairInputs = inputs.map((_, idx) => `[v${idx}][${idx}:a]`).join("");
        return {
          kind: "single",
          args: [
            ...inputArgs,
            "-filter_complex",
            `${vChains};${pairInputs}concat=n=${inputs.length}:v=1:a=1[v][a]`,
            "-map",
            "[v]",
            "-map",
            "[a]",
            "-c:v",
            "libx264",
            "-crf",
            "22",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
            "/out.mp4",
          ],
          outPath: "/out.mp4",
          outName: "merged-videos.mp4",
          mimeType: "video/mp4",
        };
      }

      const listText = inputs.map((i) => `file '${i.fsPath}'`).join("\n") + "\n";
      return {
        kind: "single",
        concatListText: listText,
        args: [
          "-f",
          "concat",
          "-safe",
          "0",
          "-i",
          "/concat.txt",
          "-c",
          "copy",
          "-movflags",
          "+faststart",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: "merged-videos.mp4",
        mimeType: "video/mp4",
      };
    }

    case "video-split-chunks": {
      const v = pickVideo(inputs);
      const sec = Math.max(2, Math.round(numOpt(options, "segmentSeconds", 30)));
      return {
        kind: "segments",
        args: [
          "-i",
          v.fsPath,
          "-c",
          "copy",
          "-map",
          "0",
          "-f",
          "segment",
          "-segment_time",
          String(sec),
          "-reset_timestamps",
          "1",
          "/seg_%03d.mp4",
        ],
        outPrefix: "seg_",
        outExt: "mp4",
        zipName: `${base}-segments.zip`,
      };
    }

    case "video-rotate-flip": {
      const v = pickVideo(inputs);
      const t = strOpt(options, "transform", "rot90");
      if (t === "reverse") {
        return {
          kind: "single",
          args: [
            "-i",
            v.fsPath,
            "-vf",
            "reverse",
            "-af",
            "areverse",
            "-c:v",
            "libx264",
            "-crf",
            "21",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "/out.mp4",
          ],
          fallbackArgs: [
            "-i",
            v.fsPath,
            "-vf",
            "reverse",
            "-an",
            "-c:v",
            "libx264",
            "-crf",
            "21",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "/out.mp4",
          ],
          outPath: "/out.mp4",
          outName: `${base}-reversed.mp4`,
          mimeType: "video/mp4",
        };
      }
      const vfMap: Record<string, string> = {
        rot90: "transpose=1",
        rot180: "hflip,vflip",
        rot270: "transpose=2",
        hflip: "hflip",
        vflip: "vflip",
      };
      return {
        kind: "single",
        args: [
          "-i",
          v.fsPath,
          "-vf",
          vfMap[t] ?? "transpose=1",
          "-c:v",
          "libx264",
          "-crf",
          "20",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "copy",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${base}-${t}.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-speed": {
      const v = pickVideo(inputs);
      const spd = Math.max(0.25, Math.min(4, Number(strOpt(options, "speed", "2"))));
      const pts = (1 / spd).toFixed(4);
      const atempo = buildAtempoChain(spd);
      return {
        kind: "single",
        args: [
          "-i",
          v.fsPath,
          "-vf",
          `setpts=${pts}*PTS`,
          "-af",
          atempo,
          "-c:v",
          "libx264",
          "-crf",
          "21",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "/out.mp4",
        ],
        fallbackArgs: [
          "-i",
          v.fsPath,
          "-vf",
          `setpts=${pts}*PTS`,
          "-an",
          "-c:v",
          "libx264",
          "-crf",
          "21",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${base}-${spd}x.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-vfr-to-cfr": {
      const v = pickVideo(inputs);
      const fps = strOpt(options, "fps", "30");
      return {
        kind: "single",
        args: [
          "-i",
          v.fsPath,
          "-vf",
          `fps=${fps}`,
          "-vsync",
          "cfr",
          "-c:v",
          "libx264",
          "-crf",
          "19",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "copy",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${base}-${fps}fps-cfr.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-audio-sync": {
      const v = pickVideo(inputs);
      const offsetMs = numOpt(options, "offsetMs", 250);
      const offsetSec = (offsetMs / 1000).toFixed(3);
      return {
        kind: "single",
        args: [
          "-i",
          v.fsPath,
          "-itsoffset",
          offsetSec,
          "-i",
          v.fsPath,
          "-map",
          "0:v:0",
          "-map",
          "1:a:0",
          "-c",
          "copy",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${base}-synced.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-chroma-key": {
      const v = pickVideo(inputs);
      const color = strOpt(options, "keyColor", "0x00FF00");
      const similarity = numOpt(options, "similarity", 0.15).toFixed(2);
      const blend = numOpt(options, "blend", 0.08).toFixed(2);
      return {
        kind: "single",
        args: [
          "-i",
          v.fsPath,
          "-vf",
          `chromakey=${color}:${similarity}:${blend},format=yuva420p`,
          "-c:v",
          "libvpx",
          "-deadline",
          "realtime",
          "-cpu-used",
          "4",
          "-auto-alt-ref",
          "0",
          "-c:a",
          "libvorbis",
          "/out.webm",
        ],
        fallbackArgs: [
          "-i",
          v.fsPath,
          "-vf",
          `chromakey=${color}:${similarity}:${blend},format=yuva420p`,
          "-an",
          "-c:v",
          "libvpx",
          "-deadline",
          "realtime",
          "-cpu-used",
          "4",
          "-auto-alt-ref",
          "0",
          "/out.webm",
        ],
        outPath: "/out.webm",
        outName: `${base}-transparent.webm`,
        mimeType: "video/webm",
      };
    }

    case "video-crop-bars": {
      const v = pickVideo(inputs);
      return {
        kind: "cropdetect",
        probeArgs: ["-i", v.fsPath, "-t", "5", "-vf", "cropdetect=24:16:0", "-f", "null", "-"],
        inputPath: v.fsPath,
        outPath: "/out.mp4",
        outName: `${base}-cropped.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "video-strip-meta": {
      const v = pickVideo(inputs);
      return {
        kind: "single",
        args: [
          "-i",
          v.fsPath,
          "-map_metadata",
          "-1",
          "-fflags",
          "+bitexact",
          "-c",
          "copy",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${base}-nometa.mp4`,
        mimeType: "video/mp4",
      };
    }

    case "timecode-proxy": {
      const v = pickVideo(inputs);
      const mode = strOpt(options, "mode", "timecode");
      const fps = strOpt(options, "fps", "24");
      if (mode === "proxy") {
        return {
          kind: "single",
          args: [
            "-i",
            v.fsPath,
            "-vf",
            "scale=-2:720",
            "-c:v",
            "libx264",
            "-crf",
            "24",
            "-preset",
            "veryfast",
            "-g",
            "1",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "/out.mp4",
          ],
          outPath: "/out.mp4",
          outName: `${base}-proxy-720p.mp4`,
          mimeType: "video/mp4",
        };
      }
      return {
        kind: "single",
        needsFonts: true,
        args: [
          "-i",
          v.fsPath,
          "-vf",
          `scale=-2:720,drawtext=fontfile=/fonts/LiberationSans-Regular.ttf:timecode='00\\:00\\:00\\:00':rate=${fps}:fontcolor=white:fontsize=36:box=1:boxcolor=black@0.6:x=(w-tw)/2:y=h-th-24`,
          "-c:v",
          "libx264",
          "-crf",
          "23",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${base}-timecode-720p.mp4`,
        mimeType: "video/mp4",
      };
    }

    /* =========================== EDITORS / MKV =========================== */
    case "subtitle-extract-mkv": {
      const v = pickVideo(inputs);
      const trackIdx = Math.max(0, Math.round(numOpt(options, "trackIndex", 0)));
      const subFmt = strOpt(options, "subFormat", "srt");
      const outPath = `/out.${subFmt}`;
      return {
        kind: "single",
        args: ["-i", v.fsPath, "-map", `0:s:${trackIdx}`, outPath],
        outPath,
        outName: `${base}-track${trackIdx}.${subFmt}`,
        mimeType: "text/plain",
      };
    }

    case "mkv-strip-tracks": {
      const v = pickVideo(inputs);
      const audioIdx = Math.max(0, Math.round(numOpt(options, "audioTrackIndex", 0)));
      const keepSubs = options.keepSubtitles === true;
      const maps = ["-map", "0:v:0", "-map", `0:a:${audioIdx}?`];
      if (keepSubs) maps.push("-map", "0:s?");
      return {
        kind: "single",
        args: ["-i", v.fsPath, ...maps, "-c", "copy", "/out.mkv"],
        outPath: "/out.mkv",
        outName: `${base}-cleaned.mkv`,
        mimeType: "video/x-matroska",
      };
    }

    case "scene-cut-detect": {
      const v = pickVideo(inputs);
      const threshold = numOpt(options, "threshold", 0.35).toFixed(2);
      return {
        kind: "scene-detect",
        args: ["-i", v.fsPath, "-vf", `select='gt(scene,${threshold})',showinfo`, "-f", "null", "-"],
        outName: `${base}-scenes.edl`,
      };
    }

    /* =========================== AUDIO TOOLS =========================== */
    case "audio-convert": {
      const fmt = strOpt(options, "targetFormat", "mp3");
      const spec = AUDIO_FORMAT_MAP[fmt] ?? AUDIO_FORMAT_MAP.mp3;
      if (inputs.length === 1) {
        const outPath = `/out.${spec.ext}`;
        return {
          kind: "single",
          args: ["-i", f0.fsPath, "-vn", ...spec.codecArgs, ...(spec.containerArgs ?? []), outPath],
          outPath,
          outName: `${base}.${spec.ext}`,
          mimeType: spec.mime,
        };
      }
      return {
        kind: "batch-audio",
        items: inputs.map((item, idx) => {
          const outPath = `/out_${idx}.${spec.ext}`;
          return {
            args: ["-i", item.fsPath, "-vn", ...spec.codecArgs, ...(spec.containerArgs ?? []), outPath],
            outPath,
            outName: `${baseName(item.originalName)}.${spec.ext}`,
            mimeType: spec.mime,
          };
        }),
        zipName: `converted-${spec.ext}.zip`,
      };
    }

    case "audio-compress": {
      const bitrate = strOpt(options, "bitrate", "128k");
      const fmt = strOpt(options, "format", "mp3");
      const codec = fmt === "m4a" ? "aac" : "libmp3lame";
      const outPath = `/out.${fmt}`;
      return {
        kind: "single",
        args: ["-i", f0.fsPath, "-vn", "-c:a", codec, "-b:a", bitrate, outPath],
        outPath,
        outName: `${base}-${bitrate}.${fmt}`,
        mimeType: fmt === "m4a" ? "audio/mp4" : "audio/mpeg",
      };
    }

    case "audio-merge": {
      if (inputs.length < 2) throw new Error("Drop at least 2 audio tracks to join.");
      const fade = Math.max(0, Math.min(5, numOpt(options, "crossfadeSec", 0)));
      const inputArgs = inputs.flatMap((i) => ["-i", i.fsPath]);
      let filterComplex = "";
      if (fade > 0) {
        let prev = "[0:a]";
        const chains: string[] = [];
        for (let i = 1; i < inputs.length; i++) {
          const outTag = i === inputs.length - 1 ? "[out]" : `[m${i}]`;
          chains.push(`${prev}[${i}:a]acrossfade=d=${fade}:c1=tri:c2=tri${outTag}`);
          prev = outTag;
        }
        filterComplex = chains.join(";");
      } else {
        const pads = inputs.map((_, i) => `[${i}:a]`).join("");
        filterComplex = `${pads}concat=n=${inputs.length}:v=0:a=1[out]`;
      }
      return {
        kind: "single",
        args: [
          ...inputArgs,
          "-filter_complex",
          filterComplex,
          "-map",
          "[out]",
          "-c:a",
          "libmp3lame",
          "-q:a",
          "2",
          "/out.mp3",
        ],
        outPath: "/out.mp3",
        outName: "merged-audio.mp3",
        mimeType: "audio/mpeg",
      };
    }

    case "audio-normalize-lufs": {
      const target = strOpt(options, "targetLufs", "-14");
      return {
        kind: "single",
        args: [
          "-i",
          f0.fsPath,
          "-af",
          `loudnorm=I=${target}:TP=-1.5:LRA=11`,
          "-c:a",
          "libmp3lame",
          "-b:a",
          "256k",
          "/out.mp3",
        ],
        outPath: "/out.mp3",
        outName: `${base}-${target}lufs.mp3`,
        mimeType: "audio/mpeg",
      };
    }

    case "audio-noise-remove": {
      const strength = strOpt(options, "strength", "25");
      return {
        kind: "single",
        args: [
          "-i",
          f0.fsPath,
          "-af",
          `highpass=f=80,afftdn=nf=-${strength}`,
          "-c:a",
          "libmp3lame",
          "-q:a",
          "2",
          "/out.mp3",
        ],
        outPath: "/out.mp3",
        outName: `${base}-denoised.mp3`,
        mimeType: "audio/mpeg",
      };
    }

    case "audio-remove-silence": {
      const db = strOpt(options, "silenceDb", "-35");
      const dur = numOpt(options, "minPauseSec", 0.7).toFixed(2);
      return {
        kind: "single",
        args: [
          "-i",
          f0.fsPath,
          "-af",
          `silenceremove=stop_periods=-1:stop_duration=${dur}:stop_threshold=${db}dB`,
          "-c:a",
          "libmp3lame",
          "-q:a",
          "2",
          "/out.mp3",
        ],
        outPath: "/out.mp3",
        outName: `${base}-no-silence.mp3`,
        mimeType: "audio/mpeg",
      };
    }

    case "audio-sample-rate": {
      const sr = strOpt(options, "sampleRate", "48000");
      const depth = strOpt(options, "bitDepth", "pcm_s24le");
      return {
        kind: "single",
        args: ["-i", f0.fsPath, "-ar", sr, "-c:a", depth, "/out.wav"],
        outPath: "/out.wav",
        outName: `${base}-${Number(sr) / 1000}kHz.wav`,
        mimeType: "audio/wav",
      };
    }

    case "audio-channel-split": {
      return {
        kind: "multi-outputs",
        runs: [
          {
            args: ["-i", f0.fsPath, "-af", "pan=mono|c0=c0", "-c:a", "pcm_s16le", "/left.wav"],
            outPath: "/left.wav",
            archiveEntryName: `${base}-left.wav`,
          },
          {
            args: ["-i", f0.fsPath, "-af", "pan=mono|c0=c1", "-c:a", "pcm_s16le", "/right.wav"],
            outPath: "/right.wav",
            archiveEntryName: `${base}-right.wav`,
          },
        ],
        zipName: `${base}-channels.zip`,
      };
    }

    case "audio-mono-fix": {
      const src = strOpt(options, "sourceChannel", "left");
      const panExpr =
        src === "right"
          ? "pan=stereo|c0=c1|c1=c1"
          : src === "downmix"
            ? "pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1"
            : "pan=stereo|c0=c0|c1=c0";
      return {
        kind: "single",
        args: ["-i", f0.fsPath, "-af", panExpr, "-c:a", "libmp3lame", "-q:a", "2", "/out.mp3"],
        outPath: "/out.mp3",
        outName: `${base}-centered.mp3`,
        mimeType: "audio/mpeg",
      };
    }

    case "audio-speed-pitch": {
      const tempo = Number(strOpt(options, "tempo", "1.0"));
      const semitones = numOpt(options, "semitones", 0);
      const pitchFactor = Math.pow(2, semitones / 12);
      const compensatedTempo = tempo / pitchFactor;
      const af = `asetrate=44100*${pitchFactor.toFixed(5)},aresample=44100,${buildAtempoChain(compensatedTempo)}`;
      return {
        kind: "single",
        args: ["-i", f0.fsPath, "-af", af, "-c:a", "libmp3lame", "-q:a", "2", "/out.mp3"],
        outPath: "/out.mp3",
        outName: `${base}-shifted.mp3`,
        mimeType: "audio/mpeg",
      };
    }

    case "audio-ringtone": {
      const start = Math.max(0, numOpt(options, "startSec", 0));
      const dur = Math.max(5, Math.min(40, numOpt(options, "durationSec", 30)));
      return {
        kind: "single",
        args: [
          "-ss",
          String(start),
          "-t",
          String(dur),
          "-i",
          f0.fsPath,
          "-vn",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-f",
          "ipod",
          "/out.m4r",
        ],
        outPath: "/out.m4r",
        outName: `${base}.m4r`,
        mimeType: "audio/x-m4r",
      };
    }

    case "audio-to-video": {
      const res = strOpt(options, "resolution", "1080x1920");
      const [wStr, hStr] = res.split("x");
      const w = Number(wStr) || 1080;
      const h = Number(hStr) || 1920;
      const waveH = Math.round(h * 0.28);
      const waveColor = strOpt(options, "waveColor", "#38BDF8");
      const bgColor = strOpt(options, "bgColor", "#0F172A");
      return {
        kind: "single",
        args: [
          "-i",
          f0.fsPath,
          "-filter_complex",
          `color=c=${bgColor}:s=${w}x${h}[bg];[0:a]showwaves=s=${w}x${waveH}:mode=cline:colors=${waveColor}[sw];[bg][sw]overlay=0:(H-h)/2,format=yuv420p`,
          "-map",
          "0:a",
          "-c:v",
          "libx264",
          "-crf",
          "22",
          "-preset",
          "veryfast",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-shortest",
          "/out.mp4",
        ],
        outPath: "/out.mp4",
        outName: `${base}-audiogram.mp4`,
        mimeType: "video/mp4",
      };
    }

    default:
      throw new Error(`Unsupported FFmpeg action: ${action}`);
  }
}

