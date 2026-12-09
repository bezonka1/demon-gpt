//! Demon GPT: servidor local. Solo escucha en 127.0.0.1 porque `/api/code/exec` ejecuta comandos.
mod claude;
mod agent;
mod hub;
mod llm;
mod repeat;
mod store;
mod web;

use agent::{compress_history, last_history, plan_commands, prefix, system_prompt, text_of};
use axum::body::{Body, to_bytes};
use axum::http::{HeaderMap, Method, Request, Response, StatusCode, header};
use indexmap::IndexMap;
use llm::{Msg, complete};
use percent_encoding::percent_decode_str;
use regex::Regex;
use serde_json::{Value, json};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use store::Store;

const ASK_TTL: f64 = 300.0;
const DOTA_STALE: f64 = 25.0;
const CLAUDE_GRACE: f64 = 4.0;
const CLAUDE_SESSION_TTL: f64 = 1800.0;
const OVERLAY_ALIVE: f64 = 3.0;
const MAX_BODY: usize = 64 * 1024 * 1024;

pub fn test_mode() -> bool {
    static ON: OnceLock<bool> = OnceLock::new();
    *ON.get_or_init(|| std::env::var_os("DEMON_TEST").is_some())
}

#[derive(Default)]
struct Live {
    state: String,
    label: String,
    commands: Vec<Value>,
    ask_id: i64,
    answer: Option<bool>,
    asked: f64,
    changed: f64,
    overlay_seen: f64,
    dota: Value,
    dota_seen: f64,
    pending: IndexMap<i64, Value>,
    sessions: IndexMap<String, Value>,
    next_claude: i64,
}

struct App {
    base: PathBuf,
    store: Store,
    token: String,
    live: Mutex<Live>,
    /// chat compartido entre todas las pantallas (PC y móvil)
    hub: Arc<hub::Hub>,
    /// acceso desde el móvil por la red local: apagado por defecto, con clave secreta en el QR
    lan_on: std::sync::atomic::AtomicBool,
    lan_token: String,
    port: u16,
}

/// Veces que se reintenta una respuesta que se quedó en bucle.
const MAX_LOOP_RETRIES: usize = 2;

/// Conversación por voz: la respuesta se lee en voz alta con Piper.
/// Voz del demonio en Fish Audio (modelo de voz elegido por el usuario).
// Voz de Fish Audio: define FISH_VOICE_ID con tu propia referencia.
fn fish_voice() -> String {
    std::env::var("FISH_VOICE_ID").unwrap_or_default()
}

fn fish_tts(text: &str) -> Result<Vec<u8>, String> {
    let home = std::path::PathBuf::from(std::env::var("HOME").unwrap_or_default());
    let key = std::fs::read_to_string(home.join(".config/fishaudio/key")).map_err(|_| "sin clave".to_string())?;
    // el modelo gratuito; FISH_MODEL lo cambia si se añade crédito (s2-pro…)
    let model = std::env::var("FISH_MODEL").unwrap_or_else(|_| "s2.1-pro-free".into());
    let resp = ureq::post("https://api.fish.audio/v1/tts")
        .timeout(std::time::Duration::from_secs(30))
        .set("Authorization", &format!("Bearer {}", key.trim()))
        .set("model", &model)
        .set("Content-Type", "application/json")
        .send_string(&json!({"text": text, "reference_id": fish_voice(), "format": "mp3", "latency": "balanced"}).to_string())
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    std::io::Read::read_to_end(&mut resp.into_reader(), &mut out).map_err(|e| e.to_string())?;
    Ok(out)
}

const VOICE_HINT: &str = "El usuario te está hablando por voz y tu respuesta se leerá en voz alta. Responde en español, \
     breve (1 a 3 frases), natural, sin markdown, listas, emojis ni código. Si haces algo en la PC, \
     hazlo y di en una frase qué hiciste y el resultado.";

type Reply = Response<Body>;

fn now() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0.0, |d| d.as_secs_f64())
}

fn respond(status: StatusCode, kind: &str, body: impl Into<Body>) -> Reply {
    Response::builder().status(status).header(header::CONTENT_TYPE, kind).body(body.into()).expect("respuesta válida")
}

fn send(value: Value) -> Reply {
    respond(StatusCode::OK, "application/json", value.to_string())
}

fn detail(status: StatusCode, text: &str) -> Reply {
    respond(status, "application/json", json!({"detail": text}).to_string())
}

fn server_error(err: impl std::fmt::Display) -> Reply {
    eprintln!("error: {err}");
    respond(StatusCode::INTERNAL_SERVER_ERROR, "text/plain; charset=utf-8", "Internal Server Error")
}

/// Mismo texto que Python para los decimales grandes: `1e+21`, no `1e21`.
fn python_json(value: &Value) -> String {
    static EXP: OnceLock<Regex> = OnceLock::new();
    let re = EXP.get_or_init(|| Regex::new(r"([0-9])e([0-9])").expect("regex fija"));
    match value {
        Value::Number(_) => re.replace_all(&value.to_string(), "${1}e+${2}").into_owned(),
        Value::Array(a) => format!("[{}]", a.iter().map(python_json).collect::<Vec<_>>().join(",")),
        Value::Object(o) => {
            let items: Vec<String> =
                o.iter().map(|(k, v)| format!("{}:{}", Value::from(k.as_str()), python_json(v))).collect();
            format!("{{{}}}", items.join(","))
        }
        other => other.to_string(),
    }
}

fn invalid(errors: Vec<Value>) -> Reply {
    let body = python_json(&json!({"detail": errors}));
    respond(StatusCode::UNPROCESSABLE_ENTITY, "application/json", body)
}

#[derive(Clone, Copy)]
enum Kind {
    Str,
    Int,
    Bool,
    List,
    ListStr,
    ListObj,
}

fn parse_bool(text: &str) -> Option<bool> {
    match text.to_lowercase().as_str() {
        "1" | "on" | "t" | "true" | "y" | "yes" => Some(true),
        "0" | "off" | "f" | "false" | "n" | "no" => Some(false),
        _ => None,
    }
}

fn field_error(kind: Kind, value: &Value) -> Option<(&'static str, &'static str)> {
    let string = ("string_type", "Input should be a valid string");
    let list = ("list_type", "Input should be a valid list");
    match kind {
        Kind::Str => (!value.is_string()).then_some(string),
        Kind::Int => {
            let ok = value.is_i64() || value.is_u64() || value.as_str().is_some_and(|s| s.trim().parse::<i64>().is_ok());
            (!ok).then_some(("int_parsing", "Input should be a valid integer, unable to parse string as an integer"))
        }
        Kind::Bool => {
            let ok = value.is_boolean()
                || value.as_i64().is_some_and(|n| n == 0 || n == 1)
                || value.as_str().is_some_and(|s| parse_bool(s).is_some());
            (!ok).then_some(("bool_parsing", "Input should be a valid boolean, unable to interpret input"))
        }
        Kind::List => (!value.is_array()).then_some(list),
        Kind::ListStr => match value.as_array() {
            None => Some(list),
            Some(a) => a.iter().any(|v| !v.is_string()).then_some(string),
        },
        Kind::ListObj => match value.as_array() {
            None => Some(list),
            Some(a) => a.iter().any(|v| !v.is_object()).then_some(("dict_type", "Input should be a valid dictionary")),
        },
    }
}

/// Valida el cuerpo como lo hace FastAPI, con el mismo formato de error 422.
fn validate(raw: &[u8], fields: &[(&str, Kind, bool)]) -> Result<Value, Reply> {
    if raw.is_empty() {
        return Err(invalid(vec![json!({"type": "missing", "loc": ["body"], "msg": "Field required", "input": null})]));
    }
    let body: Value = serde_json::from_slice(raw).map_err(|e| {
        invalid(vec![json!({"type": "json_invalid", "loc": ["body", e.column()], "msg": "JSON decode error",
                            "input": {}, "ctx": {"error": e.to_string()}})])
    })?;
    if !body.is_object() {
        return Err(invalid(vec![json!({"type": "model_attributes_type", "loc": ["body"],
            "msg": "Input should be a valid dictionary or object to extract fields from", "input": body})]));
    }
    let mut errors = vec![];
    for (name, kind, required) in fields {
        match body.get(*name) {
            None if *required => {
                errors.push(json!({"type": "missing", "loc": ["body", name], "msg": "Field required", "input": body}))
            }
            None => {}
            Some(value) => {
                if let Some((kind, msg)) = field_error(*kind, value) {
                    errors.push(json!({"type": kind, "loc": ["body", name], "msg": msg, "input": value}));
                }
            }
        }
    }
    if errors.is_empty() { Ok(body) } else { Err(invalid(errors)) }
}

