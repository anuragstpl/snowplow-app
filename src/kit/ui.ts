// DOM helpers and a tiny screen router shared by the games.
export type Child = Node | string | number | null | undefined | false | Child[];

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = String(v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "html") el.innerHTML = String(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  append(el, children);
  return el;
}

function append(el: Element, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function svg(markup: string): HTMLElement {
  const d = document.createElement("div");
  d.className = "art";
  d.innerHTML = markup;
  return d;
}

export interface Screen {
  /** Builds the screen's content. */
  render(): HTMLElement;
  /** Whether the bottom banner may show on this screen. */
  banner: boolean;
  /** Called after it is on the page. */
  mounted?(root: HTMLElement): void;
  /** Called before it leaves. */
  leave?(): void;
  /** Android back button / gesture. Return true if handled. */
  back?(): boolean;
}

let current: Screen | null = null;
let onChange: ((s: Screen) => void) | null = null;

export function onScreenChange(f: (s: Screen) => void): void {
  onChange = f;
}

export function go(s: Screen): void {
  const app = document.getElementById("app")!;
  current?.leave?.();
  current = s;
  const el = s.render();
  el.classList.add("screen", "enter");
  app.replaceChildren(el);
  requestAnimationFrame(() => el.classList.remove("enter"));
  s.mounted?.(el);
  onChange?.(s);
}

export function currentScreen(): Screen | null {
  return current;
}

export function toast(msg: string, ms = 1800): void {
  const t = h("div", { class: "toast" }, msg);
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add("on"));
  setTimeout(() => {
    t.classList.remove("on");
    setTimeout(() => t.remove(), 300);
  }, ms);
}

/** A bottom sheet / dialog. Resolves with the value of the button pressed (null if dismissed). */
export function sheet<T = string>(content: HTMLElement, buttons: Array<{ label: string; value: T; kind?: string }>): Promise<T | null> {
  return new Promise((resolve) => {
    const close = (v: T | null) => {
      wrap.classList.remove("on");
      setTimeout(() => wrap.remove(), 250);
      resolve(v);
    };
    const wrap = h(
      "div",
      { class: "sheet-wrap", onclick: (e: Event) => e.target === wrap && close(null) },
      h(
        "div",
        { class: "sheet", role: "dialog" },
        content,
        h("div", { class: "sheet-buttons" }, buttons.map((b) => h("button", { class: `btn ${b.kind || ""}`, onclick: () => close(b.value) }, b.label))),
      ),
    );
    document.body.append(wrap);
    requestAnimationFrame(() => wrap.classList.add("on"));
  });
}

export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
