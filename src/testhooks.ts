// Hooks for the emulator smoke test and store screenshots.
import { core } from "./kit/core";
import { go, wait } from "./kit/ui";
import { titleScreen } from "./screens";

type W = Window & Record<string, any>;
async function until(f: () => boolean, ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (f()) return true;
    await wait(100);
  }
  return false;
}
const text = () => (document.querySelector("#app .screen") as HTMLElement | null)?.innerText.slice(0, 400) ?? "";

export function installTestHooks(): void {
  const w = window as W;
  w.__g = {
    core,
    text,
    go: { title: () => go(titleScreen()) },
    /** Starts tonight; `stop` = "map" (just the map), "plan" (autopilot plan, not driven), or drives it. */
    async autoNight(stop = "", extra = true, driveMs = 0) {
      w.__night = null;
      go(titleScreen());
      await until(() => !!document.querySelector("#btn-start"));
      (document.querySelector("#btn-start") as HTMLElement).click();
      if (!(await until(() => !!w.__night))) return "no night";
      if (stop === "map") return text();
      const n = w.__night.auto(extra);
      if (stop === "plan") return `planned ${n} streets`;
      (document.querySelector("#btn-drive") as HTMLElement).click();
      if (driveMs > 0) {
        await wait(driveMs);
        return JSON.stringify(w.__night.state());
      }
      if (!(await until(() => !!document.querySelector("#btn-next"), 60000))) return "no results: " + text();
      await wait(600);
      return text();
    },
  };
}
