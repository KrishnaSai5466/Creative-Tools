"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import type { StudioConfig } from "@/config/studios";
import type { ToolCategory, ToolDefinition } from "@/config/tools-registry";
import { useStudio } from "@/context/StudioContext";
import { NeoCard } from "@/components/ui/NeoCard";
import { StudioToy } from "@/components/toys/StudioToys";
import { sfx } from "@/lib/feedback";

const FILTER_TABS: { id: "all" | ToolCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "convert", label: "Convert" },
  { id: "edit", label: "Edit & Fix" },
  { id: "remove", label: "Remove & Clean" },
  { id: "extract", label: "Extract & Info" },
];

const CAT_LABELS: Record<ToolCategory, string> = {
  convert: "Convert",
  edit: "Edit & Fix",
  remove: "Remove & Clean",
  extract: "Extract & Info",
};

const CAT_ICONS: Record<ToolCategory, string[]> = {
  convert: [
    "M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4",
    "M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15",
  ],
  edit: [
    "M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4",
    "M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z",
  ],
  remove: [
    "M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z",
    "M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16",
  ],
  extract: [
    "M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z",
    "M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z",
  ],
};

export function StudioView({
  studio,
  tools,
}: {
  studio: StudioConfig;
  tools: ToolDefinition[];
}) {
  const { setThemeAccent, markStudioVisited, openTool } = useStudio();
  const [filter, setFilter] = useState<"all" | ToolCategory>("all");
  const [search, setSearch] = useState("");
  const heroRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setThemeAccent(studio.id);
    markStudioVisited(studio.id);
  }, [studio.id, setThemeAccent, markStudioVisited]);

  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        if (heroRef.current) {
          const factor = Math.min(1, window.scrollY / 460);
          heroRef.current.style.transform = `scale(${1 - factor * 0.035}) translateY(${factor * -8}px)`;
          heroRef.current.style.opacity = `${1 - factor * 0.22}`;
        }
        ticking = false;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tools.filter((t) => {
      const matchesTab = filter === "all" || t.category === filter;
      const matchesQuery =
        !q ||
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.badge.toLowerCase().includes(q);
      return matchesTab && matchesQuery;
    });
  }, [tools, filter, search]);

  return (
    <div className="page-enter space-y-10">
      {/* MEDIA PAGE HERO BANNER */}
      <section
        ref={heroRef}
        className="neo-glass-panel relative overflow-hidden rounded-[2.2rem] p-6 transition-transform duration-150 sm:p-9"
      >
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Link
                href="/"
                onClick={() => sfx.playClick()}
                className="neo-btn flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold"
              >
                <span>←</span> <span>Hub</span>
              </Link>
              <span
                className="rounded-xl px-3 py-1.5 font-mono text-xs font-bold"
                style={{ background: "rgba(var(--accent-rgb), 0.14)", color: "var(--accent-1)" }}
              >
                {studio.route}
              </span>
              <span
                className="neo-recessed rounded-xl px-3 py-1.5 text-xs font-bold"
                style={{ color: "var(--text-secondary)" }}
              >
                {tools.length} Local Tools
              </span>
            </div>

            <h1 className="font-display mb-2.5 text-3xl font-extrabold tracking-tight sm:text-4xl lg:text-5xl">
              <span className="accent-gradient-text">{studio.name}</span> Studio
            </h1>
            <p className="text-sm leading-relaxed sm:text-base" style={{ color: "var(--text-secondary)" }}>
              {studio.description}
            </p>
          </div>
        </div>

        {/* Single-Line Media Category Filter Bar + Instant In-Page Search */}
        <div
          className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t pt-5 lg:flex-nowrap"
          style={{ borderColor: "var(--glass-border-subtle)" }}
        >
          <div
            id="page-filter-bar"
            className="neo-recessed no-scrollbar inline-flex max-w-full flex-nowrap items-center gap-1 overflow-x-auto whitespace-nowrap rounded-2xl p-1.5"
          >
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    sfx.playClick();
                    setFilter(tab.id);
                  }}
                  className={`shrink-0 whitespace-nowrap rounded-xl px-3 py-1.5 text-[11px] font-bold transition-all sm:text-xs ${
                    active ? "neo-btn-accent" : ""
                  }`}
                  style={{ color: active ? "#ffffff" : "var(--text-secondary)" }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex w-full items-center gap-2.5 lg:w-auto lg:shrink-0">
            <div className="neo-recessed flex flex-1 items-center gap-2 rounded-2xl px-3.5 py-2 lg:w-64">
              <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Filter ${studio.shortName.toLowerCase()} tools...`}
                className="w-full bg-transparent text-xs font-semibold outline-none"
                style={{ color: "var(--text-primary)" }}
                autoComplete="off"
              />
              {search.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    sfx.playClick();
                    setSearch("");
                  }}
                  className="px-1 text-[11px] font-bold opacity-60 hover:opacity-100"
                >
                  ✕
                </button>
              )}
            </div>
            <span
              className="neo-recessed shrink-0 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[11px] font-extrabold"
              style={{ color: "var(--text-secondary)" }}
            >
              {filteredTools.length === tools.length
                ? `${tools.length} tools`
                : `${filteredTools.length} of ${tools.length}`}
            </span>
          </div>
        </div>
      </section>

      {/* ATOMIC TOOL CARDS GRID */}
      <section>
        {filteredTools.length === 0 ? (
          <div className="neo-glass-panel rounded-3xl p-8 text-center">
            <div className="mb-2 text-3xl">🔍</div>
            <div className="font-display mb-1 text-base font-extrabold">No matching tools in {studio.name}</div>
            <p className="mb-4 text-xs" style={{ color: "var(--text-secondary)" }}>
              Try clearing your filter or searching in the global top bar across all 8 studios.
            </p>
            <button
              type="button"
              onClick={() => {
                sfx.playClick();
                setFilter("all");
                setSearch("");
              }}
              className="neo-btn-accent rounded-xl px-4 py-2 text-xs font-bold"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredTools.map((tool, idx) => (
              <NeoCard
                key={tool.id}
                cardRgb={studio.rgb}
                onClick={() => {
                  sfx.playClick();
                  openTool(tool);
                }}
                className="group flex min-h-[210px] flex-col justify-between rounded-[1.75rem] p-5 text-left"
              >
                <div className="relative z-10">
                  <div className="mb-3.5 flex items-start justify-between gap-2">
                    <div
                      className="neo-icon-well flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl transition-transform duration-300 group-hover:scale-110"
                      style={{ color: "var(--accent-1)" }}
                    >
                      <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.1}>
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d={CAT_ICONS[tool.category][idx % CAT_ICONS[tool.category].length]}
                        />
                      </svg>
                    </div>
                    <span
                      className="rounded-full border px-2.5 py-1 text-[10px] font-extrabold tracking-wide"
                      style={{
                        background: "rgba(var(--accent-rgb), 0.13)",
                        borderColor: "rgba(var(--accent-rgb), 0.24)",
                        color: "var(--accent-1)",
                      }}
                    >
                      {tool.badge}
                    </span>
                  </div>

                  <h2 className="font-display mb-1.5 text-[15px] font-extrabold leading-snug">{tool.title}</h2>
                  <p className="mb-3 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {tool.description}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {tool.status === "live" ? (
                      <span className="rounded-lg bg-emerald-500/15 px-2 py-0.5 text-[10px] font-extrabold text-emerald-500">
                        ⚡ LIVE WORKER
                      </span>
                    ) : (
                      <span
                        className="neo-recessed rounded-lg px-2 py-0.5 text-[10px] font-bold"
                        style={{ color: "var(--text-muted)" }}
                      >
                        Wave {tool.wave}
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className="relative z-10 mt-3.5 flex items-center justify-between border-t pt-3"
                  style={{ borderColor: "var(--glass-border-subtle)" }}
                >
                  <span
                    className="text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {CAT_LABELS[tool.category]}
                  </span>
                  <span className="accent-gradient-text text-xs font-extrabold transition-transform group-hover:translate-x-1">
                    {tool.status === "live" ? "Launch →" : "Open →"}
                  </span>
                </div>
              </NeoCard>
            ))}
          </div>
        )}
      </section>

      {/* DEDICATED INTERACTIVE STUDIO TOY */}
      <StudioToy studioId={studio.id} />
    </div>
  );
}
