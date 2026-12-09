//! Datos de Dota 2: OpenDota con caché en disco, héroes, objetos y tiempos.
use crate::services::{Res, err, home};
use indexmap::IndexMap;
use regex::Regex;
use serde_json::{Map, Value, json};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::io::Read;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime};
use unicode_normalization::UnicodeNormalization;

const API: &str = "https://api.opendota.com/api/";
const CDN: &str = "https://cdn.cloudflare.steamstatic.com";
const AGENT: &str = "local-dota-helper";
const DAY: u64 = 86400;
const PRIOR_GAMES: f64 = 40.0; // con pocas partidas, el dato se acerca a la media del héroe
pub const ROLES: &[(&str, Option<&str>)] = &[
    ("Todos", None), ("Carry", Some("Carry")), ("Soporte", Some("Support")), ("Iniciador", Some("Initiator")), ("Nuker", Some("Nuker")),
];
const SITUATIONAL: &[(&str, &[&str], &[&str])] = &[
    ("invisibilidad", &["Riki", "Bounty Hunter", "Clinkz", "Nyx Assassin", "Weaver", "Mirana"], &["dust", "ward_sentry", "gem"]),
    ("evasión", &["Phantom Assassin", "Windranger", "Brewmaster"], &["monkey_king_bar"]),
    ("curación", &["Huskar", "Necrophos", "Alchemist", "Oracle", "Omniknight", "Warlock", "Witch Doctor", "Io"], &["spirit_vessel", "shivas_guard"]),
    ("ilusiones", &["Phantom Lancer", "Naga Siren", "Terrorblade", "Chaos Knight"], &["mjollnir", "bfury"]),
    ("magia y control", &["Lion", "Lina", "Zeus", "Skywrath Mage", "Tinker", "Leshrac", "Shadow Shaman"], &["black_king_bar", "pipe"]),
    ("movilidad", &["Anti-Mage", "Storm Spirit", "Ember Spirit", "Puck", "Queen of Pain", "Slark"], &["orchid", "sheepstick", "abyssal_blade"]),
    ("daño físico", &["Sven", "Troll Warlord", "Ursa", "Lifestealer", "Juggernaut"], &["ghost", "heavens_halberd", "shivas_guard"]),
];
// Parche 7.41f según guías públicas; el buyback no pude confirmarlo y va marcado como aproximado.
const EVENTS: &[(&str, i64, Option<i64>, Option<i64>)] = &[
    ("Runa de recompensa", 0, Some(240), None), ("Runa de agua", 120, Some(120), Some(240)), ("Runa de poder", 360, Some(120), None),
    ("Loto", 180, Some(180), None), ("Tormentor", 1200, None, Some(1200)),
];
const ROSHAN_MIN: i64 = 480;
const ROSHAN_MAX: i64 = 660;
const AEGIS: i64 = 300;
pub const BUYBACK: i64 = 480;

pub fn cache_dir() -> PathBuf {
    home().join(".cache/demon-gpt/dota")
}

pub fn upcoming(clock: i64) -> Vec<(&'static str, i64)> {
    let mut rows = vec![];
    for (name, first, every, last) in EVENTS {
        let at = match every {
            Some(step) if clock > *first => first + (clock - first + step - 1) / step * step,
            _ => *first,
        };
        if at >= clock && last.is_none_or(|l| at <= l) {
            rows.push((*name, at - clock));
        }
    }
    rows.sort_by_key(|r| r.1);
    rows
}

pub fn since_text(seconds: i64) -> String {
    let s = seconds.max(0);
    format!("{}:{:02}", s / 60, s % 60)
}

pub fn roshan_status(clock: i64, death: Option<i64>) -> (String, Option<i64>) {
    let Some(death) = death else { return ("Vivo o sin marcar".into(), None) };
    let since = clock - death;
    let aegis = Some(AEGIS - since);
    if since < ROSHAN_MIN {
        (format!("Puede volver en {}", since_text(ROSHAN_MIN - since)), aegis)
    } else if since < ROSHAN_MAX {
        (format!("Puede estar vivo · {}", since_text(ROSHAN_MAX - since)), aegis)
    } else {
        ("Ya ha vuelto".into(), aegis)
    }
}

