//! Datos del panel del notch, sin GTK.
use chrono::{DateTime, Local, TimeZone, Timelike};
use percent_encoding::percent_decode_str;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const BASE: &str = "http://127.0.0.1:6660/api";
const SEP: &str = "\u{241f}";
const MAX_ART_BYTES: u64 = 5_000_000;
const AGENTS: &[(&str, &str)] = &[
    ("Claude Code", "claude"), ("Codex", "codex"), ("Gemini CLI", "gemini"), ("OpenCode", "opencode"),
    ("Hermes", "hermes"), ("Cursor", "cursor"), ("Antigravity", "antigravity"),
    ("Copilot CLI", "copilot"), ("Amp", "amp"), ("DeepSeek Harness", "dsh"),
];
const LOCAL_MODELS: &[(&str, &str)] =
    &[("Ollama", "http://127.0.0.1:11434/api/tags"), ("LM Studio", "http://127.0.0.1:1234/v1/models")];
const COINS: &[(&str, &str)] = &[("bitcoin", "BTC"), ("ethereum", "ETH"), ("solana", "SOL")];

pub type Res<T> = Result<T, String>;

pub fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub fn home() -> PathBuf {
    PathBuf::from(std::env::var_os("HOME").unwrap_or_else(|| "/".into()))
}

pub fn now() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64())
}

pub fn agent(seconds: f64) -> ureq::Agent {
    ureq::AgentBuilder::new().timeout(Duration::from_secs_f64(seconds)).build()
}

pub fn api(path: &str, body: Option<Value>, timeout: f64) -> Res<Value> {
    let url = format!("{BASE}{path}");
    let client = agent(timeout);
    let response = match body {
        Some(body) => client.post(&url).send_json(body),
        None => client.get(&url).call(),
    };
    response.map_err(err)?.into_json().map_err(err)
}

pub fn run(args: &[&str], timeout: f64) -> (i32, String) {
    let Some((program, rest)) = args.split_first() else { return (1, String::new()) };
    let Ok(mut child) = Command::new(program).args(rest).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()
    else {
        return (1, String::new());
    };
    let mut pipe = child.stdout.take().expect("stdout");
    let reader = std::thread::spawn(move || {
        let mut bytes = vec![];
        let _ = pipe.read_to_end(&mut bytes);
        String::from_utf8_lossy(&bytes).trim().to_string()
    });
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return (status.code().unwrap_or(1), reader.join().unwrap_or_default()),
            Ok(None) if start.elapsed().as_secs_f64() < timeout => std::thread::sleep(Duration::from_millis(5)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return (1, String::new());
            }
        }
    }
}

fn run4(args: &[&str]) -> (i32, String) {
    run(args, 4.0)
}

pub fn ensure_server() -> bool {
    if api("/status", None, 2.0).is_ok() {
        return true;
    }
    let Some(server) = std::env::current_exe().ok().and_then(|p| Some(p.parent()?.join("demon-gpt"))) else { return false };
    use std::os::unix::process::CommandExt;
    let started = Command::new(server).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).process_group(0).spawn();
    if started.is_err() {
        return false;
    }
    (0..40).any(|_| {
        std::thread::sleep(Duration::from_millis(500));
        api("/status", None, 2.0).is_ok()
    })
}

#[derive(Clone, Debug, PartialEq)]
pub struct Music {
    pub player: String,
    pub status: String,
    pub title: String,
    pub artist: String,
    pub art: String,
    pub length: f64,
    pub position: f64,
    pub volume: f64,
    pub shuffle: Option<String>,
    pub looping: Option<String>,
}

/// Spotify primero; si no, lo que esté sonando; si no, el primero.
pub fn pick_player(statuses: &[(String, String)]) -> Option<usize> {
    let hidden = |n: &str| n.starts_with("plasma-browser-integration");
    let any_visible = statuses.iter().any(|(n, _)| !hidden(n));
    statuses
        .iter()
        .enumerate()
        .filter(|(_, (n, _))| !any_visible || !hidden(n))
        .min_by_key(|(_, (n, s))| (!n.to_lowercase().contains("spotify"), s != "Playing"))
        .map(|(i, _)| i)
}

