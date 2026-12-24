//! Snowplow Night core: towns (a grid of streets, the depot, the places that need their road
//! cleared by a set time), the night's snow and fuel, driving a planned route, scoring,
//! coins and garage upgrades.
//!
//! Commands ([`Game::dispatch`]):
//! - `state` – night, town, coins, upgrades
//! - `start` – the [`Night`]: streets, places and deadlines, fuel, salt, snow
//! - `drive {route: [node..], salt: [[a, b]..]}` – drives the plan: a timeline to animate,
//!   which goals were met, roads cleared at six, coins; saves progress
//! - `full_tank` – a rewarded ad: a full fuel tank (+4) next night, once a night
//! - `upgrade {id}`, `reset`

pub mod rng;

use rng::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::VecDeque;

pub const START: u32 = 2 * 60;
pub const DAWN: u32 = 6 * 60;
pub const TOWNS: &[&str] = &["Pinecrest", "Maple Falls", "Cedar Hollow", "Birch Harbor", "Elk Ridge", "Frostford", "Willow Bend", "Aspen Gap"];
const PLACES: &[&str] = &["Hospital", "School", "Buses", "Fire station", "Bakery", "Care home"];

#[derive(Serialize, Clone, Debug)]
pub struct Place {
    pub name: String,
    /// The street in front of it, as two node ids.
    pub a: usize,
    pub b: usize,
    /// Minutes after midnight by which it must be cleared.
    pub by: u32,
}

#[derive(Serialize, Clone, Debug)]
pub struct Night {
    pub night: u32,
    pub town: String,
    pub weather: String,
    pub cols: usize,
    pub rows: usize,
    pub edges: Vec<(usize, usize)>,
    pub depot: usize,
    pub places: Vec<Place>,
    pub fuel: u32,
    pub salt: u32,
    /// Minutes per street.
    pub per_street: u32,
    /// Streets cleared before this time fill in again unless salted (heavy nights).
    pub refill_before: Option<u32>,
    pub start: u32,
    pub dawn: u32,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default)]
pub struct Save {
    pub version: u32,
    pub night: u32,
    pub coins: u32,
    pub blade: u8,
    pub spreader: u8,
    pub tank: u8,
    pub full_tank: bool,
    pub tank_claimed_night: u32,
    pub best_cleared: u32,
}

pub struct Game {
    pub save: Save,
    pub current: Option<Night>,
    dirty: bool,
}

fn key(a: usize, b: usize) -> (usize, usize) {
    if a < b {
        (a, b)
    } else {
        (b, a)
    }
}

fn adj(n: usize, edges: &[(usize, usize)]) -> Vec<Vec<usize>> {
    let mut g = vec![vec![]; n];
    for &(a, b) in edges {
        g[a].push(b);
        g[b].push(a);
    }
    g
}

/// Shortest paths (in streets) from `s`: distance and previous node.
fn bfs(g: &[Vec<usize>], s: usize) -> (Vec<usize>, Vec<usize>) {
    let mut d = vec![usize::MAX; g.len()];
    let mut p = vec![usize::MAX; g.len()];
    let mut q = VecDeque::from([s]);
    d[s] = 0;
    while let Some(u) = q.pop_front() {
        for &v in &g[u] {
            if d[v] == usize::MAX {
                d[v] = d[u] + 1;
                p[v] = u;
                q.push_back(v);
            }
        }
    }
    (d, p)
}

fn path_to(p: &[usize], s: usize, t: usize) -> Vec<usize> {
    let mut out = vec![t];
    let mut u = t;
    while u != s {
        u = p[u];
        out.push(u);
    }
    out.reverse();
    out
}

