"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { STUDIOS, getStudioById } from "@/config/studios";
import { TOOLS_REGISTRY, type StudioId } from "@/config/tools-registry";
import { useStudio } from "@/context/StudioContext";
import { sfx } from "@/lib/feedback";

export function TopDock() {
  const pathname = usePathname();
  const router = useRouter();
  const {
    dark,
    toggleDark,
    soundEnabled,
    toggleSound,
    stats,
    badges,
    unlockedCount,
    badgePulse,
    passportOpen,
    setPassportOpen,
    openTool,
  } = useStudio();

  const [searchQuery, setSearchQuery] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const activeStudio = useMemo(() => {
    const slug = pathname === "/" ? "" : pathname.replace(/^\//, "");
    return slug ? getStudioById(slug as StudioId) : undefined;
  }, [pathname]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return TOOLS_REGISTRY.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.badge.toLowerCase().includes(q) ||
        t.studioId.toLowerCase().includes(q)
    ).slice(0, 12);
  }, [searchQuery]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || "").toUpperCase();
      if (e.key === "/" && tag !== "INPUT" && tag !== "TEXTAREA") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape") {
        setDropdownOpen(false);
        setPassportOpen(false);
      }
    };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [setPassportOpen]);

  const mbSaved = (stats.kbSaved / 1024).toFixed(1);

  return (
    <>
      <header ref={headerRef} className="sticky top-3 z-50 mx-auto max-w-7xl px-3 sm:px-5">
        <nav className="neo-glass-dock flex flex-col gap-2.5 rounded-3xl px-3 py-2.5 sm:px-5">
          {/* Top Row: Brand, Search, Controls */}
          <div className="flex items-center justify-between gap-2 sm:gap-4">
            <Link
              href="/"
              onClick={() => sfx.playClick()}
              className="group flex items-center gap-2.5 text-left focus:outline-none"
            >
              <div className="neo-btn-accent flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
                </svg>
              </div>
              <div className="leading-tight">
                <div className="font-display flex items-center gap-1.5 text-sm font-extrabold tracking-tight sm:text-base">
                  <span>Creative Tools</span>
                  <span
                    className="hidden rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider sm:inline-block"
                    style={{ background: "rgba(var(--accent-rgb), 0.14)", color: "var(--accent-1)" }}
                  >
                    Zero-Cloud
                  </span>
                </div>
                <div className="text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
                  {activeStudio ? `${activeStudio.name} • ${activeStudio.route}` : "100% Local RAM Engine"}
                </div>
              </div>
            </Link>

            {/* Compact Global Search Bar */}
            <div className="neo-recessed hidden max-w-md flex-1 items-center gap-2 rounded-2xl px-3.5 py-2 md:flex">
              <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setDropdownOpen(Boolean(e.target.value.trim()));
                }}
                onFocus={() => {
                  if (searchQuery.trim()) setDropdownOpen(true);
                }}
                type="text"
                placeholder="Search 181 tools (e.g., Merge PDF, EXIF, PSD, Watermark)..."
                className="w-full bg-transparent text-xs font-medium outline-none sm:text-sm"
                style={{ color: "var(--text-primary)" }}
                autoComplete="off"
              />
              <kbd className="rounded-lg border border-current px-1.5 py-0.5 text-[10px] font-bold opacity-60">
                /
              </kbd>
            </div>

            {/* Right Controls */}
            <div className="flex items-center gap-2 sm:gap-2.5">
              <button
                type="button"
                onClick={toggleSound}
                title="Toggle Tactile UI Sounds"
                className={`neo-btn flex items-center gap-1.5 rounded-2xl px-2.5 py-2 text-xs font-semibold sm:px-3 ${
                  !soundEnabled ? "active" : ""
                }`}
              >
                <span>{soundEnabled ? "🔊" : "🔇"}</span>
                <span className="hidden lg:inline">Sound</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  sfx.playClick();
                  toggleDark();
                }}
                title="Switch Studio Frost / Obsidian Glass"
                className="neo-btn flex items-center gap-1.5 rounded-2xl px-2.5 py-2 text-xs font-semibold sm:px-3"
              >
                <span>{dark ? "🌙" : "☀️"}</span>
                <span className="hidden lg:inline">{dark ? "Obsidian" : "Frost"}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  sfx.playClick();
                  setPassportOpen(true);
                }}
                className="neo-btn relative flex items-center gap-2 rounded-2xl px-3 py-2 text-xs font-bold"
                title="Local Privacy Passport"
              >
                <span className="text-base leading-none">🏆</span>
                <span className="accent-gradient-text font-extrabold">{unlockedCount}</span>
                <span className="hidden text-[11px] font-semibold sm:inline" style={{ color: "var(--text-secondary)" }}>
                  Local Stats
                </span>
                {badgePulse && (
                  <span
                    className="absolute -right-1 -top-1 h-3 w-3 animate-ping rounded-full"
                    style={{ background: "var(--accent-1)" }}
                  />
                )}
              </button>
            </div>
          </div>

          {/* Bottom Row: Seamless Horizontal Category Switcher Pills */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:gap-2">
            <Link
              href="/"
              onClick={() => sfx.playClick()}
              className={`flex shrink-0 items-center gap-1.5 rounded-2xl px-3.5 py-1.5 text-xs font-bold transition-all ${
                pathname === "/" ? "neo-btn-accent" : "neo-btn"
              }`}
            >
              <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"
                />
              </svg>
              <span>Hub</span>
            </Link>

            {STUDIOS.map((studio) => {
              const active = pathname === studio.route;
              return (
                <Link
                  key={studio.id}
                  href={studio.route}
                  onClick={() => sfx.playClick()}
                  className={`flex shrink-0 items-center gap-1.5 rounded-2xl px-3.5 py-1.5 text-xs font-bold transition-all ${
                    active ? "neo-btn-accent" : "neo-btn"
                  }`}
                >
                  <svg className="h-3.5 w-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                    {studio.iconPaths.map((d, i) => (
                      <path key={i} strokeLinecap="round" strokeLinejoin="round" d={d} />
                    ))}
                  </svg>
                  <span>{studio.shortName}</span>
                </Link>
              );
            })}
          </div>
        </nav>

        {/* Live Search Dropdown Results */}
        {dropdownOpen && searchQuery.trim() && (
          <div className="neo-glass-dock mt-2 max-h-96 overflow-y-auto rounded-3xl p-3 shadow-2xl">
            {searchMatches.length === 0 ? (
              <div className="p-4 text-center text-xs" style={{ color: "var(--text-muted)" }}>
                No matching tool found for &ldquo;{searchQuery}&rdquo;
              </div>
            ) : (
              searchMatches.map((tool) => {
                const st = getStudioById(tool.studioId);
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => {
                      sfx.playClick();
                      setSearchQuery("");
                      setDropdownOpen(false);
                      router.push(st?.route || "/");
                      setTimeout(() => openTool(tool), 220);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left transition-colors hover:bg-white/25 dark:hover:bg-white/10"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 truncate text-xs font-extrabold">
                        <span>{tool.title}</span>
                        {tool.status === "live" && (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-extrabold text-emerald-500">
                            LIVE
                          </span>
                        )}
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-bold opacity-85"
                          style={{
                            background: `rgba(${st?.rgb ?? "99, 102, 241"}, 0.14)`,
                            color: st?.accentHex ?? "#6366F1",
                          }}
                        >
                          {tool.badge}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px]" style={{ color: "var(--text-secondary)" }}>
                        {tool.description}
                      </div>
                    </div>
                    <span
                      className="shrink-0 rounded-full px-2.5 py-1 text-[10px] font-extrabold"
                      style={{
                        background: `rgba(${st?.rgb ?? "99, 102, 241"}, 0.16)`,
                        color: st?.accentHex ?? "#6366F1",
                      }}
                    >
                      {st?.name ?? tool.studioId}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </header>

      {/* Local Privacy Passport Modal */}
      {passportOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-md"
          onClick={() => setPassportOpen(false)}
        >
          <div
            className="neo-glass-dock pop-in max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-[2rem] p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="neo-btn-accent flex h-11 w-11 items-center justify-center rounded-2xl text-xl">
                  🏆
                </div>
                <div>
                  <h2 className="font-display text-lg font-extrabold">Local Privacy Passport</h2>
                  <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                    100% browser RAM • Zero bytes uploaded
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPassportOpen(false)}
                className="neo-btn flex h-9 w-9 items-center justify-center rounded-xl font-bold"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-6 grid grid-cols-3 gap-3">
              <div className="neo-recessed rounded-2xl p-3.5 text-center">
                <div className="font-display accent-gradient-text text-2xl font-extrabold">{stats.filesProcessed}</div>
                <div className="mt-0.5 text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>
                  Files Processed
                </div>
              </div>
              <div className="neo-recessed rounded-2xl p-3.5 text-center">
                <div className="font-display accent-gradient-text text-2xl font-extrabold">{mbSaved} MB</div>
                <div className="mt-0.5 text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>
                  Space Saved
                </div>
              </div>
              <div className="neo-recessed rounded-2xl p-3.5 text-center">
                <div className="font-display accent-gradient-text text-2xl font-extrabold">{stats.uploadsAvoided}</div>
                <div className="mt-0.5 text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>
                  Uploads Avoided
                </div>
              </div>
            </div>

            <div className="mb-3 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Collectible Neo-Glass Badges
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {badges.map((b) => (
                <div
                  key={b.id}
                  className={`flex items-center gap-3 rounded-2xl p-3.5 transition-all ${
                    b.unlocked ? "neo-glass-panel" : "neo-recessed opacity-55"
                  }`}
                >
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg ${
                      b.unlocked ? "neo-btn-accent" : "neo-recessed grayscale"
                    }`}
                  >
                    {b.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <span className="truncate">{b.name}</span>
                      {b.unlocked && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[9px] font-extrabold uppercase"
                          style={{ background: "rgba(var(--accent-rgb), 0.18)", color: "var(--accent-1)" }}
                        >
                          Unlocked
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug" style={{ color: "var(--text-secondary)" }}>
                      {b.desc}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
