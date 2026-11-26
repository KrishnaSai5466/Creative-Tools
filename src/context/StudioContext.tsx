"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { StudioId, ToolDefinition } from "@/config/tools-registry";
import { getStudioById } from "@/config/studios";
import { sfx } from "@/lib/feedback";

export interface PrivacyStats {
  filesProcessed: number;
  kbSaved: number;
  uploadsAvoided: number;
  studiosVisited: string[];
  toyInteractions: number;
  rouletteSpins: number;
}

export interface ToastItem {
  id: number;
  title: string;
  subtitle?: string;
  icon: string;
}

export interface BadgeDef {
  id: string;
  icon: string;
  name: string;
  desc: string;
  unlocked: boolean;
}

interface StudioContextValue {
  dark: boolean;
  toggleDark: () => void;
  soundEnabled: boolean;
  toggleSound: () => void;
  stats: PrivacyStats;
  badges: BadgeDef[];
  unlockedCount: number;
  badgePulse: boolean;
  recordRun: (filesCount: number, kbSaved?: number) => void;
  recordToyInteraction: () => void;
  recordRouletteSpin: () => void;
  markStudioVisited: (studioId: StudioId | "hub") => void;
  setThemeAccent: (studioId?: StudioId) => void;
  activeStudioId?: StudioId;
  passportOpen: boolean;
  setPassportOpen: (v: boolean) => void;
  toasts: ToastItem[];
  pushToast: (title: string, subtitle?: string, icon?: string) => void;
  activeTool: ToolDefinition | null;
  routedFiles: File[];
  openTool: (tool: ToolDefinition, files?: File[]) => void;
  closeTool: () => void;
}

const DEFAULT_STATS: PrivacyStats = {
  filesProcessed: 0,
  kbSaved: 0,
  uploadsAvoided: 0,
  studiosVisited: [],
  toyInteractions: 0,
  rouletteSpins: 0,
};

const StudioContext = createContext<StudioContextValue | null>(null);