fn number(text: &str) -> f64 {
    let plain = !text.is_empty() && text.chars().all(|c| c.is_ascii_digit() || c == '.');
    if plain { text.parse().unwrap_or(0.0) } else { 0.0 }
}

pub fn music_state() -> Option<Music> {
    let (rc, out) = run4(&["playerctl", "-l"]);
    let players: Vec<&str> = if rc == 0 { out.split_whitespace().collect() } else { vec![] };
    let statuses: Vec<(String, String)> =
        players.iter().map(|p| (p.to_string(), run4(&["playerctl", "-p", p, "status"]).1)).collect();
    let (player, status) = statuses.get(pick_player(&statuses)?)?.clone();
    let format = ["{{xesam:title}}", "{{xesam:artist}}", "{{mpris:artUrl}}", "{{mpris:length}}"].join(SEP);
    let meta = run4(&["playerctl", "-p", &player, "metadata", "--format", &format]).1;
    let mut parts = meta.split(SEP).map(str::to_string);
    let mut next = || parts.next().unwrap_or_default();
    let (title, artist, art, length) = (next(), next(), next(), next());
    let optional = |cmd: &str| {
        let (rc, out) = run4(&["playerctl", "-p", &player, cmd]);
        (rc == 0 && !out.is_empty()).then_some(out)
    };
    Some(Music {
        status,
        title,
        artist,
        art,
        length: number(&length) / 1_000_000.0,
        position: number(&run4(&["playerctl", "-p", &player, "position"]).1),
        volume: number(&run4(&["playerctl", "-p", &player, "volume"]).1),
        shuffle: optional("shuffle"),
        looping: optional("loop"),
        player: player.clone(),
    })
}

pub fn music_command(player: &str, args: &[String]) -> bool {
    let mut all = vec!["playerctl", "-p", player];
    all.extend(args.iter().map(String::as_str));
    run4(&all).0 == 0
}

pub fn art_bytes(url: &str) -> Option<Vec<u8>> {
    if let Some(rest) = url.strip_prefix("file://") {
        let decoded = percent_decode_str(rest).decode_utf8().ok()?;
        let path = std::fs::canonicalize(decoded.as_ref()).ok()?;
        let meta = path.metadata().ok()?;
        // solo los archivos temporales de los reproductores
        if path.parent()? != Path::new("/tmp") || !meta.is_file() || meta.len() > MAX_ART_BYTES {
            return None;
        }
        return std::fs::read(path).ok();
    }
    if url.starts_with("https://i.scdn.co/") {
        let mut bytes = vec![];
        agent(4.0).get(url).call().ok()?.into_reader().take(MAX_ART_BYTES).read_to_end(&mut bytes).ok()?;
        return Some(bytes);
    }
    None
}

fn parent_pid(pid: i64) -> i64 {
    std::fs::read_to_string(format!("/proc/{pid}/stat"))
        .ok()
        .and_then(|s| s.rsplit_once(')')?.1.split_whitespace().nth(1)?.parse().ok())
        .unwrap_or(0)
}

fn window_for(mut pid: i64, windows: &HashMap<i64, String>) -> Option<String> {
    while pid > 1 {
        if let Some(address) = windows.get(&pid) {
            return Some(address.clone());
        }
        pid = parent_pid(pid);
    }
    None
}

fn on_path(binary: &str) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::env::var("PATH").unwrap_or_default().split(':').any(|d| {
        Path::new(d).join(binary).metadata().is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
    })
}

pub fn agents_state() -> Res<Value> {
    let raw = run4(&["hyprctl", "clients", "-j"]).1;
    let clients: Value = serde_json::from_str(&raw).unwrap_or(json!([]));
    let windows: HashMap<i64, String> = clients
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|c| Some((c["pid"].as_i64()?, c["address"].as_str()?.to_string())))
        .collect();
    let (mut sessions, mut idle, mut missing, mut models) = (vec![], vec![], vec![], vec![]);
    for (name, binary) in AGENTS {
        let out = run4(&["pgrep", "-x", binary]).1;
        let pids: HashSet<i64> = out.split_whitespace().filter_map(|p| p.parse().ok()).collect();
        let mut roots: Vec<i64> = pids.iter().copied().filter(|p| !pids.contains(&parent_pid(*p))).collect();
        roots.sort_unstable();
        for pid in &roots {
            let folder = std::fs::read_link(format!("/proc/{pid}/cwd")).map_or("?".to_string(), |p| {
                p.file_name().map_or("/".to_string(), |n| n.to_string_lossy().into_owned())
            });
            sessions.push(json!({"name": name, "folder": folder, "window": window_for(*pid, &windows)}));
        }
        if roots.is_empty() {
            if on_path(binary) { idle.push(*name) } else { missing.push(*name) }
        }
    }
    for (name, url) in LOCAL_MODELS {
        if agent(0.5).get(url).call().is_ok() {
            models.push(*name);
        }
    }
    Ok(json!({"sessions": sessions, "idle": idle, "missing": missing, "models": models}))
}

