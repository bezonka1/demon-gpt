//! Acceso al modelo. En modo prueba responde de forma fija, igual que `rust/record_server.py`.
use crate::test_mode;

pub struct Msg {
    pub role: String,
    pub content: String,
}

impl Msg {
    pub fn new(role: &str, content: impl Into<String>) -> Self {
        Self { role: role.into(), content: content.into() }
    }
}

pub struct Completion {
    pub text: String,
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
}

pub fn complete(msgs: &[Msg], max_tokens: u32, temperature: f32, top_p: f32) -> Result<Completion, String> {
    if test_mode() {
        let last = msgs.last().map_or("", |m| m.content.as_str());
        let planning = msgs.first().is_some_and(|m| m.content.starts_with("Decide si"));
        let text = match (planning, last.contains("instala")) {
            (true, true) => "sudo pacman -S vlc".to_string(),
            (true, false) => "NONE".to_string(),
            _ => format!("eco: {}", crate::agent::prefix(last, 40)),
        };
        return Ok(Completion { text, prompt_tokens: 1, completion_tokens: 1 });
    }
    backend::complete(msgs, max_tokens, temperature, top_p)
}

pub fn loaded() -> bool {
    backend::loaded()
}

/// Chat completo con Hermes Agent (herramientas: terminal, web, archivos, descargas).
/// `effort`: low | medium | high (cuánto razona antes de actuar).
pub fn agent(msgs: &[Msg], effort: &str) -> Result<Completion, String> {
    if test_mode() {
        return complete(msgs, 512, 0.4, 0.9);
    }
    backend::agent(msgs, effort)
}

/// Chat directo con el 35B, sin herramientas: más rápido. Con `think` razona antes de responder.
pub fn direct(msgs: &[Msg], think: bool) -> Result<Completion, String> {
    if test_mode() {
        return complete(msgs, 512, 0.4, 0.9);
    }
    backend::direct(msgs, think)
}

/// Streaming: llama a `on(reasoning, content)` por cada fragmento del SSE. `mode`: "agent" | "direct".
/// `on` devuelve false para cortar (botón parar, pantalla cerrada).
/// Prefijo de las líneas de razonamiento que son pasos (herramientas) del agente; la UI las pinta aparte.
pub const TOOL_MARK: &str = "\u{27e6}tool\u{27e7}";

/// `session`: en modo agente, sesión de Hermes que guarda y compacta el historial él mismo
/// (entonces `msgs` solo lleva el system y el mensaje nuevo).
pub fn stream(msgs: &[Msg], mode: &str, effort: &str, session: Option<&str>, on: &mut dyn FnMut(&str, &str) -> bool) -> Result<(), String> {
    if test_mode() {
        on("Pensando una respuesta de prueba…", "");
        let last = msgs.last().map_or("", |m| m.content.as_str());
        on("", &format!("eco: {}", crate::agent::prefix(last, 40)));
        return Ok(());
    }
    if mode == "claude" {
        return crate::claude::stream(msgs, session, on);
    }
    backend::stream(msgs, mode, effort, session, on)
}

/// Sin la función `llm`: el modelo vive fuera, en el llama-server del 35B (demon-35b-server, :8090)
/// y en el gateway de Hermes (:8642).
#[cfg(not(feature = "llm"))]
mod backend {
    use super::{Completion, Msg, TOOL_MARK};
    use serde_json::{Value, json};
    use std::time::Duration;

    const MODEL_URL: &str = "http://127.0.0.1:8090";
    // URL del gateway de Hermes; HERMES_URL la sobreescribe (pruebas contra un servidor aparte)
    fn hermes_url() -> String {
        std::env::var("HERMES_URL").unwrap_or_else(|_| "http://127.0.0.1:8642".to_string())
    }

    fn messages(msgs: &[Msg]) -> Value {
        msgs.iter().map(|m| json!({"role": m.role, "content": m.content})).collect()
    }

