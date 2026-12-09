//! Prompts y planificador de comandos: mismas reglas que el servidor en Python.
use crate::llm::{Msg, complete};
use crate::store::Store;
use regex::{Regex, RegexBuilder};
use serde_json::Value;
use std::path::Path;
use std::process::Command;
use std::sync::OnceLock;

pub const MODEL_NAME: &str = "Demon GPT";

const SHELL_WORDS: &[&str] = &["cd", "echo", "export", "for", "if", "while", "test", "true", "printf", "["];
const PLAN_EXAMPLES: &[(&str, &str)] = &[
    ("explica que es una variable", "NONE"),
    ("hola", "NONE"),
    ("dame una receta de pasta", "NONE"),
    ("q me recomiendas para aprender ingles", "NONE"),
    ("cuanta ram tengo", "NONE"),
    ("cuanto disco libre me queda", "NONE"),
    ("q grafica tengo", "NONE"),
    ("cuanto espacio tengo", "NONE"),
    ("pon el volumen al 30", "wpctl set-volume @DEFAULT_AUDIO_SINK@ 30%"),
    ("Contexto:\nUsuario: q es gimp\nDemon: GIMP es un editor de imágenes.\n\nPetición: instalalo", "pacman -S gimp"),
    ("Contexto:\nUsuario: instala gimp\nDemon: pacman -S gimp\n\nPetición: abrelo", "gimp"),
    ("Contexto:\nUsuario: abre gimp\nDemon: gimp\n\nPetición: abre firefox", "firefox"),
    ("Contexto:\nUsuario: abre gimp\nDemon: gimp\n\nPetición: como estas", "NONE"),
    ("muestra la fecha", "date"),
    ("instalame htop", "pacman -S htop"),
    ("abre spotify", "spotify"),
    ("q programas gastan mas ram", "ps -eo pid,comm,%mem,%cpu --sort=-%mem | head -n 15"),
    ("crea una carpeta fotos en el escritorio", "mkdir -p \"$(xdg-user-dir DESKTOP)/fotos\""),
];

fn re(cell: &'static OnceLock<Regex>, pattern: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pattern).expect("regex fija"))
}

fn output(cmd: &str, args: &[&str]) -> String {
    Command::new(cmd)
        .args(args)
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default()
}

pub fn fixed_facts() -> &'static str {
    static FACTS: OnceLock<String> = OnceLock::new();
    FACTS.get_or_init(|| {
        let cpuinfo = std::fs::read_to_string("/proc/cpuinfo").unwrap_or_default();
        let cpu = cpuinfo
            .lines()
            .find(|l| l.starts_with("model name"))
            .and_then(|l| l.split_once(':'))
            .map_or("desconocido".to_string(), |(_, v)| v.trim().to_string());
        let kernel = std::fs::read_to_string("/proc/sys/kernel/osrelease").unwrap_or_default();
        let gpu = output("nvidia-smi", &["--query-gpu=name,memory.total", "--format=csv,noheader"]);
        format!(
            "- Sistema: Linux, kernel {}\n- Procesador: {cpu}\n- Gráfica: {}\n- Carpeta personal: {}\n- Escritorio: {}\n- Descargas: {}",
            kernel.trim(),
            if gpu.is_empty() { "desconocida" } else { &gpu },
            home(),
            output("xdg-user-dir", &["DESKTOP"]),
            output("xdg-user-dir", &["DOWNLOAD"]),
        )
    })
}

pub fn home() -> String {
    std::env::var("HOME").unwrap_or_else(|_| "/".into())
}

fn disk_usage(path: &str) -> (u64, u64) {
    let Ok(c) = std::ffi::CString::new(path) else { return (0, 0) };
    let mut st: libc::statvfs = unsafe { std::mem::zeroed() };
    // SAFETY: `c` es una cadena C válida y `st` un buffer del tamaño correcto.
    if unsafe { libc::statvfs(c.as_ptr(), &mut st) } != 0 {
        return (0, 0);
    }
    let unit = st.f_frsize as u64;
    (st.f_blocks as u64 * unit, st.f_bavail as u64 * unit)
}

pub fn system_facts() -> String {
    let meminfo = std::fs::read_to_string("/proc/meminfo").unwrap_or_default();
    let kb = |key: &str| -> f64 {
        meminfo
            .lines()
            .find_map(|l| l.strip_prefix(key)?.strip_prefix(':'))
            .and_then(|v| v.split_whitespace().next()?.parse().ok())
            .unwrap_or(0.0)
    };
    let (total, free) = disk_usage(&home());
    format!(
        "{}\n- RAM: {:.1} GB en total, {:.1} GB libres\n- Disco de la carpeta personal: {} GB en total, {} GB libres",
        fixed_facts(),
        kb("MemTotal") / 1048576.0,
        kb("MemAvailable") / 1048576.0,
        total / 1_000_000_000,
        free / 1_000_000_000,
    )
}