fn get_str<'a>(body: &'a Value, key: &str) -> &'a str {
    body.get(key).and_then(Value::as_str).unwrap_or("")
}

fn get_list<'a>(body: &'a Value, key: &str) -> &'a [Value] {
    body.get(key).and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

fn get_int(body: &Value, key: &str) -> i64 {
    let v = &body[key];
    v.as_i64().or_else(|| v.as_str()?.trim().parse().ok()).unwrap_or(0)
}

fn get_bool(body: &Value, key: &str) -> bool {
    let v = &body[key];
    v.as_bool().or_else(|| v.as_i64().map(|n| n == 1)).or_else(|| parse_bool(v.as_str()?)).unwrap_or(false)
}

fn folder_name(cwd: &str) -> String {
    cwd.split('/').rfind(|p| !p.is_empty() && *p != ".").unwrap_or("/").to_string()
}

fn same_secret(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn dota_token() -> String {
    use std::os::unix::fs::OpenOptionsExt;
    if test_mode() {
        return "test-token".into();
    }
    let path = Path::new(&agent::home()).join(".cache/demon-gpt/dota-token");
    if let Ok(text) = std::fs::read_to_string(&path) {
        return text.trim().to_string();
    }
    let mut bytes = [0u8; 24];
    let token = std::fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut bytes))
        .map(|()| bytes.iter().map(|b| format!("{b:02x}")).collect::<String>())
        .expect("sin /dev/urandom no se puede crear el token");
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(&path) {
        let _ = std::io::Write::write_all(&mut f, token.as_bytes());
    }
    token
}

fn parse_gsi(data: &Value) -> Value {
    let team = data["player"]["team_name"].as_str();
    let (mut radiant, mut dire, mut bans) = (vec![], vec![], vec![]);
    for (key, is_radiant) in [("team2", true), ("team3", false)] {
        let info = &data["draft"][key];
        for i in 0..5 {
            if let Some(pick) = info[format!("pick{i}_id")].as_i64().filter(|n| *n > 0) {
                if is_radiant { radiant.push(pick) } else { dire.push(pick) }
            }
            if let Some(ban) = info[format!("ban{i}_id")].as_i64().filter(|n| *n > 0) {
                bans.push(ban);
            }
        }
    }
    let (enemies, allies) = match team {
        Some("radiant") => (dire, radiant),
        Some("dire") => (radiant, dire),
        _ => (vec![], vec![]),
    };
    let owned: Vec<&str> = data["items"]
        .as_object()
        .into_iter()
        .flat_map(|m| m.values())
        .filter_map(|v| v["name"].as_str())
        .filter(|n| *n != "empty")
        .map(|n| n.strip_prefix("item_").unwrap_or(n))
        .collect();
    let map = &data["map"];
    json!({"hero_id": data["hero"]["id"].as_i64().filter(|n| *n > 0), "team": team, "enemies": enemies,
           "allies": allies, "bans": bans, "owned": owned,
           "game_state": map.get("game_state").cloned().unwrap_or(json!("")),
           "match_id": map.get("matchid").cloned().unwrap_or(Value::Null),
           "clock": map.get("clock_time").cloned().unwrap_or(Value::Null)})
}

fn tail_chars(text: &str, n: usize) -> String {
    let count = text.chars().count();
    text.chars().skip(count.saturating_sub(n)).collect()
}

fn run_command(cmd: &str) -> Value {
    use std::os::unix::process::CommandExt;
    let cmd = cmd.trim();
    let result = |out: &str, err: &str, code: i32| json!({"command": cmd, "stdout": out, "stderr": err, "exit_code": code});
    if test_mode() {
        return result("", "Desactivado en pruebas", -1);
    }
    if agent::is_blocked(cmd) {
        return result("", "Bloqueado por seguridad.", -1);
    }
    // instalar tarda y hay que escribir la contraseña
    let limit = if cmd.starts_with("pkexec ") { 600 } else { 60 };
    let mut child = match Command::new("/bin/sh")
        .args(["-c", cmd])
        .current_dir(agent::home())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0)
        .spawn()
    {
        Ok(child) => child,
        Err(e) => return result("", &e.to_string(), -1),
    };
    let drain = |mut pipe: Box<dyn Read + Send>| {
        std::thread::spawn(move || {
            let mut bytes = vec![];
            let _ = pipe.read_to_end(&mut bytes);
            String::from_utf8_lossy(&bytes).into_owned()
        })
    };
    let out = drain(Box::new(child.stdout.take().expect("stdout")));
    let err = drain(Box::new(child.stderr.take().expect("stderr")));
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let (out, err) = (out.join().unwrap_or_default(), err.join().unwrap_or_default());
                return result(&tail_chars(&out, 4000), &tail_chars(&err, 2000), status.code().unwrap_or(-1));
            }
            Ok(None) if start.elapsed() < Duration::from_secs(limit) => std::thread::sleep(Duration::from_millis(50)),
            _ => {
                // SAFETY: señal al grupo creado para este hijo con `process_group(0)`.
                unsafe { libc::kill(-(child.id() as i32), libc::SIGKILL) };
                let _ = child.wait();
                return result("", &format!("Tardó más de {limit} s"), -1);
            }
        }
    }
}

/// Salida del programa si termina bien y a tiempo; si no, su error.
fn run_limited(mut command: Command, seconds: u64) -> Result<String, String> {
    let mut child = command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    let start = Instant::now();
    while child.try_wait().map_err(|e| e.to_string())?.is_none() {
        if start.elapsed() > Duration::from_secs(seconds) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("tardó más de {seconds} s"));
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).into_owned())
    }
}

fn find_bytes(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// Contenido del campo `name` de un formulario multipart.
fn multipart_file<'a>(headers: &HeaderMap, raw: &'a [u8], name: &str) -> Option<&'a [u8]> {
    let kind = headers.get(header::CONTENT_TYPE)?.to_str().ok()?;
    let boundary = kind.split(';').find_map(|p| p.trim().strip_prefix("boundary="))?.trim_matches('"');
    let marker = format!("--{boundary}").into_bytes();
    let wanted = format!("name=\"{name}\"").into_bytes();
    let mut rest = &raw[find_bytes(raw, &marker)? + marker.len()..];
    loop {
        let head_end = find_bytes(rest, b"\r\n\r\n")?;
        let body = &rest[head_end + 4..];
        let closing = format!("\r\n--{boundary}").into_bytes();
        let end = find_bytes(body, &closing)?;
        if find_bytes(&rest[..head_end], &wanted).is_some() {
            return Some(&body[..end]);
        }
        rest = &body[end + closing.len()..];
    }
}

impl App {
    fn live(&self) -> std::sync::MutexGuard<'_, Live> {
        self.live.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn chat(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let body = validate(raw, &[("message", Kind::Str, true), ("history", Kind::List, false)])?;
        let start = Instant::now();
        let message = get_str(&body, "message");
        let mut history = get_list(&body, "history");
        // la app ya incluye el mensaje actual al final del historial
        if history.last().and_then(|h| h.get("content")).and_then(Value::as_str) == Some(message) {
            history = &history[..history.len() - 1];
        }
        // Hermes Agent decide y ejecuta él mismo (terminal, web, descargas): ya no hace falta
        // plan_commands ni el contexto web previo.
        let mut msgs = vec![Msg::new("system", system_prompt(&self.store))];
        msgs.extend(compress_history(history));
        msgs.push(Msg::new("user", message));
        let effort = match body.get("effort").and_then(Value::as_str) {
            Some(e @ ("low" | "medium" | "high")) => e,
            _ => "medium",
        };
        let r = if body.get("mode").and_then(Value::as_str) == Some("direct") {
            llm::direct(&msgs, effort != "low")
        } else {
            llm::agent(&msgs, effort)
        }
        .map_err(server_error)?;
        let ms = start.elapsed().as_millis() as i64;
        self.store.record_chat(ms, r.prompt_tokens, r.completion_tokens);
        Ok(send(json!({"response": r.text, "elapsed_ms": ms, "classification": null})))
    }