    /// La clave de la API de Hermes está en ~/.hermes/.env (API_SERVER_KEY=...).
    fn hermes_key() -> String {
        let path = std::path::PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".hermes/.env");
        std::fs::read_to_string(path)
            .unwrap_or_default()
            .lines()
            .find_map(|l| l.trim().strip_prefix("API_SERVER_KEY=").map(|k| k.trim_matches('"').to_string()))
            .unwrap_or_default()
    }

    fn post(url: &str, key: &str, body: Value, timeout: Duration) -> Result<Completion, String> {
        let resp = ureq::post(url)
            .timeout(timeout)
            .set("Content-Type", "application/json")
            .set("Authorization", &format!("Bearer {key}"))
            .send_string(&body.to_string())
            .map_err(|e| format!("no responde el modelo ({url}): {e}"))?;
        let v: Value = serde_json::from_str(&resp.into_string().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        let text = v["choices"][0]["message"]["content"].as_str().unwrap_or("").trim().to_string();
        let tokens = |k: &str| v["usage"][k].as_u64().unwrap_or(0);
        Ok(Completion { text, prompt_tokens: tokens("prompt_tokens"), completion_tokens: tokens("completion_tokens") })
    }

    pub fn complete(msgs: &[Msg], max_tokens: u32, temperature: f32, top_p: f32) -> Result<Completion, String> {
        // tareas internas cortas: sin razonamiento, que se comería los pocos tokens de max_tokens
        let body = json!({"model": "demon-hermes", "messages": messages(msgs), "max_tokens": max_tokens,
            "temperature": temperature, "top_p": top_p, "chat_template_kwargs": {"enable_thinking": false}});
        post(&format!("{MODEL_URL}/v1/chat/completions"), "", body, Duration::from_secs(300))
    }

    pub fn direct(msgs: &[Msg], think: bool) -> Result<Completion, String> {
        let body = json!({"model": "demon-hermes", "messages": messages(msgs), "max_tokens": 8192,
            "chat_template_kwargs": {"enable_thinking": think}});
        post(&format!("{MODEL_URL}/v1/chat/completions"), "", body, Duration::from_secs(600))
    }

    pub fn agent(msgs: &[Msg], effort: &str) -> Result<Completion, String> {
        let body = json!({"model": "hermes-agent", "messages": messages(msgs),
            "model_options": {"reasoning_effort": effort}});
        // un turno del agente puede encadenar muchas herramientas (descargas, instalaciones)
        post(&format!("{}/v1/chat/completions", hermes_url()), &hermes_key(), body, Duration::from_secs(1800))
    }

    pub fn loaded() -> bool {
        ureq::get(&format!("{MODEL_URL}/health")).timeout(Duration::from_secs(2)).call().is_ok()
    }

    /// Lee el SSE del modelo/Hermes y entrega cada fragmento (razonamiento y texto) según llega.
    pub fn stream(msgs: &[Msg], mode: &str, effort: &str, session: Option<&str>, on: &mut dyn FnMut(&str, &str) -> bool) -> Result<(), String> {
        use std::io::{BufRead, BufReader};
        let (url, key, body) = if mode == "direct" {
            (format!("{MODEL_URL}/v1/chat/completions"), String::new(),
             json!({"model": "demon-hermes", "messages": messages(msgs), "max_tokens": 8192, "stream": true,
                    "chat_template_kwargs": {"enable_thinking": effort != "low"}}))
        } else {
            (format!("{}/v1/chat/completions", hermes_url()), hermes_key(),
             json!({"model": "hermes-agent", "messages": messages(msgs), "stream": true,
                    "model_options": {"reasoning_effort": effort}}))
        };
        // límite por inactividad, no total: una tarea larga del agente puede durar más de 30 min
        let agent = ureq::AgentBuilder::new().timeout_connect(Duration::from_secs(10)).timeout_read(Duration::from_secs(900)).build();
        let mut req = agent.post(&url)
            .set("Content-Type", "application/json")
            .set("Authorization", &format!("Bearer {key}"));
        if let (Some(s), false) = (session, mode == "direct") {
            req = req.set("X-Hermes-Session-Id", s);
        }
        let resp = req
            .send_string(&body.to_string())
            .map_err(|e| format!("no responde el modelo ({url}): {e}"))?;
        for line in BufReader::new(resp.into_reader()).lines() {
            let line = line.map_err(|e| e.to_string())?;
            // latido de Hermes (": keepalive" cada 10 s) u otra línea: sirve para mirar si pidieron parar
            // aunque el agente esté callado ejecutando una herramienta
            let Some(data) = line.strip_prefix("data: ") else {
                if !on("", "") {
                    break;
                }
                continue;
            };
            if data == "[DONE]" {
                break;
            }
            if let Ok(v) = serde_json::from_str::<Value>(data) {
                // evento hermes.tool.progress: el agente arrancó una herramienta → paso marcado en el razonamiento
                if let (Some(tool), "running") = (v["tool"].as_str(), v["status"].as_str().unwrap_or("")) {
                    let step = format!("\n{TOOL_MARK}{}\t{tool}\t{}\n", v["emoji"].as_str().unwrap_or("🔧"), v["label"].as_str().unwrap_or(tool).replace('\n', " "));
                    if !on(&step, "") {
                        break;
                    }
                    continue;
                }
                // evento hermes.status (compactando contexto, esperando al modelo…): visible en el razonamiento
                if let (Some(kind), Some(text)) = (v["kind"].as_str(), v["text"].as_str()) {
                    // mismo formato que un paso de herramienta: la UI lo pinta como paso y el detector de bucles lo ignora
                    let step = format!("\n{TOOL_MARK}⏳\t{kind}\t{}\n", text.replace('\n', " "));
                    if !on(&step, "") {
                        break;
                    }
                    continue;
                }
                // el turno del agente falló: Hermes lo dice en el último fragmento; sin esto salía "(sin respuesta)"
                if let Some(e) = v["error"]["message"].as_str() {
                    return Err(e.to_string());
                }
                let delta = &v["choices"][0]["delta"];
                let r = delta["reasoning_content"].as_str().unwrap_or("");
                let c = delta["content"].as_str().unwrap_or("");
                if (!r.is_empty() || !c.is_empty()) && !on(r, c) {
                    break;
                }
            }
        }
        Ok(())
    }
}

