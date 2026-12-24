// The game's rules live in Rust (crates/*-core). In the app the screens call them through one
// Tauri command; in a plain browser (the local test harness) they go to /core on the same host.
import { invoke, isTauri } from "@tauri-apps/api/core";

export async function core<T = unknown>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (isTauri()) return invoke<T>("core", { cmd, args });
  const r = await fetch("/core", { method: "POST", body: JSON.stringify({ cmd, args }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.ok as T;
}