pub fn timer_alert(clock: Option<i64>, death: Option<i64>, buybacks: &HashMap<i64, i64>) -> bool {
    let Some(clock) = clock else { return false };
    if let Some(death) = death {
        let since = clock - death;
        if (1..=20).contains(&(AEGIS - since)) || (0..=15).contains(&(ROSHAN_MIN - since)) {
            return true;
        }
    }
    buybacks.values().any(|used| (-10..=0).contains(&(used + BUYBACK - clock)))
}

fn write_atomic(file: &PathBuf, bytes: &[u8]) -> Res<()> {
    std::fs::create_dir_all(file.parent().ok_or("sin carpeta")?).map_err(err)?;
    let tmp = file.with_extension("tmp");
    std::fs::write(&tmp, bytes).map_err(err)?;
    std::fs::rename(tmp, file).map_err(err)
}

fn read_json(file: &PathBuf) -> Res<Value> {
    serde_json::from_str(&std::fs::read_to_string(file).map_err(err)?).map_err(err)
}

pub fn fetch(path: &str, ttl: u64) -> Res<Value> {
    let file = cache_dir().join(path.replace('/', "_") + ".json");
    let fresh = file
        .metadata()
        .and_then(|m| m.modified())
        .is_ok_and(|t| SystemTime::now().duration_since(t).is_ok_and(|age| age < Duration::from_secs(ttl)));
    if fresh {
        return read_json(&file);
    }
    let client = ureq::AgentBuilder::new().timeout(Duration::from_secs(8)).user_agent(AGENT).build();
    let fetched: Res<Value> = client
        .get(&format!("{API}{path}"))
        .call()
        .map_err(err)
        .and_then(|r| r.into_json().map_err(err));
    match fetched {
        Ok(data) => {
            write_atomic(&file, data.to_string().as_bytes())?;
            Ok(data)
        }
        Err(e) if file.exists() => read_json(&file).map_err(|_| e), // mejor un dato de ayer que nada en mitad del draft
        Err(e) => Err(e),
    }
}

pub fn fetch_image(kind: &str, key: &str, path: Option<&str>) -> Res<Option<PathBuf>> {
    let (folder, remote) = if kind == "hero" { ("portraits", "heroes") } else { ("items", "items") };
    let file = cache_dir().join(folder).join(format!("{key}.png"));
    if file.exists() {
        return Ok(Some(file));
    }
    let clean = path.unwrap_or("").split('?').next().unwrap_or("");
    let shape = Regex::new(&format!(r"^/apps/dota2/images/dota_react/{remote}/[a-z0-9_]+\.png$")).map_err(err)?;
    if !shape.is_match(clean) || key.is_empty() || !key.chars().all(|c| c.is_alphanumeric() || c == '_') {
        return Ok(None);
    }
    let client = ureq::AgentBuilder::new().timeout(Duration::from_secs(10)).user_agent(AGENT).build();
    let mut data = vec![];
    client.get(&format!("{CDN}{clean}")).call().map_err(err)?.into_reader().take(2_000_000).read_to_end(&mut data).map_err(err)?;
    if !data.starts_with(b"\x89PNG") {
        return Ok(None);
    }
    write_atomic(&file, &data)?;
    Ok(Some(file))
}

#[derive(Clone, Debug)]
pub struct Hero {
    pub id: i64,
    pub name: String,
    pub roles: Vec<String>,
    pub winrate: f64,
    pub img: Option<String>,
}

pub type Catalog = Arc<IndexMap<i64, Hero>>;

fn public_winrate(hero: &Value) -> f64 {
    let total = |suffix: &str| -> f64 { (1..9).filter_map(|b| hero[format!("{b}_{suffix}")].as_f64()).sum() };
    let picks = total("pick");
    if picks > 0.0 { 100.0 * total("win") / picks } else { 50.0 }
}

