//! Chats compartidos: viven en el servidor y cada cambio se emite por SSE a todas las pantallas
//! conectadas (la app del PC y el móvil), así todas ven lo mismo y cualquiera puede escribir.
//! Como en DeepSeek Harness, cada chat puede pertenecer a un espacio de trabajo (una carpeta) y tiene
//! su propia sesión de Hermes (memoria separada que Hermes compacta él solo).
use axum::body::Bytes;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use tokio::sync::mpsc::{Receiver, Sender, channel};

type Chunk = Result<Bytes, std::io::Error>;
const KEEP: usize = 200; // mensajes guardados en disco por chat

pub struct Hub {
    inner: Mutex<Inner>,
    stop: AtomicBool,
    dir: PathBuf, // data/: chats.json y workspaces.json
}

struct Inner {
    chats: Vec<Value>, // {id, title, workspace, session, updated, msgs}
    workspaces: Vec<String>,
    subs: Vec<Sender<Chunk>>,
    busy: Option<String>, // chat que está generando (una respuesta a la vez: la GPU es una)
    next_id: i64,
}

/// Lo que necesita chat_send para preguntar a Hermes.
pub struct Started {
    pub chat: String,
    pub id: i64,
    pub session: String,
    pub workspace: Option<String>,
    pub history: Vec<Value>, // sin el mensaje nuevo, formato {role, content}
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

fn line(ev: &Value) -> Bytes {
    Bytes::from(format!("data: {ev}\n\n"))
}

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

fn title_of(message: &str) -> String {
    let t: String = message.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() > 60 { format!("{}…", t.chars().take(58).collect::<String>()) } else { t }
}

impl Inner {
    /// Un suscriptor lento o cerrado se suelta: su EventSource se reconecta solo y recibe una foto nueva,
    /// así nunca se queda con el texto a medias por perder fragmentos.
    fn emit(&mut self, ev: Value) {
        let l = line(&ev);
        self.subs.retain(|s| s.try_send(Ok(l.clone())).is_ok());
    }
    fn snapshot(&self) -> Value {
        json!({"type": "snapshot", "chats": self.chats, "workspaces": self.workspaces, "busy": self.busy})
    }
    /// Cambio de estructura (chat nuevo o borrado, carpetas): todas las pantallas reciben la foto entera.
    // shortcut: la foto lleva todos los mensajes de todos los chats; si pesa demasiado, mandar solo la lista y pedir cada chat aparte
    fn resync(&mut self) {
        let snap = self.snapshot();
        self.emit(snap);
    }
    fn chat(&mut self, chat: &str) -> Option<&mut Value> {
        self.chats.iter_mut().find(|c| c["id"] == chat)
    }
    fn find(&mut self, id: i64) -> Option<&mut Value> {
        let chat = self.busy.clone()?;
        self.chat(&chat)?["msgs"].as_array_mut()?.iter_mut().rev().find(|m| m["id"].as_i64() == Some(id))
    }
}

impl Hub {
    pub fn new(dir: PathBuf) -> Self {
        let mut chats: Vec<Value> = read_json(&dir.join("chats.json")).and_then(|v| v.as_array().cloned()).unwrap_or_default();
        // antes había un solo chat (chat.json + chat.session): pasa a ser el primero de la lista
        if chats.is_empty() {
            let old: Vec<Value> = read_json(&dir.join("chat.json")).and_then(|v| v.as_array().cloned()).unwrap_or_default();
            if !old.is_empty() {
                let session = std::fs::read_to_string(dir.join("chat.session")).map(|s| s.trim().to_string()).unwrap_or_default();
                let first = old.iter().find(|m| m["role"] == "user").and_then(|m| m["text"].as_str()).unwrap_or("Chat");
                let session = if session.is_empty() { format!("demon-gpt-{}", now_ms()) } else { session };
                chats.push(json!({"id": format!("c{}", now_ms()), "title": title_of(first), "workspace": null,
                                  "session": session, "updated": now_ms(), "msgs": old}));
            }
        }
        // una respuesta que quedó a medias por un reinicio ya no está en marcha
        for m in chats.iter_mut().filter_map(|c| c["msgs"].as_array_mut()).flatten() {
            if m["streaming"] == true {
                m["streaming"] = json!(false);
            }
        }
        let next_id = chats
            .iter()
            .filter_map(|c| c["msgs"].as_array())
            .flatten()
            .filter_map(|m| m["id"].as_i64())
            .max()
            .unwrap_or(0)
            + 1;
        let workspaces = read_json(&dir.join("workspaces.json"))
            .and_then(|v| v.as_array().map(|a| a.iter().filter_map(|p| p.as_str().map(String::from)).collect()))
            .unwrap_or_default();
        let hub = Self { inner: Mutex::new(Inner { chats, workspaces, subs: Vec::new(), busy: None, next_id }), stop: AtomicBool::new(false), dir };
        hub.save(&hub.lock());
        hub
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn write(&self, name: &str, v: Value) {
        let path = self.dir.join(name);
        let tmp = path.with_extension("tmp");
        if std::fs::write(&tmp, v.to_string()).is_ok() {
            let _ = std::fs::rename(&tmp, &path);
        }
    }

    fn save(&self, inner: &Inner) {
        let chats: Vec<Value> = inner
            .chats
            .iter()
            .map(|c| {
                let mut c = c.clone();
                if let Some(m) = c["msgs"].as_array_mut() {
                    let start = m.len().saturating_sub(KEEP);
                    m.drain(..start);
                }
                c
            })
            .collect();
        self.write("chats.json", Value::from(chats));
    }

    /// Nueva pantalla: primero recibe la foto completa y después cada cambio.
    pub fn subscribe(&self) -> Receiver<Chunk> {
        let (tx, rx) = channel(512);
        let mut inner = self.lock();
        let _ = tx.try_send(Ok(line(&inner.snapshot())));
        inner.subs.push(tx);
        rx
    }

    /// Añade (o quita) una carpeta de trabajo. La ruta ya viene comprobada y canónica.
    pub fn set_workspace(&self, path: &str, add: bool) {
        let mut inner = self.lock();
        inner.workspaces.retain(|w| w != path);
        if add {
            inner.workspaces.insert(0, path.to_string());
        } else {
            // sus chats no se borran: pasan a "Sin carpeta"
            for c in inner.chats.iter_mut().filter(|c| c["workspace"] == path) {
                c["workspace"] = Value::Null;
            }
            self.save(&inner);
        }
        self.write("workspaces.json", json!(inner.workspaces));
        inner.resync();
    }

    /// Añade la pregunta y la respuesta vacía en marcha. Sin `chat` (o si no existe) crea un chat nuevo
    /// en `workspace`. Err si ya hay una generación en curso.
    pub fn start(&self, chat: Option<&str>, workspace: Option<&str>, message: &str, mode: &str, voice: bool) -> Result<Started, &'static str> {
        let mut inner = self.lock();
        if inner.busy.is_some() {
            return Err("ya está respondiendo");
        }
        let existing = chat.filter(|c| inner.chats.iter().any(|x| x["id"] == *c)).map(String::from);
        let created = existing.is_none();
        let chat = existing.unwrap_or_else(|| {
            // el contador hace únicos el id y la sesión aunque se creen dos chats en el mismo milisegundo
            let (ms, n) = (now_ms(), inner.next_id);
            let id = format!("c{ms}-{n}");
            let ws = workspace.filter(|w| inner.workspaces.iter().any(|x| x == w)).map(String::from);
            inner.chats.insert(0, json!({"id": id, "title": title_of(message), "workspace": ws,
                                          "session": format!("demon-gpt-{ms}-{n}"), "updated": ms, "msgs": []}));
            id
        });
        inner.busy = Some(chat.clone());
        self.stop.store(false, Ordering::SeqCst);
        let (uid, aid) = (inner.next_id, inner.next_id + 1);
        inner.next_id += 2;
        let user = json!({"id": uid, "role": "user", "text": message});
        let ai = json!({"id": aid, "role": "ai", "text": "", "think": "", "mode": mode, "streaming": true, "voice": voice});
        let c = inner.chat(&chat).expect("el chat existe");
        let history: Vec<Value> = c["msgs"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|m| m["streaming"] != true)
            .map(|m| json!({"role": if m["role"] == "ai" { "assistant" } else { "user" }, "content": m["text"]}))
            .collect();
        let started = Started {
            chat: chat.clone(),
            id: aid,
            session: c["session"].as_str().unwrap_or_default().to_string(),
            workspace: c["workspace"].as_str().map(String::from),
            history,
        };
        c["updated"] = json!(now_ms());
        let msgs = c["msgs"].as_array_mut().expect("msgs es una lista");
        msgs.push(user.clone());
        msgs.push(ai.clone());
        if created {
            inner.resync();
        } else {
            inner.emit(json!({"type": "add", "chat": chat, "msg": user}));
            inner.emit(json!({"type": "add", "chat": chat, "msg": ai}));
        }
        Ok(started)
    }