pub fn github_state() -> Res<Value> {
    let mut rows = vec![];
    for (label, flag) in [("Tuya", "--author=@me"), ("Revisión", "--review-requested=@me")] {
        let (rc, out) = run(&["gh", "search", "prs", flag, "--state=open", "--limit=6", "--json", "title,url,repository"], 12.0);
        if rc != 0 {
            return Ok(json!({"error": true, "rows": rows}));
        }
        let prs: Value = serde_json::from_str(if out.is_empty() { "[]" } else { &out }).map_err(err)?;
        for pr in prs.as_array().into_iter().flatten() {
            let url = pr["url"].as_str().unwrap_or("");
            if url.starts_with("https://github.com/") {
                rows.push(json!({"kind": label, "title": pr["title"], "repo": pr["repository"]["nameWithOwner"], "url": url}));
            }
        }
    }
    Ok(json!({"error": false, "rows": rows}))
}

pub fn market_state() -> Res<Value> {
    let ids: Vec<&str> = COINS.iter().map(|c| c.0).collect();
    let url = format!(
        "https://api.coingecko.com/api/v3/simple/price?ids={}&vs_currencies=usd&include_24hr_change=true",
        ids.join(",")
    );
    let data: Value = agent(6.0).get(&url).set("User-Agent", "local-dashboard").call().map_err(err)?.into_json().map_err(err)?;
    let mut out = vec![];
    for (id, symbol) in COINS {
        let coin = &data[*id];
        let (usd, change) = (coin["usd"].as_f64().ok_or("sin precio")?, coin["usd_24h_change"].as_f64().ok_or("sin cambio")?);
        out.push(json!({"symbol": symbol, "usd": usd, "change": change}));
    }
    Ok(Value::Array(out))
}

/// Payload completo del bot Kalshi BTC 15m: el proxy de Vite en 5173 ya inyecta el token.
pub fn kalshi_state() -> Res<Value> {
    let d: Value = agent(4.0).get("http://127.0.0.1:5173/api/dashboard").call().map_err(err)?.into_json().map_err(err)?;
    if d["live_tile"].is_object() { Ok(d) } else { Err("sin live_tile".into()) }
}

/// CoinGecko como mucho una vez por minuto aunque la pestaña refresque más a menudo.
pub fn market_cached() -> Option<Value> {
    static CACHE: Mutex<Option<(Instant, Value)>> = Mutex::new(None);
    let mut c = CACHE.lock().ok()?;
    if c.as_ref().is_none_or(|(t, _)| t.elapsed().as_secs() >= 60) {
        if let Ok(v) = market_state() {
            *c = Some((Instant::now(), v));
        }
    }
    c.as_ref().map(|(_, v)| v.clone())
}

pub fn clock(seconds: f64) -> String {
    let s = seconds.max(0.0) as i64;
    format!("{}:{:02}", s / 60, s % 60)
}

// ── Uso de Claude Code ──

#[derive(Clone)]
pub struct Usage {
    pub when: f64,
    pub model: String,
    pub tokens_in: u64,
    pub tokens_out: u64,
    pub cache_write: u64,
    pub cache_read: u64,
}

type Stamp = (SystemTime, u64);
type FileRecords = HashMap<String, Usage>;
static USAGE_FILES: OnceLock<Mutex<HashMap<PathBuf, (Stamp, FileRecords)>>> = OnceLock::new();

fn limits_file() -> PathBuf {
    home().join(".cache/demon-gpt/claude-limits.json")
}