/// A plain plan that meets every deadline in order: nearest goal next, then home.
/// Returns the route and the street index at which each place is cleared.
fn greedy(n: usize, edges: &[(usize, usize)], depot: usize, places: &[(usize, usize)]) -> (Vec<usize>, Vec<usize>) {
    let g = adj(n, edges);
    let mut route = vec![depot];
    let mut at = vec![0; places.len()];
    let mut left: Vec<usize> = (0..places.len()).collect();
    while !left.is_empty() {
        let cur = *route.last().unwrap();
        let (d, p) = bfs(&g, cur);
        let (i, from_a) = left
            .iter()
            .flat_map(|&i| [(i, true), (i, false)])
            .min_by_key(|&(i, fa)| d[if fa { places[i].0 } else { places[i].1 }])
            .unwrap();
        let (x, y) = if from_a { places[i] } else { (places[i].1, places[i].0) };
        route.extend(path_to(&p, cur, x).into_iter().skip(1));
        route.push(y);
        at[i] = route.len() - 1;
        left.retain(|&j| j != i);
    }
    let cur = *route.last().unwrap();
    let (_, p) = bfs(&g, cur);
    route.extend(path_to(&p, cur, depot).into_iter().skip(1));
    (route, at)
}

pub fn make_night(night: u32, seed: u64, sv: &Save) -> Night {
    let mut r = Rng::new(seed);
    let (cols, rows) = match night {
        1..=3 => (3, 5),
        4..=6 => (4, 5),
        7..=9 => (4, 6),
        10..=14 => (5, 6),
        _ => (5, 7),
    };
    let n = cols * rows;
    let id = |c: usize, rr: usize| rr * cols + c;
    let depot = id(cols / 2, rows - 1);
    let mut edges = vec![];
    for rr in 0..rows {
        for c in 0..cols {
            if c + 1 < cols {
                edges.push((id(c, rr), id(c + 1, rr)));
            }
            if rr + 1 < rows {
                edges.push((id(c, rr), id(c, rr + 1)));
            }
        }
    }
    // close a few streets (parks, a frozen bridge) as long as the town stays connected
    let close = n / 6;
    let mut tries = 0;
    let mut closed = 0;
    while closed < close && tries < 60 {
        tries += 1;
        let k = r.range(0, edges.len() as i64 - 1) as usize;
        let e = edges[k];
        if e.0 == depot || e.1 == depot {
            continue;
        }
        let mut trial = edges.clone();
        trial.remove(k);
        let g = adj(n, &trial);
        if bfs(&g, depot).0.iter().all(|d| *d != usize::MAX) && g.iter().all(|v| v.len() >= 2) {
            edges = trial;
            closed += 1;
        }
    }
    let g = adj(n, &edges);
    let (dist, _) = bfs(&g, depot);
    let count = (2 + (night >= 3) as usize + (night >= 8) as usize).min(PLACES.len());
    let mut names: Vec<&str> = PLACES.to_vec();
    r.shuffle(&mut names[1..]);
    let mut chosen: Vec<(usize, usize)> = vec![];
    let mut tries = 0;
    while chosen.len() < count && tries < 200 {
        tries += 1;
        let e = edges[r.range(0, edges.len() as i64 - 1) as usize];
        let far = dist[e.0].min(dist[e.1]);
        let near_other = chosen.iter().any(|c| c.0 == e.0 || c.0 == e.1 || c.1 == e.0 || c.1 == e.1);
        if far >= 2 && !near_other {
            chosen.push(e);
        }
    }
    let per_street = if sv.blade > 0 { 8 } else { 10 };
    let (route, at) = greedy(n, &edges, depot, &chosen);
    let mut places: Vec<Place> = chosen
        .iter()
        .zip(&at)
        .enumerate()
        .map(|(i, (&(a, b), &k))| {
            let slack = 2 + r.range(0, 2) as u32 + (night <= 2) as u32 * 2;
            let by = START + (k as u32 + slack) * 10;
            Place { name: names[i].to_string(), a, b, by: (by.div_ceil(10) * 10).min(DAWN - 30) }
        })
        .collect();
    places.sort_by_key(|p| p.by);
    // always enough salt to keep every priority road clear on a snowy night
    let salt = (3 + sv.spreader as u32 * 2).max(places.len() as u32);
    let max_streets = (DAWN - START) / per_street;
    let fuel = (route.len() as u32 - 1 + 4 + (night / 4).min(4) + sv.tank as u32 * 3 + if sv.full_tank { 4 } else { 0 }).min(max_streets);
    let weather = match night {
        1 | 2 => "Light snow",
        _ => ["Heavy snow", "Light snow", "Blizzard", "Heavy snow"][(night as usize) % 4],
    };
    Night {
        night,
        town: TOWNS[((night - 1) / 3) as usize % TOWNS.len()].into(),
        weather: weather.into(),
        cols,
        rows,
        edges,
        depot,
        places,
        fuel,
        salt,
        per_street,
        refill_before: match weather {
            "Heavy snow" => Some(4 * 60),
            "Blizzard" => Some(4 * 60 + 30),
            _ => None,
        },
        start: START,
        dawn: DAWN,
    }
}

