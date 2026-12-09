#!/usr/bin/env python3
"""Puente de administración Demon GPT -> Hermes Agent.

Lo llama el servidor de Demon GPT (POST /api/admin) con un JSON por stdin: {"action": "...", ...}
y devuelve un JSON por stdout. Corre con el python del venv de Hermes (tiene ruamel.yaml), así
la config de Hermes se edita conservando comentarios.
"""
import json, os, re, subprocess, sys, time
from pathlib import Path
from ruamel.yaml import YAML
from osint_lookup import osint_lookup

HOME = Path.home()
HERMES = HOME / ".hermes"
CONFIG = HERMES / "config.yaml"
ENV = HERMES / ".env"
SKILLS = HERMES / "skills"
HERMES_BIN = HOME / ".local/bin/hermes"
SERVICES = {"model": "demon-35b.service", "hermes": "hermes-gateway.service", "app": "demon-gpt.service"}

# Ajustes editables desde la app: clave de config -> (tipo, valores válidos o rango)
SETTINGS = {
    "agent.reasoning_effort": ("enum", ["none", "low", "medium", "high"]),
    "agent.max_turns": ("int", (1, 500)),
    # modo de ejecución de comandos del agente: off=bypass total, smart=auto pero bloquea lo peligroso, manual=aprobar cada uno
    "approvals.mode": ("enum", ["off", "smart", "manual"]),
    "memory.memory_enabled": ("bool", None),
    "memory.nudge_interval": ("int", (0, 100)),
    "skills.creation_nudge_interval": ("int", (0, 100)),
}
NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,39}$")

yaml = YAML()
yaml.preserve_quotes = True


def load():
    with open(CONFIG) as fh:
        return yaml.load(fh) or {}


def save(cfg):
    tmp = CONFIG.with_suffix(".yaml.tmp")
    with open(tmp, "w") as fh:
        yaml.dump(cfg, fh)
    os.replace(tmp, CONFIG)


def env_lines():
    return ENV.read_text().splitlines() if ENV.exists() else []


def env_set(key, value):
    lines = [l for l in env_lines() if not l.startswith(f"{key}=")]
    if value is not None:
        lines.append(f"{key}={value}")
    ENV.write_text("\n".join(lines) + "\n")
    ENV.chmod(0o600)


def restart_hermes():
    # sin esperar: el gateway tarda unos segundos en volver y la app no debe colgarse
    subprocess.run(["systemctl", "--user", "--no-block", "restart", SERVICES["hermes"]], check=False)


def fail(msg):
    return {"ok": False, "error": msg}


# ---------- estado / servicios ----------

def status(_):
    out = {}
    for key, unit in SERVICES.items():
        r = subprocess.run(["systemctl", "--user", "is-active", unit], capture_output=True, text=True)
        out[key] = r.stdout.strip()
    gpu = {}
    r = subprocess.run(["nvidia-smi", "--query-gpu=name,memory.used,memory.total,utilization.gpu,temperature.gpu",
                        "--format=csv,noheader,nounits"], capture_output=True, text=True)
    if r.returncode == 0 and r.stdout.strip():
        name, used, total, util, temp = [x.strip() for x in r.stdout.strip().split("\n")[0].split(",")]
        num = lambda x: round(float(x))
        gpu = {"name": name, "used_mb": num(used), "total_mb": num(total), "util": num(util), "temp": num(temp)}
    return {"ok": True, "services": out, "gpu": gpu, "model": "Qwen3.8-35B-A3B (llama.cpp)", "agent": "Hermes Agent"}


def service(req):
    unit = SERVICES.get(req.get("target", ""))
    op = req.get("op")
    if not unit or op not in ("restart", "stop", "start") or req.get("target") == "app":
        return fail("servicio u operación no válidos")
    subprocess.run(["systemctl", "--user", "--no-block", op, unit], check=False)
    return {"ok": True}


# ---------- MCP ----------