    /// Igual que `chat` pero en streaming: emite SSE con el razonamiento y la respuesta según llegan.
    fn chat_stream(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let body = validate(raw, &[("message", Kind::Str, true), ("history", Kind::List, false)])?;
        let message = get_str(&body, "message").to_string();
        let mut history = get_list(&body, "history");
        if history.last().and_then(|h| h.get("content")).and_then(Value::as_str) == Some(message.as_str()) {
            history = &history[..history.len() - 1];
        }
        let mut msgs = vec![Msg::new("system", system_prompt(&self.store))];
        msgs.extend(compress_history(history));
        if body.get("voice").and_then(Value::as_bool) == Some(true) {
            // conversación por voz: la respuesta se lee en alto con Piper
            msgs.push(Msg::new("system", VOICE_HINT));
        }
        msgs.push(Msg::new("user", message));
        let effort = match body.get("effort").and_then(Value::as_str) {
            Some(e @ ("low" | "medium" | "high")) => e,
            _ => "medium",
        }
        .to_string();
        let mode = if body.get("mode").and_then(Value::as_str) == Some("direct") { "direct" } else { "agent" }.to_string();

        // el productor (ureq bloqueante) corre en su hilo y va empujando fragmentos al stream
        let (tx, rx) = tokio::sync::mpsc::channel::<Result<axum::body::Bytes, std::io::Error>>(64);
        std::thread::spawn(move || {
            // false = la pantalla se cerró: deja de generar
            let send = |v: Value| tx.blocking_send(Ok(axum::body::Bytes::from(format!("data: {v}\n\n")))).is_ok();
            let mut emit = |r: &str, c: &str| {
                (r.is_empty() || send(json!({"type": "reasoning", "t": r}))) && (c.is_empty() || send(json!({"type": "content", "t": c})))
            };
            let result = llm::stream(&msgs, &mode, &effort, None, &mut emit);
            let _ = match result {
                Ok(()) => send(json!({"type": "done"})),
                Err(e) => send(json!({"type": "error", "t": e})),
            };
        });
        Response::builder()
            .header(header::CONTENT_TYPE, "text/event-stream")
            .header(header::CACHE_CONTROL, "no-cache")
            .body(Body::from_stream(tokio_stream::wrappers::ReceiverStream::new(rx)))
            .map_err(server_error)
    }

    /// Chat compartido: cualquier pantalla envía; la respuesta se genera aquí y se emite a todas.
    fn chat_send(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let body = validate(raw, &[("message", Kind::Str, true)])?;
        let message = get_str(&body, "message").trim().to_string();
        if message.is_empty() {
            return Err(detail(StatusCode::BAD_REQUEST, "mensaje vacío"));
        }
        let voice = body.get("voice").and_then(Value::as_bool) == Some(true);
        // por voz nunca el modo directo: la conversación también puede actuar en la PC.
        // "claude" = Claude Code con Haiku por la terminal (el avatar lo usa para responder rápido)
        let mode = match body.get("mode").and_then(Value::as_str) {
            Some("claude") => "claude",
            Some("direct") if !voice => "direct",
            _ => "agent",
        };
        let effort = match body.get("effort").and_then(Value::as_str) {
            Some(e @ ("low" | "medium" | "high")) => e,
            _ => "medium",
        }
        .to_string();
        let chat = body.get("chat").and_then(Value::as_str);
        let workspace = body.get("workspace").and_then(Value::as_str);
        let started = self.hub.start(chat, workspace, &message, mode, voice).map_err(|e| detail(StatusCode::CONFLICT, e))?;
        let mut msgs = vec![Msg::new("system", system_prompt(&self.store))];
        if let Some(ws) = &started.workspace {
            msgs.push(Msg::new("system", format!(
                "Espacio de trabajo de este chat: {ws}\nEs la carpeta del proyecto: trabaja, lee y crea archivos dentro de ella \
                 (usa rutas absolutas o haz cd ahí) salvo que el usuario pida otra cosa."
            )));
        }
        // agente: Hermes guarda la conversación entera en la sesión del chat y la compacta al llenarse;
        // directo (35B sin Hermes): resumen propio de lo anterior
        let session = (mode != "direct").then(|| started.session.clone()); // Hermes y Claude Code guardan la sesión
        if session.is_none() {
            msgs.extend(compress_history(&started.history));
        }
        if voice {
            msgs.push(Msg::new("system", VOICE_HINT));
        }
        msgs.push(Msg::new("user", message.clone()));
        let (id, chat_id) = (started.id, started.chat.clone());
        let (hub, mode) = (self.hub.clone(), mode.to_string());
        let check_text = !repeat::asked_to_repeat(&message); // si pidió repetir algo, el texto no se corta
        std::thread::spawn(move || {
            let t0 = Instant::now();
            let mut msgs = msgs;
            // lo ya limpio de intentos anteriores (sin las copias del bucle)
            let (mut think_all, mut text_all) = (String::new(), String::new());
            let mut result = Ok(());
            for attempt in 0..=MAX_LOOP_RETRIES {
                let (mut think_new, mut text_new, mut since) = (String::new(), String::new(), 0usize);
                let mut looped: Option<String> = None;
                result = llm::stream(&msgs, &mode, &effort, session.as_deref(), &mut |think, text| {
                    if think.is_empty() && text.is_empty() {
                        return !hub.stopped(); // latido: solo mirar la parada
                    }
                    hub.delta(id, think, text);
                    // los pasos de herramientas se muestran pero no cuentan para el detector de bucles
                    // shortcut: tras recortar un bucle, hub.replace los quita del razonamiento; no merece más
                    if !think.contains(llm::TOOL_MARK) {
                        think_new.push_str(think);
                    }
                    text_new.push_str(text);
                    since += think.len() + text.len();
                    if since >= 120 {
                        since = 0;
                        looped = repeat::looping(&think_new).or_else(|| if check_text { repeat::looping(&text_new) } else { None });
                        if looped.is_some() {
                            return false; // corta: está en bucle
                        }
                    }
                    !hub.stopped()
                });
                let Some(rep) = looped else { break };
                // quita las copias, deja constancia y le pide que replantee y siga desde donde iba
                think_all += &repeat::cut(&think_new, &rep);
                text_all += &repeat::cut(&text_new, &rep);
                if attempt == MAX_LOOP_RETRIES || hub.stopped() {
                    think_all += "\n\n⟳ Seguía repitiéndose: corté la respuesta.";
                    hub.replace(id, &think_all, &text_all);
                    break;
                }
                think_all += "\n\n⟳ Repetición detectada: me replanteo y sigo.\n\n";
                hub.replace(id, &think_all, &text_all);
                if !text_all.trim().is_empty() {
                    msgs.push(Msg::new("assistant", text_all.clone()));
                }
                msgs.push(Msg::new(
                    "user",
                    format!(
                        "[Aviso automático de Demon GPT, no del usuario] Te quedaste en bucle repitiendo: «{}». No lo repitas. \
                         Piensa de nuevo qué falta para cumplir la petición y continúa desde donde te quedaste, sin volver a escribir lo ya dicho.",
                        prefix(rep.trim(), 160)
                    ),
                ));
            }
            hub.finish(id, result.err(), t0.elapsed().as_secs_f64());
        });
        Ok(send(json!({"id": id, "chat": chat_id})))
    }

    fn chat_events(&self) -> Result<Reply, Reply> {
        Response::builder()
            .header(header::CONTENT_TYPE, "text/event-stream")
            .header(header::CACHE_CONTROL, "no-cache")
            .body(Body::from_stream(tokio_stream::wrappers::ReceiverStream::new(self.hub.subscribe())))
            .map_err(server_error)
    }

    /// Estado del acceso desde el móvil y las URL (con la clave) para el QR. Solo desde este PC.
    fn lan_info(&self) -> Value {
        let on = self.lan_on.load(std::sync::atomic::Ordering::SeqCst);
        let urls: Vec<String> = lan_ips().iter().map(|ip| format!("http://{ip}:{}/?t={}", self.port, self.lan_token)).collect();
        json!({"enabled": on, "urls": urls})
    }

    fn lan_set(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let body = validate(raw, &[("enabled", Kind::Bool, true)])?;
        let on = body["enabled"] == true;
        self.lan_on.store(on, std::sync::atomic::Ordering::SeqCst);
        let _ = std::fs::write(self.base.join("data/lan.json"), json!({"enabled": on}).to_string());
        Ok(send(self.lan_info()))
    }

    fn code_agent(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let body = validate(raw, &[("prompt", Kind::Str, true), ("history", Kind::List, false)])?;
        let prompt = get_str(&body, "prompt");
        let history = get_list(&body, "history");
        let commands = plan_commands(prompt, history).map_err(server_error)?;
        if !commands.is_empty() {
            return Ok(send(json!({"commands": commands, "text": ""})));
        }
        let mut msgs = vec![Msg::new("system", system_prompt(&self.store))];
        msgs.extend(last_history(history, 6));
        msgs.push(Msg::new("user", prompt));
        let r = complete(&msgs, 512, 0.4, 0.95).map_err(server_error)?;
        Ok(send(json!({"commands": [], "text": r.text})))
    }