impl Game {
    pub fn load(json: Option<&str>) -> Game {
        let mut save: Save = json.and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default();
        if save.night == 0 {
            save.night = 1;
        }
        save.version = 1;
        Game { save, current: None, dirty: false }
    }
    pub fn to_json(&self) -> String {
        serde_json::to_string(&self.save).unwrap()
    }
    pub fn take_dirty(&mut self) -> bool {
        std::mem::take(&mut self.dirty)
    }
    fn night_for(&self, night: u32) -> Night {
        make_night(night, 91_337 * night as u64 + 3, &self.save)
    }
    fn state(&self) -> Value {
        let sv = &self.save;
        let up = |id: &str, name: &str, note: &str, lvl: u8, max: u8, cost: u32| json!({ "id": id, "name": name, "note": note, "level": lvl, "max": max, "cost": if lvl >= max { None } else { Some(cost) } });
        let next = self.night_for(sv.night);
        json!({
            "night": sv.night,
            "town": next.town,
            "weather": next.weather,
            "coins": sv.coins,
            "bestCleared": sv.best_cleared,
            "fullTank": sv.full_tank,
            "upgrades": [
                up("blade", "Wider blade", "One pass per street: 8 minutes, not 10", sv.blade, 1, 300),
                up("spreader", "Salt spreader", "Two more salt every night", sv.spreader, 2, 180 + sv.spreader as u32 * 120),
                up("tank", "Bigger tank", "Three more streets of fuel", sv.tank, 2, 220 + sv.tank as u32 * 180),
            ],
        })
    }

