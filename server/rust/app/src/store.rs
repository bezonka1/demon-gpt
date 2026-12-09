//! Conocimiento y estadísticas: los mismos JSON que escribe la versión en Python.
use chrono::Local;
use serde_json::{Map, Value, json};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct Store {
    knowledge_file: PathBuf,
    stats_file: PathBuf,
    lock: Mutex<()>,
}

pub fn now_iso() -> String {
    Local::now().format("%Y-%m-%dT%H:%M:%S%.6f").to_string()
}

fn read(path: &Path) -> Option<Value> {
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

fn write(path: &Path, value: &Value) {
    let text = serde_json::to_string_pretty(value).expect("JSON válido");
    // se escribe aparte y se renombra para no dejar el archivo a medias
    let tmp = path.with_extension("json.tmp");
    if std::fs::write(&tmp, text).is_ok() {
        let _ = std::fs::rename(tmp, path);
    }
}

fn add(stats: &mut Map<String, Value>, key: &str, n: i64) {
    let old = stats.get(key).and_then(Value::as_i64).unwrap_or(0);
    stats.insert(key.into(), json!(old + n));
}

impl Store {
    pub fn new(data: &Path) -> Self {
        let _ = std::fs::create_dir_all(data);
        Self { knowledge_file: data.join("knowledge.json"), stats_file: data.join("stats.json"), lock: Mutex::new(()) }
    }

    fn guard(&self) -> std::sync::MutexGuard<'_, ()> {
        self.lock.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn knowledge(&self) -> Vec<Value> {
        let _g = self.guard();
        self.read_knowledge()
    }

    fn read_knowledge(&self) -> Vec<Value> {
        read(&self.knowledge_file).and_then(|v| v.as_array().cloned()).unwrap_or_default()
    }

    pub fn add_knowledge(&self, instruction: &str, response: &str, category: &str) -> Value {
        let entry = {
            let _g = self.guard();
            let mut items = self.read_knowledge();
            let id = items.iter().filter_map(|e| e["id"].as_i64()).max().unwrap_or(0) + 1;
            let entry = json!({"id": id, "instruction": instruction, "response": response,
                               "category": category, "created": now_iso()});
            items.push(entry.clone());
            write(&self.knowledge_file, &Value::Array(items));
            entry
        };
        self.bump("total_training_entries");
        entry
    }

    pub fn delete_knowledge(&self, id: &str) {
        let _g = self.guard();
        let items: Vec<Value> = self.read_knowledge().into_iter().filter(|e| e["id"].to_string() != id).collect();
        write(&self.knowledge_file, &Value::Array(items));
    }

    fn read_stats(&self) -> Map<String, Value> {
        read(&self.stats_file).and_then(|v| v.as_object().cloned()).unwrap_or_else(|| {
            let v = json!({
                "total_messages": 0, "total_voice_inputs": 0, "total_tts_outputs": 0,
                "total_training_entries": 0, "total_tokens_in": 0, "total_tokens_out": 0,
                "avg_response_ms": 0, "sessions": 0, "created": now_iso(), "last_used": null,
            });
            v.as_object().cloned().expect("objeto")
        })
    }

    pub fn stats(&self) -> Value {
        let _g = self.guard();
        let mut s = self.read_stats();
        s.insert("knowledge_count".into(), json!(self.read_knowledge().len()));
        Value::Object(s)
    }

    pub fn bump(&self, key: &str) {
        let _g = self.guard();
        let mut s = self.read_stats();
        add(&mut s, key, 1);
        s.insert("last_used".into(), json!(now_iso()));
        write(&self.stats_file, &Value::Object(s));
    }

    pub fn record_chat(&self, ms: i64, tokens_in: u64, tokens_out: u64) {
        let _g = self.guard();
        let mut s = self.read_stats();
        add(&mut s, "total_messages", 1);
        let n = s["total_messages"].as_i64().unwrap_or(1);
        let avg = s.get("avg_response_ms").and_then(Value::as_i64).unwrap_or(0);
        s.insert("avg_response_ms".into(), json!((avg * (n - 1) + ms) / n));
        add(&mut s, "total_tokens_in", tokens_in as i64);
        add(&mut s, "total_tokens_out", tokens_out as i64);
        s.insert("last_used".into(), json!(now_iso()));
        write(&self.stats_file, &Value::Object(s));
    }
}