    fn code_summary(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let body = validate(raw, &[("prompt", Kind::Str, true), ("results", Kind::ListObj, true)])?;
        let mut text = format!("El usuario pidio: {}\n\nResultados:\n", get_str(&body, "prompt"));
        for o in get_list(&body, "results") {
            let field = |k: &str| text_of(o.get(k).unwrap_or(&Value::Null));
            text += &format!("$ {}\n{}\n", field("command"), prefix(&field("stdout"), 1500));
            if !field("stderr").is_empty() {
                text += &format!("Error: {}\n", prefix(&field("stderr"), 500));
            }
        }
        let msgs = [
            Msg::new("system", "Eres Demon GPT. Resume resultados de comandos de forma concisa y exacta."),
            Msg::new("user", text + "\nExplica brevemente."),
        ];
        let r = complete(&msgs, 256, 0.2, 0.95).map_err(server_error)?;
        Ok(send(json!({"text": r.text})))
    }

    fn island_get(&self, query: &str) -> Result<Reply, Reply> {
        let overlay = form_urlencoded::parse(query.as_bytes()).filter(|(k, _)| k == "overlay").last();
        let overlay = match overlay {
            None => false,
            Some((_, v)) => parse_bool(&v).ok_or_else(|| {
                invalid(vec![json!({"type": "bool_parsing", "loc": ["query", "overlay"],
                    "msg": "Input should be a valid boolean, unable to interpret input", "input": v})])
            })?,
        };
        let mut s = self.live();
        let t = now();
        if overlay {
            s.overlay_seen = t;
        }
        if !s.commands.is_empty() && t - s.asked > ASK_TTL {
            s.answer = Some(false);
            s.commands.clear();
        }
        // la página dueña de estos estados puede haberse cerrado antes de reiniciarlos
        let ttl = if s.state == "done" || s.state == "error" { 6.0 } else { 180.0 };
        if s.state != "idle" && s.commands.is_empty() && t - s.changed > ttl {
            s.state = "idle".into();
            s.label = "Demon GPT".into();
        }
        // sin avisos del hook: ya se respondió en la terminal o caducó
        s.pending.retain(|_, v| t - v["seen"].as_f64().unwrap_or(0.0) <= CLAUDE_GRACE);
        s.sessions.retain(|_, v| t - v["at"].as_f64().unwrap_or(0.0) <= CLAUDE_SESSION_TTL);
        let pending: Vec<Value> = s
            .pending
            .values()
            .filter(|v| v["answer"].is_null())
            .map(|v| json!({"id": v["id"], "tool": v["tool"], "summary": v["summary"], "folder": v["folder"]}))
            .collect();
        let sessions: Vec<&Value> = s.sessions.values().collect();
        let dota = if t - s.dota_seen < DOTA_STALE { s.dota.clone() } else { Value::Null };
        Ok(send(json!({"state": s.state, "label": s.label, "commands": s.commands, "ask_id": s.ask_id,
                       "answer": s.answer, "overlay": t - s.overlay_seen < OVERLAY_ALIVE,
                       "claude": {"pending": pending, "sessions": sessions}, "dota": dota})))
    }

    fn island_set(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let body = validate(raw, &[("state", Kind::Str, true), ("label", Kind::Str, false)])?;
        let mut s = self.live();
        if s.commands.is_empty() {
            s.changed = now();
            s.state = get_str(&body, "state").into();
            s.label = get_str(&body, "label").into();
        }
        Ok(send(json!({"ok": true})))
    }

    fn island_ask(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let body = validate(raw, &[("commands", Kind::ListStr, true)])?;
        let mut s = self.live();
        s.asked = now();
        s.state = "approval".into();
        s.label = "Esperando tu permiso".into();
        s.commands = get_list(&body, "commands").to_vec();
        s.ask_id += 1;
        s.answer = None;
        Ok(send(json!({"ask_id": s.ask_id})))
    }

    fn island_answer(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let body = validate(raw, &[("ask_id", Kind::Int, true), ("ok", Kind::Bool, true)])?;
        let mut s = self.live();
        if get_int(&body, "ask_id") != s.ask_id || s.answer.is_some() {
            return Ok(send(json!({"ok": false})));
        }
        s.answer = Some(get_bool(&body, "ok"));
        s.commands.clear();
        Ok(send(json!({"ok": true})))
    }

    fn dota_gsi(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let data: Value = serde_json::from_slice(raw).map_err(server_error)?;
        let token = text_of(&data["auth"]["token"]);
        if !same_secret(&token, &self.token) {
            return Err(detail(StatusCode::FORBIDDEN, "Forbidden"));
        }
        let state = parse_gsi(&data);
        let mut s = self.live();
        s.dota = state;
        s.dota_seen = now();
        Ok(send(json!({"ok": true})))
    }

    fn claude_event(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let fields = [("session", Kind::Str, false), ("event", Kind::Str, true), ("tool", Kind::Str, false), ("cwd", Kind::Str, false)];
        let body = validate(raw, &fields)?;
        let state = match get_str(&body, "event") {
            "UserPromptSubmit" | "PreToolUse" => Some("working"),
            "Stop" => Some("done"),
            "Notification" => Some("waiting"),
            _ => None,
        };
        let session = get_str(&body, "session");
        let mut s = self.live();
        if get_str(&body, "event") == "SessionEnd" {
            s.sessions.shift_remove(session);
        } else if let Some(state) = state {
            touch(&mut s, session, get_str(&body, "cwd"), state, get_str(&body, "tool"));
        }
        Ok(send(json!({"ok": true})))
    }

    fn claude_ask(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let fields = [("session", Kind::Str, false), ("tool", Kind::Str, true), ("summary", Kind::Str, true), ("cwd", Kind::Str, false)];
        let body = validate(raw, &fields)?;
        let mut s = self.live();
        let t = now();
        if t - s.overlay_seen >= OVERLAY_ALIVE {
            return Ok(send(json!({"id": 0}))); // sin notch visible decide la terminal
        }
        s.next_claude += 1;
        let id = s.next_claude;
        let (tool, cwd) = (get_str(&body, "tool"), get_str(&body, "cwd"));
        s.pending.insert(id, json!({"id": id, "tool": tool, "summary": get_str(&body, "summary"),
                                    "folder": folder_name(cwd), "seen": t, "answer": null}));
        touch(&mut s, get_str(&body, "session"), cwd, "waiting", tool);
        Ok(send(json!({"id": id})))
    }

    fn claude_poll(&self, id: Option<i64>) -> Reply {
        let mut s = self.live();
        let Some(item) = id.and_then(|id| s.pending.get_mut(&id)) else { return send(json!({"answer": null})) };
        item["seen"] = json!(now());
        let answer = item["answer"].clone();
        if !answer.is_null() {
            s.pending.shift_remove(&id.unwrap_or(0));
        }
        send(json!({"answer": answer}))
    }

    fn claude_answer(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let body = validate(raw, &[("id", Kind::Int, true), ("ok", Kind::Bool, true)])?;
        let mut s = self.live();
        match s.pending.get_mut(&get_int(&body, "id")) {
            Some(item) if item["answer"].is_null() => {
                item["answer"] = json!(get_bool(&body, "ok"));
                Ok(send(json!({"ok": true})))
            }
            _ => Ok(send(json!({"ok": false}))),
        }
    }

    fn status(&self) -> Value {
        let piper = self.base.join("models/piper/piper");
        let model = self.base.join("models/qwen2.5-coder-3b-instruct-abliterated-q4_k_m.gguf");
        json!({"llm_loaded": llm::loaded(), "whisper_loaded": false, "llm_available": model.exists(),
               "piper_available": piper.exists(), "model": agent::MODEL_NAME})
    }