pub fn system_prompt(store: &Store) -> String {
    let mut p = format!(
        "Eres Demon GPT, un asistente local directo; tu modelo se llama {MODEL_NAME}. Responde en el idioma del usuario, claro y breve.\n\
         El usuario escribe rápido y con faltas (q = que, xq = porque): interpreta lo que quiere decir y usa la conversación para entender frases cortas como 'y sin eso?'.\n\
         No inventes datos. Si no sabes algo, dilo. Nunca digas que has abierto, instalado o hecho algo en la PC.\n\n\
         ## Datos reales de la PC del usuario (son de su PC, no tuyos):\n{}",
        system_facts()
    );
    let kb = store.knowledge();
    if !kb.is_empty() {
        p.push_str("\n\n## Conocimiento aprendido:\n");
        for e in &kb {
            let field = |k: &str| e.get(k).and_then(Value::as_str).unwrap_or("").to_string();
            p.push_str(&format!("\n**{}**\n{}\n", field("instruction"), field("response")));
        }
        p.push_str("\nUsa este conocimiento cuando sea relevante.");
    }
    p
}

/// Adapta el comando a una ejecución sin terminal: ni contraseña por teclado ni programas que no terminan.
pub fn fix_command(cmd: &str) -> String {
    static SUDO: OnceLock<Regex> = OnceLock::new();
    static PACMAN: OnceLock<Regex> = OnceLock::new();
    static PKEXEC: OnceLock<Regex> = OnceLock::new();
    static BARE: OnceLock<Regex> = OnceLock::new();
    let cmd = re(&SUDO, r"^sudo\s+(-\w+\s+)*")
        .replace(cmd.trim(), "pkexec ")
        .replace("xdg-user-dir DOWNLOADS", "xdg-user-dir DOWNLOAD");
    if cmd == "top" || cmd == "htop" {
        return "ps -eo pid,comm,%mem,%cpu --sort=-%mem | head -n 15".into();
    }
    if re(&PACMAN, r"^(pkexec\s+)?pacman\s+-(S[yu]*|R\w*|U)(\s|$)").is_match(&cmd) {
        let cmd = re(&PKEXEC, r"^(pkexec\s+)?").replace(&cmd, "pkexec ").into_owned();
        return if cmd.contains("--noconfirm") { cmd } else { cmd + " --noconfirm" };
    }
    if re(&BARE, r"^[\w.-]+$").is_match(&cmd) {
        if let Some(app) = desktop_app(&cmd.to_lowercase()) {
            return format!("setsid -f gtk-launch {app} >/dev/null 2>&1");
        }
    }
    cmd
}

fn desktop_app(prefix: &str) -> Option<String> {
    let mut apps: Vec<String> = std::fs::read_dir("/usr/share/applications")
        .ok()?
        .flatten()
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| n.starts_with(prefix) && n.ends_with(".desktop"))
        .collect();
    apps.sort();
    apps.first().map(|n| n.trim_end_matches(".desktop").to_string())
}

fn which(word: &str) -> bool {
    use std::os::unix::fs::PermissionsExt;
    let runnable = |p: &Path| p.metadata().is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0);
    if word.contains('/') {
        return runnable(Path::new(word));
    }
    std::env::var("PATH").unwrap_or_default().split(':').any(|d| runnable(&Path::new(d).join(word)))
}

/// Comandos del modelo; si alguna línea no empieza por un programa real, era texto y no hay plan.
pub fn parse_plan(raw: &str) -> Vec<String> {
    static FENCE: OnceLock<Regex> = OnceLock::new();
    let clean = re(&FENCE, r"```\w*").replace_all(raw, "");
    let lines: Vec<&str> = clean.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')).collect();
    if lines.is_empty() || lines.contains(&"NONE") {
        return vec![];
    }
    let commands: Vec<String> = lines.iter().map(|l| fix_command(l)).collect();
    let all_real = commands.iter().all(|line| {
        let word = line.split(|c: char| c.is_whitespace() || ";|&".contains(c)).next().unwrap_or("");
        SHELL_WORDS.contains(&word) || which(word)
    });
    if all_real { commands } else { vec![] }
}

pub fn text_of(v: &Value) -> String {
    v.as_str().map_or_else(|| if v.is_null() { String::new() } else { v.to_string() }, str::to_string)
}

