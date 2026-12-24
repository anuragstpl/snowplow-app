// Thin wrappers around the mobilekit plugin, so the screens also run in a plain browser.
import { addPluginListener, invoke, isTauri } from "@tauri-apps/api/core";
import { adUnits } from "./ads";

export const inApp = isTauri();
const ua = navigator.userAgent;
export const platform: "android" | "ios" | "desktop" = /Android/i.test(ua)
  ? "android"
  : /iPhone|iPad|iPod/i.test(ua)
    ? "ios"
    : "desktop";
export const onMobile = inApp && platform !== "desktop";
const units = adUnits(platform === "ios" ? "ios" : "android");

export interface Layout {
  top: number;
  bottom: number;
  banner: number;
}

export function kit<T = void>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!onMobile) return Promise.reject(new Error("mobile only"));
  return invoke<T>(`plugin:mobilekit|${cmd}`, args);
}

function apply(l: Layout): void {
  const s = document.documentElement.style;
  s.setProperty("--top", `${l.top}px`);
  s.setProperty("--bottom", `${l.bottom}px`);
  s.setProperty("--banner", `${l.banner}px`);
  window.dispatchEvent(new Event("resize"));
}

let bannerColor = "#000000";
let bannerWanted = false;
let bannerShowing = false;
let adsReady = { rewarded: false, interstitial: false };
const readyListeners: Array<() => void> = [];

/** Safe-area insets, bar style, ad preloading. Call once at start. */
export async function setupChrome(color: string, darkBars: boolean): Promise<void> {
  bannerColor = color;
  if (!onMobile) {
    document.documentElement.classList.add("browser");
    return;
  }
  document.documentElement.style.setProperty("--banner", "0px");
  await addPluginListener<Layout>("mobilekit", "layout", apply).catch((e) => console.warn("layout listener", e));
  await addPluginListener<typeof adsReady>("mobilekit", "ads", (r) => {
    adsReady = r;
    readyListeners.forEach((f) => f());
  }).catch(() => {});
  apply(await kit<Layout>("get_layout"));
  await kit("set_system_bars", { dark: darkBars }).catch(() => {});
  kit<typeof adsReady>("preload_ads", { rewarded: units.rewarded, interstitial: units.interstitial })
    .then((r) => (adsReady = r))
    .catch((e) => console.warn("preload ads", e));
}

/** The bottom banner: shown on menu and results screens, never during play. */
export async function banner(on: boolean, color?: string): Promise<void> {
  if (color) bannerColor = color;
  bannerWanted = on;
  if (!onMobile) return;
  try {
    if (on) {
      apply(await kit<Layout>("show_banner", { adUnitId: units.banner, background: bannerColor }));
      bannerShowing = true;
    } else if (bannerShowing) {
      apply(await kit<Layout>("hide_banner"));
      bannerShowing = false;
    }
  } catch (e) {
    console.warn("banner", e);
  }
}

export function bannerIsWanted(): boolean {
  return bannerWanted;
}

export function setBars(dark: boolean): void {
  kit("set_system_bars", { dark }).catch(() => {});
}

/** Whether a rewarded ad can be shown right now (browser: always, as a stand-in). */
export function rewardedReady(): boolean {
  return onMobile ? adsReady.rewarded : true;
}

export function onAdsReady(f: () => void): void {
  readyListeners.push(f);
}

export async function refreshAds(): Promise<void> {
  if (!onMobile) return;
  adsReady = await kit<typeof adsReady>("ads_status").catch(() => adsReady);
}

/** Shows a rewarded ad. Resolves true only if the player watched it to the end. */
export async function showRewarded(): Promise<boolean> {
  if (!onMobile) {
    await new Promise((r) => setTimeout(r, 400));
    return true;
  }
  try {
    const r = await kit<{ earned: boolean }>("show_rewarded");
    adsReady.rewarded = false;
    return !!r.earned;
  } catch {
    return false;
  } finally {
    refreshAds();
  }
}

export async function showInterstitial(): Promise<boolean> {
  if (!onMobile) return false;
  try {
    const r = await kit<{ shown: boolean }>("show_interstitial");
    return !!r.shown;
  } catch {
    return false;
  } finally {
    refreshAds();
  }
}

export function keepAwake(on: boolean): void {
  kit("keep_awake", { on }).catch(() => {});
}

/** Ask Google Play / the App Store for its rating card. The store decides whether it shows. */
export function requestReview(): void {
  kit("request_review").catch(() => {});
}