    /// Fragmento nuevo: se acumula y se emite solo el trozo (las pantallas lo van sumando).
    pub fn delta(&self, id: i64, think: &str, text: &str) {
        let mut inner = self.lock();
        if let Some(m) = inner.find(id) {
            for (k, v) in [("think", think), ("text", text)] {
                if !v.is_empty() {
                    m[k] = json!(format!("{}{v}", m[k].as_str().unwrap_or("")));
                }
            }
        }
        let chat = inner.busy.clone();
        inner.emit(json!({"type": "delta", "chat": chat, "id": id, "think": think, "text": text}));
    }

    /// Sustituye lo generado hasta ahora (tras recortar un bucle); las pantallas se resincronizan.
    pub fn replace(&self, id: i64, think: &str, text: &str) {
        let mut inner = self.lock();
        let chat = inner.busy.clone();
        if let Some(m) = inner.find(id) {
            m["think"] = json!(think);
            m["text"] = json!(text);
            let ev = json!({"type": "set", "chat": chat, "msg": m.clone()});
            inner.emit(ev);
        }
    }

    pub fn finish(&self, id: i64, error: Option<String>, secs: f64) {
        let stopped = self.stop.load(Ordering::SeqCst);
        let mut inner = self.lock();
        let chat = inner.busy.clone();
        if let Some(m) = inner.find(id) {
            let text = m["text"].as_str().unwrap_or("").trim().to_string();
            let text = match (&error, stopped, text.is_empty()) {
                (Some(e), _, _) => {
                    // "¿encendido?" solo si de verdad no conecta; un timeout o un fallo del agente no es eso
                    let hint = if e.contains("onnection refused") { " ¿Está encendido el modelo? Mira Configuración → Servidores." } else { "" };
                    let err = format!("**Error:** {e}.{hint}");
                    if text.is_empty() { err } else { format!("{text}\n\n{err}") }
                }
                (None, true, true) => "_[Generación detenida]_".to_string(),
                (None, true, false) => format!("{text}\n\n_[Generación detenida]_"),
                (None, false, true) => "(sin respuesta)".to_string(),
                _ => text,
            };
            m["text"] = json!(text);
            m["streaming"] = json!(false);
            m["meta"] = json!(format!("{secs:.1} s"));
            if error.is_some() {
                m["error"] = json!(true);
            }
            let ev = json!({"type": "set", "chat": chat, "msg": m.clone()});
            inner.emit(ev);
        }
        inner.busy = None;
        self.save(&inner);
    }

