"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { StudioId } from "@/config/tools-registry";
import { useStudio } from "@/context/StudioContext";
import { sfx } from "@/lib/feedback";

function copyText(text: string, label: string, pushToast: (t: string, s?: string, i?: string) => void) {
  if (typeof navigator !== "undefined" && navigator.clipboard) {
    void navigator.clipboard.writeText(text).then(
      () => {
        sfx.playPop(640);
        pushToast(label, text.length > 42 ? text.slice(0, 42) + "..." : text, "📋");
      },
      () => pushToast("Copy unavailable", "Please copy manually from the box.", "⚠️")
    );
  }
}

function ImagesBeforeAfterToy() {
  const { recordToyInteraction } = useStudio();
  const [mode, setMode] = useState<"eraser" | "compress">("eraser");
  const [split, setSplit] = useState(0.52);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const render = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = rect.width;
      const h = rect.height;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const sky = ctx.createLinearGradient(0, 0, w, h);
      sky.addColorStop(0, "#0F172A");
      sky.addColorStop(0.5, "#0D9488");
      sky.addColorStop(1, "#34D399");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      ctx.beginPath();
      ctx.arc(w * 0.72, h * 0.32, Math.min(w, h) * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = "#FDE68A";
      ctx.fill();

      ctx.fillStyle = "#064E3B";
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(w * 0.28, h * 0.44);
      ctx.lineTo(w * 0.55, h * 0.78);
      ctx.lineTo(w * 0.82, h * 0.38);
      ctx.lineTo(w, h * 0.65);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "rgba(255,255,255,0.2)";
      ctx.strokeStyle = "rgba(255,255,255,0.65)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(w * 0.32, h * 0.22, w * 0.36, h * 0.52, 20);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#ffffff";
      ctx.font = '800 18px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.fillText("STUDIO SHOT 4K", w * 0.5, h * 0.49);

      const splitX = w * split;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, splitX, h);
      ctx.clip();
      if (mode === "eraser") {
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.rotate(-0.35);
        ctx.fillStyle = "rgba(255, 255, 255, 0.52)";
        ctx.font = '800 22px "Plus Jakarta Sans", sans-serif';
        for (let y = -h; y < h; y += 54) {
          for (let x = -w; x < w; x += 210) {
            ctx.fillText("SAMPLE WATERMARK", x, y);
          }
        }
        ctx.restore();
      } else {
        ctx.fillStyle = "rgba(15, 23, 42, 0.25)";
        ctx.fillRect(0, 0, splitX, h);
      }
      ctx.restore();

      ctx.font = "700 11px Inter, sans-serif";
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.beginPath();
      ctx.roundRect(14, 14, 142, 26, 10);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "left";
      ctx.fillText(mode === "eraser" ? "BEFORE • Watermarked" : "BEFORE • 14.8 MB PNG", 24, 31);

      ctx.fillStyle = "rgba(16,185,129,0.88)";
      ctx.beginPath();
      ctx.roundRect(w - 162, 14, 148, 26, 10);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "right";
      ctx.fillText(mode === "eraser" ? "AFTER • LaMa Clean" : "AFTER • 1.8 MB AVIF", w - 24, 31);
    };

    render();
    window.addEventListener("resize", render);
    return () => window.removeEventListener("resize", render);
  }, [mode, split]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current || !wrapRef.current) return;
      const rect = wrapRef.current.getBoundingClientRect();
      setSplit(Math.min(0.95, Math.max(0.05, (e.clientX - rect.left) / rect.width)));
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  return (
    <div className="neo-glass-panel rounded-[2.2rem] p-5 sm:p-8">
      <div className="mb-5 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <span
            className="mb-2 inline-block rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider"
            style={{ background: "rgba(var(--accent-rgb), 0.14)", color: "var(--accent-1)" }}
          >
            🖼️ Interactive Studio Toy
          </span>
          <h2 className="font-display text-xl font-extrabold sm:text-2xl">Live Magic Eraser &amp; AVIF Wipe Studio</h2>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            Drag the glass divider to compare raw watermarked output vs. instant WebGPU inpainting &amp; compression.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              sfx.playClick();
              recordToyInteraction();
              setMode("eraser");
            }}
            className={`${mode === "eraser" ? "neo-btn-accent" : "neo-btn"} rounded-xl px-3.5 py-2 text-xs font-bold`}
          >
            ✨ Magic Eraser
          </button>
          <button
            type="button"
            onClick={() => {
              sfx.playClick();
              recordToyInteraction();
              setMode("compress");
            }}
            className={`${mode === "compress" ? "neo-btn-accent" : "neo-btn"} rounded-xl px-3.5 py-2 text-xs font-bold`}
          >
            🗜️ AVIF 80% Smaller
          </button>
        </div>
      </div>
      <div
        ref={wrapRef}
        onPointerDown={(e) => {
          draggingRef.current = true;
          recordToyInteraction();
          const rect = e.currentTarget.getBoundingClientRect();
          setSplit(Math.min(0.95, Math.max(0.05, (e.clientX - rect.left) / rect.width)));
        }}
        className="neo-recessed relative h-72 select-none overflow-hidden rounded-3xl touch-none sm:h-80"
      >
        <canvas ref={canvasRef} className="block h-full w-full" />
        <div
          className="absolute bottom-0 top-0 w-1 cursor-ew-resize bg-white shadow-xl"
          style={{ left: `${split * 100}%` }}
        >
          <div
            className="neo-btn-accent relative top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-sm font-bold shadow-lg"
            style={{ marginLeft: "-18px" }}
          >
            ⇄
          </div>
        </div>
      </div>
    </div>
  );
}

