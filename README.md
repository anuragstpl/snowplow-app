# Snowplow Night

A snowplow route game for Android and iOS. It's two in the morning and the town wakes at
six. Drag a route for the plow through the streets, street by street: the hospital, the
school and the bus depot each need their road clear by the time on their sign, every
street uses fuel, and the plow has to be back at the depot before dawn. On heavy snow
nights the streets you clear early fill in again unless you salt them. Then watch the plow
drive your plan. Coins from each night buy a wider blade, a salt spreader and a bigger
tank, and new towns open up as you go.

Free, with ads from Google AdMob: a banner on menu screens only (never while you plan or
plow), an optional video for a full fuel tank the next night, and an occasional full-screen
ad between nights (never in the first three, at most every third).

Built with [Tauri 2](https://tauri.app): a Rust core shared by Android and iOS, and an
HTML/TypeScript interface drawn on canvas.

## Layout

| Path | What |
| --- | --- |
| `crates/snowplow-core` | Towns (street grids, places, deadlines), snow and fuel, driving a route, scoring, coins, upgrades (with tests) |
| `src-tauri` | One `core` command into the Rust rules, and the progress file |
| `src/screens.ts` | Title, the night (plan, salt, drive), the morning report, the garage |
| `src/kit` | Shared game kit: ads (banner, rewarded, interstitial pacing), sound, screens, loop |
| `plugins/mobilekit` | Native side (Kotlin/Swift): AdMob, safe-area insets, system bars, rating prompt |
| `scripts/smoke` | Emulator smoke test and store screenshot run |

## Build

```sh
npm ci
cargo test --manifest-path crates/snowplow-core/Cargo.toml
npm run tauri android build -- --debug --apk --target aarch64
```

## Privacy

See [PRIVACY.md](PRIVACY.md). No account, no permissions; progress stays on the phone.