    pub fn request_stop(&self) {
        self.stop.store(true, Ordering::SeqCst);
    }
    pub fn stopped(&self) -> bool {
        self.stop.load(Ordering::SeqCst)
    }

    /// Borra un chat (no el que está respondiendo).
    pub fn delete(&self, chat: &str) -> bool {
        let mut inner = self.lock();
        if inner.busy.as_deref() == Some(chat) {
            return false;
        }
        inner.chats.retain(|c| c["id"] != chat);
        self.save(&inner);
        inner.resync();
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ciclo_completo() {
        let dir = std::env::temp_dir().join(format!("hub-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // migración del chat único de antes
        std::fs::write(dir.join("chat.json"), r#"[{"id":1,"role":"user","text":"viejo"},{"id":2,"role":"ai","text":"ok"}]"#).unwrap();
        std::fs::write(dir.join("chat.session"), "demon-gpt-viejo").unwrap();
        let hub = Hub::new(dir.clone());
        let mut rx = hub.subscribe();
        let old = hub.lock().chats[0]["id"].as_str().unwrap().to_string();

        // seguir el chat viejo: misma sesión de Hermes y su historial
        let s = hub.start(Some(&old), None, "hola", "agent", false).unwrap();
        assert_eq!((s.session.as_str(), s.history.len()), ("demon-gpt-viejo", 2));
        assert!(s.id > 2, "los ids siguen después de los migrados");
        assert!(hub.start(None, None, "otra", "agent", false).is_err(), "solo una generación a la vez");
        hub.delta(s.id, "pienso", "");
        hub.delta(s.id, "", "Hola");
        hub.finish(s.id, None, 1.0);
        // eventos: snapshot, add, add, delta x2, set
        let mut n = 0;
        while rx.try_recv().is_ok() {
            n += 1;
        }
        assert_eq!(n, 6);

        // chat nuevo dentro de una carpeta: sesión propia; una carpeta no añadida se ignora
        hub.set_workspace("/tmp/proyecto", true);
        let s2 = hub.start(None, Some("/tmp/proyecto"), "nuevo", "agent", false).unwrap();
        hub.finish(s2.id, None, 1.0);
        assert_ne!(s2.chat, old);
        assert_ne!(s2.session, "demon-gpt-viejo");
        assert_eq!(s2.workspace.as_deref(), Some("/tmp/proyecto"));
        assert!(s2.history.is_empty());
        let s3 = hub.start(None, Some("/no/añadida"), "x", "agent", false).unwrap();
        hub.finish(s3.id, None, 1.0);
        assert_eq!(s3.workspace, None);

        // todo se guarda y otra instancia lo lee
        let again = Hub::new(dir.clone());
        assert_eq!(again.lock().chats.len(), 3);
        assert_eq!(again.lock().workspaces, vec!["/tmp/proyecto".to_string()]);
        // quitar la carpeta deja sus chats sin carpeta; borrar un chat lo quita
        hub.set_workspace("/tmp/proyecto", false);
        assert!(hub.lock().chats.iter().all(|c| c["workspace"].is_null()));
        assert!(hub.delete(&s2.chat));
        assert_eq!(Hub::new(dir.clone()).lock().chats.len(), 2);
        let _ = std::fs::remove_dir_all(dir);
    }
}