fn alerts_file() -> PathBuf {
    home().join(".cache/demon-gpt/claude-alerts.json")
}

fn usage_line(line: &str) -> Option<(String, Usage)> {
    let item: Value = serde_json::from_str(line).ok()?;
    let msg = item.get("message")?;
    let u = msg.get("usage")?;
    if item["type"] != "assistant" || msg["model"] == "<synthetic>" {
        return None;
    }
    let when = DateTime::parse_from_rfc3339(item["timestamp"].as_str()?).ok()?.timestamp_micros() as f64 / 1e6;
    let count = |k: &str| u[k].as_u64().unwrap_or(0);
    let request = item["requestId"].as_str().unwrap_or("");
    // una respuesta se escribe varias veces mientras llega: vale la última
    Some((
        format!("{}:{request}", msg["id"].as_str()?),
        Usage {
            when,
            model: msg["model"].as_str().unwrap_or("?").to_string(),
            tokens_in: count("input_tokens"),
            tokens_out: count("output_tokens"),
            cache_write: count("cache_creation_input_tokens"),
            cache_read: count("cache_read_input_tokens"),
        },
    ))
}

fn usage_records(path: &Path) -> FileRecords {
    let bytes = std::fs::read(path).unwrap_or_default();
    let text = String::from_utf8_lossy(&bytes);
    text.lines().filter(|l| l.contains("\"usage\"")).filter_map(usage_line).collect()
}

pub fn summarize_usage<'a>(records: impl Iterator<Item = &'a Usage>, now: f64) -> Value {
    let local = Local.timestamp_opt(now as i64, 0).single().unwrap_or_else(Local::now);
    let midnight = now.floor() - f64::from(local.num_seconds_from_midnight());
    let spans = [("Hoy", midnight), ("7 días", now - 7.0 * 86400.0), ("30 días", now - 30.0 * 86400.0)];
    let mut totals = [(0u64, 0u64, 0u64); 3];
    let mut models: BTreeMap<String, u64> = BTreeMap::new();
    for r in records {
        let tokens = r.tokens_in + r.tokens_out + r.cache_write;
        for (i, (_, start)) in spans.iter().enumerate() {
            if r.when >= *start {
                totals[i].0 += 1;
                totals[i].1 += tokens;
                totals[i].2 += r.cache_read;
            }
        }
        if r.when >= spans[1].1 {
            *models.entry(r.model.clone()).or_default() += tokens;
        }
    }
    let mut total_map = Map::new();
    for (i, (name, _)) in spans.iter().enumerate() {
        let (messages, tokens, cache) = totals[i];
        total_map.insert((*name).into(), json!({"messages": messages, "tokens": tokens, "cache": cache}));
    }
    let mut ranked: Vec<(String, u64)> = models.into_iter().collect();
    ranked.sort_by_key(|m| std::cmp::Reverse(m.1));
    ranked.truncate(3);
    json!({"totals": total_map, "models": ranked})
}

fn lenient_f64(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str()?.trim().parse().ok())
}

pub fn plan_window(raw: &Value, now: f64) -> Option<Value> {
    let (pct, resets) = (lenient_f64(raw.get("used_percentage")?)?, lenient_f64(raw.get("resets_at")?)?);
    if !(0.0..=200.0).contains(&pct) || resets > now + 400.0 * 86400.0 {
        return None;
    }
    Some(if resets <= now { json!({"pct": 0.0, "left": 0.0}) } else { json!({"pct": pct.min(100.0), "left": resets - now}) })
}

fn jsonl_files(root: &Path, out: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(root).into_iter().flatten().flatten() {
        let path = entry.path();
        match entry.file_type() {
            Ok(t) if t.is_dir() => jsonl_files(&path, out),
            Ok(t) if t.is_file() && path.extension().is_some_and(|e| e == "jsonl") => out.push(path),
            _ => {}
        }
    }
}

