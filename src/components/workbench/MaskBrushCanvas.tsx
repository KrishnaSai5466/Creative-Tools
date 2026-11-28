"use client";

import React, { useEffect, useRef, useState } from "react";
import { Eraser, Paintbrush } from "lucide-react";

export interface PaintedMaskPayload {
  maskBytes: Uint8Array;
  width: number;
  height: number;
}

interface MaskBrushCanvasProps {
  file: File;
  onMaskChange: (mask: PaintedMaskPayload | null) => void;
}

export function MaskBrushCanvas({ file, onMaskChange }: MaskBrushCanvasProps) {
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drawingRef = useRef(false);
  const lastPosRef = useRef<{ x: number; y: number } | null>(null);

  const [brushRadius, setBrushRadius] = useState(22);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [hasMask, setHasMask] = useState(false);

  const redrawComposite = () => {
    const disp = displayCanvasRef.current;
    const maskC = maskCanvasRef.current;
    const img = imgRef.current;
    if (!disp || !maskC || !img) return;
    const ctx = disp.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, disp.width, disp.height);
    ctx.drawImage(img, 0, 0, disp.width, disp.height);
    ctx.save();
    ctx.globalAlpha = 0.58;
    ctx.drawImage(maskC, 0, 0, disp.width, disp.height);
    ctx.restore();
  };

  const emitMaskPayload = () => {
    const maskC = maskCanvasRef.current;
    if (!maskC) return;
    const mctx = maskC.getContext("2d", { willReadFrequently: true });
    if (!mctx) return;
    const imgData = mctx.getImageData(0, 0, maskC.width, maskC.height).data;
    const maskBytes = new Uint8Array(maskC.width * maskC.height);
    let paintedCount = 0;
    for (let i = 0; i < maskBytes.length; i++) {
      if (imgData[i * 4 + 3] > 20) {
        maskBytes[i] = 1;
        paintedCount++;
      }
    }
    if (paintedCount === 0) {
      setHasMask(false);
      onMaskChange(null);
    } else {
      setHasMask(true);
      onMaskChange({ maskBytes, width: maskC.width, height: maskC.height });
    }
  };

  useEffect(() => {
    let cancelled = false;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      const maxEdge = 1280;
      const scale =
        Math.max(img.naturalWidth, img.naturalHeight) > maxEdge
          ? maxEdge / Math.max(img.naturalWidth, img.naturalHeight)
          : 1;
      const w = Math.max(16, Math.round(img.naturalWidth * scale));
      const h = Math.max(16, Math.round(img.naturalHeight * scale));
      imgRef.current = img;

      const disp = displayCanvasRef.current;
      if (disp) {
        disp.width = w;
        disp.height = h;
      }

      const maskC = document.createElement("canvas");
      maskC.width = w;
      maskC.height = h;
      maskCanvasRef.current = maskC;

      setDims({ w, h });
      setHasMask(false);
      onMaskChange(null);
      redrawComposite();
    };
    img.src = url;
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  const canvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const disp = displayCanvasRef.current!;
    const rect = disp.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * disp.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * disp.height,
    };
  };

  const paintSegment = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const maskC = maskCanvasRef.current;
    if (!maskC) return;
    const mctx = maskC.getContext("2d");
    if (!mctx) return;
    mctx.strokeStyle = "#ec4899";
    mctx.fillStyle = "#ec4899";
    mctx.lineCap = "round";
    mctx.lineJoin = "round";
    mctx.lineWidth = brushRadius * 2;
    mctx.beginPath();
    mctx.moveTo(from.x, from.y);
    mctx.lineTo(to.x, to.y);
    mctx.stroke();

    mctx.beginPath();
    mctx.arc(to.x, to.y, brushRadius, 0, Math.PI * 2);
    mctx.fill();
    redrawComposite();
  };

  const handleClear = () => {
    const maskC = maskCanvasRef.current;
    if (!maskC) return;
    const mctx = maskC.getContext("2d");
    mctx?.clearRect(0, 0, maskC.width, maskC.height);
    redrawComposite();
    setHasMask(false);
    onMaskChange(null);
  };

  return (
    <div className="neo-recessed space-y-3 rounded-2xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 font-bold">
          <Paintbrush className="h-3.5 w-3.5 text-[var(--accent-1)]" />
          Paint over the watermark or unwanted object
        </span>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 font-semibold">
            <span>Brush: {brushRadius}px</span>
            <input
              type="range"
              min={6}
              max={72}
              value={brushRadius}
              onChange={(e) => setBrushRadius(Number(e.target.value))}
              className="w-24 accent-[var(--accent-1)]"
            />
          </label>
          <button
            type="button"
            onClick={handleClear}
            className="neo-pill flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold"
          >
            <Eraser className="h-3 w-3" /> Clear Mask
          </button>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-xl border border-slate-400/20 bg-slate-950/30">
        <canvas
          ref={displayCanvasRef}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drawingRef.current = true;
            const pt = canvasCoords(e);
            lastPosRef.current = pt;
            paintSegment(pt, pt);
          }}
          onPointerMove={(e) => {
            if (!drawingRef.current) return;
            const pt = canvasCoords(e);
            paintSegment(lastPosRef.current ?? pt, pt);
            lastPosRef.current = pt;
          }}
          onPointerUp={() => {
            if (!drawingRef.current) return;
            drawingRef.current = false;
            lastPosRef.current = null;
            emitMaskPayload();
          }}
          onPointerCancel={() => {
            drawingRef.current = false;
            lastPosRef.current = null;
          }}
          className="mx-auto block max-h-72 w-auto max-w-full cursor-crosshair touch-none"
        />
      </div>

      <p className="text-[11px] text-[var(--text-muted)]">
        {dims ? `Working resolution: ${dims.w} × ${dims.h}px • ` : ""}
        {hasMask
          ? "Mask painted and ready for local inpainting."
          : "Drag across the image to mark regions to erase cleanly."}
      </p>
    </div>
  );
}

