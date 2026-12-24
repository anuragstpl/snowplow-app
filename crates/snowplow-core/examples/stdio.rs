//! Runs the core over stdin/stdout, one JSON request per line: {"cmd": .., "args": ..}.
//! Used by the local test harness (tools/game-base/harness.py) so the screens can be tried
//! in a plain browser against the real rules. Usage: stdio [progress.json]
use std::io::{BufRead, Write};

fn main() {
    let path = std::env::args().nth(1).unwrap_or_else(|| "/tmp/snowplow-progress.json".into());
    let mut g = snowplow_core::Game::load(std::fs::read_to_string(&path).ok().as_deref());
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let v: serde_json::Value = serde_json::from_str(&line).unwrap_or_default();
        let res = g.dispatch(v["cmd"].as_str().unwrap_or(""), &v["args"]);
        if g.take_dirty() {
            let _ = std::fs::write(&path, g.to_json());
        }
        let o = match res {
            Ok(v) => serde_json::json!({"ok": v}),
            Err(e) => serde_json::json!({"error": e}),
        };
        writeln!(out, "{o}").unwrap();
        out.flush().unwrap();
    }
}