def mcp_list(_):
    servers = load().get("mcp_servers") or {}
    items = []
    for name, s in servers.items():
        items.append({
            "name": name,
            "url": s.get("url", ""),
            "command": s.get("command", ""),
            "args": list(s.get("args") or []),
            "enabled": s.get("enabled", True) is not False,
            "auth": bool(s.get("headers")),
            "builtin": name == "core",
        })
    return {"ok": True, "servers": items}


def mcp_add(req):
    name = str(req.get("name", "")).strip().lower()
    url = str(req.get("url", "")).strip()
    command = str(req.get("command", "")).strip()
    args = [str(a) for a in (req.get("args") or [])]
    auth = str(req.get("auth", "")).strip()
    if not NAME_RE.match(name):
        return fail("nombre no válido: minúsculas, números, - y _ (máx. 40)")
    if bool(url) == bool(command):
        return fail("pon una URL (servidor remoto) o un comando (servidor local), no ambos")
    if url and not re.match(r"^https?://", url):
        return fail("la URL debe empezar por http:// o https://")
    cfg = load()
    servers = cfg.setdefault("mcp_servers", {})
    if name in servers:
        return fail(f"ya existe un servidor llamado {name}")
    entry = {"url": url} if url else {"command": command, "args": args}
    if auth and url:
        var = f"MCP_{name.upper().replace('-', '_')}_AUTH"
        env_set(var, auth if " " in auth else f"Bearer {auth}")  # la clave vive en .env, no en config.yaml
        entry["headers"] = {"Authorization": "${" + var + "}"}
    servers[name] = entry
    save(cfg)
    restart_hermes()
    return {"ok": True}


def mcp_remove(req):
    name = req.get("name")
    cfg = load()
    servers = cfg.get("mcp_servers") or {}
    if name not in servers:
        return fail("no existe")
    if name == "core":
        return fail("core viene conectado de serie; desactívalo en vez de borrarlo")
    del servers[name]
    save(cfg)
    env_set(f"MCP_{name.upper().replace('-', '_')}_AUTH", None)
    restart_hermes()
    return {"ok": True}


def mcp_toggle(req):
    name, enabled = req.get("name"), bool(req.get("enabled"))
    cfg = load()
    servers = cfg.get("mcp_servers") or {}
    if name not in servers:
        return fail("no existe")
    if enabled:
        servers[name].pop("enabled", None)
    else:
        servers[name]["enabled"] = False
    save(cfg)
    restart_hermes()
    return {"ok": True}


def mcp_test(req):
    name = req.get("name", "")
    if not NAME_RE.match(str(name)):
        return fail("nombre no válido")
    r = subprocess.run([str(HERMES_BIN), "mcp", "test", name], capture_output=True, text=True, timeout=90)
    text = re.sub(r"\x1b\[[0-9;]*m", "", r.stdout + r.stderr)
    ok = "✓ Connected" in text
    tools = re.findall(r"^\s{4}(\S+)\s{2,}", text, re.M)
    ms = re.search(r"Connected \((\d+)ms\)", text)
    error = "" if ok else next((l.strip(" ✗") for l in text.splitlines() if "✗" in l), "no conecta")
    return {"ok": True, "connected": ok, "tools": tools, "ms": int(ms.group(1)) if ms else None, "error": error}


# ---------- skills ----------

def frontmatter(text):
    m = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    if not m:
        return {}
    try:
        data = YAML(typ="safe").load(m.group(1))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def skill_origin(name, bundled, usage):
    rec = usage.get(name) or {}
    if rec.get("created_by") == "agent" or rec.get("agent_created") is True:
        return "auto"
    return "bundled" if name in bundled else "user"


