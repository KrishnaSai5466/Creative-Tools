"use client";

import React, { useEffect, useRef } from "react";
import { useStudio } from "@/context/StudioContext";
import { WorkbenchModal } from "@/components/workbench/WorkbenchModal";

export function GlobalChrome() {
  const { toasts, activeTool, routedFiles, closeTool } = useStudio();
  const progressRef = useRef<HTMLDivElement | null>(null);
  const orb1Ref = useRef<HTMLDivElement | null>(null);
  const orb2Ref = useRef<HTMLDivElement | null>(null);
  const orb3Ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const scrollTop = window.scrollY;
        const docHeight = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const pct = Math.min(100, Math.max(0, (scrollTop / docHeight) * 100));
        if (progressRef.current) progressRef.current.style.width = `${pct}%`;
        if (orb1Ref.current) orb1Ref.current.style.transform = `translate3d(0, ${scrollTop * 0.14}px, 0)`;
        if (orb2Ref.current) orb2Ref.current.style.transform = `translate3d(0, ${-scrollTop * 0.1}px, 0)`;
        if (orb3Ref.current)
          orb3Ref.current.style.transform = `translate3d(${scrollTop * 0.05}px, ${-scrollTop * 0.08}px, 0)`;
        ticking = false;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      {/* Top Scroll Progress Bar */}
      <div
        className="pointer-events-none fixed left-0 right-0 top-0 z-[100] h-1"
        style={{ background: "rgba(var(--accent-rgb), 0.1)" }}
      >
        <div
          ref={progressRef}
          className="h-full w-0 rounded-r-full transition-[background] duration-500"
          style={{
            background: "linear-gradient(90deg, var(--accent-1), var(--accent-2))",
            boxShadow: "0 0 14px rgba(var(--accent-rgb), 0.8)",
          }}
        />
      </div>

      {/* Ambient Parallax Gradient Orbs */}
      <div className="ambient-stage" aria-hidden="true">
        <div ref={orb1Ref} className="ambient-orb orb-1" />
        <div ref={orb2Ref} className="ambient-orb orb-2" />
        <div ref={orb3Ref} className="ambient-orb orb-3" />
      </div>

      {/* Confetti Canvas Overlay */}
      <canvas id="confetti-canvas" className="pointer-events-none fixed inset-0 z-[200]" />

      {/* Toast Notification Stack */}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[120] flex w-full max-w-xs flex-col gap-2.5">
        {toasts.map((t) => (
          <div key={t.id} className="neo-glass-dock pop-in pointer-events-auto flex items-center gap-3 rounded-2xl px-4 py-3">
            <div className="neo-btn-accent flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm">
              {t.icon}
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-bold">{t.title}</div>
              {t.subtitle && (
                <div className="truncate text-[11px]" style={{ color: "var(--text-secondary)" }}>
                  {t.subtitle}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Global Workbench Modal */}
      <WorkbenchModal tool={activeTool} initialFiles={routedFiles} onClose={closeTool} />
    </>
  );
}

