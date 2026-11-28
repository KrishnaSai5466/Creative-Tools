import { FFmpeg } from "@ffmpeg/ffmpeg";
import { toBlobURL } from "@ffmpeg/util";
import JSZip from "jszip";
import {
  baseName,
  buildFfmpegRecipe,
  type FfmpegInputSpec,
} from "@/lib/ffmpeg-recipes";
import { toTransferableBuffer, type WorkerResponse } from "@/lib/worker-types";

interface InputFile {
  name: string;
  type: string;
  buffer: ArrayBuffer;
}

interface FfmpegWorkerPayload {
  action: string;
  files: InputFile[];
  [key: string]: unknown;
}

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<FfmpegWorkerPayload>) => void) | null;
  postMessage: (msg: WorkerResponse, transfer?: Transferable[]) => void;
};

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadPromise: Promise<FFmpeg> | null = null;
let fontsLoaded = false;

async function getLoadedFfmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance?.loaded) return ffmpegInstance;
  if (!ffmpegLoadPromise) {
    ffmpegLoadPromise = (async () => {
      const origin = self.location.origin;
      const ffmpeg = new FFmpeg();
      const [coreURL, wasmURL] = await Promise.all([
        toBlobURL(`${origin}/ffmpeg/ffmpeg-core.js`, "text/javascript"),
        toBlobURL(`${origin}/ffmpeg/ffmpeg-core.wasm`, "application/wasm"),
      ]);
      await ffmpeg.load({ coreURL, wasmURL });
      ffmpegInstance = ffmpeg;
      return ffmpeg;
    })().catch((err) => {
      ffmpegLoadPromise = null;
      throw err;
    });
  }
  return ffmpegLoadPromise;
}

async function ensureFontInMemFs(ffmpeg: FFmpeg) {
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
  ffmpeg: FFmpeg,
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

  let ffmpeg: FFmpeg | null = null;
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
    workerScope.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : "FFmpeg processing failed.",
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

