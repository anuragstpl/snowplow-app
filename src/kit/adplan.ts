// When a full-screen ad may appear: never in the first three finished days (or levels), then
// at most after every third one, and never twice within four minutes. Rewarded ads are always
// the player's choice and are not counted here.
import { showInterstitial } from "./native";

const KEY = "adplan.v1";
const MIN_GAP_MS = 4 * 60 * 1000;

interface State {
  finished: number;
  sinceLast: number;
  lastAt: number;
}

function load(): State {
  try {
    return { finished: 0, sinceLast: 0, lastAt: 0, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return { finished: 0, sinceLast: 0, lastAt: 0 };
  }
}

function save(s: State): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

/** Call when a day/level ends, before showing its results. */
export async function afterRound(): Promise<void> {
  const s = load();
  s.finished += 1;
  s.sinceLast += 1;
  const due = s.finished > 3 && s.sinceLast >= 3 && Date.now() - s.lastAt > MIN_GAP_MS;
  if (due) {
    const shown = await showInterstitial();
    if (shown) {
      s.sinceLast = 0;
      s.lastAt = Date.now();
    }
  }
  save(s);
}