pub fn claude_usage() -> Res<Value> {
    let t = now();
    let mut files = vec![];
    jsonl_files(&home().join(".claude/projects"), &mut files);
    let oldest = SystemTime::now() - Duration::from_secs(31 * 86400);
    let mut cache = USAGE_FILES.get_or_init(Default::default).lock().map_err(err)?;
    let mut alive = HashSet::new();
    for path in files {
        let Ok(meta) = path.metadata() else { continue };
        let Ok(modified) = meta.modified() else { continue };
        if modified < oldest {
            continue;
        }
        let stamp = (modified, meta.len());
        if cache.get(&path).is_none_or(|(old, _)| *old != stamp) {
            let records = usage_records(&path);
            cache.insert(path.clone(), (stamp, records));
        }
        alive.insert(path);
    }
    cache.retain(|p, _| alive.contains(p));
    let mut merged: HashMap<&str, &Usage> = HashMap::new();
    for (_, records) in cache.values() {
        merged.extend(records.iter().map(|(k, v)| (k.as_str(), v)));
    }
    let mut result = summarize_usage(merged.values().copied(), t);
    let saved: Value = std::fs::read_to_string(limits_file()).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null);
    let limits = &saved["rate_limits"];
    result["five_hour"] = plan_window(&limits["five_hour"], t).unwrap_or(Value::Null);
    result["seven_day"] = plan_window(&limits["seven_day"], t).unwrap_or(Value::Null);
    Ok(result)
}

pub fn compact(n: f64) -> String {
    for (size, unit) in [(1e9, "B"), (1e6, "M"), (1e3, "K")] {
        if n >= size {
            return format!("{:.1}{unit}", n / size);
        }
    }
    (n as i64).to_string()
}

pub fn remaining(seconds: f64) -> String {
    let minutes = (seconds / 60.0).floor() as i64;
    if minutes >= 1440 {
        format!("{} d {} h", minutes / 1440, minutes % 1440 / 60)
    } else if minutes >= 60 {
        format!("{} h {} min", minutes / 60, minutes % 60)
    } else {
        format!("{minutes} min")
    }
}

/// Monitor y geometría si Dota 2 está a la vista, aunque el foco lo tenga el panel.
#[derive(Clone, Debug, PartialEq)]
pub struct GameWindow {
    pub model: String,
    pub at: (i64, i64),
    pub size: (i64, i64),
}

pub fn find_dota(monitors: &Value, clients: &Value) -> Option<GameWindow> {
    let list = monitors.as_array()?;
    for win in clients.as_array()? {
        let class = win["class"].as_str().unwrap_or("").to_lowercase();
        let Some(ws) = win["workspace"]["id"].as_i64() else { continue };
        let monitor = list.iter().find(|m| m["activeWorkspace"]["id"].as_i64() == Some(ws));
        if let Some(m) = monitor {
            if win["hidden"] != true && (class.contains("dota2") || class == "steam_app_570") {
                let pair = |v: &Value| Some((v[0].as_i64()?, v[1].as_i64()?));
                return Some(GameWindow { model: m["model"].as_str()?.into(), at: pair(&win["at"])?, size: pair(&win["size"])? });
            }
        }
    }
    None
}

pub fn dota_window() -> Option<GameWindow> {
    let monitors = serde_json::from_str(&run4(&["hyprctl", "monitors", "-j"]).1).ok()?;
    let clients = serde_json::from_str(&run4(&["hyprctl", "clients", "-j"]).1).ok()?;
    find_dota(&monitors, &clients)
}

// ── Audio y Discord ──

fn props(stream: &Value) -> &Value {
    &stream["properties"]
}

fn is_discord_voice(stream: &Value) -> bool {
    let p = props(stream);
    p["application.process.binary"].as_str().unwrap_or("").eq_ignore_ascii_case("discord")
        && p["application.name"] == "WEBRTC VoiceEngine"
}