    fn tts(&self, raw: &[u8]) -> Result<Reply, Reply> {
        use std::io::Write;
        let body = validate(raw, &[("text", Kind::Str, true)])?;
        // voz de Fish Audio si hay clave (~/.config/fishaudio/key); si falla o no hay red, Piper local
        match fish_tts(get_str(&body, "text")) {
            Ok(mp3) => {
                self.store.bump("total_tts_outputs");
                return Ok(respond(StatusCode::OK, "audio/mpeg", mp3));
            }
            Err(e) => eprintln!("Fish Audio: {e}; uso Piper"),
        }
        let dir = self.base.join("models/piper");
        let voice = std::fs::read_dir(&dir)
            .map_err(server_error)?
            .flatten()
            .map(|e| e.path())
            .find(|p| p.extension().is_some_and(|e| e == "onnx"))
            .ok_or_else(|| server_error("sin voz de Piper"))?;
        let wav = std::env::temp_dir().join(format!("demon-tts-{}-{}.wav", std::process::id(), now()));
        let mut child = Command::new(dir.join("piper"))
            .arg("--model").arg(voice).arg("--output_file").arg(&wav)
            .stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped())
            .spawn().map_err(server_error)?;
        child.stdin.take().expect("stdin").write_all(get_str(&body, "text").as_bytes()).map_err(server_error)?;
        let out = child.wait_with_output().map_err(server_error)?;
        let audio = std::fs::read(&wav);
        let _ = std::fs::remove_file(&wav);
        if !out.status.success() {
            return Err(respond(StatusCode::INTERNAL_SERVER_ERROR, "text/plain", out.stderr));
        }
        self.store.bump("total_tts_outputs");
        Ok(respond(StatusCode::OK, "audio/wav", audio.map_err(server_error)?))
    }

    /// Carpetas de trabajo: {action: "add"|"remove", path}. Solo carpetas que existen (ruta canónica, ~ = casa).
    fn workspaces(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let body = validate(raw, &[("action", Kind::Str, true), ("path", Kind::Str, true)])?;
        let path = get_str(&body, "path").trim();
        let path = match path.strip_prefix("~") {
            Some(rest) => format!("{}{rest}", std::env::var("HOME").unwrap_or_default()),
            None => path.to_string(),
        };
        match get_str(&body, "action") {
            "remove" => self.hub.set_workspace(&path, false),
            "add" => {
                let real = std::fs::canonicalize(&path).map_err(|_| detail(StatusCode::BAD_REQUEST, "esa carpeta no existe"))?;
                if !real.is_dir() {
                    return Err(detail(StatusCode::BAD_REQUEST, "no es una carpeta"));
                }
                self.hub.set_workspace(&real.to_string_lossy(), true);
                return Ok(send(json!({"path": real})));
            }
            _ => return Err(detail(StatusCode::BAD_REQUEST, "action: add o remove")),
        }
        Ok(send(json!({"ok": true})))
    }

    /// Ruta real de lo que se suelta en la app: el navegador solo da nombre, tamaño y fecha, así que se busca
    /// en casa y en los discos montados un archivo con los tres iguales (o una carpeta con ese nombre).
    fn locate(&self, raw: &[u8]) -> Result<Reply, Reply> {
        let body = validate(raw, &[("name", Kind::Str, true)])?;
        let name = get_str(&body, "name");
        if name.is_empty() || name.contains('/') {
            return Err(detail(StatusCode::BAD_REQUEST, "nombre no válido"));
        }
        let dir = body.get("dir").and_then(Value::as_bool) == Some(true);
        Ok(send(json!({"paths": locate(name, dir, body.get("size").and_then(Value::as_u64), body.get("mtime").and_then(Value::as_i64))})))
    }

    fn stt(&self, headers: &HeaderMap, raw: &[u8]) -> Result<Reply, Reply> {
        let Some(audio) = multipart_file(headers, raw, "audio") else {
            return Err(invalid(vec![json!({"type": "missing", "loc": ["body", "audio"], "msg": "Field required", "input": null})]));
        };
        let stem = std::env::temp_dir().join(format!("demon-stt-{}-{}", std::process::id(), now()));
        let (webm, wav) = (stem.with_extension("webm"), stem.with_extension("wav"));
        // Whisper se inventa créditos de subtítulos con ruido o silencio: eso cuenta como "no te oí"
        let result = self.transcribe(audio, &webm, &wav, false).map(|t| if whisper_ghost(&t) { String::new() } else { t });
        let _ = std::fs::remove_file(&webm);
        let _ = std::fs::remove_file(&wav);
        Ok(send(match result {
            Ok(text) => {
                self.store.bump("total_voice_inputs");
                json!({"text": text, "language": "es"})
            }
            Err(e) => json!({"text": "", "error": e}),
        }))
    }

    /// "Oye demon": transcribe rápido una frase corta y dice si empieza por la palabra de activación;
    /// `rest` es lo que dijiste detrás ("oye demon, ¿qué hora es?" → "¿qué hora es?").
    fn wake(&self, headers: &HeaderMap, raw: &[u8]) -> Result<Reply, Reply> {
        let Some(audio) = multipart_file(headers, raw, "audio") else {
            return Err(detail(StatusCode::BAD_REQUEST, "falta el audio"));
        };
        let stem = std::env::temp_dir().join(format!("demon-wake-{}-{}", std::process::id(), now()));
        let (webm, wav) = (stem.with_extension("webm"), stem.with_extension("wav"));
        let text = self.transcribe(audio, &webm, &wav, true).unwrap_or_default();
        let _ = std::fs::remove_file(&webm);
        let _ = std::fs::remove_file(&wav);
        let rest = if whisper_ghost(&text) { None } else { wake_split(&text) };
        Ok(send(json!({"wake": rest.is_some(), "rest": rest.unwrap_or_default(), "text": text})))
    }

    fn transcribe(&self, audio: &[u8], webm: &Path, wav: &Path, fast: bool) -> Result<String, String> {
        std::fs::write(webm, audio).map_err(|e| e.to_string())?;
        let mut ffmpeg = Command::new("ffmpeg");
        ffmpeg.args(["-y", "-loglevel", "error", "-i"]).arg(webm).args(["-ar", "16000", "-ac", "1", "-f", "wav"]).arg(wav);
        run_limited(ffmpeg, 15).map_err(|e| format!("ffmpeg: {}", prefix(&e, 200)))?;
        let binary = std::env::current_exe().map_err(|e| e.to_string())?.with_file_name("demon-stt");
        // Whisper large-v3-turbo: mucho mejor en español que small; small queda de reserva
        let turbo = self.base.join("models/ggml-large-v3-turbo-q8_0.bin");
        // fast (palabra de activación): small, que en una frase corta tarda una fracción
        let model = if turbo.is_file() && !fast { turbo } else { self.base.join("models/ggml-small.bin") };
        let mut stt = Command::new(binary);
        stt.arg(model).arg(wav);
        Ok(run_limited(stt, 120)?.trim().to_string())
    }

    fn static_file(&self, rel: &str, headers: &HeaderMap, head: bool) -> Reply {
        let not_found = || detail(StatusCode::NOT_FOUND, "Not Found");
        let Ok(rel) = percent_decode_str(rel).decode_utf8() else { return not_found() };
        if rel.split('/').any(|p| p == ".." || p.is_empty()) {
            return not_found();
        }
        self.serve(&self.base.join("static").join(rel.as_ref()), headers, head).unwrap_or_else(not_found)
    }

    fn serve(&self, path: &Path, headers: &HeaderMap, head: bool) -> Option<Reply> {
        let bytes = std::fs::read(path).ok().filter(|_| path.is_file())?;
        let kind = match path.extension()?.to_str()? {
            "html" => "text/html; charset=utf-8",
            "js" => "text/javascript; charset=utf-8",
            "css" => "text/css; charset=utf-8",
            "json" => "application/json",
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "woff2" => "font/woff2",
            "svg" => "image/svg+xml",
            "webm" => "video/webm",
            "wav" => "audio/x-wav",
            "wasm" => "application/wasm", // MediaPipe compila en streaming solo con este tipo
            "glb" => "model/gltf-binary",
            _ => "application/octet-stream",
        };
        let total = bytes.len();
        let range = headers.get(header::RANGE).and_then(|v| v.to_str().ok()).and_then(|r| {
            let (a, b) = r.strip_prefix("bytes=")?.split_once('-')?;
            let start: usize = a.parse().ok()?;
            let end = if b.is_empty() { total.checked_sub(1)? } else { b.parse::<usize>().ok()?.min(total.checked_sub(1)?) };
            (start <= end).then_some((start, end))
        });
        let builder = Response::builder().header(header::CONTENT_TYPE, kind).header(header::ACCEPT_RANGES, "bytes");
        let (builder, part) = match range {
            Some((a, b)) => (
                builder.status(StatusCode::PARTIAL_CONTENT).header(header::CONTENT_RANGE, format!("bytes {a}-{b}/{total}")),
                bytes[a..=b].to_vec(),
            ),
            None => (builder.status(StatusCode::OK), bytes),
        };
        builder.body(if head { Body::empty() } else { Body::from(part) }).ok()
    }

    fn route(&self, method: &Method, path: &str, query: &str, headers: &HeaderMap, raw: &[u8]) -> Result<Reply, Reply> {
        let is = |m: &Method, p: &str| method == m && path == p;
        let (get, post) = (Method::GET, Method::POST);
        if is(&get, "/") {
            let page = self.base.join("static/app/index.html"); // compilada con `npm run build` en ui/
            let mut reply = self.serve(&page, headers, false).ok_or_else(|| server_error("sin index.html"))?;
            // la página apunta a los assets de la última compilación: que una recarga nunca use una vieja
            reply.headers_mut().insert(header::CACHE_CONTROL, header::HeaderValue::from_static("no-cache"));
            return Ok(reply);
        }
        if let Some(rel) = path.strip_prefix("/static/") {
            return match *method {
                Method::GET => Ok(self.static_file(rel, headers, false)),
                Method::HEAD => Ok(self.static_file(rel, headers, true)),
                _ => Err(detail(StatusCode::METHOD_NOT_ALLOWED, "Method Not Allowed")),
            };
        }
        if let Some(id) = path.strip_prefix("/api/knowledge/").filter(|p| is_route_id(p)) {
            if method != Method::DELETE {
                return Err(detail(StatusCode::METHOD_NOT_ALLOWED, "Method Not Allowed"));
            }
            self.store.delete_knowledge(id);
            return Ok(send(json!({"ok": true})));
        }
        if let Some(id) = path.strip_prefix("/api/claude/answer/").filter(|p| is_route_id(p)) {
            if *method != get {
                return Err(detail(StatusCode::METHOD_NOT_ALLOWED, "Method Not Allowed"));
            }
            return Ok(self.claude_poll(id.parse().ok()));
        }
        match path {
            "/api/status" if *method == get => Ok(send(self.status())),
            "/api/stats" if *method == get => Ok(send(self.store.stats())),
            "/api/knowledge" if *method == get => Ok(send(json!({"entries": self.store.knowledge()}))),
            "/api/island" if *method == get => self.island_get(query),
            "/api/browser/tabs" if *method == get => browser_cdp("GET", "/json/list"),
            _ if is(&post, "/api/browser/open") => {
                let body = validate(raw, &[("url", Kind::Str, false)])?;
                let url = get_str(&body, "url");
                let url = if url.starts_with("http://") || url.starts_with("https://") { url } else { "about:blank" };
                let q: String = form_urlencoded::byte_serialize(url.as_bytes()).collect();
                browser_cdp("PUT", &format!("/json/new?{q}"))
            }
            _ if is(&post, "/api/browser/close") => {
                let body = validate(raw, &[("id", Kind::Str, true)])?;
                let id = get_str(&body, "id");
                if !id.chars().all(|c| c.is_ascii_alphanumeric()) {
                    return Err(detail(StatusCode::BAD_REQUEST, "id no válido"));
                }
                browser_cdp("GET", &format!("/json/close/{id}"))
            }
            "/api/chat/events" if *method == get => self.chat_events(),
            "/api/lan" if *method == get => Ok(send(self.lan_info())),
            _ if is(&post, "/api/lan") => self.lan_set(raw),
            _ if is(&post, "/api/chat/send") => self.chat_send(raw),
            _ if is(&post, "/api/chat/stop") => {
                self.hub.request_stop();
                Ok(send(json!({"ok": true})))
            }
            _ if is(&post, "/api/chat/delete") => {
                let body = validate(raw, &[("chat", Kind::Str, true)])?;
                if self.hub.delete(get_str(&body, "chat")) { Ok(send(json!({"ok": true}))) } else { Err(detail(StatusCode::CONFLICT, "está respondiendo")) }
            }
            _ if is(&post, "/api/workspaces") => self.workspaces(raw),
            _ if is(&post, "/api/locate") => self.locate(raw),
            _ if is(&post, "/api/chat/stream") => self.chat_stream(raw),
            _ if is(&post, "/api/chat") => self.chat(raw),
            _ if is(&post, "/api/code/agent") => self.code_agent(raw),
            _ if is(&post, "/api/code/summary") => self.code_summary(raw),
            _ if is(&post, "/api/code/exec") => {
                let body = validate(raw, &[("command", Kind::Str, true)])?;
                Ok(send(run_command(get_str(&body, "command"))))
            }
            _ if is(&post, "/api/knowledge") => {
                let fields = [("instruction", Kind::Str, true), ("response", Kind::Str, true), ("category", Kind::Str, false)];
                let body = validate(raw, &fields)?;
                let category = body.get("category").and_then(Value::as_str).unwrap_or("general");
                let entry = self.store.add_knowledge(get_str(&body, "instruction"), get_str(&body, "response"), category);
                Ok(send(json!({"entry": entry})))
            }
            _ if is(&post, "/api/admin") => admin(raw),
            _ if is(&post, "/api/island") => self.island_set(raw),
            _ if is(&post, "/api/island/ask") => self.island_ask(raw),
            _ if is(&post, "/api/island/answer") => self.island_answer(raw),
            _ if is(&post, "/api/dota/gsi") => self.dota_gsi(raw),
            _ if is(&post, "/api/claude/event") => self.claude_event(raw),
            _ if is(&post, "/api/claude/ask") => self.claude_ask(raw),
            _ if is(&post, "/api/claude/answer") => self.claude_answer(raw),
            _ if is(&post, "/api/voice/tts") => self.tts(raw),
            _ if is(&post, "/api/voice/stt") => self.stt(headers, raw),
            _ if is(&post, "/api/voice/wake") => self.wake(headers, raw),
            _ if is(&post, "/api/web/search") => {
                let body = validate(raw, &[("query", Kind::Str, false), ("url", Kind::Str, false)])?;
                Ok(send(json!({"results": web::search(get_str(&body, "query"))})))
            }
            _ if is(&post, "/api/web/fetch") => {
                let body = validate(raw, &[("query", Kind::Str, false), ("url", Kind::Str, false)])?;
                Ok(send(json!({"content": web::fetch(get_str(&body, "url"), 4000)})))
            }
            _ if EXACT_ROUTES.contains(&path) => Err(detail(StatusCode::METHOD_NOT_ALLOWED, "Method Not Allowed")),
            _ => Err(detail(StatusCode::NOT_FOUND, "Not Found")),
        }
    }
}