#[cfg(feature = "llm")]
mod backend {
    use super::{Completion, Msg};
    use llama_cpp_2::context::params::LlamaContextParams;
    use llama_cpp_2::llama_backend::LlamaBackend;
    use llama_cpp_2::llama_batch::LlamaBatch;
    use llama_cpp_2::model::LlamaModel;
    use llama_cpp_2::model::params::LlamaModelParams;
    use llama_cpp_2::sampling::LlamaSampler;
    use std::num::NonZeroU32;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::{Sender, channel};
    use std::sync::{Mutex, OnceLock};

    const MODEL: &str = "models/qwen2.5-coder-3b-instruct-abliterated-q4_k_m.gguf";
    const N_CTX: u32 = 4096;
    const N_BATCH: usize = 512;
    const STOP: &str = "<|im_end|>";

    struct Job {
        prompt: String,
        max_tokens: u32,
        temperature: f32,
        top_p: f32,
        reply: Sender<Result<Completion, String>>,
        stream: Option<Sender<String>>,
    }

    static LOADED: AtomicBool = AtomicBool::new(false);
    static WORKER: OnceLock<Mutex<Sender<Job>>> = OnceLock::new();

    pub fn loaded() -> bool {
        LOADED.load(Ordering::Relaxed)
    }

    fn chatml(msgs: &[Msg]) -> String {
        let mut out = String::new();
        for m in msgs {
            out += &format!("<|im_start|>{}\n{}<|im_end|>\n", m.role, m.content);
        }
        out + "<|im_start|>assistant\n"
    }