    fn drive(&mut self, a: &Value) -> Result<Value, String> {
        let nt = self.current.as_ref().ok_or("No night")?.clone();
        let route: Vec<usize> = a.get("route").and_then(|v| v.as_array()).ok_or("No route")?.iter().filter_map(|v| v.as_u64().map(|x| x as usize)).collect();
        let salt: Vec<(usize, usize)> = a
            .get("salt")
            .and_then(|v| v.as_array())
            .map(|v| v.iter().filter_map(|p| Some(key(p.get(0)?.as_u64()? as usize, p.get(1)?.as_u64()? as usize))).collect())
            .unwrap_or_default();
        if route.len() < 2 || route[0] != nt.depot {
            return Err("The route has to start at the depot".into());
        }
        let streets: Vec<(usize, usize)> = nt.edges.iter().map(|&(x, y)| key(x, y)).collect();
        for w in route.windows(2) {
            if !streets.contains(&key(w[0], w[1])) {
                return Err("That isn't a street".into());
            }
        }
        let used = route.len() as u32 - 1;
        if used > nt.fuel {
            return Err("Not enough fuel for that route".into());
        }
        if salt.len() as u32 > nt.salt {
            return Err("Not enough salt".into());
        }
        let mut last_clear: Vec<Option<u32>> = vec![None; streets.len()];
        let mut first_clear: Vec<Option<u32>> = vec![None; streets.len()];
        let mut timeline = vec![];
        let mut t = nt.start;
        for w in route.windows(2) {
            t += nt.per_street;
            let k = streets.iter().position(|e| *e == key(w[0], w[1])).unwrap();
            last_clear[k] = Some(t);
            first_clear[k].get_or_insert(t);
            timeline.push(json!({ "a": w[0], "b": w[1], "t": t }));
        }
        let home = *route.last().unwrap() == nt.depot && t <= nt.dawn;
        let clear_at_dawn = |k: usize| match (last_clear[k], nt.refill_before) {
            (Some(tc), Some(rb)) => tc >= rb || salt.contains(&streets[k]),
            (Some(_), None) => true,
            _ => false,
        };
        let cleared = (0..streets.len()).filter(|&k| clear_at_dawn(k)).count();
        let pct = (100.0 * cleared as f64 / streets.len() as f64).round() as u32;
        let goals: Vec<Value> = nt
            .places
            .iter()
            .map(|p| {
                let k = streets.iter().position(|e| *e == key(p.a, p.b)).unwrap();
                let at = first_clear[k];
                let ok = at.is_some_and(|x| x <= p.by) && clear_at_dawn(k);
                json!({ "name": p.name, "by": p.by, "at": at, "ok": ok, "filled": at.is_some() && !clear_at_dawn(k) })
            })
            .collect();
        let met = goals.iter().filter(|g| g["ok"] == true).count();
        let all = met == goals.len();
        let passed = all && home;
        let coins = pct * 2 + met as u32 * 30 + if passed { 60 } else { 0 };
        let missed: Vec<String> = goals.iter().filter(|g| g["ok"] != true).map(|g| g["name"].as_str().unwrap_or("").to_lowercase()).collect();
        let headline = if !home {
            "The plow didn't make it home".to_string()
        } else if all {
            "Every priority road clear".to_string()
        } else if missed.len() == 1 {
            format!("The {} road wasn't ready", missed[0])
        } else {
            format!("{} priority roads weren't ready", missed.len())
        };
        let side = streets.len() - cleared;
        let sub = if !home {
            "Plan a route that ends back at the depot before six.".to_string()
        } else if all {
            let bus = nt.places.iter().any(|p| p.name == "School" || p.name == "Buses");
            format!(
                "{}{}",
                if bus { "The school bus ran on time. " } else { "Everyone got where they needed to be. " },
                match side {
                    0 => "Not a single street left under snow.".to_string(),
                    1 => "One side street still snowed in.".to_string(),
                    n => format!("{n} side streets still snowed in."),
                }
            )
        } else if goals.iter().any(|g| g["filled"] == true) {
            "Snow filled a priority road back in. Salt it, or clear it later.".to_string()
        } else {
            "Clear priority roads by the time on their sign.".to_string()
        };
        let sv = &mut self.save;
        sv.coins += coins;
        sv.full_tank = false;
        sv.best_cleared = sv.best_cleared.max(pct);
        if passed {
            sv.night += 1;
        }
        self.current = None;
        self.dirty = true;
        let next = self.night_for(self.save.night);
        Ok(json!({
            "night": nt.night, "town": nt.town, "timeline": timeline, "goals": goals, "cleared": pct, "home": home,
            "homeAt": t, "passed": passed, "coins": coins, "totalCoins": self.save.coins, "headline": headline, "sub": sub,
            "next": format!("Next night · {}", next.weather.to_lowercase()), "nextTown": next.town,
        }))
    }

