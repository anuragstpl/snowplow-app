// A requestAnimationFrame loop with a clamped time step, paused while the app is hidden,
// and a canvas that fills its box at the screen's pixel density.
export class Loop {
  private raf = 0;
  private last = 0;
  running = false;
  private hiddenPaused = false;
  constructor(private step: (dt: number) => void) {
    document.addEventListener("visibilitychange", this.vis);
  }
  // Paused while the app is in the background; carries on when it comes back.
  private vis = () => {
    if (document.hidden) {
      if (this.running) {
        this.hiddenPaused = true;
        this.pause();
      }
    } else if (this.hiddenPaused) {
      this.hiddenPaused = false;
      this.start();
    }
  };
  private frame = (t: number) => {
    if (!this.running) return;
    const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 0;
    this.last = t;
    this.step(dt);
    this.raf = requestAnimationFrame(this.frame);
  };
  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = 0;
    this.raf = requestAnimationFrame(this.frame);
  }
  pause(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }
  stop(): void {
    this.hiddenPaused = false;
    this.pause();
    document.removeEventListener("visibilitychange", this.vis);
  }
}

export class Stage {
  ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  dpr = 1;
  private ro: ResizeObserver;
  constructor(public canvas: HTMLCanvasElement, private onResize?: () => void) {
    this.ctx = canvas.getContext("2d")!;
    this.ro = new ResizeObserver(() => this.fit());
    this.fit(false);
    this.ro.observe(canvas);
  }
  fit(notify = true): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    this.w = Math.max(1, r.width);
    this.h = Math.max(1, r.height);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (notify) this.onResize?.();
  }
  /** Pointer position in canvas CSS pixels. */
  at(e: PointerEvent | MouseEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  dispose(): void {
    this.ro.disconnect();
  }
}

export function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}