    /// Un solo hilo dueño del modelo: los contextos de llama.cpp no se pueden compartir entre hilos.
    fn worker() -> &'static Mutex<Sender<Job>> {
        WORKER.get_or_init(|| {
            let (tx, rx) = channel::<Job>();
            std::thread::spawn(move || {
                let engine = load();
                LOADED.store(engine.is_ok(), Ordering::Relaxed);
                match engine {
                    Ok((backend, model)) => {
                        let params = LlamaContextParams::default().with_n_ctx(NonZeroU32::new(N_CTX)).with_n_batch(N_BATCH as u32);
                        let mut ctx = model.new_context(&backend, params).expect("sin memoria para el contexto");
                        for job in rx {
                            ctx.clear_kv_cache();
                            let _ = job.reply.send(generate(&model, &mut ctx, &job));
                        }
                    }
                    Err(e) => {
                        for job in rx {
                            let _ = job.reply.send(Err(e.clone()));
                        }
                    }
                }
            });
            Mutex::new(tx)
        })
    }

    fn load() -> Result<(LlamaBackend, LlamaModel), String> {
        let mut backend = LlamaBackend::init().map_err(|e| e.to_string())?;
        backend.void_logs();
        let params = LlamaModelParams::default().with_n_gpu_layers(999);
        let model = LlamaModel::load_from_file(&backend, crate::base_dir().join(MODEL), &params).map_err(|e| e.to_string())?;
        Ok((backend, model))
    }

    fn generate(model: &LlamaModel, ctx: &mut llama_cpp_2::context::LlamaContext<'_>, job: &Job) -> Result<Completion, String> {
        let vocab = model.vocab();
        let tokens = vocab.tokenize(job.prompt.as_bytes(), true, true);
        if tokens.len() >= N_CTX as usize {
            return Err(format!("la conversación es demasiado larga ({} tokens)", tokens.len()));
        }
        let mut batch = LlamaBatch::new(N_BATCH, 1);
        for (c, chunk) in tokens.chunks(N_BATCH).enumerate() {
            batch.clear();
            for (i, token) in chunk.iter().enumerate() {
                let pos = c * N_BATCH + i;
                batch.add(*token, pos as i32, &[0], pos + 1 == tokens.len()).map_err(|e| e.to_string())?;
            }
            ctx.decode(&mut batch).map_err(|e| e.to_string())?;
        }
        let seed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |d| d.subsec_nanos());
        // mismos valores por defecto que llama-cpp-python
        let mut sampler = LlamaSampler::chain_simple([
            LlamaSampler::top_k(40),
            LlamaSampler::top_p(job.top_p, 1),
            LlamaSampler::min_p(0.05, 1),
            LlamaSampler::temp(job.temperature),
            LlamaSampler::dist(seed),
        ]);
        let room = N_CTX as usize - tokens.len();
        let (mut bytes, mut made, mut pos, mut flushed) = (Vec::new(), 0u64, tokens.len(), 0usize);
        for _ in 0..room.min(job.max_tokens as usize) {
            let token = sampler.sample(ctx, batch.n_tokens() - 1);
            if vocab.is_eog(token) {
                break;
            }
            sampler.accept(token);
            made += 1;
            bytes.extend(vocab.token_to_piece(token, false, None));
            if bytes.windows(STOP.len()).any(|w| w == STOP.as_bytes()) {
                break;
            }
            if let Some(tx) = &job.stream {
                // emite solo texto nuevo y UTF-8 completo; reserva la cola por si empieza un STOP
                let safe = bytes.len().saturating_sub(STOP.len() - 1);
                if safe > flushed {
                    let chunk = &bytes[flushed..safe];
                    let valid = std::str::from_utf8(chunk).map_or_else(|e| e.valid_up_to(), |_| chunk.len());
                    if valid > 0 {
                        if tx.send(String::from_utf8_lossy(&chunk[..valid]).into_owned()).is_err() {
                            break; // receptor cerrado = pararon
                        }
                        flushed += valid;
                    }
                }
            }
            batch.clear();
            batch.add(token, pos as i32, &[0], true).map_err(|e| e.to_string())?;
            pos += 1;
            ctx.decode(&mut batch).map_err(|e| e.to_string())?;
        }
        if let Some(tx) = &job.stream {
            // vuelca la cola reservada, cortando en un STOP si lo hubiera
            let rest = &bytes[flushed..];
            let end = rest.windows(STOP.len()).position(|w| w == STOP.as_bytes()).unwrap_or(rest.len());
            if end > 0 {
                let _ = tx.send(String::from_utf8_lossy(&rest[..end]).into_owned());
            }
        }
        let text = String::from_utf8_lossy(&bytes);
        let text = text.split(STOP).next().unwrap_or("").trim().to_string();
        Ok(Completion { text, prompt_tokens: tokens.len() as u64, completion_tokens: made })
    }

    pub fn agent(msgs: &[Msg], _: &str) -> Result<Completion, String> {
        complete(msgs, 512, 0.4, 0.9)
    }

    pub fn direct(msgs: &[Msg], _: bool) -> Result<Completion, String> {
        complete(msgs, 2048, 0.6, 0.95)
    }

    pub fn stream(msgs: &[Msg], _: &str, _: &str, _: Option<&str>, on: &mut dyn FnMut(&str, &str) -> bool) -> Result<(), String> {
        let (reply, answer) = channel();
        let (tx, rx) = channel::<String>();
        let job = Job { prompt: chatml(msgs), max_tokens: 2048, temperature: 0.6, top_p: 0.95, reply, stream: Some(tx) };
        worker().lock().unwrap_or_else(|e| e.into_inner()).send(job).map_err(|e| e.to_string())?;
        for piece in rx {
            if !on("", &piece) {
                break; // al soltar rx, generate corta en el próximo send
            }
        }
        answer.recv().map_err(|_| "el motor del modelo se cerró".to_string())??;
        Ok(())
    }

    pub fn complete(msgs: &[Msg], max_tokens: u32, temperature: f32, top_p: f32) -> Result<Completion, String> {
        let (reply, answer) = channel();
        let job = Job { prompt: chatml(msgs), max_tokens, temperature, top_p, reply, stream: None };
        worker().lock().unwrap_or_else(|e| e.into_inner()).send(job).map_err(|e| e.to_string())?;
        answer.recv().map_err(|_| "el motor del modelo se cerró".to_string())?
    }
}
