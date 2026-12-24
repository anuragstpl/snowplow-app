// Snowplow Night: title, the night (drag a route through town, salt streets, drive it), the
// morning report with the garage, the garage screen, settings.
import titleSvg from "./title.svg.txt?raw";
import { afterRound } from "./kit/adplan";
import { core } from "./kit/core";
import { icon } from "./kit/icons";
import { Stage, rr } from "./kit/loop";
import { keepAwake, rewardedReady, showRewarded } from "./kit/native";
import { askIfDue, noteGoodMoment } from "./kit/review";
import { settingsScreen } from "./kit/settings";
import { sfx, vibrate } from "./kit/sound";
import { go, h, sheet, svg, toast, wait, type Screen } from "./kit/ui";

interface Place {
  name: string;
  a: number;
  b: number;
  by: number;
}
interface Night {
  night: number;
  town: string;
  weather: string;
  cols: number;
  rows: number;
  edges: Array<[number, number]>;
  depot: number;
  places: Place[];
  fuel: number;
  salt: number;
  per_street: number;
  refill_before: number | null;
  start: number;
  dawn: number;
}
interface Upgrade {
  id: string;
  name: string;
  note: string;
  level: number;
  max: number;
  cost: number | null;
}
interface State {
  night: number;
  town: string;
  weather: string;
  coins: number;
  bestCleared: number;
  fullTank: boolean;
  upgrades: Upgrade[];
}
interface Goal {
  name: string;
  by: number;
  at: number | null;
  ok: boolean;
  filled: boolean;
}
interface Drive {
  night: number;
  town: string;
  timeline: Array<{ a: number; b: number; t: number }>;
  goals: Goal[];
  cleared: number;
  home: boolean;
  homeAt: number;
  passed: boolean;
  coins: number;
  totalCoins: number;
  headline: string;
  sub: string;
  next: string;
  nextTown: string;
}