const SYNTH_PADS = [
  { name: "Cmaj9", key: "1", freqs: [261.63, 329.63, 392.0, 493.88, 587.33] },
  { name: "Am9", key: "2", freqs: [220.0, 261.63, 329.63, 392.0, 493.88] },
  { name: "Fmaj7", key: "3", freqs: [174.61, 220.0, 261.63, 329.63] },
  { name: "G13", key: "4", freqs: [196.0, 246.94, 293.66, 349.23, 440.0] },
  { name: "Dm9", key: "5", freqs: [293.66, 349.23, 440.0, 523.25, 659.25] },
  { name: "Em7", key: "6", freqs: [329.63, 392.0, 493.88, 587.33] },
  { name: "Bbmaj7", key: "7", freqs: [233.08, 293.66, 349.23, 440.0] },
  { name: "C6/9", key: "8", freqs: [261.63, 329.63, 440.0, 587.33] },
];

function AudioSynthToy() {
  const { recordToyInteraction } = useStudio();
  const [preset, setPreset] = useState<"lofi" | "crystal" | "analog">("lofi");
  const [activePad, setActivePad] = useState<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.parentElement) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w = 0;
    let h = 0;
    let rafId = 0;
    let phase = 0;

    const resize = () => {
      if (!canvas.parentElement) return;
      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width;
      h = rect.height;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const bars = 32;
    const loop = () => {
      phase += 0.05;
      ctx.clearRect(0, 0, w, h);

      let freqData: Uint8Array | null = null;
      if (sfx.analyser) {
        freqData = new Uint8Array(sfx.analyser.frequencyBinCount);
        sfx.analyser.getByteFrequencyData(freqData as Uint8Array<ArrayBuffer>);
      }

      const gap = 6;
      const barW = Math.max(4, (w - gap * (bars + 1)) / bars);

      for (let i = 0; i < bars; i++) {
        const liveVal = freqData ? freqData[i] / 255 : 0;
        const idleVal = 0.14 + Math.sin(phase + i * 0.35) * 0.08 + Math.cos(phase * 0.7 - i * 0.2) * 0.05;
        const amp = Math.max(idleVal, liveVal);
        const barH = Math.max(10, amp * (h - 20));
        const x = gap + i * (barW + gap);
        const y = h - barH - 6;

        const grad = ctx.createLinearGradient(x, y, x, h);
        grad.addColorStop(0, "#F59E0B");
        grad.addColorStop(1, "#FB923C55");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, 6);
        ctx.fill();
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <div className="neo-glass-panel rounded-[2.2rem] p-5 sm:p-8">
      <div className="mb-5 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <span
            className="mb-2 inline-block rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider"
            style={{ background: "rgba(var(--accent-rgb), 0.14)", color: "var(--accent-1)" }}
          >
            🎹 Interactive Studio Toy
          </span>
          <h2 className="font-display text-xl font-extrabold sm:text-2xl">
            Playable Web Audio Synth &amp; Glass Visualizer
          </h2>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            Tap the tactile chord pads below to jam locally in your browser and watch the real-time FFT spectrum dance.
          </p>
        </div>
        <div className="flex gap-2">
          {(
            [
              { id: "lofi", label: "Warm Lo-Fi" },
              { id: "crystal", label: "Crystal Bell" },
              { id: "analog", label: "Analog Pad" },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                sfx.playClick();
                setPreset(p.id);
              }}
              className={`${preset === p.id ? "neo-btn-accent" : "neo-btn"} rounded-xl px-3 py-1.5 text-xs font-bold`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="neo-recessed mb-5 rounded-3xl p-4">
        <canvas ref={canvasRef} className="block h-36 w-full rounded-2xl" />
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {SYNTH_PADS.map((p, i) => (
          <button
            key={p.name}
            type="button"
            onClick={() => {
              sfx.playSynthChord(p.freqs, preset);
              recordToyInteraction();
              setActivePad(i);
              setTimeout(() => setActivePad((curr) => (curr === i ? null : curr)), 260);
            }}
            className={`synth-pad neo-btn flex h-24 flex-col justify-between rounded-2xl p-4 text-left ${
              activePad === i ? "playing" : ""
            }`}
          >
            <span className="text-[10px] font-bold uppercase opacity-60">Pad 0{p.key}</span>
            <span className="font-display accent-gradient-text text-lg font-extrabold">{p.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Polyhedron3DToy() {
  const { recordToyInteraction } = useStudio();
  const [shape, setShape] = useState<"ico" | "cube" | "torus">("ico");
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.parentElement) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const getGeometry = (type: "ico" | "cube" | "torus") => {
      if (type === "cube") {
        const v: [number, number, number][] = [];
        for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) v.push([x, y, z]);
        for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) v.push([x, y, z]);
        const e: [number, number][] = [
          [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
          [8, 9], [10, 11], [12, 13], [14, 15], [8, 10], [9, 11], [12, 14], [13, 15], [8, 12], [9, 13], [10, 14], [11, 15],
          [0, 8], [1, 9], [2, 10], [3, 11], [4, 12], [5, 13], [6, 14], [7, 15],
        ];
        return { v, e };
      }
      if (type === "torus") {
        const v: [number, number, number][] = [];
        const e: [number, number][] = [];
        const R = 1.05;
        const r = 0.42;
        const segU = 14;
        const segV = 8;
        for (let i = 0; i < segU; i++) {
          const u = (i / segU) * Math.PI * 2;
          for (let j = 0; j < segV; j++) {
            const vv = (j / segV) * Math.PI * 2;
            v.push([(R + r * Math.cos(vv)) * Math.cos(u), (R + r * Math.cos(vv)) * Math.sin(u), r * Math.sin(vv)]);
            const curr = i * segV + j;
            const nextV = i * segV + ((j + 1) % segV);
            const nextU = ((i + 1) % segU) * segV + j;
            e.push([curr, nextV], [curr, nextU]);
          }
        }
        return { v, e };
      }
      const phi = (1 + Math.sqrt(5)) / 2;
      const raw: [number, number, number][] = [
        [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
        [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
        [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
      ].map((p) => {
        const len = Math.hypot(p[0], p[1], p[2]);
        return [(p[0] / len) * 1.35, (p[1] / len) * 1.35, (p[2] / len) * 1.35] as [number, number, number];
      });
      const edges: [number, number][] = [];
      for (let i = 0; i < raw.length; i++) {
        for (let j = i + 1; j < raw.length; j++) {
          const d = Math.hypot(raw[i][0] - raw[j][0], raw[i][1] - raw[j][1], raw[i][2] - raw[j][2]);
          if (d < 1.55) edges.push([i, j]);
        }
      }
      return { v: raw, e: edges };
    };

    const geom = getGeometry(shape);
    let w = 0;
    let h = 0;
    let rafId = 0;
    let rotX = 0.5;
    let rotY = 0.6;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const resize = () => {
      if (!canvas.parentElement) return;
      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width;
      h = rect.height;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      recordToyInteraction();
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      rotY += (e.clientX - lastX) * 0.01;
      rotX += (e.clientY - lastY) * 0.01;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onUp = () => {
      dragging = false;
    };

    canvas.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);

    const loop = () => {
      if (!dragging) {
        rotY += 0.008;
        rotX += 0.004;
      }
      ctx.clearRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h / 2;
      const scale = Math.min(w, h) * 0.32 * zoomRef.current;
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);

      const proj = geom.v.map(([x, y, z]) => {
        const x1 = x * cosY - z * sinY;
        const z1 = z * cosY + x * sinY;
        const y2 = y * cosX - z1 * sinX;
        const z2 = z1 * cosX + y * sinX;
        const fov = 3.6 / (3.6 + z2);
        return [cx + x1 * scale * fov, cy + y2 * scale * fov, z2];
      });

      ctx.lineWidth = 1.6;
      for (const [a, b] of geom.e) {
        const p1 = proj[a];
        const p2 = proj[b];
        const depth = ((p1[2] + p2[2]) * 0.5 + 1.8) / 3.6;
        ctx.strokeStyle = `rgba(132, 204, 22, ${0.22 + (1 - depth) * 0.72})`;
        ctx.beginPath();
        ctx.moveTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]);
        ctx.stroke();
      }

      for (const p of proj) {
        ctx.fillStyle = "#22C55E";
        ctx.beginPath();
        ctx.arc(p[0], p[1], 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = "rgba(132, 204, 22, 0.9)";
      ctx.font = "700 11px monospace";
      ctx.fillText(`VERTS: ${geom.v.length}  •  EDGES: ${geom.e.length}  •  DRACO READY`, 16, 24);

      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [shape, recordToyInteraction]);

  return (
    <div className="neo-glass-panel rounded-[2.2rem] p-5 sm:p-8">
      <div className="mb-5 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <span
            className="mb-2 inline-block rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider"
            style={{ background: "rgba(var(--accent-rgb), 0.14)", color: "var(--accent-1)" }}
          >
            🧊 Interactive Studio Toy
          </span>
          <h2 className="font-display text-xl font-extrabold sm:text-2xl">Drag-to-Rotate 3D Polyhedron Inspector</h2>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            Drag to orbit, adjust zoom, switch geometry meshes, or inspect neon glass wireframe topology in real time.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: "ico", label: "Icosahedron" },
              { id: "cube", label: "Hypercube" },
              { id: "torus", label: "Torus Ring" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                sfx.playClick();
                recordToyInteraction();
                setShape(item.id);
              }}
              className={`${shape === item.id ? "neo-btn-accent" : "neo-btn"} rounded-xl px-3 py-1.5 text-xs font-bold`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="neo-recessed relative h-72 overflow-hidden rounded-3xl sm:h-80">
        <canvas ref={canvasRef} className="block h-full w-full cursor-grab touch-none active:cursor-grabbing" />
        <div className="neo-glass-dock absolute bottom-3 right-4 flex items-center gap-3 rounded-2xl px-3.5 py-2">
          <span className="text-[11px] font-bold">Zoom</span>
          <input
            type="range"
            min={0.6}
            max={1.6}
            step={0.05}
            value={zoom}
            onChange={(e) => setZoom(parseFloat(e.target.value))}
            className="neo-range w-24"
          />
        </div>
      </div>
    </div>
  );
}

function VideoTrackerToy() {
  const { recordToyInteraction } = useStudio();
  const [trackingOn, setTrackingOn] = useState(true);
  const [srcMB, setSrcMB] = useState(240);
  const [preset, setPreset] = useState<1 | 2 | 3>(2);
  const trackingRef = useRef(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    trackingRef.current = trackingOn;
  }, [trackingOn]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.parentElement) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w = 0;
    let h = 0;
    let t = 0;
    let rafId = 0;
    const box = { x: 120, y: 80, bw: 112, bh: 38, dragging: false };

    const resize = () => {
      if (!canvas.parentElement) return;
      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width;
      h = rect.height;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const onDown = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      box.dragging = true;
      setTrackingOn(false);
      box.x = e.clientX - r.left - box.bw / 2;
      box.y = e.clientY - r.top - box.bh / 2;
    };
    const onMove = (e: PointerEvent) => {
      if (!box.dragging) return;
      const r = canvas.getBoundingClientRect();
      box.x = Math.min(w - box.bw, Math.max(0, e.clientX - r.left - box.bw / 2));
      box.y = Math.min(h - box.bh, Math.max(0, e.clientY - r.top - box.bh / 2));
    };
    const onUp = () => {
      box.dragging = false;
    };

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);

    const draw = () => {
      t += 0.025;
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, "#1E1B4B");
      bg.addColorStop(0.5, "#4C1D95");
      bg.addColorStop(1, "#312E81");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1;
      const offset = (t * 28) % 36;
      for (let x = offset; x < w; x += 36) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }

      const wmX = w * 0.5 + Math.sin(t * 0.9) * (w * 0.28) - box.bw / 2;
      const wmY = h * 0.5 + Math.sin(t * 1.8) * (h * 0.22) - box.bh / 2;

      if (trackingRef.current) {
        box.x += (wmX - box.x) * 0.22;
        box.y += (wmY - box.y) * 0.22;
      }

      const overlap = Math.hypot(box.x - wmX, box.y - wmY) < 26;
      ctx.save();
      ctx.globalAlpha = overlap ? 0.12 : 0.92;
      ctx.fillStyle = "rgba(255,255,255,0.22)";
      ctx.beginPath();
      ctx.roundRect(wmX, wmY, box.bw, box.bh, 10);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = '800 12px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.fillText("MOVING LOGO", wmX + box.bw / 2, wmY + 23);
      ctx.restore();

      ctx.strokeStyle = overlap ? "#34D399" : "#C084FC";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(box.x - 4, box.y - 4, box.bw + 8, box.bh + 8);
      ctx.setLineDash([]);

      ctx.fillStyle = overlap ? "#10B981" : "#8B5CF6";
      ctx.beginPath();
      ctx.roundRect(box.x - 4, box.y - 24, 134, 18, 6);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.font = "700 10px Inter, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(overlap ? "✓ LOCKED • INPAINTING" : "DRAG BOX TO TARGET", box.x + 2, box.y - 12);

      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  const ratios: Record<1 | 2 | 3, [number, string]> = {
    1: [0.06, "Email (<15MB Max)"],
    2: [0.095, "WhatsApp / Discord"],
    3: [0.28, "High-Bitrate 1080p"],
  };
  const [ratio, label] = ratios[preset];
  const estOut = Math.max(1.2, srcMB * ratio);

  return (
    <div className="neo-glass-panel rounded-[2.2rem] p-5 sm:p-8">
      <div className="mb-5 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <span
            className="mb-2 inline-block rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider"
            style={{ background: "rgba(var(--accent-rgb), 0.14)", color: "var(--accent-1)" }}
          >
            🎬 Interactive Studio Toy
          </span>
          <h2 className="font-display text-xl font-extrabold sm:text-2xl">
            Moving Watermark Tracker &amp; Compression Lab
          </h2>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            Toggle AI Object Tracking to lock onto the bouncing watermark and watch real-time erasure, plus estimate target MB compression.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            sfx.playPop(580);
            recordToyInteraction();
            setTrackingOn((v) => !v);
          }}
          className={`${trackingOn ? "neo-btn-accent" : "neo-btn"} rounded-xl px-4 py-2 text-xs font-bold`}
        >
          {trackingOn ? "🎯 Auto-Track & Erase: ON" : "🎯 Auto-Track & Erase: OFF"}
        </button>
      </div>
      <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-3">
        <div className="neo-recessed h-64 overflow-hidden rounded-3xl lg:col-span-2">
          <canvas ref={canvasRef} className="block h-full w-full cursor-move touch-none" />
        </div>
        <div className="neo-recessed space-y-4 rounded-3xl p-5">
          <div className="accent-gradient-text text-xs font-extrabold uppercase tracking-wider">
            Compression Estimator
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-xs font-bold">
              <span>Source Video Size</span>
              <span>{srcMB} MB</span>
            </div>
            <input
              type="range"
              min={30}
              max={800}
              value={srcMB}
              onChange={(e) => setSrcMB(Number(e.target.value))}
              className="neo-range w-full"
            />
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-xs font-bold">
              <span>Quality Preset</span>
              <span>{label}</span>
            </div>
            <input
              type="range"
              min={1}
              max={3}
              value={preset}
              onChange={(e) => setPreset(Number(e.target.value) as 1 | 2 | 3)}
              className="neo-range w-full"
            />
          </div>
          <div className="neo-glass-panel rounded-2xl p-3.5 text-center">
            <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
              Estimated Local Output
            </div>
            <div className="font-display accent-gradient-text mt-0.5 text-2xl font-extrabold">
              {estOut.toFixed(1)} MB
            </div>
            <div className="text-[11px] font-bold text-emerald-500">
              Saved {Math.round((1 - estOut / srcMB) * 100)}% locally
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function DesignPaletteToy() {
  const { recordToyInteraction, pushToast } = useStudio();
  const [baseHue, setBaseHue] = useState(330);

  const swatches = useMemo(() => {
    const offsets = [0, 28, 155, 185, 215];
    const hslToHex = (h: number, s: number, l: number) => {
      const ln = l / 100;
      const a = (s * Math.min(ln, 1 - ln)) / 100;
      const f = (n: number) => {
        const k = (n + h / 30) % 12;
        const color = ln - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
        return Math.round(255 * color)
          .toString(16)
          .padStart(2, "0");
      };
      return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
    };
    return offsets.map((off, idx) =>
      hslToHex((baseHue + off) % 360, 74 - idx * 4, idx === 4 ? 22 : 56 + (idx % 2) * 8)
    );
  }, [baseHue]);

  return (
    <div className="neo-glass-panel rounded-[2.2rem] p-5 sm:p-8">
      <div className="mb-5 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <span
            className="mb-2 inline-block rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider"
            style={{ background: "rgba(var(--accent-rgb), 0.14)", color: "var(--accent-1)" }}
          >
            🎨 Interactive Studio Toy
          </span>
          <h2 className="font-display text-xl font-extrabold sm:text-2xl">Instant Harmony Palette &amp; HEX Generator</h2>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            Click any swatch to copy its HEX token instantly, or shuffle fresh harmonious palettes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            sfx.playPop(620);
            recordToyInteraction();
            setBaseHue(Math.floor(Math.random() * 360));
          }}
          className="neo-btn-accent rounded-xl px-4 py-2.5 text-xs font-bold"
        >
          ✨ Shuffle Harmony
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-5">
        {swatches.map((hex) => (
          <button
            key={hex}
            type="button"
            onClick={() => {
              recordToyInteraction();
              copyText(hex, `Copied ${hex}`, pushToast);
            }}
            className="neo-btn group flex flex-col gap-2.5 rounded-2xl p-2.5 text-left"
          >
            <div
              className="h-28 w-full rounded-xl shadow-inner transition-transform group-hover:scale-[1.03]"
              style={{ background: hex }}
            />
            <div className="flex items-center justify-between px-1">
              <span className="font-mono text-xs font-extrabold">{hex}</span>
              <span className="text-[10px] opacity-65">Copy</span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function EditorsChapterToy() {
  const { recordToyInteraction, pushToast } = useStudio();
  const [sec, setSec] = useState(135);
  const [label, setLabel] = useState("");
  const [markers, setMarkers] = useState([
    { sec: 0, label: "Intro & Hook" },
    { sec: 72, label: "Why Zero-Cloud Matters" },
    { sec: 198, label: "Live Demo Breakdown" },
  ]);

  const fmt = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  const chaptersText = [...markers]
    .sort((a, b) => a.sec - b.sec)
    .map((m) => `${fmt(m.sec)} ${m.label}`)
    .join("\n");

  return (
    <div className="neo-glass-panel rounded-[2.2rem] p-5 sm:p-8">
      <div className="mb-5 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <span
            className="mb-2 inline-block rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider"
            style={{ background: "rgba(var(--accent-rgb), 0.14)", color: "var(--accent-1)" }}
          >
            🎞️ Interactive Studio Toy
          </span>
          <h2 className="font-display text-xl font-extrabold sm:text-2xl">
            Live Timeline Marker → YouTube Chapters
          </h2>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            Scrub the timeline below and drop markers to generate instant copy-paste YouTube chapter timestamps.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            recordToyInteraction();
            copyText(chaptersText, "YouTube Chapters Copied!", pushToast);
          }}
          className="neo-btn-accent rounded-xl px-4 py-2 text-xs font-bold"
        >
          📋 Copy Chapters
        </button>
      </div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="neo-recessed space-y-4 rounded-3xl p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">Timeline Playhead</span>
            <span className="accent-gradient-text font-mono text-sm font-extrabold">
              {fmt(sec)}:{String((sec * 7) % 24).padStart(2, "0")} (24fps)
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={600}
            value={sec}
            onChange={(e) => setSec(Number(e.target.value))}
            className="neo-range w-full"
          />
          <div className="flex gap-2">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Chapter title (e.g., B-Roll Montage)"
              className="neo-recessed flex-1 rounded-xl bg-transparent px-3 py-2 text-xs outline-none"
              style={{ color: "var(--text-primary)" }}
            />
            <button
              type="button"
              onClick={() => {
                const nextLabel = label.trim() || `Chapter ${markers.length + 1}`;
                setMarkers((prev) => [...prev, { sec, label: nextLabel }]);
                setLabel("");
                sfx.playPop(560);
                recordToyInteraction();
              }}
              className="neo-btn-accent shrink-0 rounded-xl px-4 py-2 text-xs font-bold"
            >
              + Drop Marker
            </button>
          </div>
        </div>
        <pre
          className="neo-recessed max-h-44 overflow-auto rounded-3xl p-4 font-mono text-xs leading-relaxed"
          style={{ color: "var(--text-primary)" }}
        >
          {chaptersText}
        </pre>
      </div>
    </div>
  );
}

function jsonToYaml(obj: unknown, indent = 0): string {
  const sp = "  ".repeat(indent);
  if (Array.isArray(obj)) {
    return obj
      .map((v) => `${sp}- ${typeof v === "object" && v !== null ? "\n" + jsonToYaml(v, indent + 1) : String(v)}`)
      .join("\n");
  }
  if (obj && typeof obj === "object") {
    return Object.entries(obj)
      .map(([k, v]) => {
        if (v && typeof v === "object") return `${sp}${k}:\n${jsonToYaml(v, indent + 1)}`;
        return `${sp}${k}: ${String(v)}`;
      })
      .join("\n");
  }
  return String(obj);
}

function DataPiiToy() {
  const { recordToyInteraction, pushToast } = useStudio();
  const [scrub, setScrub] = useState(false);
  const [jsonInput, setJsonInput] = useState(`{
  "project": "Creative Tools",
  "owner_email": "alex.studio@example.com",
  "phone": "+91 98765-43210",
  "cloud_uploads": 0,
  "engines": ["WASM", "WebGPU", "DuckDB"]
}`);

  const yamlOut = useMemo(() => {
    try {
      const parsed = JSON.parse(jsonInput);
      let yml = jsonToYaml(parsed);
      if (scrub) {
        yml = yml
          .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, "[REDACTED_EMAIL]")
          .replace(/(\+?\d[\d\s-]{8,14}\d)/g, "[REDACTED_PHONE]");
      }
      return yml;
    } catch {
      return "# Waiting for valid JSON syntax...";
    }
  }, [jsonInput, scrub]);

  return (
    <div className="neo-glass-panel rounded-[2.2rem] p-5 sm:p-8">
      <div className="mb-5 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <span
            className="mb-2 inline-block rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider"
            style={{ background: "rgba(var(--accent-rgb), 0.14)", color: "var(--accent-1)" }}
          >
            🗄️ Interactive Studio Toy
          </span>
          <h2 className="font-display text-xl font-extrabold sm:text-2xl">
            Instant JSON → YAML &amp; Local PII Scrubber
          </h2>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            Edit the JSON on the left to watch live YAML conversion, and flip the PII Scrubber to redact emails &amp; phone numbers instantly.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              sfx.playPop(540);
              recordToyInteraction();
              setScrub((v) => !v);
            }}
            className={`${scrub ? "neo-btn-accent" : "neo-btn"} rounded-xl px-3.5 py-2 text-xs font-bold`}
          >
            {scrub ? "🛡️ Scrub PII: ON" : "🛡️ Scrub PII: OFF"}
          </button>
          <button
            type="button"
            onClick={() => copyText(yamlOut, "YAML Output Copied!", pushToast)}
            className="neo-btn-accent rounded-xl px-3.5 py-2 text-xs font-bold"
          >
            📋 Copy YAML
          </button>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <textarea
          rows={7}
          value={jsonInput}
          onChange={(e) => {
            recordToyInteraction();
            setJsonInput(e.target.value);
          }}
          className="neo-recessed resize-none rounded-2xl p-4 font-mono text-xs outline-none"
          style={{ color: "var(--text-primary)" }}
        />
        <pre
          className="neo-recessed overflow-auto rounded-2xl p-4 font-mono text-xs leading-relaxed"
          style={{ color: "var(--text-primary)" }}
        >
          {yamlOut}
        </pre>
      </div>
    </div>
  );
}

function DocumentsInkToy() {
  const { recordToyInteraction } = useStudio();
  const [pages, setPages] = useState(48);
  const [dpi, setDpi] = useState<1 | 2 | 3>(2);
  const [inkSaver, setInkSaver] = useState(true);

  const dpiMap: Record<1 | 2 | 3, [number, string]> = {
    1: [0.055, "72 DPI (Ultra-Light)"],
    2: [0.1, "150 DPI (E-book / Web)"],
    3: [0.24, "300 DPI (Print Sharp)"],
  };
  const [mbPerPage, label] = dpiMap[dpi];
  const finalMB = Math.max(0.3, pages * mbPerPage * (inkSaver ? 0.78 : 1));
  const sheets = inkSaver ? Math.ceil(pages / 2) : pages;

  return (
    <div className="neo-glass-panel rounded-[2.2rem] p-5 sm:p-8">
      <div className="mb-5 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <span
            className="mb-2 inline-block rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider"
            style={{ background: "rgba(var(--accent-rgb), 0.14)", color: "var(--accent-1)" }}
          >
            📄 Interactive Studio Toy
          </span>
          <h2 className="font-display text-xl font-extrabold sm:text-2xl">
            PDF Compression &amp; Print Ink-Saver Calculator
          </h2>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            Simulate how much upload weight and printer ink you save with local stream optimisation &amp; greyscale N-Up printing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            sfx.playClick();
            recordToyInteraction();
            setInkSaver((v) => !v);
          }}
          className={`${inkSaver ? "neo-btn-accent" : "neo-btn"} rounded-xl px-4 py-2 text-xs font-bold`}
        >
          {inkSaver ? "🖨️ Greyscale + 2-Up: ON" : "🖨️ Greyscale + 2-Up: OFF"}
        </button>
      </div>
      <div className="grid grid-cols-1 items-center gap-5 md:grid-cols-3">
        <div className="neo-recessed space-y-4 rounded-3xl p-5 md:col-span-2">
          <div>
            <div className="mb-1.5 flex justify-between text-xs font-bold">
              <span>Document Pages</span>
              <span>{pages} Pages</span>
            </div>
            <input
              type="range"
              min={4}
              max={300}
              value={pages}
              onChange={(e) => {
                recordToyInteraction();
                setPages(Number(e.target.value));
              }}
              className="neo-range w-full"
            />
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-xs font-bold">
              <span>Target DPI Quality</span>
              <span>{label}</span>
            </div>
            <input
              type="range"
              min={1}
              max={3}
              value={dpi}
              onChange={(e) => {
                recordToyInteraction();
                setDpi(Number(e.target.value) as 1 | 2 | 3);
              }}
              className="neo-range w-full"
            />
          </div>
        </div>
        <div className="neo-recessed space-y-2 rounded-3xl p-5 text-center">
          <div className="text-xs font-bold" style={{ color: "var(--text-secondary)" }}>
            Optimised Size &amp; Sheets
          </div>
          <div className="font-display accent-gradient-text text-3xl font-extrabold">{finalMB.toFixed(1)} MB</div>
          <div className="text-xs font-bold text-emerald-500">
            Uses {sheets} sheets • {inkSaver ? "Saves 68% Ink" : "Full Colour"}
          </div>
        </div>
      </div>
    </div>
  );
}

export function StudioToy({ studioId }: { studioId: StudioId }) {
  switch (studioId) {
    case "images":
      return <ImagesBeforeAfterToy />;
    case "audio":
      return <AudioSynthToy />;
    case "3d":
      return <Polyhedron3DToy />;
    case "video":
      return <VideoTrackerToy />;
    case "design":
      return <DesignPaletteToy />;
    case "editors":
      return <EditorsChapterToy />;
    case "data":
      return <DataPiiToy />;
    case "documents":
    default:
      return <DocumentsInkToy />;
  }
}

