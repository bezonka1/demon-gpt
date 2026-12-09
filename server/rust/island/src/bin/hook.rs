//! Puente de Claude Code con el notch. Nunca debe bloquearlo: ante cualquier fallo sale sin decir nada.
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const BASE: &str = "http://127.0.0.1:6660/api/claude";
const ANSWER_BUDGET: Duration = Duration::from_secs(110); // el hook tiene 120 s en settings.json
const MAX_SHOWN: usize = 4000;
const TERMINAL_ONLY: &[&str] = &["AskUserQuestion", "ExitPlanMode"];

type Res<T> = Result<T, Box<dyn std::error::Error>>;

fn call(path: &str, body: Option<Value>) -> Res<Value> {
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_millis(500)).build();
    let url = format!("{BASE}{path}");
    let response = match body {
        Some(body) => agent.post(&url).send_json(body)?,
        None => agent.get(&url).call()?,
    };
    Ok(response.into_json()?)
}

fn text(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or("").to_string()
}

fn python_str(v: Option<&Value>) -> String {
    match v {
        None => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(other) => other.to_string(),
    }
}

fn describe(tool: &str, input: &Value) -> Res<String> {
    if tool == "Bash" {
        return Ok(python_str(input.get("command")));
    }
    if let Some(path) = input.get("file_path") {
        return Ok(python_str(Some(path)));
    }
    let mut out = vec![];
    let format = serde_json::ser::PrettyFormatter::with_indent(b" ");
    let mut writer = serde_json::Serializer::with_formatter(&mut out, format);
    serde::Serialize::serialize(input, &mut writer)?;
    Ok(String::from_utf8(out)?)
}

fn decision(allow: bool) -> Value {
    let decision = if allow {
        json!({"behavior": "allow"})
    } else {
        json!({"behavior": "deny", "message": "Rechazado desde Demon GPT"})
    };
    json!({"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": decision}})
}

fn permission(event: &Value) -> Res<()> {
    let tool = text(event, "tool_name");
    if TERMINAL_ONLY.contains(&tool.as_str()) {
        return Ok(());
    }
    let summary = describe(&tool, event.get("tool_input").filter(|v| !v.is_null()).unwrap_or(&json!({})))?;
    if summary.chars().count() > MAX_SHOWN {
        return Ok(()); // nunca se aprueba algo que no se puede ver entero
    }
    let asked = call("/ask", Some(json!({"session": text(event, "session_id"), "tool": tool,
                                         "summary": summary, "cwd": text(event, "cwd")})))?;
    let id = asked["id"].as_i64().unwrap_or(0);
    if id == 0 {
        return Ok(());
    }
    let start = Instant::now();
    while start.elapsed() < ANSWER_BUDGET {
        if let Some(answer) = call(&format!("/answer/{id}"), None)?["answer"].as_bool() {
            println!("{}", decision(answer));
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    Ok(())
}

fn statusline(data: &Value) -> Res<()> {
    let Some(limits) = data.get("rate_limits").filter(|v| v.is_object()) else { return Ok(()) };
    let dir = std::path::Path::new(&std::env::var("HOME")?).join(".cache/demon-gpt");
    std::os::unix::fs::DirBuilderExt::mode(std::fs::DirBuilder::new().recursive(true), 0o700).create(&dir)?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs_f64();
    let tmp = dir.join("claude-limits.json.tmp");
    std::fs::File::create(&tmp)?.write_all(json!({"rate_limits": limits, "updated": now}).to_string().as_bytes())?;
    std::fs::rename(tmp, dir.join("claude-limits.json"))?;
    Ok(())
}

fn run() -> Res<()> {
    let mut raw = String::new();
    std::io::stdin().read_to_string(&mut raw)?;
    let data: Value = serde_json::from_str(&raw)?;
    if std::env::args().any(|a| a == "--statusline") {
        return statusline(&data);
    }
    if text(&data, "hook_event_name") == "PermissionRequest" {
        return permission(&data);
    }
    call("/event", Some(json!({"session": text(&data, "session_id"), "event": text(&data, "hook_event_name"),
                               "tool": text(&data, "tool_name"), "cwd": text(&data, "cwd")})))?;
    Ok(())
}

fn main() {
    let _ = run();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn describe_lo_que_pide() {
        assert_eq!(describe("Bash", &json!({"command": "ls"})).unwrap(), "ls");
        assert_eq!(describe("Edit", &json!({"file_path": "/a"})).unwrap(), "/a");
        assert_eq!(describe("X", &json!({"ñ": 1})).unwrap(), "{\n \"ñ\": 1\n}");
    }

    #[test]
    fn decide_con_el_formato_de_claude() {
        assert_eq!(decision(true)["hookSpecificOutput"]["decision"]["behavior"], "allow");
        assert_eq!(decision(false)["hookSpecificOutput"]["decision"]["behavior"], "deny");
    }
}