fn audio_streams(kind: &str) -> Vec<Value> {
    let (rc, out) = run4(&["pactl", "-f", "json", "list", kind]);
    if rc != 0 || out.is_empty() {
        return vec![];
    }
    serde_json::from_str(&out).unwrap_or_default()
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Discord {
    pub mics: Vec<i64>,
    pub outputs: Vec<i64>,
    pub mic_muted: bool,
    pub deaf: bool,
}

pub fn discord_from(sources: &[Value], sinks: &[Value]) -> Discord {
    let pick = |list: &[Value]| -> Vec<(i64, bool)> {
        list.iter()
            .filter(|s| is_discord_voice(s))
            .filter_map(|s| Some((s["index"].as_i64()?, s["mute"].as_bool().unwrap_or(false))))
            .collect()
    };
    let (mics, outputs) = (pick(sources), pick(sinks));
    Discord {
        mic_muted: !mics.is_empty() && mics.iter().all(|m| m.1),
        deaf: !outputs.is_empty() && outputs.iter().all(|m| m.1),
        mics: mics.iter().map(|m| m.0).collect(),
        outputs: outputs.iter().map(|m| m.0).collect(),
    }
}

pub fn discord_state() -> Discord {
    discord_from(&audio_streams("source-outputs"), &audio_streams("sink-inputs"))
}

/// Silencia solo los flujos de voz de Discord; el micrófono del sistema no se toca.
pub fn discord_apply(mic_muted: Option<bool>, deaf: Option<bool>) -> Discord {
    let state = discord_state();
    let flag = |on: bool| if on { "1" } else { "0" };
    if let Some(on) = mic_muted.filter(|on| *on != state.mic_muted) {
        for index in &state.mics {
            run4(&["pactl", "set-source-output-mute", &index.to_string(), flag(on)]);
        }
    }
    if let Some(on) = deaf.filter(|on| *on != state.deaf) {
        for index in &state.outputs {
            run4(&["pactl", "set-sink-input-mute", &index.to_string(), flag(on)]);
        }
    }
    discord_state()
}

/// Avisa una sola vez por nivel y por ventana del plan.
pub fn limit_alerts(limits: &Value, seen: &Map<String, Value>, now: f64) -> (Vec<String>, Map<String, Value>) {
    let (mut messages, mut seen) = (vec![], seen.clone());
    for (key, name) in [("five_hour", "sesión de 5 horas"), ("seven_day", "semana")] {
        let raw = &limits[key];
        let Some(window) = plan_window(raw, now) else { continue };
        let (pct, left) = (window["pct"].as_f64().unwrap_or(0.0), window["left"].as_f64().unwrap_or(0.0));
        if left == 0.0 {
            continue;
        }
        let mark = format!("{key}:{}", lenient_f64(&raw["resets_at"]).unwrap_or(0.0) as i64);
        let Some(level) = [95, 80].into_iter().find(|l| pct >= f64::from(*l)) else { continue };
        if seen.get(&mark).and_then(Value::as_i64).unwrap_or(0) < i64::from(level) {
            seen.insert(mark, json!(level));
            messages.push(format!("Llevas {pct:.0} % de la {name}; se reinicia en {}.", remaining(left)));
        }
    }
    (messages, seen)
}

pub fn check_claude_limits() {
    let read = |p: PathBuf| std::fs::read_to_string(p).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok());
    let Some(saved) = read(limits_file()) else { return };
    let Some(limits) = saved.get("rate_limits") else { return };
    let seen = read(alerts_file()).and_then(|v| v.as_object().cloned()).unwrap_or_default();
    let (messages, seen) = limit_alerts(limits, &seen, now());
    if !messages.is_empty() {
        let _ = std::fs::write(alerts_file(), Value::Object(seen).to_string());
        run4(&["notify-send", "-a", "Demon GPT", "Límite de Claude", &messages.join(" ")]);
    }
}

fn stream_name(stream: &Value) -> String {
    let p = props(stream);
    let name = [&p["application.name"], &p["application.process.binary"]]
        .into_iter()
        .find_map(|v| v.as_str().filter(|s| !s.is_empty()))
        .unwrap_or("App");
    if name == "WEBRTC VoiceEngine" { "Discord".into() } else { name.into() }
}

fn stream_percent(stream: &Value) -> i64 {
    stream["volume"]
        .as_object()
        .into_iter()
        .flat_map(|m| m.values())
        .filter_map(|c| c["value_percent"].as_str()?.trim_end_matches('%').parse().ok())
        .max()
        .unwrap_or(100)
}