pub fn prefix(text: &str, chars: usize) -> String {
    text.chars().take(chars).collect()
}

pub fn to_msg(h: &Value) -> Msg {
    Msg::new(h.get("role").and_then(Value::as_str).unwrap_or("user"), text_of(h.get("content").unwrap_or(&Value::Null)))
}

fn tail(list: &[Value], n: usize) -> &[Value] {
    &list[list.len().saturating_sub(n)..]
}

pub fn last_history(list: &[Value], n: usize) -> Vec<Msg> {
    tail(list, n).iter().map(to_msg).collect()
}

fn recent_text(history: &[Value], skip: &str) -> String {
    tail(history, 4)
        .iter()
        .filter(|h| h.get("content").and_then(Value::as_str) != Some(skip))
        .map(|h| {
            let who = if h.get("role").and_then(Value::as_str) == Some("user") { "Usuario: " } else { "Demon: " };
            who.to_string() + &prefix(&text_of(h.get("content").unwrap_or(&Value::Null)), 300)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn plan_commands(prompt: &str, history: &[Value]) -> Result<Vec<String>, String> {
    let system = format!(
        "Decide si la petición necesita ejecutar algo en esta PC con Arch Linux. Si hay que actuar en la PC, responde SOLO con los comandos, uno por línea, sin explicaciones ni markdown. Si es una pregunta, una charla o algo que se responde con texto, responde exactamente: NONE\nSi hay Contexto, úsalo solo para saber a qué se refiere la Petición.\n{}",
        fixed_facts()
    );
    let mut msgs = vec![Msg::new("system", system)];
    for (user, reply) in PLAN_EXAMPLES {
        msgs.push(Msg::new("user", *user));
        msgs.push(Msg::new("assistant", *reply));
    }
    // el contexto va junto a la petición: en el mensaje de sistema este modelo lo ignora
    let context = recent_text(history, prompt);
    msgs.push(Msg::new(
        "user",
        if context.is_empty() { prompt.to_string() } else { format!("Contexto:\n{context}\n\nPetición: {prompt}") },
    ));
    Ok(parse_plan(&complete(&msgs, 200, 0.1, 0.95)?.text))
}

pub fn compress_history(history: &[Value]) -> Vec<Msg> {
    const RECENT: usize = 10;
    if history.len() <= RECENT {
        return history.iter().map(to_msg).collect();
    }
    let (old, recent) = history.split_at(history.len() - RECENT);
    let mut summary = String::from("Resumen de la conversacion anterior:");
    for m in old {
        let who = if m.get("role").and_then(Value::as_str) == Some("user") { "Usuario" } else { "Asistente" };
        summary += &format!("\n{who}: {}", prefix(&text_of(m.get("content").unwrap_or(&Value::Null)), 80));
    }
    std::iter::once(Msg::new("system", summary)).chain(recent.iter().map(to_msg)).collect()
}

pub fn is_blocked(cmd: &str) -> bool {
    static BLOCKED: OnceLock<Regex> = OnceLock::new();
    BLOCKED
        .get_or_init(|| {
            RegexBuilder::new(r"(rm\s+-rf\s+/\s*$|mkfs\.|dd\s+if=.*/dev/|:\(\)\s*\{|chmod\s+-R\s+777\s+/\s*$|>\s*/dev/sd)")
                .case_insensitive(true)
                .build()
                .expect("regex fija")
        })
        .is_match(cmd)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adapta_comandos() {
        assert_eq!(fix_command("sudo pacman -S vlc"), "pkexec pacman -S vlc --noconfirm");
        assert_eq!(fix_command("pacman -Syu"), "pkexec pacman -Syu --noconfirm");
        assert_eq!(fix_command("pacman -Ss vlc"), "pacman -Ss vlc");
        assert!(fix_command("top").starts_with("ps -eo"));
        assert_eq!(fix_command("df -h"), "df -h");
        assert!(fix_command("mkdir \"$(xdg-user-dir DOWNLOADS)\"").contains("DOWNLOAD)"));
    }

    #[test]
    fn distingue_texto_de_comandos() {
        assert!(parse_plan("NONE").is_empty());
        assert!(parse_plan("Claro, aquí tienes una receta").is_empty());
        assert_eq!(parse_plan("```bash\ndf -h\n```"), ["df -h"]);
        assert!(parse_plan("df -h\nesto no es un comando").is_empty());
    }

    #[test]
    fn bloquea_lo_destructivo() {
        assert!(is_blocked("RM -RF / "));
        assert!(is_blocked("echo x > /dev/sda"));
        assert!(!is_blocked("rm -rf ./build"));
    }
}