pub fn parse_heroes(rows: &Value) -> IndexMap<i64, Hero> {
    rows.as_array()
        .into_iter()
        .flatten()
        .filter_map(|h| {
            let id = h["id"].as_i64()?;
            let roles = h["roles"].as_array().map_or(vec![], |r| r.iter().filter_map(|x| Some(x.as_str()?.to_string())).collect());
            Some((id, Hero { id, name: h["localized_name"].as_str()?.into(), roles, winrate: public_winrate(h), img: h["img"].as_str().map(str::to_string) }))
        })
        .collect()
}

pub fn heroes() -> Res<Catalog> {
    Ok(Arc::new(parse_heroes(&fetch("heroStats", DAY)?)))
}

fn plain(text: &str) -> String {
    text.to_lowercase().nfd().filter(|c| c.is_alphanumeric() || *c == ' ').collect()
}

pub fn search(query: &str, catalog: &IndexMap<i64, Hero>, exclude: &HashSet<i64>) -> Vec<Hero> {
    let q = plain(query);
    let q = q.trim();
    if q.is_empty() {
        return vec![];
    }
    let rank = |hero: &Hero| {
        let name = plain(&hero.name);
        let initials: String = name.split_whitespace().filter_map(|w| w.chars().next()).collect();
        if initials == q.replace(' ', "") {
            Some(0)
        } else if name.starts_with(q) {
            Some(1)
        } else if name.split_whitespace().any(|w| w.starts_with(q)) {
            Some(2)
        } else {
            name.contains(q).then_some(3)
        }
    };
    let mut found: Vec<(i32, &str, i64)> = catalog
        .values()
        .filter(|h| !exclude.contains(&h.id))
        .filter_map(|h| Some((rank(h)?, h.name.as_str(), h.id)))
        .collect();
    found.sort();
    found.iter().take(4).map(|f| catalog[&f.2].clone()).collect()
}

/// Cuánto rinde peor el enemigo contra cada héroe respecto a su propia media.
pub fn matchup_edges(rows: &Value) -> HashMap<i64, f64> {
    let rows: Vec<(i64, f64, f64)> = rows
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|r| Some((r["hero_id"].as_i64()?, r["games_played"].as_f64()?, r["wins"].as_f64()?)))
        .collect();
    let games: f64 = rows.iter().map(|r| r.1).sum();
    if games == 0.0 {
        return HashMap::new();
    }
    let mean = rows.iter().map(|r| r.2).sum::<f64>() / games;
    rows.iter().map(|&(id, played, wins)| (id, (mean - (wins + PRIOR_GAMES * mean) / (played + PRIOR_GAMES)) * 100.0)).collect()
}

pub fn rank_counters(enemies: &[i64], tables: &HashMap<i64, HashMap<i64, f64>>, catalog: &IndexMap<i64, Hero>, taken: &HashSet<i64>, role: Option<&str>) -> Vec<Value> {
    let mut scored: Vec<(f64, Value)> = vec![];
    for hero in catalog.values() {
        if taken.contains(&hero.id) || enemies.contains(&hero.id) || role.is_some_and(|r| !hero.roles.iter().any(|x| x == r)) {
            continue;
        }
        let edges: Vec<(i64, f64)> = enemies.iter().map(|e| (*e, tables[e].get(&hero.id).copied().unwrap_or(0.0))).collect();
        let edge = edges.iter().map(|e| e.1).sum::<f64>() / edges.len() as f64;
        let mut best = edges[0];
        for candidate in &edges[1..] {
            if candidate.1 > best.1 {
                best = *candidate;
            }
        }
        let score = edge + 0.5 * (hero.winrate - 50.0); // ventaja directa + fuerza general del héroe
        let best_name = catalog.get(&best.0).map_or("?", |h| h.name.as_str());
        scored.push((score, json!({"id": hero.id, "name": hero.name, "score": score, "edge": edge,
                                   "winrate": hero.winrate, "best": best_name, "best_edge": best.1})));
    }
    scored.sort_by(|a, b| b.0.total_cmp(&a.0));
    scored.into_iter().take(8).map(|s| s.1).collect()
}

