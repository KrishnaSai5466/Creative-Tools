"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { STUDIOS, getStudioById } from "@/config/studios";
import { TOOLS_REGISTRY, getToolById, type StudioId } from "@/config/tools-registry";
import { detectFileRoute } from "@/lib/file-router";
import { useStudio } from "@/context/StudioContext";
import { NeoCard } from "@/components/ui/NeoCard";
import { BubbleSandbox } from "@/components/toys/BubbleSandbox";
import { sfx } from "@/lib/feedback";

const SAMPLE_FILES: {
  name: string;
  studioId: StudioId;
  toolId: string;
  icon: string;
}[] = [
  { name: "notes.pdf", studioId: "documents", toolId: "pdf-split", icon: "📄" },
  { name: "hero.psd", studioId: "design", toolId: "psd-extract-layers", icon: "🎨" },
  { name: "reel.mp4", studioId: "video", toolId: "video-remove-watermark-track", icon: "🎬" },
  { name: "voice.mp3", studioId: "audio", toolId: "audio-to-text", icon: "🎵" },
  { name: "grade.cube", studioId: "editors", toolId: "lut-convert", icon: "🎞️" },
  { name: "helmet.glb", studioId: "3d", toolId: "glb-draco-compress", icon: "🧊" },
  { name: "data.json", studioId: "data", toolId: "config-convert", icon: "🗄️" },
  { name: "photo.heic", studioId: "images", toolId: "img-convert", icon: "🖼️" },
];

