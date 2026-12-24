//! Snowplow Night: the app's side. The game's rules, levels and the player's progress live in
//! `snowplow_core`; the screens (src/) draw and animate it and call `core` for everything that
//! counts. Progress is saved to the app's data folder after every change.

use snowplow_core::Game;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

struct App {
    game: Mutex<Game>,
    save: PathBuf,
}

#[tauri::command]
fn core(app: State<App>, cmd: String, args: serde_json::Value) -> Result<serde_json::Value, String> {
    let mut g = app.game.lock().map_err(|_| "The game is busy".to_string())?;
    let out = g.dispatch(&cmd, &args)?;
    if g.take_dirty() {
        let tmp = app.save.with_extension("tmp");
        std::fs::write(&tmp, g.to_json())
            .and_then(|_| std::fs::rename(&tmp, &app.save))
            .map_err(|e| format!("Could not save your progress: {e}"))?;
    }
    Ok(out)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_mobilekit::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let save = dir.join("progress.json");
            let game = Game::load(std::fs::read_to_string(&save).ok().as_deref());
            app.manage(App { game: Mutex::new(game), save });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![core])
        .run(tauri::generate_context!())
        .expect("error while running Snowplow Night");
}