const err = (e: unknown) => toast(String((e as Error).message || e));
const clock = (m: number) => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, "0")}`;
const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
const UP_COLORS: Record<string, string> = { blade: "#F5C45C", spreader: "#9CC4E8", tank: "#7FD6A8" };

// ---- Title -----------------------------------------------------------------------------

export function titleScreen(): Screen {
  let root: HTMLElement;
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen", style: { paddingTop: "0" } });
      return root;
    },
    async mounted() {
      const st = await core<State>("state").catch(() => null);
      root.append(
        h("div", { class: "title-art", style: { position: "relative" } }, svg(titleSvg), h("button", { class: "icon-btn", "aria-label": "Settings", html: icon.gear, style: { position: "absolute", right: "16px", top: "calc(var(--top) + 12px)" }, onclick: () => go(settings()) })),
        h("h1", { class: "big-title", style: { marginTop: "14px" }, html: "Snowplow<em>Night</em>" }),
        h("p", { class: "muted", style: { fontSize: "16.5px", marginTop: "8px" } }, "The town wakes at six. Plan your route, clear the roads that matter most, and be home before dawn."),
        h("div", { class: "spacer" }),
        h("div", { class: "col" }, h("button", { class: "btn primary wide", id: "btn-start", onclick: () => (sfx.tap(), startNight()) }, `Start the night · ${st?.town ?? "Pinecrest"}`), h("button", { class: "btn wide", onclick: () => go(garageScreen()) }, `Garage and upgrades${st ? ` · ${st.coins} coins` : ""}`)),
      );
    },
    back: () => false,
  };
}

function settings(): Screen {
  return settingsScreen({
    about: "Snowplow Night is a game about planning a snowplow's route through a small town before morning. It is free and shows ads from Google AdMob.",
    privacy: "anuragstpl.github.io/snowplow/privacy",
    onReset: async () => void (await core("reset")),
    back: () => go(titleScreen()),
    backIcon: icon.back,
  });
}

async function startNight(): Promise<void> {
  try {
    go(nightScreen(await core<Night>("start")));
  } catch (e) {
    err(e);
  }
}

// ---- The night -------------------------------------------------------------------------

export function nightScreen(n: Night): Screen {
  const N = n.cols * n.rows;
  const streets = new Set(n.edges.map(([a, b]) => key(a, b)));
  const nbr: number[][] = Array.from({ length: N }, () => []);
  for (const [a, b] of n.edges) (nbr[a].push(b), nbr[b].push(a));
  let route = [n.depot];
  let salt = new Set<string>();
  let saltMode = false;
  let driving = false;
  let driveIdx = 0;
  let driveT = 0;
  const cleared = new Map<string, number>();
  let refilled = false;
  let drawing = false;
  let stage: Stage;
  const els: Record<string, HTMLElement> = {};
  const placeKeys = new Map(n.places.map((p) => [key(p.a, p.b), p]));

  const geo = () => {
    const mx = 34;
    const myTop = 30;
    const myBot = 46;
    const gx = (stage.w - 2 * mx) / (n.cols - 1);
    const gy = (stage.h - myTop - myBot) / (n.rows - 1);
    const pos = (i: number) => ({ x: mx + (i % n.cols) * gx, y: myTop + Math.floor(i / n.cols) * gy });
    const sw = Math.max(12, Math.min(22, Math.min(gx, gy) * 0.2));
    return { gx, gy, pos, sw };
  };
  const used = () => route.length - 1;
  const endTime = () => n.start + used() * n.per_street;
  const firstAt = (k: string) => {
    for (let i = 1; i < route.length; i++) if (key(route[i - 1], route[i]) === k) return n.start + i * n.per_street;
    return null;
  };
  const lastAt = (k: string) => {
    let t: number | null = null;
    for (let i = 1; i < route.length; i++) if (key(route[i - 1], route[i]) === k) t = n.start + i * n.per_street;
    return t;
  };
  const onRoute = (k: string) => lastAt(k) !== null;

  // -- planning input
  const nearestNode = (x: number, y: number) => {
    const g = geo();
    let best = -1;
    let bd = 1e9;
    for (let i = 0; i < N; i++) {
      const p = g.pos(i);
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) ((bd = d), (best = i));
    }
    return bd < Math.min(g.gx, g.gy) * 0.42 ? best : -1;
  };
  const extend = (node: number) => {
    const last = route[route.length - 1];
    if (node < 0 || node === last) return;
    if (route.length > 1 && node === route[route.length - 2]) {
      const k = key(last, node);
      route.pop();
      if (!onRoute(k)) salt.delete(k);
      sfx.soft();
      update();
      return;
    }
    if (!streets.has(key(last, node))) return;
    if (used() >= n.fuel) {
      if (!els.fuelWarned) toast("Out of fuel. Head back or undo a street.");
      els.fuelWarned = document.createElement("i");
      return;
    }
    if (endTime() + n.per_street > n.dawn) return toast("That would run past six");
    route.push(node);
    sfx.tick();
    els.hint.style.opacity = "0";
    update();
  };
  const down = (e: PointerEvent) => {
    if (driving) return;
    const p = stage.at(e);
    if (saltMode) {
      const g = geo();
      let best: string | null = null;
      let bd = 1e9;
      for (let i = 1; i < route.length; i++) {
        const a = g.pos(route[i - 1]);
        const b = g.pos(route[i]);
        const d = Math.hypot((a.x + b.x) / 2 - p.x, (a.y + b.y) / 2 - p.y);
        if (d < bd) ((bd = d), (best = key(route[i - 1], route[i])));
      }
      if (!best || bd > Math.min(g.gx, g.gy) * 0.6) return toast("Tap a street on your route");
      if (salt.has(best)) salt.delete(best);
      else if (salt.size >= n.salt) return toast("No salt left");
      else salt.add(best);
      sfx.soft();
      update();
      return;
    }
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    drawing = true;
    extend(nearestNode(p.x, p.y));
  };
  const move = (e: PointerEvent) => {
    if (!drawing || driving) return;
    const p = stage.at(e);
    extend(nearestNode(p.x, p.y));
  };
  const up = () => (drawing = false);

  // -- HUD
  const goalState = (p: Place): [string, string] => {
    const k = key(p.a, p.b);
    if (driving) {
      const t = cleared.get(k);
      if (t == null) return [driveT > p.by ? "Missed" : `By ${clock(p.by)}`, driveT > p.by ? "#F28B6B" : ""];
      return t <= p.by ? ["Cleared", "#7FD6A8"] : ["Late", "#F28B6B"];
    }
    const at = firstAt(k);
    if (at == null) return [`By ${clock(p.by)}`, ""];
    if (at > p.by) return [`Late · ${clock(at)}`, "#F28B6B"];
    const last = lastAt(k)!;
    if (n.refill_before && last < n.refill_before && !salt.has(k)) return ["Needs salt", "#9CC4E8"];
    return [`Planned ${clock(at)}`, "#7FD6A8"];
  };
  const update = () => {
    const t = driving ? driveT : endTime();
    els.time.innerHTML = `${clock(t)} AM <small style="font-size:14px;font-weight:600;color:var(--muted)">to 6:00</small>`;
    const left = n.fuel - (driving ? driveIdx : used());
    (els.fuelbar.firstChild as HTMLElement).style.width = `${(100 * left) / n.fuel}%`;
    els.fueltext.textContent = `Fuel ${left}/${n.fuel}`;
    els.goals.replaceChildren(
      ...n.places.map((p) => {
        const [s, col] = goalState(p);
        return h("div", { class: "goal", style: col ? { borderColor: col } : {} }, h("b", {}, p.name), h("span", { style: col ? { color: col } : {} }, s));
      }),
    );
    (els.salt as HTMLButtonElement).textContent = `Salt (${n.salt - salt.size})`;
    els.salt.classList.toggle("on", saltMode);
    const home = route.length > 1 && route[route.length - 1] === n.depot;
    const btn = els.drive as HTMLButtonElement;
    btn.disabled = driving || !home;
    btn.textContent = driving ? "Plowing…" : home ? "Drive the route" : route.length > 1 ? "End at the depot" : "Drive the route";
    (els.undo as HTMLButtonElement).disabled = driving || route.length < 2;
    (els.salt as HTMLButtonElement).disabled = driving;
    draw();
  };

  // -- drawing
  const draw = () => {
    if (!stage) return;
    const c = stage.ctx;
    const g = geo();
    c.clearRect(0, 0, stage.w, stage.h);
    c.fillStyle = "#DDE5F0";
    c.fillRect(0, 0, stage.w, stage.h);
    // blocks between the streets
    c.fillStyle = "#C9D4E5";
    for (let r = 0; r < n.rows - 1; r++)
      for (let col = 0; col < n.cols - 1; col++) {
        const p = g.pos(r * n.cols + col);
        rr(c, p.x + g.sw * 0.9, p.y + g.sw * 0.9, g.gx - g.sw * 1.8, g.gy - g.sw * 1.8, 8);
        c.fill();
      }
    // closed streets become a strip of park
    for (let i = 0; i < N; i++)
      for (const j of [i + 1, i + n.cols]) {
        const sameRow = j === i + 1 && Math.floor(j / n.cols) === Math.floor(i / n.cols);
        const below = j === i + n.cols && j < N;
        if (!(sameRow || below) || streets.has(key(i, j))) continue;
        const a = g.pos(i);
        const b = g.pos(j);
        c.fillStyle = "#B9CDB4";
        if (sameRow) c.fillRect(a.x + g.sw * 0.9, a.y - g.sw * 0.9, g.gx - g.sw * 1.8, g.sw * 1.8);
        else c.fillRect(a.x - g.sw * 0.9, a.y + g.sw * 0.9, g.sw * 1.8, g.gy - g.sw * 1.8);
        c.fillStyle = "#6E9B76";
        c.beginPath();
        c.arc((a.x + b.x) / 2, (a.y + b.y) / 2, g.sw * 0.55, 0, Math.PI * 2);
        c.fill();
      }
    // streets
    c.lineCap = "round";
    for (const [a, b] of n.edges) {
      const k = key(a, b);
      const pa = g.pos(a);
      const pb = g.pos(b);
      const clear = driving && cleared.has(k);
      c.strokeStyle = clear ? "#4A5878" : "#F7FAFD";
      c.lineWidth = g.sw;
      c.beginPath();
      c.moveTo(pa.x, pa.y);
      c.lineTo(pb.x, pb.y);
      c.stroke();
      if (placeKeys.has(k)) {
        const p = placeKeys.get(k)!;
        const done = driving && cleared.has(k);
        c.fillStyle = done ? "#7FD6A8" : "#F5A623";
        star(c, (pa.x + pb.x) / 2, (pa.y + pb.y) / 2, g.sw * 0.55);
        sign(c, g, a, b, p.name, `by ${clock(p.by)}`);
      }
    }
    // the planned route
    if (!driving && route.length > 1) {
      c.strokeStyle = "#F5A623";
      c.lineWidth = Math.max(4, g.sw * 0.32);
      c.setLineDash([10, 7]);
      c.beginPath();
      route.forEach((i, k) => {
        const p = g.pos(i);
        if (k) c.lineTo(p.x, p.y);
        else c.moveTo(p.x, p.y);
      });
      c.stroke();
      c.setLineDash([]);
    }
    // salt
    for (const k of salt) {
      const [a, b] = k.split("-").map(Number);
      const pa = g.pos(a);
      const pb = g.pos(b);
      c.fillStyle = "#3B82C4";
      for (let s = 0.2; s < 0.85; s += 0.2) {
        c.beginPath();
        c.arc(pa.x + (pb.x - pa.x) * s + 5, pa.y + (pb.y - pa.y) * s + 5, 3, 0, Math.PI * 2);
        c.fill();
      }
    }
    // depot
    const d = g.pos(n.depot);
    c.fillStyle = "#2A3B5E";
    rr(c, d.x - 34, d.y + g.sw * 0.7, 68, 22, 5);
    c.fill();
    c.fillStyle = "#fff";
    c.font = `700 11px "Sora", sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("DEPOT", d.x, d.y + g.sw * 0.7 + 11);
    // the plow
    let px: number;
    let py: number;
    let ang = -Math.PI / 2;
    if (driving && driveIdx < plan.length) {
      const seg = plan[driveIdx];
      const a = g.pos(seg.a);
      const b = g.pos(seg.b);
      px = a.x + (b.x - a.x) * segT;
      py = a.y + (b.y - a.y) * segT;
      ang = Math.atan2(b.y - a.y, b.x - a.x);
    } else {
      const last = route[route.length - 1];
      const p = g.pos(last);
      px = p.x;
      py = p.y;
      if (route.length > 1) {
        const q = g.pos(route[route.length - 2]);
        ang = Math.atan2(p.y - q.y, p.x - q.x);
      }
    }
    c.save();
    c.translate(px, py);
    c.rotate(ang);
    c.fillStyle = "#F07C1B";
    rr(c, -12, -9, 22, 18, 4);
    c.fill();
    c.fillStyle = "#FFE7A8";
    c.fillRect(11, -12, 5, 24);
    c.fillStyle = "#16233D";
    c.fillRect(-6, -6, 8, 12);
    c.restore();
    if (driving) {
      c.fillStyle = "rgba(255,255,255,0.9)";
      for (let k = 0; k < 6; k++) {
        const a = ang + Math.PI / 2 + (Math.random() - 0.5) * 1.2 * (k % 2 ? 1 : -1);
        c.beginPath();
        c.arc(px + Math.cos(a) * (12 + Math.random() * 10), py + Math.sin(a) * (12 + Math.random() * 10), 2.5, 0, Math.PI * 2);
        c.fill();
      }
    }
  };
  const star = (c: CanvasRenderingContext2D, x: number, y: number, r: number) => {
    c.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const rad = k % 2 ? r * 0.45 : r;
      c.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    }
    c.closePath();
    c.fill();
    c.strokeStyle = "#16233D";
    c.lineWidth = 1.5;
    c.stroke();
  };
  const sign = (c: CanvasRenderingContext2D, g: ReturnType<typeof geo>, a: number, b: number, name: string, by: string) => {
    const pa = g.pos(a);
    const pb = g.pos(b);
    const horiz = Math.abs(pa.y - pb.y) < 1;
    const mx = (pa.x + pb.x) / 2;
    const my = (pa.y + pb.y) / 2;
    c.font = `700 11px "Sora", sans-serif`;
    const w = Math.max(c.measureText(name).width, 44) + 14;
    const hh = 32;
    let x = horiz ? mx - w / 2 : mx + g.sw * 0.9 + 4;
    let y = horiz ? my - g.sw * 0.9 - hh - 4 : my - hh / 2;
    if (horiz && Math.floor(a / n.cols) === 0) y = my + g.sw * 0.9 + 4;
    if (!horiz && x + w > stage.w - 4) x = mx - g.sw * 0.9 - 4 - w;
    x = Math.max(4, Math.min(stage.w - w - 4, x));
    c.fillStyle = "#FFFFFF";
    c.strokeStyle = name === "Hospital" ? "#E0485A" : name === "School" ? "#3B82C4" : name === "Buses" ? "#1FA68A" : "#7A5AB8";
    c.lineWidth = 2;
    rr(c, x, y, w, hh, 6);
    c.fill();
    c.stroke();
    c.fillStyle = "#16233D";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(name, x + w / 2, y + 11);
    c.font = `600 10px "Sora", sans-serif`;
    c.fillStyle = "#5A6A88";
    c.fillText(by, x + w / 2, y + 23);
  };

  // -- driving
  let plan: Array<{ a: number; b: number; t: number }> = [];
  let segT = 0;
  const drive = async () => {
    if (driving) return;
    let res: Drive;
    try {
      res = await core<Drive>("drive", { route, salt: [...salt].map((k) => k.split("-").map(Number)) });
    } catch (e) {
      return err(e);
    }
    driving = true;
    saltMode = false;
    els.hint.style.opacity = "0";
    plan = res.timeline;
    keepAwake(true);
    sfx.horn();
    update();
    const perSeg = Math.max(0.16, Math.min(0.34, 7 / plan.length));
    for (driveIdx = 0; driveIdx < plan.length; driveIdx++) {
      const seg = plan[driveIdx];
      const t0 = performance.now();
      while (true) {
        segT = Math.min(1, (performance.now() - t0) / (perSeg * 1000));
        draw();
        if (segT >= 1) break;
        await new Promise((r) => requestAnimationFrame(r));
      }
      cleared.set(key(seg.a, seg.b), seg.t);
      driveT = seg.t;
      const p = placeKeys.get(key(seg.a, seg.b));
      if (p && !cleared.has(`seen-${p.name}`)) {
        cleared.set(`seen-${p.name}`, 0);
        if (seg.t <= p.by) (sfx.good(), vibrate(12));
        else sfx.bad();
      }
      if (n.refill_before && !refilled && seg.t >= n.refill_before) refill();
      update();
    }
    if (n.refill_before && !refilled) refill();
    driveT = res.homeAt;
    update();
    await wait(700);
    keepAwake(false);
    await afterRound();
    go(resultsScreen(res));
  };
  const refill = () => {
    refilled = true;
    let any = false;
    for (const [k, t] of [...cleared]) {
      if (k.startsWith("seen-")) continue;
      if (t < n.refill_before! && !salt.has(k)) (cleared.delete(k), (any = true));
    }
    if (any) toast(`Snow filled in the unsalted streets cleared before ${clock(n.refill_before!)}`);
  };

  const leave = () => {
    if (driving) return true;
    void sheet(h("div", { class: "col" }, h("h2", {}, "Leave the plow?"), h("p", { class: "muted" }, "Your plan is dropped. Tonight starts again next time.")), [
      { label: "Keep planning", value: "stay", kind: "primary" },
      { label: "Start over", value: "clear" },
      { label: "Back to the garage", value: "stop" },
    ]).then((v) => {
      if (v === "stop") go(titleScreen());
      else if (v === "clear") {
        route = [n.depot];
        salt = new Set();
        update();
      }
    });
    return true;
  };

  return {
    banner: false,
    render() {
      els.time = h("div", { style: { fontSize: "24px", fontWeight: "700", lineHeight: "1.1" } });
      els.fuelbar = h("div", { class: "timebar" }, h("i", { style: { width: "100%" } }));
      els.fueltext = h("div", {}, "Fuel");
      els.goals = h("div", { class: "goals" });
      const heavy = n.refill_before ? `${n.weather}: streets cleared before ${clock(n.refill_before)} fill in again unless salted` : "Drag from the plow to plan the route";
      els.hint = h("div", { class: "hint" }, n.night === 1 ? "Drag from the plow, street by street, and end back at the depot" : heavy);
      els.undo = h("button", { class: "btn", style: { flex: "0 0 auto", padding: "0 14px" }, onclick: () => extend(route.length > 1 ? route[route.length - 2] : -1) }, "Undo");
      els.salt = h("button", { class: "btn salt", style: { flex: "0 0 auto", padding: "0 14px" }, onclick: () => ((saltMode = !saltMode), saltMode && toast("Tap a street on your route to salt it"), update()) }, "Salt");
      els.drive = h("button", { class: "btn primary grow", id: "btn-drive", onclick: () => void drive() }, "Drive the route");
      return h(
        "div",
        { class: "screen play" },
        h(
          "div",
          { class: "hud" },
          h("button", { class: "icon-btn", "aria-label": "Pause", html: icon.pause, onclick: leave }),
          h("div", { class: "grow" }, h("div", { class: "eyebrow" }, `${n.town} · ${n.weather}`.toUpperCase()), els.time),
          h("div", { class: "fuel" }, els.fueltext, els.fuelbar),
        ),
        h("div", { class: "town", onpointerdown: down, onpointermove: move, onpointerup: up, onpointercancel: up }, h("canvas", { "aria-label": "Map of the town" }), els.hint),
        els.goals,
        h("div", { class: "actions" }, els.undo, els.salt, els.drive),
      );
    },
    mounted(root) {
      stage = new Stage(root.querySelector("canvas")!, () => draw());
      update();
      setTimeout(() => (els.hint.style.opacity = "0"), 7000);
      (window as unknown as Record<string, unknown>).__night = {
        state: () => ({ route: route.length - 1, fuel: n.fuel, salt: salt.size, driving }),
        // autopilot: each priority road in deadline order by the shortest way, then extra
        // streets while the fuel lasts, then home; salt the priority roads
        auto: (extra = true) => {
          const bfs = (s: number) => {
            const dist = new Array(N).fill(-1);
            const prev = new Array(N).fill(-1);
            dist[s] = 0;
            const q = [s];
            while (q.length) {
              const u = q.shift()!;
              for (const v of nbr[u]) if (dist[v] < 0) ((dist[v] = dist[u] + 1), (prev[v] = u), q.push(v));
            }
            return { dist, prev };
          };
          const pathTo = (prev: number[], s: number, t: number) => {
            const out = [t];
            while (out[0] !== s) out.unshift(prev[out[0]]);
            return out;
          };
          let r = [n.depot];
          const done = new Set<string>();
          const goTo = (t: number) => {
            const cur = r[r.length - 1];
            const p = pathTo(bfs(cur).prev, cur, t);
            for (let i = 1; i < p.length; i++) (done.add(key(p[i - 1], p[i])), r.push(p[i]));
          };
          for (const p of n.places) {
            const cur = r[r.length - 1];
            const { dist } = bfs(cur);
            const [x, y] = dist[p.a] <= dist[p.b] ? [p.a, p.b] : [p.b, p.a];
            goTo(x);
            r.push(y);
            done.add(key(x, y));
          }
          const homeDist = (i: number) => bfs(i).dist[n.depot];
          if (extra) {
            let guard = 0;
            while (guard++ < 60) {
              const cur = r[r.length - 1];
              const step = nbr[cur].find((v) => !done.has(key(cur, v)) && r.length + homeDist(v) <= n.fuel && n.start + (r.length + homeDist(v)) * n.per_street <= n.dawn);
              if (step === undefined) break;
              r.push(step);
              done.add(key(cur, step));
            }
          }
          goTo(n.depot);
          route = r.slice(0, n.fuel + 1);
          els.hint.style.opacity = "0";
          salt = new Set(n.places.slice(0, n.salt).map((p) => key(p.a, p.b)));
          update();
          return route.length - 1;
        },
      };
    },
    back: leave,
  };
}

