// Small synthesized sounds (no audio files): taps, chimes, a buzz for mistakes. Muted by the
// player's setting; the context starts on the first touch, as browsers require.
let ctx: AudioContext | null = null;
let muted = localStorage.getItem("sound.muted") === "1";

function ac(): AudioContext | null {
  if (muted) return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(m: boolean): void {
  muted = m;
  localStorage.setItem("sound.muted", m ? "1" : "0");
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, when = 0, slide = 0): void {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur: number, vol: number, when = 0, hp = 800): void {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + when;
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = c.createBufferSource();
  s.buffer = buf;
  const f = c.createBiquadFilter();
  f.type = "highpass";
  f.frequency.value = hp;
  const g = c.createGain();
  g.gain.value = vol;
  s.connect(f).connect(g).connect(c.destination);
  s.start(t);
}

export const sfx = {
  tap: () => tone(660, 0.06, "triangle", 0.12),
  soft: () => tone(440, 0.08, "sine", 0.1),
  good: () => {
    tone(660, 0.1, "triangle", 0.14);
    tone(990, 0.14, "triangle", 0.12, 0.08);
  },
  great: () => {
    tone(523, 0.1, "triangle", 0.14);
    tone(659, 0.1, "triangle", 0.14, 0.09);
    tone(784, 0.18, "triangle", 0.14, 0.18);
  },
  bad: () => tone(180, 0.22, "sawtooth", 0.1, 0, -60),
  coin: () => {
    tone(988, 0.07, "square", 0.06);
    tone(1319, 0.16, "square", 0.06, 0.06);
  },
  whoosh: () => noise(0.25, 0.08, 0, 1200),
  thud: () => tone(120, 0.12, "sine", 0.2, 0, -50),
  bell: () => {
    tone(1568, 0.6, "sine", 0.08);
    tone(2093, 0.5, "sine", 0.04, 0.01);
  },
  horn: () => {
    tone(196, 0.5, "sawtooth", 0.07);
    tone(247, 0.5, "sawtooth", 0.05);
  },
  whistle: () => tone(1800, 0.35, "sine", 0.08, 0, 300),
  tick: () => tone(1200, 0.03, "square", 0.04),
};

export function vibrate(ms = 15): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* ignore */
  }
}
