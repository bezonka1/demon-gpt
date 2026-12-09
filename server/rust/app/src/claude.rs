//! Modo "claude": responde Claude Code por la terminal (`claude -p`) con Haiku, el modelo rápido.
//! Cada chat de Demon GPT es una sesión de Claude Code: la primera vez se crea con --session-id y
//! después se continúa con --resume, así Claude Code guarda y compacta el historial él solo.
use crate::llm::{Msg, TOOL_MARK};
use serde_json::Value;
use std::hash::{Hash, Hasher};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};

const MODEL: &str = "haiku";
const BOARD: &str = "Hay un tablero de cristal que el usuario mueve con las manos (barehands). Tus respuestas ya salen \
     solas en él. Si pide VER algo, usa ~/.local/opt/barehands/bin/board.sh '{\"a\":\"present\",\"title\":\"...\",\"body\":\"...\"}' \
     (o \"src\":\"models/demonio.glb\" para el modelo del demonio) y board-state.sh para mirar qué hay.";

/// UUID estable a partir del id de sesión del chat (Claude Code solo acepta UUID).
fn uuid_for(session: &str) -> String {
    let h = |salt: u64| {
        let mut s = std::collections::hash_map::DefaultHasher::new();
        (salt, session).hash(&mut s);
        s.finish()
    };
    let (a, b) = (h(1), h(2));
    format!("{:08x}-{:04x}-4{:03x}-8{:03x}-{:012x}", a >> 32, (a >> 16) & 0xffff, a & 0xfff, (b >> 48) & 0xfff, b & 0xffff_ffff_ffff)
}

fn home() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_default())
}

fn bin() -> PathBuf {
    let local = home().join(".local/bin/claude");
    if local.exists() { local } else { PathBuf::from("claude") } // el servicio systemd no tiene ~/.local/bin en PATH
}

/// Lo que se ve en el razonamiento cuando Claude Code usa una herramienta.
fn step(name: &str) -> String {
    format!("\n{TOOL_MARK}🔧\t{name}\t{name}\n")
}

pub fn stream(msgs: &[Msg], session: Option<&str>, on: &mut dyn FnMut(&str, &str) -> bool) -> Result<(), String> {
    let system: Vec<&str> = msgs.iter().filter(|m| m.role == "system").map(|m| m.content.as_str()).collect();
    let prompt = msgs.iter().rev().find(|m| m.role == "user").map_or("", |m| m.content.as_str());
    let mut cmd = Command::new(bin());
    cmd.args(["-p", "--model", MODEL, "--output-format", "stream-json", "--verbose", "--include-partial-messages"])
        .args(["--append-system-prompt", &format!("{}\n\n{BOARD}", system.join("\n\n"))])
        // solo esos dos scripts sin preguntar: el tablero de las manos (barehands)
        .args(["--allowedTools", &format!("Bash({0}/board.sh:*) Bash({0}/board-state.sh:*)", home().join(".local/opt/barehands/bin").display())])
        .current_dir(home())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let marker = session.map(|s| {
        let id = uuid_for(s);
        let dir = home().join(".cache/demon-gpt/claude-sessions");
        let _ = std::fs::create_dir_all(&dir);
        (dir.join(&id), id)
    });
    if let Some((m, id)) = &marker {
        cmd.args([if m.exists() { "--resume" } else { "--session-id" }, id]);
    }
    let mut child = cmd.spawn().map_err(|e| format!("no se pudo lanzar Claude Code: {e}"))?;
    child.stdin.take().unwrap().write_all(prompt.as_bytes()).map_err(|e| e.to_string())?; // se cierra al soltarlo
    let mut error = None;
    for line in BufReader::new(child.stdout.take().unwrap()).lines() {
        let Ok(line) = line else { break };
        let v: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
        let (think, text) = match (v["type"].as_str(), v["event"]["type"].as_str()) {
            (Some("stream_event"), Some("content_block_delta")) => match v["event"]["delta"]["type"].as_str() {
                Some("text_delta") => (String::new(), v["event"]["delta"]["text"].as_str().unwrap_or("").to_string()),
                Some("thinking_delta") => (v["event"]["delta"]["thinking"].as_str().unwrap_or("").to_string(), String::new()),
                _ => (String::new(), String::new()),
            },
            (Some("stream_event"), Some("content_block_start")) if v["event"]["content_block"]["type"] == "tool_use" => {
                (step(v["event"]["content_block"]["name"].as_str().unwrap_or("herramienta")), String::new())
            }
            (Some("result"), _) => {
                if v["is_error"] == true {
                    error = Some(v["result"].as_str().unwrap_or("Claude Code falló").to_string());
                }
                (String::new(), String::new())
            }
            _ => (String::new(), String::new()),
        };
        if !on(&think, &text) {
            let _ = child.kill(); // pidieron parar
            break;
        }
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    if let Some((m, _)) = &marker {
        if status.success() {
            let _ = std::fs::write(m, ""); // la sesión ya existe: la próxima vez --resume
        }
    }
    if let Some(e) = error {
        return Err(e);
    }
    if !status.success() && status.code().is_some() {
        let mut err = String::new();
        let _ = child.stderr.take().map(|mut s| std::io::Read::read_to_string(&mut s, &mut err));
        return Err(format!("Claude Code salió con error: {}", err.trim()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn uuid_estable_y_con_formato() {
        let a = super::uuid_for("demon-gpt-1-2");
        assert_eq!(a, super::uuid_for("demon-gpt-1-2"));
        assert_ne!(a, super::uuid_for("demon-gpt-1-3"));
        let parts: Vec<usize> = a.split('-').map(str::len).collect();
        assert_eq!(parts, [8, 4, 4, 4, 12]);
        assert!(a.chars().all(|c| c == '-' || c.is_ascii_hexdigit()));
    }
}
