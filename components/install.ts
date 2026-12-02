"use client";

import { useEffect, useState } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/**
 * The browser's install offer, caught once for the whole app so both the
 * header button and the notifications prompt can use it. The automatic
 * install banner is suppressed — installing only starts from a button tap.
 */
let deferred: BeforeInstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

/**
 * Remembered on this device once the app has been installed or opened as an
 * installed app, so the install button stays hidden when the same person later
 * opens the site in an ordinary browser tab.
 */
const INSTALLED_KEY = "apt-installed";
function rememberInstalled(on: boolean) {
  try {
    if (on) localStorage.setItem(INSTALLED_KEY, "1");
    else localStorage.removeItem(INSTALLED_KEY);
  } catch {
    /* storage unavailable */
  }
}
function rememberedInstalled(): boolean {
  try {
    return localStorage.getItem(INSTALLED_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Chrome, Edge and Samsung Internet announce when the app can be installed
 * (the beforeinstallprompt event) — and never announce it once it is installed.
 */
function browserAnnouncesInstall(): boolean {
  return typeof window !== "undefined" && "onbeforeinstallprompt" in window;
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    rememberInstalled(false); // the browser says it isn't installed (e.g. it was uninstalled)
    emit();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    installedNow = true;
    rememberInstalled(true);
    emit();
  });
}

export function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  // iPadOS reports itself as a Mac; touch support gives it away.
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  const modes = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"];
  return modes.some((m) => window.matchMedia(`(display-mode: ${m})`).matches) || nav.standalone === true;
}

export function useInstall() {
  const [, rerender] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const f = () => rerender((x) => x + 1);
    listeners.add(f);
    if (isStandalone()) rememberInstalled(true);
    setReady(true);
    return () => {
      listeners.delete(f);
    };
  }, []);
  const standalone = ready && (installedNow || isStandalone());
  return {
    /** false until mounted (avoids a server/browser mismatch) */
    ready,
    standalone,
    /**
     * Whether to offer installing at all. In Chrome / Edge / Samsung Internet only
     * when the browser says the app can be installed (it never does once it is);
     * in Safari and Firefox, which never say, unless this device already has it.
     */
    showInstall: ready && !standalone && (deferred ? true : !browserAnnouncesInstall() && !rememberedInstalled()),
    ios: ready && isIos(),
    /** The browser offers its own install dialog (Chrome, Edge, Samsung Internet). */
    canPrompt: ready && !!deferred,
    /** Opens the browser's install dialog. Returns true if the person installed. */
    prompt: async (): Promise<boolean> => {
      const d = deferred;
      if (!d) return false;
      await d.prompt();
      const choice = await d.userChoice.catch(() => ({ outcome: "dismissed" as const }));
      deferred = null;
      emit();
      return choice.outcome === "accepted";
    },
  };
}