export default function HubPage() {
  const router = useRouter();
  const { setThemeAccent, openTool, recordRouletteSpin } = useStudio();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragOver, setDragOver] = useState(false);

  // Roulette state
  const [spinning, setSpinning] = useState(false);
  const [rouletteLabel, setRouletteLabel] = useState("Spin Random Magic Tool");
  const [diceAngle, setDiceAngle] = useState(0);

  // Routing portal overlay
  const [routingPortal, setRoutingPortal] = useState<{
    filename: string;
    destText: string;
    icon: string;
    progress: number;
  } | null>(null);

  useEffect(() => {
    setThemeAccent(undefined);
  }, [setThemeAccent]);

  const liveTools = useMemo(() => TOOLS_REGISTRY.filter((t) => t.status === "live"), []);

  const launchRoutingPortal = (
    filename: string,
    targetStudioId: StudioId,
    targetToolId: string,
    icon: string,
    files: File[] = []
  ) => {
    const studio = getStudioById(targetStudioId);
    const tool = getToolById(targetToolId);
    if (!studio || !tool) return;

    sfx.playPop(540);
    setThemeAccent(studio.id);
    setRoutingPortal({
      filename,
      destText: `Detected ${studio.name} • Launching "${tool.title}"...`,
      icon,
      progress: 12,
    });

    requestAnimationFrame(() => {
      setTimeout(() => {
        setRoutingPortal((prev) => (prev ? { ...prev, progress: 100 } : null));
      }, 40);
    });

    setTimeout(() => {
      setRoutingPortal(null);
      router.push(studio.route);
      setTimeout(() => openTool(tool, files), 220);
    }, 820);
  };

  const handleRealDrop = async (dropped: File[]) => {
    if (!dropped.length) return;
    const detected = await detectFileRoute(dropped[0]);
    const studio = getStudioById(detected.studioId);
    const fallbackTool = getToolById(detected.recommendedToolId);
    if (studio && fallbackTool) {
      launchRoutingPortal(dropped[0].name, studio.id, fallbackTool.id, studio.emoji, dropped);
    }
  };

  const handleRoulette = () => {
    if (spinning) return;
    setSpinning(true);
    recordRouletteSpin();

    let ticks = 0;
    const maxTicks = 14;
    const timer = setInterval(() => {
      const pick = TOOLS_REGISTRY[Math.floor(Math.random() * TOOLS_REGISTRY.length)];
      setRouletteLabel(`Spinning: ${pick.title}...`);
      setDiceAngle(ticks * 65);
      sfx.playPop(340 + ticks * 28);
      ticks++;

      if (ticks >= maxTicks) {
        clearInterval(timer);
        setSpinning(false);
        setDiceAngle(0);
        setRouletteLabel("Spin Random Magic Tool");
        const st = getStudioById(pick.studioId);
        if (st) router.push(st.route);
        setTimeout(() => openTool(pick), 260);
      }
    }, 70);
  };

  return (
    <div className="page-enter space-y-12">
      {/* HERO + SMART UNIVERSAL AUTO-ROUTER */}
      <section className="neo-glass-panel relative overflow-hidden rounded-[2.2rem] p-6 sm:p-10">
        <div className="mx-auto max-w-3xl text-center">
          <div className="neo-btn mb-5 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-bold">
            <span className="h-2 w-2 animate-pulse rounded-full" style={{ background: "var(--accent-1)" }} />
            <span>Zero Cloud Uploads • 100% WebAssembly &amp; WebGPU • {TOOLS_REGISTRY.length} Tools</span>
          </div>

          <h1 className="font-display mb-4 text-3xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
            Convert <span className="accent-gradient-text">Anything.</span>
            <br />
            Leave Nothing in the Cloud.
          </h1>

          <p className="mx-auto mb-7 max-w-2xl text-sm leading-relaxed sm:text-base" style={{ color: "var(--text-secondary)" }}>
            8 colour-coded media studios packed with 181 standalone local tools. Files stay inside your browser&apos;s
            RAM—instant speed, zero limits, forever free.
          </p>

          {/* Recessed Tactile Universal Dropzone */}
          <div
            onClick={(e) => {
              if ((e.target as HTMLElement).closest(".sample-chip")) return;
              sfx.playClick();
              fileInputRef.current?.click();
            }}
            onDragEnter={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              void handleRealDrop(Array.from(e.dataTransfer.files));
            }}
            className={`neo-recessed group mx-auto max-w-2xl cursor-pointer rounded-3xl p-5 transition-all sm:p-7 ${
              dragOver ? "drag-over" : ""
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => void handleRealDrop(Array.from(e.target.files ?? []))}
            />
            <div className="flex flex-col items-center gap-3">
              <div className="neo-btn-accent flex h-14 w-14 items-center justify-center rounded-2xl transition-transform group-hover:scale-110">
                <svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
                  />
                </svg>
              </div>
              <div>
                <div className="font-display text-base font-bold sm:text-lg">
                  Drop any file here — Auto-Magic Router
                </div>
                <div className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                  Click to browse local files or test with an interactive sample chip below
                </div>
              </div>
            </div>

            {/* Interactive Sample File Chips */}
            <div
              className="mt-5 flex flex-wrap items-center justify-center gap-2 border-t pt-4"
              style={{ borderColor: "var(--glass-border-subtle)" }}
            >
              {SAMPLE_FILES.map((f) => (
                <button
                  key={f.name}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    launchRoutingPortal(f.name, f.studioId, f.toolId, f.icon);
                  }}
                  className="sample-chip neo-btn flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold"
                >
                  <span>{f.icon}</span>
                  <span>{f.name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Roulette + Sandbox Jump Buttons */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleRoulette}
              className="neo-btn-accent flex items-center gap-2 rounded-2xl px-5 py-3 text-xs font-bold sm:text-sm"
            >
              <span
                className="inline-block text-base transition-transform"
                style={{ transform: `rotate(${diceAngle}deg)` }}
              >
                🎲
              </span>
              <span>{rouletteLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                sfx.playClick();
                document.getElementById("hub-toy-section")?.scrollIntoView({ behavior: "smooth" });
              }}
              className="neo-btn flex items-center gap-2 rounded-2xl px-5 py-3 text-xs font-bold sm:text-sm"
            >
              <span>🫧</span>
              <span>Play Format Physics Sandbox</span>
            </button>
          </div>
        </div>
      </section>

      {/* LIVE WAVE 1 ENGINES READY RIGHT NOW */}
      <section>
        <div className="mb-6 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <div className="accent-gradient-text mb-1 text-xs font-extrabold uppercase tracking-widest">
              Live Web Worker Engines ({liveTools.length})
            </div>
            <h2 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
              Ready Right Now
            </h2>
          </div>
          <p className="text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            Real client-side Web Workers with zero-copy ArrayBuffer transfers
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {liveTools.map((tool) => {
            const st = getStudioById(tool.studioId);
            return (
              <NeoCard
                key={tool.id}
                cardRgb={st?.rgb}
                onClick={() => {
                  sfx.playClick();
                  openTool(tool);
                }}
                className="group flex flex-col justify-between rounded-[1.75rem] p-5 text-left"
              >
                <div className="relative z-10">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-500">
                      LIVE WORKER
                    </span>
                    <span
                      className="rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold"
                      style={{
                        background: `rgba(${st?.rgb ?? "99, 102, 241"}, 0.13)`,
                        borderColor: `rgba(${st?.rgb ?? "99, 102, 241"}, 0.24)`,
                        color: st?.accentHex ?? "#6366F1",
                      }}
                    >
                      {tool.badge}
                    </span>
                  </div>
                  <h3 className="font-display text-[15px] font-extrabold leading-snug">{tool.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {tool.description}
                  </p>
                </div>
                <div
                  className="relative z-10 mt-4 flex items-center justify-between border-t pt-3 text-xs font-extrabold"
                  style={{ borderColor: "var(--glass-border-subtle)" }}
                >
                  <span style={{ color: "var(--text-muted)" }}>{st?.shortName}</span>
                  <span className="accent-gradient-text transition-transform group-hover:translate-x-1">Open →</span>
                </div>
              </NeoCard>
            );
          })}
        </div>
      </section>

      {/* 2x4 CATEGORY PORTAL CARDS GRID */}
      <section>
        <div className="mb-6 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <div className="accent-gradient-text mb-1 text-xs font-extrabold uppercase tracking-widest">
              8 Dedicated Studios
            </div>
            <h2 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
              Choose Your Media Workspace
            </h2>
          </div>
          <p className="text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            Each studio morphs into its own signature colour palette &amp; interactive toy
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {STUDIOS.map((studio) => {
            const count = TOOLS_REGISTRY.filter((t) => t.studioId === studio.id).length;
            return (
              <NeoCard
                key={studio.id}
                cardRgb={studio.rgb}
                onClick={() => {
                  sfx.playClick();
                  router.push(studio.route);
                }}
                className="group flex min-h-[215px] flex-col justify-between rounded-[1.8rem] p-5 text-left"
              >
                <div className="relative z-10">
                  <div className="mb-4 flex items-center justify-between">
                    <div
                      className="flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-lg transition-transform duration-300 group-hover:rotate-3 group-hover:scale-110"
                      style={{
                        background: `linear-gradient(135deg, ${studio.accentHex}, ${studio.secondaryHex})`,
                        boxShadow: `0 8px 18px -4px rgba(${studio.rgb}, 0.55)`,
                      }}
                    >
                      <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        {studio.iconPaths.map((d, i) => (
                          <path key={i} strokeLinecap="round" strokeLinejoin="round" d={d} />
                        ))}
                      </svg>
                    </div>
                    <span
                      className="rounded-full px-2.5 py-1 text-[11px] font-extrabold"
                      style={{ background: `rgba(${studio.rgb}, 0.14)`, color: studio.accentHex }}
                    >
                      {count} Tools
                    </span>
                  </div>

                  <h3 className="font-display mb-1.5 text-lg font-extrabold">{studio.name}</h3>
                  <p className="mb-4 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {studio.tagline}
                  </p>
                </div>

                <div
                  className="relative z-10 flex items-center justify-between border-t pt-3"
                  style={{ borderColor: "var(--glass-border-subtle)" }}
                >
                  <span className="font-mono text-[11px] font-bold" style={{ color: studio.accentHex }}>
                    {studio.route}
                  </span>
                  <span className="neo-btn flex h-7 w-7 items-center justify-center rounded-xl text-xs font-bold transition-transform group-hover:translate-x-1">
                    →
                  </span>
                </div>
              </NeoCard>
            );
          })}
        </div>
      </section>

      {/* HUB INTERACTIVE STUDIO TOY: PHYSICS FORMAT BUBBLE PLAYGROUND */}
      <BubbleSandbox />

      {/* FILE ROUTING PORTAL OVERLAY */}
      {routingPortal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xl">
          <div className="neo-glass-dock pop-in w-full max-w-md rounded-[2rem] p-8 text-center">
            <div className="neo-btn-accent mx-auto mb-4 flex h-16 w-16 animate-bounce items-center justify-center rounded-3xl text-2xl">
              {routingPortal.icon}
            </div>
            <div className="accent-gradient-text mb-1 text-xs font-bold uppercase tracking-widest">
              Magic-Byte File Router
            </div>
            <h3 className="font-display mb-1 text-xl font-extrabold">{routingPortal.filename}</h3>
            <p className="mb-4 text-sm" style={{ color: "var(--text-secondary)" }}>
              {routingPortal.destText}
            </p>
            <div className="neo-recessed h-2.5 overflow-hidden rounded-full">
              <div
                className="h-full rounded-full transition-all duration-700"
                style={{
                  width: `${routingPortal.progress}%`,
                  background: "linear-gradient(90deg, var(--accent-1), var(--accent-2))",
                }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
