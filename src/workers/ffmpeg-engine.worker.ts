import JSZip from "jszip";
import {
  baseName,
  buildFfmpegRecipe,
  type FfmpegInputSpec,
} from "@/lib/ffmpeg-recipes";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface RawFfmpegCore {
  FS: {
    writeFile: (path: string, data: Uint8Array) => void;
    readFile: (path: string) => Uint8Array | string;
    unlink: (path: string) => void;
    mkdir: (path: string) => void;
    readdir: (path: string) => string[];
    stat: (path: string) => { mode: number };
    isDir: (mode: number) => boolean;
  };
  setLogger: (fn: (ev: { type: string; message: string }) => void) => void;
  setProgress: (fn: (ev: { progress: number; time: number }) => void) => void;
  setTimeout: (ms: number) => void;
  exec: (...args: string[]) => number;
  reset: () => void;
  ret: number;
}

class DirectFfmpeg {
  loaded = false;
  private core: RawFfmpegCore;
  private logListeners = new Set<(ev: { type: string; message: string }) => void>();
  private progressListeners = new Set<(ev: { progress: number; time: number }) => void>();

  constructor(core: RawFfmpegCore) {
    this.core = core;
    this.loaded = true;
    this.core.setLogger((ev) => {
      for (const cb of this.logListeners) cb(ev);
    });
    this.core.setProgress((ev) => {
      for (const cb of this.progressListeners) cb(ev);
    });
  }

  on(event: "log", cb: (ev: { type: string; message: string }) => void): void;
  on(event: "progress", cb: (ev: { progress: number; time: number }) => void): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  on(event: string, cb: (ev: any) => void): void {
    if (event === "log") this.logListeners.add(cb);
    else if (event === "progress") this.progressListeners.add(cb);
  }

  off(event: "log", cb: (ev: { type: string; message: string }) => void): void;
  off(event: "progress", cb: (ev: { progress: number; time: number }) => void): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  off(event: string, cb: (ev: any) => void): void {
    if (event === "log") this.logListeners.delete(cb);
    else if (event === "progress") this.progressListeners.delete(cb);
  }

  async createDir(path: string) {
    this.core.FS.mkdir(path);
  }

  async writeFile(path: string, data: Uint8Array) {
    this.core.FS.writeFile(path, data);
  }

  async readFile(path: string): Promise<Uint8Array | string> {
    return this.core.FS.readFile(path);
  }

  async deleteFile(path: string) {
    this.core.FS.unlink(path);
  }

  async listDir(path: string): Promise<{ name: string; isDir: boolean }[]> {
    const names = this.core.FS.readdir(path);
    return names.map((name) => {
      const st = this.core.FS.stat(`${path.replace(/\/$/, "")}/${name}`);
      return { name, isDir: this.core.FS.isDir(st.mode) };
    });
  }

  async exec(args: string[]): Promise<number> {
    this.core.setTimeout(-1);
    this.core.exec(...args);
    const code = this.core.ret;
    this.core.reset();
    return code;
  }
}

interface InputFile {
  name: string;
  type: string;
  buffer: ArrayBuffer;
}