pub fn mixer_state() -> Res<Value> {
    let mut streams: Vec<(String, i64, Value)> = audio_streams("sink-inputs")
        .iter()
        .filter_map(|s| {
            let (index, name) = (s["index"].as_i64()?, stream_name(s));
            let row = json!({"index": index, "name": name, "volume": stream_percent(s), "mute": s["mute"]});
            Some((name.to_lowercase(), index, row))
        })
        .collect();
    streams.sort_by(|a, b| (&a.0, a.1).cmp(&(&b.0, b.1)));
    let out = run4(&["wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@"]).1;
    let level = out.split_whitespace().find_map(|w| w.parse::<f64>().ok());
    let master = json!({"volume": level.map_or(100, |v| (v * 100.0).round() as i64), "mute": out.contains("MUTED")});
    Ok(json!({"master": master, "streams": streams.into_iter().map(|s| s.2).collect::<Vec<_>>()}))
}

fn percent(volume: f64) -> String {
    format!("{}%", (volume as i64).clamp(0, 100))
}

pub fn set_stream(index: i64, volume: Option<f64>, mute: Option<bool>) {
    let target = index.to_string();
    if let Some(v) = volume {
        run4(&["pactl", "set-sink-input-volume", &target, &percent(v)]);
    }
    if let Some(m) = mute {
        run4(&["pactl", "set-sink-input-mute", &target, if m { "1" } else { "0" }]);
    }
}

pub fn set_master(volume: Option<f64>, mute: Option<bool>) {
    if let Some(v) = volume {
        run4(&["wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", &percent(v)]);
    }
    if let Some(m) = mute {
        run4(&["wpctl", "set-mute", "@DEFAULT_AUDIO_SINK@", if m { "1" } else { "0" }]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn elige_reproductor() {
        let s = |a: &str, b: &str| (a.to_string(), b.to_string());
        let list = [s("brave", "Playing"), s("spotify", "Paused"), s("plasma-browser-integration", "Playing")];
        assert_eq!(pick_player(&list), Some(1));
        assert_eq!(pick_player(&[s("a", "Paused"), s("b", "Playing")]), Some(1));
        assert_eq!(pick_player(&[]), None);
    }

    #[test]
    fn formatos() {
        assert_eq!(clock(125.9), "2:05");
        assert_eq!(compact(1_500_000.0), "1.5M");
        assert_eq!(compact(999.0), "999");
        assert_eq!(remaining(90000.0), "1 d 1 h");
        assert_eq!(remaining(3700.0), "1 h 1 min");
    }

    #[test]
    fn ventana_del_plan() {
        let w = plan_window(&json!({"used_percentage": 150, "resets_at": 200}), 100.0).unwrap();
        assert_eq!((w["pct"].as_f64(), w["left"].as_f64()), (Some(100.0), Some(100.0)));
        assert_eq!(plan_window(&json!({"used_percentage": 5, "resets_at": 50}), 100.0).unwrap()["left"], 0.0);
        assert!(plan_window(&json!({"used_percentage": 500, "resets_at": 200}), 100.0).is_none());
    }

    #[test]
    fn avisa_una_vez_por_nivel() {
        let limits = json!({"five_hour": {"used_percentage": 96, "resets_at": 4000}});
        let (first, seen) = limit_alerts(&limits, &Map::new(), 400.0);
        assert_eq!(first, ["Llevas 96 % de la sesión de 5 horas; se reinicia en 1 h 0 min."]);
        assert!(limit_alerts(&limits, &seen, 500.0).0.is_empty());
    }

    #[test]
    fn solo_toca_la_voz_de_discord() {
        let voice = |i, m| json!({"index": i, "mute": m, "properties": {"application.process.binary": "Discord", "application.name": "WEBRTC VoiceEngine"}});
        let other = json!({"index": 9, "mute": false, "properties": {"application.name": "Brave"}});
        let d = discord_from(&[voice(1, true), other], &[voice(2, false)]);
        assert_eq!(d, Discord { mics: vec![1], outputs: vec![2], mic_muted: true, deaf: false });
    }

    #[test]
    fn encuentra_dota_aunque_no_tenga_el_foco() {
        let monitors = json!([{"model": "AOC", "activeWorkspace": {"id": 7}}]);
        let dota = json!({"class": "dota2", "workspace": {"id": 7}, "at": [0, 0], "size": [1920, 1080], "hidden": false});
        let clients = json!([{"class": "x", "workspace": {}}, dota]);
        assert_eq!(find_dota(&monitors, &clients).unwrap().model, "AOC");
        assert!(find_dota(&json!([{"model": "AOC", "activeWorkspace": {"id": 2}}]), &clients).is_none());
    }
}