const EXACT_ROUTES: &[&str] = &[
    "/", "/api/chat", "/api/chat/stream", "/api/voice/stt", "/api/voice/wake", "/api/voice/tts", "/api/knowledge", "/api/web/search", "/api/web/fetch",
    "/api/code/agent", "/api/code/summary", "/api/code/exec", "/api/island", "/api/island/ask", "/api/island/answer",
    "/api/dota/gsi", "/api/claude/event", "/api/claude/ask", "/api/claude/answer", "/api/stats", "/api/status",
    "/api/admin", "/api/browser/tabs", "/api/browser/open", "/api/browser/close",
    "/api/chat/events", "/api/chat/send", "/api/chat/stop", "/api/chat/delete", "/api/lan", "/api/workspaces", "/api/upload", "/api/locate",
];

/// Puente a la API HTTP de CDP del Brave del agente (127.0.0.1:9222): la app no puede leer `/json`
/// directamente (sin CORS). La conexión en vivo va por WebSocket desde la app (`--remote-allow-origins`).
fn browser_cdp(method: &str, path: &str) -> Result<Reply, Reply> {
    let resp = ureq::request(method, &format!("http://127.0.0.1:9222{path}"))
        .timeout(std::time::Duration::from_secs(5))
        .call()
        .map_err(|e| detail(StatusCode::BAD_GATEWAY, &format!("el navegador del agente no responde: {e}")))?;
    let text = resp.into_string().map_err(server_error)?;
    // /json/close responde texto plano
    Ok(send(serde_json::from_str(&text).unwrap_or_else(|_| json!({"ok": true, "message": text.trim()}))))
}