    pub fn dispatch(&mut self, cmd: &str, a: &Value) -> Result<Value, String> {
        match cmd {
            "state" => Ok(self.state()),
            "start" => {
                let nt = self.night_for(self.save.night);
                let v = serde_json::to_value(&nt).unwrap();
                self.current = Some(nt);
                Ok(v)
            }
            "drive" => self.drive(a),
            "full_tank" => {
                if self.save.tank_claimed_night == self.save.night {
                    return Err("Already filled for tonight".into());
                }
                self.save.full_tank = true;
                self.save.tank_claimed_night = self.save.night;
                self.dirty = true;
                Ok(json!({ "fullTank": true }))
            }
            "upgrade" => {
                let id = a.get("id").and_then(|v| v.as_str()).unwrap_or("");
                let sv = &mut self.save;
                let (lvl, max, cost) = match id {
                    "blade" => (sv.blade, 1u8, 300),
                    "spreader" => (sv.spreader, 2, 180 + sv.spreader as u32 * 120),
                    "tank" => (sv.tank, 2, 220 + sv.tank as u32 * 180),
                    _ => return Err("Unknown upgrade".into()),
                };
                if lvl >= max {
                    return Err("Already done".into());
                }
                if sv.coins < cost {
                    return Err(format!("You need {cost} coins"));
                }
                sv.coins -= cost;
                match id {
                    "blade" => sv.blade += 1,
                    "spreader" => sv.spreader += 1,
                    _ => sv.tank += 1,
                }
                self.dirty = true;
                Ok(self.state())
            }
            "reset" => {
                self.save = Save { night: 1, version: 1, ..Default::default() };
                self.dirty = true;
                Ok(self.state())
            }
            _ => Err(format!("Unknown command {cmd}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plan(nt: &Night) -> Vec<usize> {
        let chosen: Vec<(usize, usize)> = nt.places.iter().map(|p| (p.a, p.b)).collect();
        greedy(nt.cols * nt.rows, &nt.edges, nt.depot, &chosen).0
    }

    #[test]
    fn every_night_can_be_won() {
        let sv = Save::default();
        for night in 1..40 {
            let nt = make_night(night, 91_337 * night as u64 + 3, &sv);
            let route = plan(&nt);
            assert!(route.len() as u32 - 1 <= nt.fuel, "night {night}: fuel");
            assert!(nt.places.len() >= 2);
            // the greedy plan, with salt on the priority roads, meets every deadline
            let g = adj(nt.cols * nt.rows, &nt.edges);
            assert!(bfs(&g, nt.depot).0.iter().all(|d| *d != usize::MAX));
            let mut game = Game::load(None);
            game.save.night = night;
            game.dispatch("start", &json!({})).unwrap();
            let salt: Vec<Value> = nt.places.iter().take(nt.salt as usize).map(|p| json!([p.a, p.b])).collect();
            let out = game.dispatch("drive", &json!({ "route": route, "salt": salt })).unwrap();
            assert_eq!(out["home"], true, "night {night}");
            assert_eq!(out["passed"], true, "night {night}: {out}");
        }
    }

    #[test]
    fn bad_routes_are_refused() {
        let mut g = Game::load(None);
        let nt = g.night_for(1);
        g.dispatch("start", &json!({})).unwrap();
        assert!(g.dispatch("drive", &json!({ "route": [0, 1] })).is_err());
        let far = (nt.depot + 2) % (nt.cols * nt.rows);
        assert!(g.dispatch("drive", &json!({ "route": [nt.depot, far] })).is_err());
        // a route that doesn't come home fails but still pays
        let (d, p) = bfs(&adj(nt.cols * nt.rows, &nt.edges), nt.depot);
        let t = (0..d.len()).max_by_key(|&i| d[i]).unwrap();
        let route = path_to(&p, nt.depot, t);
        let out = g.dispatch("drive", &json!({ "route": route })).unwrap();
        assert_eq!(out["home"], false);
        assert_eq!(out["passed"], false);
        assert_eq!(g.save.night, 1);
    }

    #[test]
    fn refill_and_salt() {
        let mut g = Game::load(None);
        g.save.night = 3; // heavy snow
        let nt = g.night_for(3);
        assert_eq!(nt.weather, "Heavy snow");
        let route = plan(&nt);
        g.dispatch("start", &json!({})).unwrap();
        let out = g.dispatch("drive", &json!({ "route": route.clone(), "salt": [] })).unwrap();
        // early-cleared priority roads fill in without salt
        assert_eq!(out["passed"], false);
        g.dispatch("start", &json!({})).unwrap();
        let salt: Vec<Value> = nt.places.iter().map(|p| json!([p.a, p.b])).collect();
        let out = g.dispatch("drive", &json!({ "route": route, "salt": salt })).unwrap();
        assert_eq!(out["passed"], true, "{out}");
        assert_eq!(g.save.night, 4);
    }

    #[test]
    fn upgrades_and_tank() {
        let mut g = Game::load(None);
        let base = g.night_for(1);
        g.save.coins = 2000;
        g.dispatch("upgrade", &json!({"id": "blade"})).unwrap();
        g.dispatch("upgrade", &json!({"id": "tank"})).unwrap();
        g.dispatch("upgrade", &json!({"id": "spreader"})).unwrap();
        g.dispatch("full_tank", &json!({})).unwrap();
        assert!(g.dispatch("full_tank", &json!({})).is_err());
        let up = g.night_for(1);
        assert_eq!(up.per_street, 8);
        assert_eq!(up.salt, base.salt + 2);
        assert!(up.fuel > base.fuel);
        assert!(g.dispatch("upgrade", &json!({"id": "blade"})).is_err());
        let h = Game::load(Some(&g.to_json()));
        assert_eq!(h.save.tank, 1);
    }
}