// ---- Results and garage ----------------------------------------------------------------

function stat(v: string | number, label: string) {
  return h("div", { class: "stat" }, h("b", {}, String(v)), h("span", {}, label));
}

function upgradeList(st: State, after: () => void): HTMLElement {
  return h(
    "div",
    { class: "list" },
    st.upgrades.map((u) =>
      h(
        "div",
        { class: "item" },
        h("div", { class: "avatar", style: { background: UP_COLORS[u.id], color: "#16233D" } }, u.name[0]),
        h("div", { class: "grow" }, h("b", {}, u.name), h("div", { class: "muted", style: { fontSize: "13px" } }, u.note)),
        u.cost == null
          ? h("span", { class: "chip" }, "Fitted")
          : h(
              "button",
              {
                class: "btn",
                style: { minHeight: "42px", padding: "0 12px" },
                disabled: st.coins < u.cost ? true : undefined,
                onclick: async () => {
                  try {
                    await core("upgrade", { id: u.id });
                    sfx.coin();
                    after();
                  } catch (e) {
                    err(e);
                  }
                },
              },
              String(u.cost),
            ),
      ),
    ),
  );
}

export function resultsScreen(r: Drive): Screen {
  let root: HTMLElement;
  let tank = false;
  const draw = async () => {
    const st = await core<State>("state");
    const btnTank = h("button", {
      class: "btn reward wide",
      html: `${icon.ad} Watch an ad: full tank tonight`,
      onclick: async () => {
        if (!rewardedReady()) return toast("No ad is ready yet. Try again in a moment.");
        if (await showRewarded()) {
          try {
            await core("full_tank");
            tank = true;
            sfx.coin();
            toast("Tank filled: four more streets tonight");
            void draw();
          } catch (e) {
            err(e);
          }
        }
      },
    });
    root.replaceChildren(
      h("div", { class: "dawn" }, h("div", { class: "eyebrow" }, `6:00 AM · ${r.town} wakes up`), h("h1", {}, r.headline), h("p", {}, r.sub)),
      h("div", { class: "stats", style: { marginTop: "12px" } }, stat(`${r.cleared}%`, "roads cleared"), stat(r.home ? clock(r.homeAt) : "—", "home by"), stat(`+${r.coins}`, "coins")),
      h("h3", { style: { margin: "14px 0 8px" } }, `Garage · ${st.coins} coins`),
      upgradeList(st, () => void draw()),
      h("div", { class: "spacer" }),
      h("div", { class: "col" }, tank || st.fullTank ? "" : btnTank, h("button", { class: "btn primary wide", id: "btn-next", onclick: () => startNight() }, r.passed ? r.next : "Try tonight again"), h("button", { class: "btn wide", onclick: () => go(titleScreen()) }, "Back to the depot")),
    );
  };
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen" });
      return root;
    },
    mounted() {
      void draw();
      if (r.passed) {
        sfx.great();
        if (r.cleared >= 80) noteGoodMoment();
        askIfDue(5);
      }
    },
    back: () => (go(titleScreen()), true),
  };
}

