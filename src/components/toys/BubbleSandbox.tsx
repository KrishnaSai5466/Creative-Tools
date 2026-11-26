"use client";

import React, { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { STUDIOS, getStudioById } from "@/config/studios";
import type { StudioId } from "@/config/tools-registry";
import { useStudio } from "@/context/StudioContext";
import { sfx } from "@/lib/feedback";

const FORMAT_BUBBLES: { label: string; studioId: StudioId; color: string }[] = [
  { label: ".PDF", studioId: "documents", color: "#38BDF8" },
  { label: ".AVIF", studioId: "images", color: "#10B981" },
  { label: ".MP4", studioId: "video", color: "#8B5CF6" },
  { label: ".WAV", studioId: "audio", color: "#F59E0B" },
  { label: ".PSD", studioId: "design", color: "#EC4899" },
  { label: ".CUBE", studioId: "editors", color: "#06B6D4" },
  { label: ".GLB", studioId: "3d", color: "#84CC16" },
  { label: ".JSON", studioId: "data", color: "#4F46E5" },
  { label: ".SVG", studioId: "design", color: "#F43F5E" },
  { label: ".SRT", studioId: "editors", color: "#3B82F6" },
  { label: ".ZIP", studioId: "data", color: "#0EA5E9" },
  { label: ".HEIC", studioId: "images", color: "#14B8A6" },
];

export function BubbleSandbox() {
  const router = useRouter();
  const { recordToyInteraction, pushToast } = useStudio();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const gravityRef = useRef(false);
  const pulseRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.parentElement) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    const mouse = { x: -999, y: -999 };
    let bubbles: {
      label: string;
      studioId: StudioId;
      color: string;
      r: number;
      x: number;
      y: number;
      vx: number;
      vy: number;
    }[] = [];

    const resize = () => {
      if (!canvas.parentElement) return;
      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (bubbles.length === 0) {
        bubbles = FORMAT_BUBBLES.map((f) => ({
          ...f,
          r: Math.min(38, Math.max(26, width * 0.042)),
          x: 50 + Math.random() * Math.max(60, width - 100),
          y: 50 + Math.random() * Math.max(60, height - 100),
          vx: (Math.random() - 0.5) * 2.2,
          vy: (Math.random() - 0.5) * 2.2,
        }));
      }
    };
    resize();
    window.addEventListener("resize", resize);

    pulseRef.current = () => {
      bubbles.forEach((b) => {
        b.vx += (Math.random() - 0.5) * 14;
        b.vy += (Math.random() - 0.5) * 14;
      });
    };

    const setPointer = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      mouse.x = clientX - rect.left;
      mouse.y = clientY - rect.top;
    };

    const onPointerMove = (e: PointerEvent) => setPointer(e.clientX, e.clientY);
    const onPointerLeave = () => {
      mouse.x = -999;
      mouse.y = -999;
    };
    const onClick = (e: MouseEvent) => {
      setPointer(e.clientX, e.clientY);
      for (const b of bubbles) {
        const dist = Math.hypot(b.x - mouse.x, b.y - mouse.y);
        if (dist <= b.r + 4) {
          sfx.playPop(600);
          recordToyInteraction();
          const st = getStudioById(b.studioId) ?? STUDIOS[0];
          pushToast(`Popped ${b.label}!`, `Opening ${st.name} Studio`, "🫧");
          router.push(st.route);
          return;
        }
      }
    };

    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("click", onClick);

    let rafId = 0;
    const loop = () => {
      ctx.clearRect(0, 0, width, height);
      const gravity = gravityRef.current;

      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        const dx = b.x - mouse.x;
        const dy = b.y - mouse.y;
        const dist = Math.hypot(dx, dy);
        if (dist < b.r + 75 && dist > 0.1) {
          const force = (b.r + 75 - dist) * 0.028;
          b.vx += (dx / dist) * force;
          b.vy += (dy / dist) * force;
        }

        if (gravity) b.vy += 0.24;
        b.vx *= gravity ? 0.992 : 0.995;
        b.vy *= gravity ? 0.992 : 0.995;

        if (!gravity && Math.hypot(b.vx, b.vy) < 0.45) {
          b.vx += (Math.random() - 0.5) * 0.18;
          b.vy += (Math.random() - 0.5) * 0.18;
        }

        b.x += b.vx;
        b.y += b.vy;

        if (b.x - b.r < 6) {
          b.x = b.r + 6;
          b.vx = Math.abs(b.vx) * 0.85;
        }
        if (b.x + b.r > width - 6) {
          b.x = width - b.r - 6;
          b.vx = -Math.abs(b.vx) * 0.85;
        }
        if (b.y - b.r < 6) {
          b.y = b.r + 6;
          b.vy = Math.abs(b.vy) * 0.85;
        }
        if (b.y + b.r > height - 6) {
          b.y = height - b.r - 6;
          b.vy = -Math.abs(b.vy) * 0.8;
        }

        for (let j = i + 1; j < bubbles.length; j++) {
          const b2 = bubbles[j];
          const ddx = b2.x - b.x;
          const ddy = b2.y - b.y;
          const d = Math.hypot(ddx, ddy);
          const minD = b.r + b2.r + 4;
          if (d < minD && d > 0.01) {
            const nx = ddx / d;
            const ny = ddy / d;
            const overlap = (minD - d) * 0.5;
            b.x -= nx * overlap;
            b.y -= ny * overlap;
            b2.x += nx * overlap;
            b2.y += ny * overlap;
            const push = 0.6;
            b.vx -= nx * push;
            b.vy -= ny * push;
            b2.vx += nx * push;
            b2.vy += ny * push;
          }
        }

        const grad = ctx.createRadialGradient(b.x - b.r * 0.3, b.y - b.r * 0.3, b.r * 0.1, b.x, b.y, b.r);
        grad.addColorStop(0, "rgba(255,255,255,0.85)");
        grad.addColorStop(0.35, b.color + "55");
        grad.addColorStop(1, b.color + "cc");

        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "rgba(255,255,255,0.75)";
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.font = '800 12px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.shadowColor = "rgba(0,0,0,0.35)";
        ctx.shadowBlur = 4;
        ctx.fillText(b.label, b.x, b.y);
        ctx.shadowBlur = 0;
      }

      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("click", onClick);
    };
  }, [pushToast, recordToyInteraction, router]);

  return (
    <section id="hub-toy-section" className="neo-glass-panel rounded-[2.2rem] p-5 sm:p-8">
      <div className="mb-5 flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <div
            className="mb-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider"
            style={{ background: "rgba(var(--accent-rgb), 0.14)", color: "var(--accent-1)" }}
          >
            <span>🫧 Interactive Studio Toy</span>
          </div>
          <h2 className="font-display text-xl font-extrabold sm:text-2xl">Zero-Gravity Format Bubble Sandbox</h2>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            Move your cursor to push bubbles around, or click any bubble to pop it straight into that studio!
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              sfx.playPop(460);
              recordToyInteraction();
              pulseRef.current?.();
            }}
            className="neo-btn rounded-xl px-3.5 py-2 text-xs font-bold"
          >
            💥 Pulse Wave
          </button>
          <button
            type="button"
            onClick={() => {
              sfx.playClick();
              recordToyInteraction();
              gravityRef.current = !gravityRef.current;
              pushToast(
                gravityRef.current ? "Gravity Enabled" : "Zero-Gravity Restored",
                "Bubbles react to physics!",
                "🪐"
              );
            }}
            className="neo-btn rounded-xl px-3.5 py-2 text-xs font-bold"
          >
            🪐 Toggle Gravity
          </button>
        </div>
      </div>

      <div className="neo-recessed relative h-[300px] overflow-hidden rounded-3xl sm:h-[340px]">
        <canvas ref={canvasRef} className="block h-full w-full cursor-pointer touch-none" />
        <div className="neo-glass-dock pointer-events-none absolute bottom-3 left-4 rounded-full px-3 py-1 text-[11px] font-semibold">
          Hover / Drag to repel • Tap a format bubble to launch its studio
        </div>
      </div>
    </section>
  );
}