pub fn counters(enemies: &[i64], taken: &HashSet<i64>, role: Option<&str>) -> Res<Value> {
    let catalog = heroes()?;
    let mut tables = HashMap::new();
    for e in enemies {
        tables.insert(*e, matchup_edges(&fetch(&format!("heroes/{e}/matchups"), DAY)?));
    }
    Ok(Value::Array(rank_counters(enemies, &tables, &catalog, taken, role)))
}

pub fn situational(enemy_names: &[String], names: &HashMap<String, String>, owned: &[String]) -> Vec<Value> {
    let mut seen: HashSet<&str> = owned.iter().map(String::as_str).collect();
    let mut result = vec![];
    for (reason, group, keys) in SITUATIONAL {
        let hits: BTreeSet<&str> = group.iter().copied().filter(|g| enemy_names.iter().any(|e| e == g)).collect();
        if hits.is_empty() {
            continue;
        }
        let why: Vec<&str> = hits.into_iter().take(2).collect();
        for key in *keys {
            if !seen.contains(key) {
                if let Some(name) = names.get(*key) {
                    seen.insert(key);
                    result.push(json!({"item": name, "key": key, "why": format!("{reason}: {}", why.join(", "))}));
                }
            }
        }
    }
    result.truncate(6);
    result
}

pub fn build_plan(hero_id: i64, enemies: &[i64], owned: &[String], catalog: &IndexMap<i64, Hero>, ids: &Value, items: &Value, popular: &Value) -> Res<Value> {
    let empty = Map::new();
    let items = items.as_object().unwrap_or(&empty);
    let ids = ids.as_object().unwrap_or(&empty);
    let names: HashMap<String, String> =
        items.iter().filter_map(|(k, v)| Some((k.clone(), v["dname"].as_str().filter(|s| !s.is_empty())?.to_string()))).collect();
    let mut stages = vec![];
    for (title, key) in [("Inicio", "start_game_items"), ("Temprano", "early_game_items"), ("Medio", "mid_game_items"), ("Tarde", "late_game_items")] {
        let mut ranked: Vec<(&String, f64)> =
            popular[key].as_object().unwrap_or(&empty).iter().map(|(k, v)| (k, v.as_f64().unwrap_or(0.0))).collect();
        ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
        let chosen: Vec<Value> = ranked
            .iter()
            .filter_map(|(id, _)| {
                let key = ids.get(*id)?.as_str()?;
                let name = names.get(key).filter(|_| !owned.iter().any(|o| o == key))?;
                Some(json!({"name": name, "key": key, "img": items[key]["img"]}))
            })
            .take(4)
            .collect();
        stages.push(json!({"title": title, "items": chosen}));
    }
    let enemy_names: Vec<String> = enemies.iter().filter_map(|e| Some(catalog.get(e)?.name.clone())).collect();
    let mut counter = situational(&enemy_names, &names, owned);
    for entry in &mut counter {
        let img = entry["key"].as_str().and_then(|k| items.get(k)).map_or(Value::Null, |i| i["img"].clone());
        entry["img"] = img;
    }
    let hero = catalog.get(&hero_id).ok_or("héroe desconocido")?;
    Ok(json!({"hero": hero.name, "hero_id": hero_id, "stages": stages, "counter": counter}))
}

pub fn item_plan(hero_id: i64, enemies: &[i64], owned: &[String]) -> Res<Value> {
    let catalog = heroes()?;
    let ids = fetch("constants/item_ids", 7 * DAY)?;
    let items = fetch("constants/items", 7 * DAY)?;
    let popular = fetch(&format!("heroes/{hero_id}/itemPopularity"), DAY)?;
    build_plan(hero_id, enemies, owned, &catalog, &ids, &items, &popular)
}

fn token_file() -> PathBuf {
    home().join(".cache/demon-gpt/dota-token")
}