/// Configuración de Hermes (MCP, skills, ajustes, servicios): la hace admin/hermes_admin.py con el
/// python del venv de Hermes, que ya trae ruamel para editar su YAML sin perder comentarios.
fn admin(raw: &[u8]) -> Result<Reply, Reply> {
    use std::io::Write;
    let body = validate(raw, &[("action", Kind::Str, true)])?;
    if test_mode() {
        return Ok(send(json!({"ok": false, "error": "desactivado en pruebas"})));
    }
    let home = PathBuf::from(agent::home());
    let mut child = Command::new(home.join(".local/opt/hermes-agent/.venv/bin/python"))
        .arg(home.join("Projects/demon-gpt/admin/hermes_admin.py"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(server_error)?;
    child.stdin.take().expect("stdin").write_all(body.to_string().as_bytes()).map_err(server_error)?;
    let out = child.wait_with_output().map_err(server_error)?;
    let reply: Value = serde_json::from_slice(&out.stdout)
        .unwrap_or_else(|_| json!({"ok": false, "error": "el puente de Hermes no respondió"}));
    Ok(send(reply))
}

/// Enteros de cualquier tamaño, como en Python; lo demás no es esta ruta.
fn is_route_id(text: &str) -> bool {
    let digits = text.strip_prefix('-').unwrap_or(text);
    !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit())
}

fn touch(s: &mut Live, session: &str, cwd: &str, state: &str, tool: &str) {
    s.sessions.insert(session.into(), json!({"folder": folder_name(cwd), "state": state, "tool": tool, "at": now()}));
}

/// Frases que Whisper alucina sobre ruido/silencio (créditos de subtítulos de su entrenamiento).
/// Si la frase empieza (en sus 3 primeras palabras) por "oye demon" y variantes que Whisper suele
/// escribir (oie, hey, demonio, dimon, daemon…), devuelve lo dicho después; si no, None.
fn wake_split(text: &str) -> Option<String> {
    let norm = |w: &str| -> String {
        w.chars()
            .filter(|c| c.is_alphanumeric())
            .map(|c| match c {
                'á' | 'Á' => 'a', 'é' | 'É' => 'e', 'í' | 'Í' => 'i', 'ó' | 'Ó' => 'o', 'ú' | 'Ú' => 'u',
                c => c.to_ascii_lowercase(),
            })
            .collect()
    };
    let words: Vec<&str> = text.split_whitespace().collect();
    let hey = ["oye", "oie", "olle", "hoye", "oy", "ye", "hey", "ey", "oiga"]; // "ye": el micro a veces se come la "o"
    let demon = |w: &str| ["dem", "dim", "daem", "deim", "deem"].iter().any(|p| w.starts_with(p));
    for i in 0..words.len().min(3) {
        let (a, b) = (norm(words[i]), words.get(i + 1).map(|w| norm(w)).unwrap_or_default());
        if hey.contains(&a.as_str()) && demon(&b) {
            let rest = words[i + 2..].join(" ");
            return Some(rest.trim_start_matches(|c: char| !c.is_alphanumeric() && c != '¿' && c != '¡').trim().to_string());
        }
        if a.starts_with("oyedem") || a.starts_with("heydem") {
            return Some(words[i + 1..].join(" "));
        }
    }
    None
}

fn whisper_ghost(text: &str) -> bool {
    let t: String = text.to_lowercase().chars().filter(|c| c.is_alphanumeric() || c.is_whitespace()).collect();
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    const GHOSTS: &[&str] = &[
        "amaraorg", "subtítulos realizados por", "subtitulado por", "subtítulos por la comunidad", "sous titrage",
        "société radiocanada", "gracias por ver", "suscríbete", "thanks for watching", "subtitles by", "mbc 뉴스",
    ];
    t.is_empty() || GHOSTS.iter().any(|g| t.replace(['.', '-'], "").contains(&g.replace(['.', '-'], "")))
}

/// Lo único que el móvil puede usar: la app y el chat. Nada de terminal, admin ni navegador del agente.
const LAN_PATHS: &[&str] = &["/", "/api/island", "/api/chat/events", "/api/chat/send", "/api/chat/stop", "/api/chat/delete", "/api/status", "/api/voice/stt", "/api/voice/tts"];

fn same(a: &str, b: &str) -> bool {
    // comparación en tiempo constante (la clave del QR)
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// IPv4 de la red local (para el QR), sin interfaces virtuales de docker/VMs.
fn lan_ips() -> Vec<String> {
    let out = Command::new("ip").args(["-4", "-o", "addr", "show", "scope", "global"]).output().map(|o| o.stdout).unwrap_or_default();
    String::from_utf8_lossy(&out)
        .lines()
        .filter(|l| !["docker", "br-", "virbr", "veth"].iter().any(|v| l.split_whitespace().nth(1).is_some_and(|i| i.starts_with(v))))
        .filter_map(|l| l.split_whitespace().skip_while(|w| *w != "inet").nth(1)?.split('/').next().map(str::to_string))
        .collect()
}

/// Clave secreta del acceso móvil: se crea una vez (24 bytes aleatorios) y se guarda con permisos 600.
fn lan_token(data: &Path) -> String {
    use std::os::unix::fs::PermissionsExt;
    let path = data.join("lan_token");
    if let Ok(t) = std::fs::read_to_string(&path) {
        if t.trim().len() >= 32 {
            return t.trim().to_string();
        }
    }
    let mut b = [0u8; 24];
    std::fs::File::open("/dev/urandom").and_then(|mut f| f.read_exact(&mut b)).expect("/dev/urandom");
    let t: String = b.iter().map(|x| format!("{x:02x}")).collect();
    let _ = std::fs::write(&path, &t);
    let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600));
    t
}

/// Busca `name` (archivo de `size` bytes y fecha `mtime_ms`, o carpeta si `dir`) en casa y discos montados.
/// Como mucho 5 coincidencias; sin tamaño ni fecha (carpetas) puede haber varias.
fn locate(name: &str, dir: bool, size: Option<u64>, mtime_ms: Option<i64>) -> Vec<String> {
    let home = std::env::var("HOME").unwrap_or_default();
    let user = std::env::var("USER").unwrap_or_default();
    let mut roots = vec![home];
    roots.extend([format!("/run/media/{user}"), "/mnt".into(), "/media".into()].into_iter().filter(|r| Path::new(r).is_dir()));
    locate_in(&roots, name, dir, size, mtime_ms)
}

fn locate_in(roots: &[String], name: &str, dir: bool, size: Option<u64>, mtime_ms: Option<i64>) -> Vec<String> {
    // -name usa comodines: los caracteres especiales del nombre van escapados
    let pattern: String = name.chars().flat_map(|c| if "*?[]\\".contains(c) { vec!['\\', c] } else { vec![c] }).collect();
    let mut cmd = Command::new("sh");
    cmd.args(["-c", "find \"$@\" 2>/dev/null; exit 0", "sh"]).args(roots).args([
        "-maxdepth", "9", "(", "-name", ".cache", "-o", "-name", "node_modules", "-o", "-name", ".git", "-o", "-name", ".venv", ")", "-prune",
        "-o", "-name", &pattern, "-type", if dir { "d" } else { "f" }, "-print",
    ]);
    let out = run_limited(cmd, 10).unwrap_or_default();
    out.lines()
        .filter(|p| {
            let Ok(m) = std::fs::metadata(p) else { return false };
            let modified = m.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64);
            size.is_none_or(|s| m.len() == s) && mtime_ms.is_none_or(|t| modified.is_some_and(|x| (x - t).abs() < 2000))
        })
        .take(5)
        .map(String::from)
        .collect()
}

/// Subida de un archivo soltado que no se encontró en el disco: el cuerpo es el archivo tal cual y se
/// escribe por partes (sin el límite de MAX_BODY) en data/uploads. Solo desde este PC.
async fn upload_stream(app: &App, query: &str, body: Body) -> Reply {
    use tokio_stream::StreamExt;
    use std::io::Write;
    let name = form_urlencoded::parse(query.as_bytes()).find(|(k, _)| k == "name").map(|(_, v)| v.into_owned()).unwrap_or_default();
    let name: String = Path::new(&name)
        .file_name()
        .map(|n| n.to_string_lossy().chars().filter(|c| !c.is_control()).collect())
        .filter(|n: &String| !n.is_empty() && n != "." && n != "..")
        .unwrap_or_else(|| "archivo".into());
    let dir = app.base.join("data/uploads");
    let path = dir.join(format!("{}-{name}", now() as i64));
    let file = std::fs::create_dir_all(&dir).and_then(|_| std::fs::File::create(&path));
    let Ok(mut file) = file else { return server_error("no se pudo crear el archivo") };
    let mut stream = body.into_data_stream();
    while let Some(chunk) = stream.next().await {
        if chunk.map_err(|e| e.to_string()).and_then(|c| file.write_all(&c).map_err(|e| e.to_string())).is_err() {
            let _ = std::fs::remove_file(&path);
            return server_error("la subida se cortó");
        }
    }
    send(json!({"path": path}))
}