interface FfmpegWorkerPayload {
  action: string;
  files: InputFile[];
  frameBuffers?: ArrayBuffer[];
  targetFps?: number;
  [key: string]: unknown;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<FfmpegWorkerPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

let ffmpegInstance: DirectFfmpeg | null = null;
let ffmpegLoadPromise: Promise<DirectFfmpeg> | null = null;
let fontsLoaded = false;

async function getLoadedFfmpeg(): Promise<DirectFfmpeg> {
  if (ffmpegInstance?.loaded) return ffmpegInstance;
  if (!ffmpegLoadPromise) {
    ffmpegLoadPromise = (async () => {
      const origin = self.location.origin;
      const g = self as unknown as {
        importScripts?: (...urls: string[]) => void;
        createFFmpegCore?: (opts: Record<string, unknown>) => Promise<RawFfmpegCore>;
      };

      let factory = g.createFFmpegCore;
      if (!factory) {
        if (typeof g.importScripts === "function") {
          g.importScripts(`${origin}/ffmpeg/ffmpeg-core.umd.js`);
          factory = g.createFFmpegCore;
        } else {
          const esm = (await import(
            /* webpackIgnore: true */ `${origin}/ffmpeg/ffmpeg-core.js`
          )) as {
            default?: (opts: Record<string, unknown>) => Promise<RawFfmpegCore>;
          };
          factory = esm.default;
        }
      }
      if (!factory) {
        throw new Error("Failed to initialize FFmpeg WASM factory.");
      }

      const wasmResp = await fetch(`${origin}/ffmpeg/ffmpeg-core.wasm`);
      if (!wasmResp.ok) {
        throw new Error(`Failed to fetch ffmpeg-core.wasm (${wasmResp.status}).`);
      }
      const wasmBinary = await wasmResp.arrayBuffer();
      const core = await factory({ wasmBinary });
      ffmpegInstance = new DirectFfmpeg(core);
      return ffmpegInstance;
    })().catch((err) => {
      ffmpegLoadPromise = null;
      throw err;
    });
  }
  return ffmpegLoadPromise;
}

async function ensureFontInMemFs(ffmpeg: DirectFfmpeg) {
  if (fontsLoaded) return;
  try {
    await ffmpeg.createDir("/fonts");
  } catch {
    // directory may already exist
  }
  const resp = await fetch(`${self.location.origin}/ffmpeg/LiberationSans-Regular.ttf`);
  if (!resp.ok) throw new Error("Failed to load bundled LiberationSans font for FFmpeg.");
  await ffmpeg.writeFile("/fonts/LiberationSans-Regular.ttf", new Uint8Array(await resp.arrayBuffer()));
  fontsLoaded = true;
}

function asUint8(data: Uint8Array | string): Uint8Array {
  if (typeof data === "string") return new TextEncoder().encode(data);
  return data;
}

function secToEdlTc(sec: number, fps = 24): string {
  const totalFrames = Math.max(0, Math.round(sec * fps));
  const f = totalFrames % fps;
  const totalSec = Math.floor(totalFrames / fps);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}:${pad(f)}`;
}

async function execChecked(
  ffmpeg: DirectFfmpeg,
  args: string[],
  logSink: string[],
  label: string
): Promise<number> {
  const code = await ffmpeg.exec(args);
  if (code !== 0) {
    const tail = logSink.slice(-6).join(" | ");
    throw new Error(`FFmpeg (${label}) exited with code ${code}${tail ? `: ${tail}` : ""}`);
  }
  return code;
}

workerScope.onmessage = async (event) => {
  const payload = event.data;
  const { action, files } = payload;

  if (!files?.length) {
    workerScope.postMessage({ type: "error", message: "Drop at least one media file." });
    return;
  }

  let ffmpeg: DirectFfmpeg | null = null;
  const writtenPaths: string[] = [];

  try {
    workerScope.postMessage({ type: "progress", percent: 8, stage: "Loading FFmpeg.wasm core..." });
    ffmpeg = await getLoadedFfmpeg();
    const activeFfmpeg = ffmpeg;

    const logs: string[] = [];
    const onLog = ({ message }: { type: string; message: string }) => {
      if (logs.length > 250) logs.shift();
      logs.push(message);
    };
    const onProgress = ({ progress }: { progress: number; time: number }) => {
      const clamped = Math.max(20, Math.min(94, Math.round(20 + Math.max(0, Math.min(1, progress)) * 74)));
      workerScope.postMessage({
        type: "progress",
        percent: clamped,
        stage: `Processing ${action} in browser RAM...`,
      });
    };

    activeFfmpeg.on("log", onLog);
    activeFfmpeg.on("progress", onProgress);

    try {
      workerScope.postMessage({ type: "progress", percent: 15, stage: "Staging files in virtual MemFS..." });

      const stagedInputs: FfmpegInputSpec[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const rawExt = f.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
        const fsPath = `/in_${i}.${rawExt}`;
        await activeFfmpeg.writeFile(fsPath, new Uint8Array(f.buffer));
        writtenPaths.push(fsPath);
        stagedInputs.push({ fsPath, originalName: f.name, ext: rawExt });
      }

      if (action === "internal-extract-mono-16k") {
        const outPath = "/mono16k.wav";
        writtenPaths.push(outPath);
        await execChecked(
          activeFfmpeg,
          ["-i", stagedInputs[0].fsPath, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", outPath],
          logs,
          action
        );
        const rawOut = asUint8(await activeFfmpeg.readFile(outPath));
        const buf = toTransferableBuffer(rawOut);
        workerScope.postMessage(
          { type: "success", fileName: "mono16k.wav", mimeType: "audio/wav", buffer: buf },
          [buf]
        );
        return;
      }

      if (action === "internal-mux-clean-frames") {
        const frameBufs = payload.frameBuffers || [];
        const fps = Number(payload.targetFps || 12);
        for (let i = 0; i < frameBufs.length; i++) {
          const p = `/f_${String(i + 1).padStart(5, "0")}.jpg`;
          await activeFfmpeg.writeFile(p, new Uint8Array(frameBufs[i]));
          writtenPaths.push(p);
        }
        const outPath = "/cleaned.mp4";
        writtenPaths.push(outPath);
        await execChecked(
          activeFfmpeg,
          [
            "-framerate",
            String(fps),
            "-i",
            "/f_%05d.jpg",
            "-i",
            stagedInputs[0].fsPath,
            "-map",
            "0:v:0",
            "-map",
            "1:a?",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "copy",
            "-shortest",
            outPath,
          ],
          logs,
          action
        );
        const rawOut = asUint8(await activeFfmpeg.readFile(outPath));
        const buf = toTransferableBuffer(rawOut);
        workerScope.postMessage(
          {
            type: "success",
            fileName: `${baseName(files[0].name)}-clean.mp4`,
            mimeType: "video/mp4",
            buffer: buf,
          },
          [buf]
        );
        return;
      }

      const plan = buildFfmpegRecipe(action, stagedInputs, payload);

      if (plan.kind === "single") {
        if (plan.needsFonts) await ensureFontInMemFs(activeFfmpeg);
        if (plan.concatListText) {
          await activeFfmpeg.writeFile("/concat.txt", new TextEncoder().encode(plan.concatListText));
          writtenPaths.push("/concat.txt");
        }
        writtenPaths.push(plan.outPath);

        try {
          await execChecked(activeFfmpeg, plan.args, logs, action);
        } catch (primaryErr) {
          if (!plan.fallbackArgs) throw primaryErr;
          logs.length = 0;
          await execChecked(activeFfmpeg, plan.fallbackArgs, logs, `${action}-fallback`);
        }

        const rawOut = asUint8(await activeFfmpeg.readFile(plan.outPath));
        const buf = toTransferableBuffer(rawOut);
        workerScope.postMessage(
          {
            type: "success",
            fileName: plan.outName,
            mimeType: plan.mimeType,
            buffer: buf,
            meta: { engine: "FFmpeg.wasm", action },
          },
          [buf]
        );
        return;
      }

      if (plan.kind === "segments") {
        await execChecked(activeFfmpeg, plan.args, logs, action);
        const dirNodes = await activeFfmpeg.listDir("/");
        const segFiles = dirNodes
          .filter((n) => !n.isDir && n.name.startsWith(plan.outPrefix) && n.name.endsWith(`.${plan.outExt}`))
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

        if (segFiles.length === 0) {
          throw new Error("No video segments were generated.");
        }

        const zip = new JSZip();
        const stem = baseName(files[0].name);
        for (let i = 0; i < segFiles.length; i++) {
          const segPath = `/${segFiles[i].name}`;
          writtenPaths.push(segPath);
          const bytes = asUint8(await activeFfmpeg.readFile(segPath));
          zip.file(`${stem}-part-${String(i + 1).padStart(3, "0")}.${plan.outExt}`, bytes);
        }
        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          {
            type: "success",
            fileName: plan.zipName,
            mimeType: "application/zip",
            buffer: zipBuf,
            meta: { segments: segFiles.length },
          },
          [zipBuf]
        );
        return;
      }

      if (plan.kind === "batch-audio") {
        const zip = new JSZip();
        for (let i = 0; i < plan.items.length; i++) {
          const item = plan.items[i];
          writtenPaths.push(item.outPath);
          workerScope.postMessage({
            type: "progress",
            percent: Math.round(20 + ((i + 1) / plan.items.length) * 70),
            stage: `Converting ${item.outName} (${i + 1}/${plan.items.length})...`,
          });
          await execChecked(activeFfmpeg, item.args, logs, `audio-convert-${i}`);
          zip.file(item.outName, asUint8(await activeFfmpeg.readFile(item.outPath)));
        }
        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          {
            type: "success",
            fileName: plan.zipName,
            mimeType: "application/zip",
            buffer: zipBuf,
            meta: { tracksConverted: plan.items.length },
          },
          [zipBuf]
        );
        return;
      }

      if (plan.kind === "multi-outputs") {
        const zip = new JSZip();
        for (const run of plan.runs) {
          writtenPaths.push(run.outPath);
          await execChecked(activeFfmpeg, run.args, logs, action);
          zip.file(run.archiveEntryName, asUint8(await activeFfmpeg.readFile(run.outPath)));
        }
        const zipBuf = await zip.generateAsync({ type: "arraybuffer" });
        workerScope.postMessage(
          {
            type: "success",
            fileName: plan.zipName,
            mimeType: "application/zip",
            buffer: zipBuf,
            meta: { channels: plan.runs.length },
          },
          [zipBuf]
        );
        return;
      }

      if (plan.kind === "cropdetect") {
        workerScope.postMessage({ type: "progress", percent: 25, stage: "Detecting black letterbox bars..." });
        await execChecked(activeFfmpeg, plan.probeArgs, logs, "cropdetect-probe");
        let cropRect: string | null = null;
        for (let i = logs.length - 1; i >= 0; i--) {
          const m = logs[i].match(/crop=\d+:\d+:\d+:\d+/);
          if (m) {
            cropRect = m[0];
            break;
          }
        }
        if (!cropRect) {
          throw new Error("Could not detect uniform black bars in the sampled frames.");
        }
        writtenPaths.push(plan.outPath);
        await execChecked(
          activeFfmpeg,
          [
            "-i",
            plan.inputPath,
            "-vf",
            cropRect,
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
            plan.outPath,
          ],
          logs,
          "cropdetect-apply"
        );
        const rawOut = asUint8(await activeFfmpeg.readFile(plan.outPath));
        const buf = toTransferableBuffer(rawOut);
        workerScope.postMessage(
          {
            type: "success",
            fileName: plan.outName,
            mimeType: plan.mimeType,
            buffer: buf,
            meta: { detectedCrop: cropRect },
          },
          [buf]
        );
        return;
      }

      if (plan.kind === "scene-detect") {
        await execChecked(activeFfmpeg, plan.args, logs, action);
        const ptsTimes: number[] = [0];
        for (const line of logs) {
          const m = line.match(/pts_time:([0-9]+(?:\.[0-9]+)?)/);
          if (m) {
            const t = parseFloat(m[1]);
            if (Number.isFinite(t) && t > ptsTimes[ptsTimes.length - 1] + 0.1) {
              ptsTimes.push(t);
            }
          }
        }
        const stem = baseName(files[0].name);
        const lines: string[] = [`TITLE: ${stem}_SceneCuts`, "FCM: NON-DROP FRAME", ""];
        for (let i = 0; i < ptsTimes.length; i++) {
          const startTc = secToEdlTc(ptsTimes[i]);
          const endTc = secToEdlTc(ptsTimes[i + 1] ?? ptsTimes[i] + 5);
          const idx = String(i + 1).padStart(3, "0");
          lines.push(`${idx}  AX       V     C        ${startTc} ${endTc} ${startTc} ${endTc}`);
          lines.push(`* FROM CLIP NAME: Scene_${idx}`);
          lines.push("");
        }
        const buf = toTransferableBuffer(new TextEncoder().encode(lines.join("\n")));
        workerScope.postMessage(
          {
            type: "success",
            fileName: plan.outName,
            mimeType: "text/plain",
            buffer: buf,
            meta: { scenesDetected: ptsTimes.length },
          },
          [buf]
        );
        return;
      }
    } finally {
      activeFfmpeg.off("log", onLog);
      activeFfmpeg.off("progress", onProgress);
    }
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : typeof err === "string"
        ? err
        : "FFmpeg processing failed.";
    workerScope.postMessage({
      type: "error",
      message: msg,
    });
  } finally {
    if (ffmpeg?.loaded) {
      for (const path of writtenPaths) {
        try {
          await ffmpeg.deleteFile(path);
        } catch {
          // ignore uncreated paths
        }
      }
    }
  }
};