def skills_list(_):
    bundled = {l.split(":", 1)[0] for l in (SKILLS / ".bundled_manifest").read_text().splitlines()} \
        if (SKILLS / ".bundled_manifest").exists() else set()
    try:
        usage = json.loads((SKILLS / ".usage.json").read_text())
    except Exception:
        usage = {}
    items = []
    for f in SKILLS.rglob("SKILL.md"):
        rel = f.relative_to(SKILLS)
        if any(p.startswith(".") for p in rel.parts):
            continue
        meta = frontmatter(f.read_text(errors="replace"))
        name = str(meta.get("name") or f.parent.name)
        rec = usage.get(name) or {}
        items.append({
            "name": name,
            "description": str(meta.get("description") or ""),
            "category": rel.parts[0] if len(rel.parts) > 2 else "",
            "path": str(rel.parent),
            "origin": skill_origin(name, bundled, usage),
            "modified": int(f.stat().st_mtime),
            "uses": int(rec.get("use_count") or rec.get("uses") or 0),
        })
    items.sort(key=lambda s: (-s["modified"], s["name"]))
    cfg = load()
    return {"ok": True, "skills": items,
            "auto_interval": int((cfg.get("skills") or {}).get("creation_nudge_interval", 15) or 0)}


def safe_skill_dir(rel):
    d = (SKILLS / str(rel)).resolve()
    if SKILLS.resolve() not in d.parents or not (d / "SKILL.md").is_file():
        return None
    return d


def skill_get(req):
    d = safe_skill_dir(req.get("path", ""))
    if not d:
        return fail("skill no encontrada")
    return {"ok": True, "content": (d / "SKILL.md").read_text(errors="replace"),
            "files": sorted(str(p.relative_to(d)) for p in d.rglob("*") if p.is_file())}


def skill_delete(req):
    d = safe_skill_dir(req.get("path", ""))
    if not d:
        return fail("skill no encontrada")
    trash = HERMES / "skills-papelera" / f"{d.name}-{int(time.time())}"
    trash.parent.mkdir(exist_ok=True)
    d.rename(trash)  # a la papelera, no rm: se puede recuperar
    return {"ok": True, "trash": str(trash)}


# ---------- ajustes ----------

def get_path(cfg, key):
    cur = cfg
    for part in key.split("."):
        if not isinstance(cur, dict) or part not in cur:
            return None
        cur = cur[part]
    return cur


def settings_get(_):
    cfg = load()
    defaults = {"agent.reasoning_effort": "medium", "agent.max_turns": 500, "memory.memory_enabled": True,
                "memory.nudge_interval": 10, "skills.creation_nudge_interval": 15, "approvals.mode": "smart"}
    values = {}
    for k in SETTINGS:
        v = get_path(cfg, k)
        values[k] = defaults[k] if v is None else (v if isinstance(v, (bool, int)) else str(v))
    return {"ok": True, "settings": values}


def settings_set(req):
    changes = req.get("settings") or {}
    cfg = load()
    for key, value in changes.items():
        if key not in SETTINGS:
            return fail(f"ajuste desconocido: {key}")
        kind, rule = SETTINGS[key]
        if kind == "enum" and value not in rule:
            return fail(f"{key}: valor no válido")
        if kind == "int":
            if isinstance(value, bool) or not isinstance(value, int) or not rule[0] <= value <= rule[1]:
                return fail(f"{key}: debe ser un número entre {rule[0]} y {rule[1]}")
        if kind == "bool" and not isinstance(value, bool):
            return fail(f"{key}: debe ser sí/no")
        *parents, last = key.split(".")
        cur = cfg
        for p in parents:
            cur = cur.setdefault(p, {})
        cur[last] = value
    save(cfg)
    restart_hermes()
    return {"ok": True}


ACTIONS = {f.__name__: f for f in (status, service, mcp_list, mcp_add, mcp_remove, mcp_toggle, mcp_test,
                                   skills_list, skill_get, skill_delete, settings_get, settings_set, osint_lookup)}

if __name__ == "__main__":
    try:
        req = json.loads(sys.stdin.read() or "{}")
        fn = ACTIONS.get(req.get("action"))
        out = fn(req) if fn else fail("acción desconocida")
    except subprocess.TimeoutExpired:
        out = fail("tiempo de espera agotado")
    except Exception as e:  # la app muestra el error en vez de un 500 mudo
        out = fail(f"{type(e).__name__}: {e}")
    print(json.dumps(out, ensure_ascii=False))