/// Crea o actualiza la integración de Dota: `demon-island --install-gsi`.
pub fn install_gsi() -> Res<PathBuf> {
    use std::os::unix::fs::PermissionsExt;
    let token = std::fs::read_to_string(token_file()).map_err(|_| "arranca antes el servidor para crear el token".to_string())?;
    let dir = home().join(".local/share/Steam/steamapps/common/dota 2 beta/game/dota/cfg/gamestate_integration");
    std::fs::create_dir_all(&dir).map_err(err)?;
    let cfg = dir.join("gamestate_integration_demon_gpt.cfg");
    let text = format!(
        "\"Demon GPT\"\n{{\n    \"uri\"       \"http://127.0.0.1:6660/api/dota/gsi\"\n    \"timeout\"   \"2.0\"\n    \"buffer\"    \"0.2\"\n    \"throttle\"  \"0.5\"\n    \"heartbeat\" \"10.0\"\n    \"auth\"\n    {{\n        \"token\" \"{}\"\n    }}\n    \"data\"\n    {{\n        \"provider\" \"1\"\n        \"map\"      \"1\"\n        \"player\"   \"1\"\n        \"hero\"     \"1\"\n        \"items\"    \"1\"\n        \"draft\"    \"1\"\n    }}\n}}\n",
        token.trim()
    );
    std::fs::write(&cfg, text).map_err(err)?;
    std::fs::set_permissions(&cfg, std::fs::Permissions::from_mode(0o600)).map_err(err)?;
    Ok(cfg)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hero(id: i64, name: &str, winrate: f64) -> (i64, Hero) {
        (id, Hero { id, name: name.into(), roles: vec!["Carry".into()], winrate, img: None })
    }

    #[test]
    fn proximos_eventos() {
        let rows = upcoming(0);
        assert_eq!(rows[0], ("Runa de recompensa", 0));
        assert!(rows.contains(&("Runa de agua", 120)));
        let later = upcoming(250);
        assert!(!later.iter().any(|r| r.0 == "Runa de agua"), "{later:?}");
        assert_eq!(later[0], ("Runa de poder", 110));
    }

    #[test]
    fn roshan_y_alertas() {
        assert_eq!(roshan_status(100, None).0, "Vivo o sin marcar");
        assert_eq!(roshan_status(1000, Some(600)), ("Puede volver en 1:20".into(), Some(-100)));
        assert_eq!(roshan_status(1100, Some(600)).0, "Puede estar vivo · 2:40");
        assert_eq!(roshan_status(1300, Some(600)).0, "Ya ha vuelto");
        assert!(timer_alert(Some(885), Some(600), &HashMap::new()));
        assert!(!timer_alert(None, Some(600), &HashMap::new()));
        assert!(timer_alert(Some(585), None, &HashMap::from([(1, 100)])));
    }

    #[test]
    fn busca_por_iniciales_y_acentos() {
        let c: IndexMap<i64, Hero> = [hero(1, "Anti-Mage", 50.0), hero(2, "Phantom Assassin", 50.0), hero(3, "Axe", 50.0)].into();
        assert_eq!(search("pa", &c, &HashSet::new())[0].id, 2);
        assert_eq!(search("axe", &c, &HashSet::new())[0].id, 3);
        assert_eq!(search("ÁXE", &c, &HashSet::new())[0].id, 3);
        assert!(search("axe", &c, &HashSet::from([3])).is_empty());
    }

    #[test]
    fn ordena_counters() {
        let c: IndexMap<i64, Hero> = [hero(1, "Rival", 50.0), hero(2, "Bueno", 50.0), hero(3, "Malo", 50.0)].into();
        let edges = matchup_edges(&json!([{"hero_id": 2, "games_played": 1000, "wins": 300}, {"hero_id": 3, "games_played": 1000, "wins": 700}]));
        assert!(edges[&2] > 0.0 && edges[&3] < 0.0);
        let r = rank_counters(&[1], &HashMap::from([(1, edges)]), &c, &HashSet::new(), None);
        assert_eq!(r[0]["name"], "Bueno");
        assert_eq!(r[0]["best"], "Rival");
    }

    #[test]
    fn objetos_contra_el_rival() {
        let names = HashMap::from([("dust".to_string(), "Dust".to_string()), ("gem".to_string(), "Gem".to_string())]);
        let r = situational(&["Riki".to_string()], &names, &["dust".to_string()]);
        assert_eq!(r.len(), 1);
        assert_eq!(r[0]["key"], "gem");
        assert_eq!(r[0]["why"], "invisibilidad: Riki");
    }
}