export function StudioProvider({ children }: { children: React.ReactNode }) {
  const [dark, setDark] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [stats, setStats] = useState<PrivacyStats>(DEFAULT_STATS);
  const [passportOpen, setPassportOpen] = useState(false);
  const [badgePulse, setBadgePulse] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [activeTool, setActiveTool] = useState<ToolDefinition | null>(null);
  const [routedFiles, setRoutedFiles] = useState<File[]>([]);
  const [activeStudioId, setActiveStudioId] = useState<StudioId | undefined>(undefined);
  const toastIdRef = useRef(1);
  const unlockedRef = useRef<Set<string>>(new Set());

  const pushToast = useCallback((title: string, subtitle?: string, icon = "✨") => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev, { id, title, subtitle, icon }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  useEffect(() => {
    const savedTheme = localStorage.getItem("ct-theme");
    const isDark = savedTheme === "dark";
    setDark(isDark);
    document.documentElement.classList.toggle("dark", isDark);
    document.documentElement.classList.toggle("light", !isDark);

    const savedSound = localStorage.getItem("ct-sound");
    if (savedSound === "off") {
      setSoundEnabled(false);
      sfx.enabled = false;
    }

    const savedStats = localStorage.getItem("ct-privacy-stats");
    if (savedStats) {
      try {
        const parsed = { ...DEFAULT_STATS, ...JSON.parse(savedStats) } as PrivacyStats;
        setStats(parsed);
        if (parsed.filesProcessed >= 1) unlockedRef.current.add("first_run");
        if (parsed.uploadsAvoided >= 3) unlockedRef.current.add("privacy_ninja");
        if (parsed.kbSaved >= 5120) unlockedRef.current.add("space_saver");
        if (parsed.studiosVisited.length >= 4) unlockedRef.current.add("explorer");
        if (parsed.toyInteractions >= 1) unlockedRef.current.add("toy_master");
        if (parsed.rouletteSpins >= 1) unlockedRef.current.add("roulette");
      } catch {
        // ignore invalid local storage
      }
    }
  }, []);

  const badges: BadgeDef[] = useMemo(
    () => [
      {
        id: "first_run",
        icon: "⚡",
        name: "First Local Spark",
        desc: "Process your first file in browser RAM",
        unlocked: stats.filesProcessed >= 1,
      },
      {
        id: "privacy_ninja",
        icon: "🛡️",
        name: "Zero-Cloud Ninja",
        desc: "Avoid 3+ cloud uploads locally",
        unlocked: stats.uploadsAvoided >= 3,
      },
      {
        id: "space_saver",
        icon: "🗜️",
        name: "Compression Wizard",
        desc: "Save over 5 MB across local runs",
        unlocked: stats.kbSaved >= 5120,
      },
      {
        id: "explorer",
        icon: "🧭",
        name: "Colour-Theme Explorer",
        desc: "Visit 4 or more dedicated media studios",
        unlocked: stats.studiosVisited.length >= 4,
      },
      {
        id: "toy_master",
        icon: "🎛️",
        name: "Studio Tinkerer",
        desc: "Play with an interactive Studio Toy",
        unlocked: stats.toyInteractions >= 1,
      },
      {
        id: "roulette",
        icon: "🎰",
        name: "Lucky Spinner",
        desc: "Spin the Random Magic Tool roulette",
        unlocked: stats.rouletteSpins >= 1,
      },
    ],
    [stats]
  );

  useEffect(() => {
    let unlockedNew = false;
    badges.forEach((b) => {
      if (b.unlocked && !unlockedRef.current.has(b.id)) {
        unlockedRef.current.add(b.id);
        unlockedNew = true;
        pushToast(`Badge Unlocked: ${b.name}!`, b.desc, b.icon);
        sfx.playChime();
      }
    });
    if (unlockedNew) {
      setBadgePulse(true);
      const timer = setTimeout(() => setBadgePulse(false), 3500);
      return () => clearTimeout(timer);
    }
  }, [badges, pushToast]);

  const toggleDark = useCallback(() => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      document.documentElement.classList.toggle("light", !next);
      localStorage.setItem("ct-theme", next ? "dark" : "light");
      return next;
    });
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      sfx.enabled = next;
      localStorage.setItem("ct-sound", next ? "on" : "off");
      if (next) sfx.playPop(540);
      pushToast(
        next ? "Tactile UI Sound ON" : "UI Sound Muted",
        "Synthesized via Web Audio API",
        next ? "🔊" : "🔇"
      );
      return next;
    });
  }, [pushToast]);

  const persistStats = useCallback((updater: (s: PrivacyStats) => PrivacyStats) => {
    setStats((prev) => {
      const next = updater(prev);
      localStorage.setItem("ct-privacy-stats", JSON.stringify(next));
      return next;
    });
  }, []);

  const recordRun = useCallback(
    (filesCount: number, kbSaved = 0) => {
      persistStats((s) => ({
        ...s,
        filesProcessed: s.filesProcessed + filesCount,
        kbSaved: s.kbSaved + Math.max(0, kbSaved),
        uploadsAvoided: s.uploadsAvoided + filesCount,
      }));
    },
    [persistStats]
  );

  const recordToyInteraction = useCallback(() => {
    persistStats((s) => ({ ...s, toyInteractions: s.toyInteractions + 1 }));
  }, [persistStats]);

  const recordRouletteSpin = useCallback(() => {
    persistStats((s) => ({ ...s, rouletteSpins: s.rouletteSpins + 1 }));
  }, [persistStats]);

  const markStudioVisited = useCallback(
    (studioId: StudioId | "hub") => {
      if (studioId === "hub") return;
      persistStats((s) =>
        s.studiosVisited.includes(studioId)
          ? s
          : { ...s, studiosVisited: [...s.studiosVisited, studioId] }
      );
    },
    [persistStats]
  );

  const setThemeAccent = useCallback((studioId?: StudioId) => {
    setActiveStudioId(studioId);
    const root = document.documentElement;
    const studio = studioId ? getStudioById(studioId) : undefined;
    root.style.setProperty("--accent-1", studio?.accentHex ?? "#6366F1");
    root.style.setProperty("--accent-2", studio?.secondaryHex ?? "#818CF8");
    root.style.setProperty("--accent-rgb", studio?.rgb ?? "99, 102, 241");
    root.style.setProperty("--accent-2-rgb", studio?.rgb2 ?? "129, 140, 248");
  }, []);

  const openTool = useCallback((tool: ToolDefinition, files: File[] = []) => {
    setRoutedFiles(files);
    setActiveTool(tool);
  }, []);

  const closeTool = useCallback(() => {
    setActiveTool(null);
    setRoutedFiles([]);
  }, []);

  const unlockedCount = useMemo(() => badges.filter((b) => b.unlocked).length, [badges]);

  return (
    <StudioContext.Provider
      value={{
        dark,
        toggleDark,
        soundEnabled,
        toggleSound,
        stats,
        badges,
        unlockedCount,
        badgePulse,
        recordRun,
        recordToyInteraction,
        recordRouletteSpin,
        markStudioVisited,
        setThemeAccent,
        activeStudioId,
        passportOpen,
        setPassportOpen,
        toasts,
        pushToast,
        activeTool,
        routedFiles,
        openTool,
        closeTool,
      }}
    >
      {children}
    </StudioContext.Provider>
  );
}

export function useStudio() {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("useStudio must be used inside StudioProvider");
  return ctx;
}