export function garageScreen(): Screen {
  let root: HTMLElement;
  const draw = async () => {
    const st = await core<State>("state");
    root.replaceChildren(
      h("div", { class: "row", style: { marginBottom: "12px" } }, h("button", { class: "icon-btn", "aria-label": "Back", html: icon.back, onclick: () => go(titleScreen()) }), h("h2", { class: "grow" }, "Garage"), h("span", { class: "pill" }, `${st.coins} coins`)),
      h("div", { class: "card" }, h("div", { class: "eyebrow" }, `Night ${st.night}`), h("h2", { style: { marginTop: "4px" } }, st.town), h("p", { class: "muted" }, `Tonight: ${st.weather.toLowerCase()}. Best night so far: ${st.bestCleared}% of roads cleared.`)),
      h("h3", { style: { margin: "14px 0 8px" } }, "Upgrades"),
      upgradeList(st, () => void draw()),
      h("div", { class: "card", style: { marginTop: "14px" } }, h("b", {}, "How it works"), h("p", { class: "muted", style: { margin: "4px 0 0" } }, "Drag from the plow to plan a route, street by street, and finish at the depot. Each sign shows when its road must be clear. Every street uses fuel. On heavy snow nights, salt the streets you clear early or the snow fills them in.")),
    );
  };
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen" });
      return root;
    },
    mounted: () => void draw(),
    back: () => (go(titleScreen()), true),
  };
}
