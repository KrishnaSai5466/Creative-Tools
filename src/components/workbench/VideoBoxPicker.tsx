"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertTriangle, Crosshair } from "lucide-react";
import type { BoundingBox } from "@/lib/ai-vision-math";

interface VideoBoxPickerProps {
  file: File;
  maxSecondsLimit: number;
  box: BoundingBox;
  onBoxChange: (normalizedBox: BoundingBox) => void;
}

export function VideoBoxPicker({
  file,
  maxSecondsLimit,
  box,
  onBoxChange,
}: VideoBoxPickerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameImgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  const [meta, setMeta] = useState<{ w: number; h: number; duration: number } | null>(null);

  const drawOverlay = (normBox: BoundingBox) => {
    const canvas = canvasRef.current;
    const img = frameImgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const x = normBox.x * canvas.width;
    const y = normBox.y * canvas.height;
    const w = normBox.w * canvas.width;
    const h = normBox.h * canvas.height;

    ctx.save();
    ctx.fillStyle = "rgba(236, 72, 153, 0.25)";
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = "#ec4899";
    ctx.lineWidth = Math.max(2, canvas.width * 0.004);
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  };

  useEffect(() => {
    let cancelled = false;
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = url;

    const captureFirstFrame = async () => {
      try {
        await new Promise<void>((resolve, reject) => {
          video.onloadeddata = () => resolve();
          video.onerror = () => reject(new Error("Could not decode video preview frame."));
        });
        if (cancelled) return;
        const w = video.videoWidth || 640;
        const h = video.videoHeight || 360;
        const off = document.createElement("canvas");
        off.width = w;
        off.height = h;
        const octx = off.getContext("2d");
        octx?.drawImage(video, 0, 0, w, h);

        const dataUrl = off.toDataURL("image/jpeg", 0.88);
        const img = new Image();
        img.onload = () => {
          if (cancelled) return;
          frameImgRef.current = img;
          if (canvasRef.current) {
            canvasRef.current.width = w;
            canvasRef.current.height = h;
          }
          setMeta({
            w,
            h,
            duration: Number.isFinite(video.duration) ? video.duration : 0,
          });
          drawOverlay(box);
        };
        img.src = dataUrl;
      } catch {
        // Silent preview fallback
      } finally {
        URL.revokeObjectURL(url);
      }
    };

    void captureFirstFrame();
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  useEffect(() => {
    drawOverlay(box);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box]);

  const toNormPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))),
    };
  };

  return (
    <div className="neo-recessed space-y-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 font-bold">
          <Crosshair className="h-3.5 w-3.5 text-[var(--accent-1)]" />
          Drag a box around the moving watermark on Frame 1
        </span>
        {meta && (
          <span className="text-[11px] font-semibold text-[var(--text-muted)]">
            {meta.w} × {meta.h} • {meta.duration.toFixed(1)}s
          </span>
        )}
      </div>

      {meta && meta.duration > maxSecondsLimit && (
        <div className="flex items-center gap-2 rounded-xl bg-amber-500/15 px-3 py-2 text-[11px] text-amber-600 dark:text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>
            RAM Guardrail: clip is {meta.duration.toFixed(1)}s — browser tracking processes up to{" "}
            {maxSecondsLimit}s at max 960px edge to prevent tab memory exhaustion.
          </span>
        </div>
      )}

      <div className="relative overflow-hidden rounded-xl border border-slate-400/20 bg-slate-950/30">
        <canvas
          ref={canvasRef}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            dragStartRef.current = toNormPoint(e);
          }}
          onPointerMove={(e) => {
            if (!dragStartRef.current) return;
            const cur = toNormPoint(e);
            const start = dragStartRef.current;
            const next: BoundingBox = {
              x: Math.min(start.x, cur.x),
              y: Math.min(start.y, cur.y),
              w: Math.max(0.03, Math.abs(cur.x - start.x)),
              h: Math.max(0.03, Math.abs(cur.y - start.y)),
            };
            onBoxChange(next);
          }}
          onPointerUp={() => {
            dragStartRef.current = null;
          }}
          onPointerCancel={() => {
            dragStartRef.current = null;
          }}
          className="mx-auto block max-h-64 w-auto max-w-full cursor-crosshair touch-none"
        />
      </div>

      <p className="text-[11px] text-[var(--text-muted)]">
        Target region: x={Math.round(box.x * 100)}%, y={Math.round(box.y * 100)}%,{" "}
        {Math.round(box.w * 100)}% × {Math.round(box.h * 100)}% (auto-tracked via optical NCC).
      </p>
    </div>
  );
}