async fn handle(app: Arc<App>, req: Request<Body>) -> Reply {
    let peer = req.extensions().get::<axum::extract::ConnectInfo<std::net::SocketAddr>>().map(|c| c.0.ip());
    let (parts, body) = req.into_parts();
    let host = parts.headers.get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or("").to_string();
    let name = host.rsplit_once(':').map_or(host.as_str(), |(n, _)| n);
    let text = "text/plain; charset=utf-8";
    // acceso de confianza = loopback Y Host local. Todo lo demás (móvil por LAN o por Tailscale, o un
    // loopback con otro Host: el proxy de `tailscale serve`, o un intento de DNS rebinding) pasa por la
    // puerta de la clave: así el móvil entra con su token y una web maliciosa sin él recibe 401.
    let trusted_local = peer.is_none_or(|ip| ip.is_loopback()) && (name == "127.0.0.1" || name == "localhost");
    if !trusted_local {
        if !app.lan_on.load(std::sync::atomic::Ordering::SeqCst) {
            return respond(StatusCode::FORBIDDEN, text, "Acceso desde el móvil desactivado. Actívalo en el PC: Configuración → Móvil.");
        }
        let path = parts.uri.path();
        if !(LAN_PATHS.contains(&path) || path.starts_with("/static/")) {
            return respond(StatusCode::FORBIDDEN, text, "No disponible desde el móvil.");
        }
        let query = parts.uri.query().unwrap_or("");
        if let Some((_, t)) = form_urlencoded::parse(query.as_bytes()).find(|(k, _)| k == "t") {
            if !same(&t, &app.lan_token) {
                return respond(StatusCode::UNAUTHORIZED, text, "Clave no válida: escanea otra vez el QR.");
            }
            // la clave pasa a una cookie y desaparece de la URL
            return Response::builder()
                .status(StatusCode::SEE_OTHER)
                .header(header::LOCATION, "/#chat")
                .header(header::SET_COOKIE, format!("demon_t={}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000", app.lan_token))
                .body(Body::empty())
                .expect("respuesta válida");
        }
        let cookie = parts.headers.get(header::COOKIE).and_then(|c| c.to_str().ok()).unwrap_or("");
        if !cookie.split(';').filter_map(|kv| kv.trim().strip_prefix("demon_t=")).any(|v| same(v, &app.lan_token)) {
            return respond(StatusCode::UNAUTHORIZED, text, "Escanea el QR de Configuración → Móvil en el PC.");
        }
    }
    let path = parts.uri.path().to_string();
    let query = parts.uri.query().unwrap_or("").to_string();
    if path.len() > 1 && path.ends_with('/') && EXACT_ROUTES.contains(&path.trim_end_matches('/')) {
        let mut target = format!("http://{host}{}", path.trim_end_matches('/'));
        if !query.is_empty() {
            target += &format!("?{query}");
        }
        return Response::builder()
            .status(StatusCode::TEMPORARY_REDIRECT)
            .header(header::LOCATION, target)
            .body(Body::empty())
            .expect("respuesta válida");
    }
    if path == "/api/upload" && parts.method == Method::POST {
        return upload_stream(&app, &query, body).await;
    }
    let Ok(raw) = to_bytes(body, MAX_BODY).await else {
        return respond(StatusCode::PAYLOAD_TOO_LARGE, "text/plain", "Too large");
    };
    let (method, headers) = (parts.method, parts.headers);
    // el modelo y los comandos bloquean: no deben parar el sondeo del notch
    tokio::task::spawn_blocking(move || {
        app.route(&method, &path, &query, &headers, &raw).unwrap_or_else(|reply| reply)
    })
    .await
    .unwrap_or_else(server_error)
}

pub fn base_dir() -> PathBuf {
    std::env::var_os("DEMON_HOME").map_or_else(|| Path::new(&agent::home()).join("Projects/demon-gpt"), PathBuf::from)
}

#[tokio::main]
async fn main() {
    let base = base_dir();
    let data = if test_mode() {
        std::env::temp_dir().join(format!("demon-rust-test-{}", std::process::id()))
    } else {
        base.join("data")
    };
    let live = Live { state: "idle".into(), label: "Demon GPT".into(), ..Live::default() };
    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(6660);
    let _ = std::fs::create_dir_all(&data);
    let lan_on = std::fs::read_to_string(data.join("lan.json")).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).is_some_and(|v| v["enabled"] == true);
    let app = Arc::new(App {
        store: Store::new(&data),
        token: dota_token(),
        live: Mutex::new(live),
        hub: Arc::new(hub::Hub::new(data.clone())),
        lan_on: std::sync::atomic::AtomicBool::new(lan_on && !test_mode()),
        lan_token: lan_token(&data),
        port,
        base,
    });
    // escucha en toda la red, pero handle() solo deja pasar a otros dispositivos con el acceso móvil activo y la clave
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await.expect("puerto ocupado");
    println!("\n  Demon GPT — http://localhost:{port}\n");
    let service = axum::Router::new().fallback(move |req: Request<Body>| handle(app.clone(), req));
    axum::serve(listener, service.into_make_service_with_connect_info::<std::net::SocketAddr>()).await.expect("servidor");
}

#[cfg(test)]
mod tests {
    #[test]
    fn palabra_de_activacion() {
        use super::wake_split;
        assert_eq!(wake_split("Oye, Demon."), Some(String::new()));
        assert_eq!(wake_split("Oye demonio, ¿qué hora es?"), Some("¿qué hora es?".into()));
        assert_eq!(wake_split("Hey Dimon abre el navegador"), Some("abre el navegador".into()));
        assert_eq!(wake_split("Bueno, oye Demon pon música"), Some("pon música".into()));
        assert_eq!(wake_split("oye mamá ven"), None);
        assert_eq!(wake_split("el demonio dijo oye"), None);
    }

    use super::*;

    #[test]
    fn filtra_alucinaciones_de_whisper() {
        assert!(whisper_ghost("Sous-titrage Société Radio-Canada"));
        assert!(whisper_ghost("Subtítulos realizados por la comunidad de Amara.org"));
        assert!(whisper_ghost("¡Gracias por ver el video!"));
        assert!(whisper_ghost("  ...  "));
        assert!(!whisper_ghost("Oye Demon, dime cuánta RAM libre tengo"));
        assert!(!whisper_ghost("Abre el proyecto de ejemplo"));
    }

    #[test]
    fn lee_el_audio_del_formulario() {
        let mut headers = HeaderMap::new();
        headers.insert(header::CONTENT_TYPE, "multipart/form-data; boundary=XX".parse().unwrap());
        let body = b"--XX\r\nContent-Disposition: form-data; name=\"otro\"\r\n\r\nno\r\n--XX\r\nContent-Disposition: form-data; name=\"audio\"; filename=\"v.webm\"\r\n\r\n\x00\xffok\r\n--XX--\r\n";
        assert_eq!(multipart_file(&headers, body, "audio"), Some(&b"\x00\xffok"[..]));
        assert_eq!(multipart_file(&headers, body, "nada"), None);
    }

    #[test]
    fn localiza_lo_soltado() {
        let root = std::env::temp_dir().join(format!("locate-{}", std::process::id()));
        let game = root.join("Mi Juego [v2]");
        std::fs::create_dir_all(game.join("node_modules")).unwrap();
        std::fs::write(game.join("launcher.exe"), b"MZ1234").unwrap();
        std::fs::write(game.join("node_modules/launcher.exe"), b"MZ1234").unwrap(); // carpeta ignorada
        std::fs::write(root.join("launcher.exe"), b"MZ").unwrap(); // mismo nombre, otro tamaño
        let mtime = std::fs::metadata(game.join("launcher.exe")).unwrap().modified().unwrap().duration_since(UNIX_EPOCH).unwrap().as_millis() as i64;
        let roots = [root.to_string_lossy().into_owned()];
        let exe = game.join("launcher.exe").to_string_lossy().into_owned();
        assert_eq!(locate_in(&roots, "launcher.exe", false, Some(6), Some(mtime)), vec![exe]);
        assert!(locate_in(&roots, "launcher.exe", false, Some(6), Some(mtime - 60_000)).is_empty(), "otra fecha no vale");
        // carpeta con corchetes (comodines de find escapados)
        assert_eq!(locate_in(&roots, "Mi Juego [v2]", true, None, None), vec![game.to_string_lossy().into_owned()]);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn lee_la_partida_de_dota() {
        let v = parse_gsi(&json!({"player": {"team_name": "dire"}, "hero": {"id": 5},
            "draft": {"team2": {"pick0_id": 7}, "team3": {"pick0_id": 5, "ban0_id": 9}},
            "items": {"slot0": {"name": "item_blink"}, "slot1": {"name": "empty"}}, "map": {"clock_time": 90}}));
        assert_eq!(v["enemies"], json!([7]));
        assert_eq!(v["allies"], json!([5]));
        assert_eq!(v["bans"], json!([9]));
        assert_eq!(v["owned"], json!(["blink"]));
        assert_eq!(v["clock"], 90);
    }
}
