import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Brain, CheckCircle2, Cpu, Globe, Loader2, MonitorSmartphone, Plug, Plus, Power, RotateCw, Server, Smartphone, Terminal, Trash2, Wand2, XCircle,
} from "lucide-react";
import QRCode from "qrcode";
import { admin, getJSON, postJSON, type McpServer, type Settings, type Status } from "@/lib/api";
import { usePrefs } from "@/lib/prefs";
import { cn } from "@/lib/utils";
import { GlowCard } from "@/components/ui/spotlight-card";
import { Switch } from "@/components/ui/switch";
import { SwitchList } from "@/components/ui/switch-list";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { toast } from "@/components/Toast";

const SECTIONS = [
  { id: "servers", label: "Servidores", icon: Server },
  { id: "mcp", label: "Conectores MCP", icon: Plug },
  { id: "agent", label: "Agente", icon: Brain },
  { id: "learning", label: "Memoria y aprendizaje", icon: Wand2 },
  { id: "ui", label: "Interfaz", icon: MonitorSmartphone },
  { id: "mobile", label: "Móvil", icon: Smartphone },
];

function Section({ id, title, desc, icon: Icon, children }: { id: string; title: string; desc: string; icon: typeof Server; children: ReactNode }) {
  return (
    <motion.section id={id} initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-40px" }} transition={{ duration: 0.45, ease: [0.23, 1, 0.32, 1] }} className="scroll-mt-6">
      <GlowCard className="p-6">
        <div className="relative z-10">
          <div className="mb-5 flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-red-500/25 bg-red-600/10">
              <Icon className="h-4 w-4 text-red-400" />
            </div>
            <div>
              <h2 className="text-[15px] font-semibold text-white">{title}</h2>
              <p className="mt-0.5 text-xs text-neutral-500">{desc}</p>
            </div>
          </div>
          {children}
        </div>
      </GlowCard>
    </motion.section>
  );
}

const Dot = ({ on }: { on: boolean }) => (
  <span className="relative flex h-2.5 w-2.5">
    {on && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-50" />}
    <span className={cn("relative inline-flex h-2.5 w-2.5 rounded-full", on ? "bg-green-500" : "bg-neutral-600")} />
  </span>
);

function Servers() {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const poll = () => admin<Status>("status").then(setS).catch(() => {});
  useEffect(() => {
    poll();
    const t = setInterval(poll, 4000);
    return () => clearInterval(t);
  }, []);

  const act = async (target: string, op: string, msg: string) => {
    setBusy(target + op);
    try {
      await admin("service", { target, op });
      toast.ok(msg);
      setTimeout(poll, 2500);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTimeout(() => setBusy(null), 2500);
    }
  };

  const gpu = s?.gpu;
  const pct = gpu?.used_mb && gpu.total_mb ? (gpu.used_mb / gpu.total_mb) * 100 : 0;
  const rows = [
    { key: "model", label: "Modelo 35B", sub: "llama.cpp · Qwen3.8-35B-A3B · :8090", icon: Cpu },
    { key: "hermes", label: "Hermes Agent", sub: "Herramientas, MCP, skills · :8642", icon: Terminal },
    { key: "app", label: "Demon GPT", sub: "Esta app · :6660", icon: Globe },
  ] as const;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-3">
        {rows.map((r) => {
          const on = s?.services[r.key] === "active";
          return (
            <div key={r.key} className="rounded-xl border border-neutral-800 bg-black/30 p-4">
              <div className="flex items-center gap-2">
                <r.icon className="h-4 w-4 text-neutral-500" />
                <span className="text-sm font-medium text-neutral-200">{r.label}</span>
                <span className="ml-auto flex items-center gap-1.5 text-[11px] text-neutral-500">
                  <Dot on={on} /> {s ? (on ? "Activo" : s.services[r.key]) : "…"}
                </span>
              </div>
              <div className="mt-1 text-[11px] text-neutral-600">{r.sub}</div>
            </div>
          );
        })}
      </div>
      {gpu?.total_mb ? (
        <div className="rounded-xl border border-neutral-800 bg-black/30 p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="text-neutral-300">{gpu.name}</span>
            <span className="tabular-nums text-neutral-500">
              {(gpu.used_mb! / 1024).toFixed(1)} / {(gpu.total_mb / 1024).toFixed(1)} GB · {gpu.util}% uso · {gpu.temp} °C
            </span>
          </div>
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-neutral-900">
            <motion.div
              className="h-full rounded-full bg-gradient-to-r from-red-800 via-red-600 to-red-400"
              initial={{ width: 0 }}
              animate={{ width: `${pct}%` }}
              transition={{ type: "spring", bounce: 0.1, duration: 0.8 }}
            />
          </div>
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Btn onClick={() => act("hermes", "restart", "Reiniciando Hermes…")} loading={busy === "hermesrestart"} icon={<RotateCw className="h-3.5 w-3.5" />}>
          Reiniciar Hermes
        </Btn>
        <Btn onClick={() => act("model", "restart", "Reiniciando el modelo (unos segundos)…")} loading={busy === "modelrestart"} icon={<RotateCw className="h-3.5 w-3.5" />}>
          Reiniciar modelo
        </Btn>
        {s?.services.model === "active" ? (
          <Btn
            danger
            onClick={() => {
              act("model", "stop", "Modelo apagado: GPU libre. Ábrelo de nuevo desde el menú para encenderlo.");
              admin("service", { target: "hermes", op: "stop" });
            }}
            loading={busy === "modelstop"}
            icon={<Power className="h-3.5 w-3.5" />}
          >
            Apagar modelo y liberar la GPU
          </Btn>
        ) : (
          <Btn onClick={() => { act("model", "start", "Encendiendo el modelo…"); admin("service", { target: "hermes", op: "start" }); }} loading={busy === "modelstart"} icon={<Power className="h-3.5 w-3.5" />}>
            Encender modelo
          </Btn>
        )}
      </div>
    </div>
  );
}

function Btn({ children, onClick, loading, icon, danger, type = "button", disabled }: { children: ReactNode; onClick?: () => void; loading?: boolean; icon?: ReactNode; danger?: boolean; type?: "button" | "submit"; disabled?: boolean }) {
  return (
    <motion.button
      type={type}
      whileTap={{ scale: 0.96 }}
      onClick={onClick}
      disabled={loading || disabled}
      className={cn(
        "flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition disabled:opacity-40",
        danger ? "border-red-900/70 text-red-300 hover:bg-red-950/50" : "border-neutral-800 text-neutral-300 hover:border-neutral-600 hover:bg-white/5",
      )}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : icon}
      {children}
    </motion.button>
  );
}

type Test = { connected: boolean; tools: string[]; ms: number | null; error: string };

function Mcp() {
  const [servers, setServers] = useState<McpServer[] | null>(null);
  const [tests, setTests] = useState<Record<string, Test | "loading">>({});
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState("url");
  const [form, setForm] = useState({ name: "", url: "", command: "", args: "", auth: "" });
  const [saving, setSaving] = useState(false);

  const load = () => admin<{ servers: McpServer[] }>("mcp_list").then((r) => setServers(r.servers)).catch((e) => toast.error(e.message));
  useEffect(() => {
    load();
  }, []);

  const test = async (name: string) => {
    setTests((t) => ({ ...t, [name]: "loading" }));
    try {
      const r = await admin<Test>("mcp_test", { name });
      setTests((t) => ({ ...t, [name]: r }));
    } catch (e) {
      setTests((t) => ({ ...t, [name]: { connected: false, tools: [], ms: null, error: (e as Error).message } }));
    }
  };

  const toggle = async (s: McpServer, enabled: boolean) => {
    setServers((xs) => xs?.map((x) => (x.name === s.name ? { ...x, enabled } : x)) ?? null);
    try {
      await admin("mcp_toggle", { name: s.name, enabled });
      toast.ok(`${s.name} ${enabled ? "activado" : "desactivado"}. Hermes se reinicia unos segundos.`);
    } catch (e) {
      toast.error((e as Error).message);
      load();
    }
  };

  const remove = async (s: McpServer) => {
    try {
      await admin("mcp_remove", { name: s.name });
      toast.ok(`${s.name} eliminado.`);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body =
        kind === "url"
          ? { name: form.name, url: form.url, auth: form.auth }
          : { name: form.name, command: form.command, args: form.args.trim() ? form.args.trim().split(/\s+/) : [] };
      await admin("mcp_add", body);
      toast.ok(`${form.name} conectado. Probando la conexión…`);
      const name = form.name.trim().toLowerCase();
      setForm({ name: "", url: "", command: "", args: "", auth: "" });
      setAdding(false);
      await load();
      setTimeout(() => test(name), 400);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const input = "w-full rounded-lg border border-neutral-800 bg-black/50 px-3 py-2 text-[13px] text-neutral-100 outline-none transition placeholder:text-neutral-600 focus:border-red-700 focus:shadow-[0_0_0_3px_rgba(220,38,38,0.15)]";

  return (
    <div className="space-y-3">
      {!servers ? (
        <Loader2 className="h-5 w-5 animate-spin text-neutral-600" />
      ) : (
        <AnimatePresence initial={false}>
          {servers.map((s) => {
            const t = tests[s.name];
            return (
              <motion.div
                key={s.name}
                layout
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className={cn("overflow-hidden rounded-xl border bg-black/30", s.enabled ? "border-neutral-800" : "border-neutral-900 opacity-60")}
              >
                <div className="flex flex-wrap items-center gap-3 p-4">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-neutral-900">
                    {s.url ? <Globe className="h-4 w-4 text-red-400" /> : <Terminal className="h-4 w-4 text-red-400" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-neutral-100">{s.name}</span>
                      {s.builtin && <span className="rounded-full border border-red-500/40 bg-red-600/15 px-2 py-0.5 text-[10px] font-medium text-red-300">De serie</span>}
                      {s.auth && <span className="rounded-full border border-neutral-700 px-2 py-0.5 text-[10px] text-neutral-500">con clave</span>}
                    </div>
                    <div className="truncate font-mono text-[11px] text-neutral-600">{s.url || [s.command, ...s.args].join(" ")}</div>
                  </div>
                  <Btn onClick={() => test(s.name)} loading={t === "loading"} icon={<Plug className="h-3.5 w-3.5" />}>
                    Probar
                  </Btn>
                  {!s.builtin && (
                    <button type="button" onClick={() => remove(s)} title="Eliminar" className="rounded-lg p-2 text-neutral-600 transition hover:bg-red-950/40 hover:text-red-400">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  <Switch checked={s.enabled} onCheckedChange={(v) => toggle(s, v)} />
                </div>
                <AnimatePresence>
                  {t && t !== "loading" && (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="border-t border-neutral-900 px-4 py-3">
                      {t.connected ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
                          <span className="mr-1 text-neutral-400">
                            Conectado{t.ms ? ` en ${t.ms} ms` : ""} · {t.tools.length} herramientas:
                          </span>
                          {t.tools.map((tool, i) => (
                            <motion.span key={tool} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.04 }} className="rounded-md bg-neutral-900 px-1.5 py-0.5 font-mono text-[10px] text-neutral-300">
                              {tool}
                            </motion.span>
                          ))}
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-xs text-red-300">
                          <XCircle className="h-3.5 w-3.5" /> {t.error || "No conecta"}
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </AnimatePresence>
      )}

      <AnimatePresence mode="wait">
        {adding ? (
          <motion.form
            key="form"
            onSubmit={add}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="space-y-3 rounded-xl border border-red-950/80 bg-red-950/10 p-4"
          >
            <div className="flex flex-wrap items-center gap-3">
              <AnimatedTabs layoutId="mcp-kind" size="sm" value={kind} onChange={setKind} tabs={[{ id: "url", label: "Remoto (URL)" }, { id: "cmd", label: "Local (comando)" }]} />
              <span className="text-[11px] text-neutral-600">{kind === "url" ? "Servidor MCP por HTTP." : "Programa que se ejecuta en tu PC (npx, uvx, python…)."}</span>
            </div>
            <div className="grid gap-3 md:grid-cols-[180px_1fr]">
              <input className={input} required placeholder="nombre (ej. github)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              {kind === "url" ? (
                <input className={input} required placeholder="https://servidor.com/mcp" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
              ) : (
                <div className="grid grid-cols-[140px_1fr] gap-3">
                  <input className={input} required placeholder="npx" value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} />
                  <input className={input} placeholder="-y @modelcontextprotocol/server-filesystem /home" value={form.args} onChange={(e) => setForm({ ...form, args: e.target.value })} />
                </div>
              )}
            </div>
            {kind === "url" && (
              <input className={input} type="password" autoComplete="off" placeholder="Clave o token (opcional): se guarda en ~/.hermes/.env" value={form.auth} onChange={(e) => setForm({ ...form, auth: e.target.value })} />
            )}
            <div className="flex justify-end gap-2">
              <Btn onClick={() => setAdding(false)}>Cancelar</Btn>
              <motion.button type="submit" whileTap={{ scale: 0.96 }} disabled={saving} className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-500 disabled:opacity-50">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plug className="h-3.5 w-3.5" />} Conectar
              </motion.button>
            </div>
          </motion.form>
        ) : (
          <motion.button
            key="add"
            type="button"
            onClick={() => setAdding(true)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-neutral-800 py-3.5 text-sm text-neutral-500 transition hover:border-red-800 hover:bg-red-950/10 hover:text-red-300"
          >
            <Plus className="h-4 w-4" /> Conectar un MCP
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

const EFFORT_OPTS = [
  { id: "none", label: "Nada" },
  { id: "low", label: "Bajo" },
  { id: "medium", label: "Medio" },
  { id: "high", label: "Alto" },
];

function NumberField({ value, min, max, onCommit }: { value: number; min: number; max: number; onCommit: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const commit = () => {
    const n = Math.round(Number(v));
    if (Number.isFinite(n) && n >= min && n <= max && n !== value) onCommit(n);
    else setV(String(value));
  };
  return (
    <input
      type="number"
      min={min}
      max={max}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className="w-20 rounded-lg border border-neutral-800 bg-black/50 px-2.5 py-1.5 text-right text-sm tabular-nums text-neutral-100 outline-none focus:border-red-700"
    />
  );
}

function useHermesSettings() {
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => {
    admin<{ settings: Settings }>("settings_get").then((r) => setS(r.settings)).catch((e) => toast.error(e.message));
  }, []);
  const save = async <K extends keyof Settings>(key: K, value: Settings[K]) => {
    const prev = s;
    setS((x) => (x ? { ...x, [key]: value } : x));
    try {
      await admin("settings_set", { settings: { [key]: value } });
      toast.ok("Guardado. Hermes se reinicia unos segundos.");
    } catch (e) {
      setS(prev);
      toast.error((e as Error).message);
    }
  };
  return [s, save] as const;
}

export function SettingsView() {
  const [s, save] = useHermesSettings();
  const [prefs, setPrefs] = usePrefs();
  const [active, setActive] = useState("servers");
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onScroll = () => {
      const tops = SECTIONS.map((x) => ({ id: x.id, top: document.getElementById(x.id)?.getBoundingClientRect().top ?? 1e9 }));
      const cur = tops.filter((t) => t.top < 200).pop();
      if (cur) setActive(cur.id);
    };
    el.addEventListener("scroll", onScroll);
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div ref={scroller} className="h-full overflow-y-auto px-6 pb-16 pt-4">
      <div className="mx-auto flex max-w-6xl gap-8">
        <nav className="sticky top-0 hidden h-fit w-52 shrink-0 space-y-1 pt-2 lg:block">
          {SECTIONS.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => document.getElementById(x.id)?.scrollIntoView({ behavior: "smooth" })}
              className={cn("relative flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] transition", active === x.id ? "text-white" : "text-neutral-500 hover:text-neutral-300")}
            >
              {active === x.id && <motion.span layoutId="settings-nav" className="absolute inset-0 rounded-lg border border-red-500/30 bg-red-600/10" transition={{ type: "spring", bounce: 0.2, duration: 0.5 }} />}
              <x.icon className="relative h-4 w-4" />
              <span className="relative">{x.label}</span>
            </button>
          ))}
        </nav>

        <div className="min-w-0 flex-1 space-y-6">
          <Section id="servers" title="Servidores" desc="El modelo 35B, Hermes y Demon GPT. Arrancan solos al abrir la app." icon={Server}>
            <Servers />
          </Section>

          <Section id="mcp" title="Conectores MCP" desc="Herramientas externas que Hermes puede usar. Bezonka viene conectado de serie." icon={Plug}>
            <Mcp />
          </Section>

          <Section id="agent" title="Agente" desc="Cómo trabaja Hermes cuando usas el modo Agente." icon={Brain}>
            {!s ? (
              <Loader2 className="h-5 w-5 animate-spin text-neutral-600" />
            ) : (
              <SwitchList
                rows={[
                  {
                    title: "Ejecución de comandos",
                    hint: "Bypass: lo ejecuta todo solo. Auto seguro: ejecuta lo normal solo y NO ejecuta lo peligroso (borrar, sudo, etc.).",
                    control: (
                      <AnimatedTabs
                        layoutId="exec-mode"
                        size="sm"
                        value={s["approvals.mode"] === "off" ? "off" : "smart"}
                        onChange={(v) => save("approvals.mode", v as Settings["approvals.mode"])}
                        tabs={[
                          { id: "off", label: "Bypass" },
                          { id: "smart", label: "Auto seguro" },
                        ]}
                      />
                    ),
                  },
                  {
                    title: "Razonamiento por defecto",
                    hint: "Lo que usa Hermes si no eliges otro en la barra del chat.",
                    control: <AnimatedTabs layoutId="effort-default" size="sm" value={s["agent.reasoning_effort"]} onChange={(v) => save("agent.reasoning_effort", v as Settings["agent.reasoning_effort"])} tabs={EFFORT_OPTS} />,
                  },
                  {
                    title: "Pasos máximos por tarea",
                    hint: "Cuántas veces puede usar herramientas seguidas antes de parar (1–500).",
                    control: <NumberField value={s["agent.max_turns"]} min={1} max={500} onCommit={(v) => save("agent.max_turns", v)} />,
                  },
                ]}
              />
            )}
          </Section>

          <Section id="learning" title="Memoria y aprendizaje" desc="Lo que Hermes recuerda de ti y las skills que crea solo." icon={Wand2}>
            {!s ? (
              <Loader2 className="h-5 w-5 animate-spin text-neutral-600" />
            ) : (
              <SwitchList
                rows={[
                  {
                    title: "Memoria persistente",
                    hint: "Recuerda datos tuyos y de tus proyectos entre conversaciones.",
                    control: <Switch checked={s["memory.memory_enabled"]} onCheckedChange={(v) => save("memory.memory_enabled", v)} />,
                  },
                  {
                    title: "Revisar qué recordar cada",
                    hint: "Cada cuántos mensajes se plantea guardar algo en memoria (0 = nunca).",
                    control: <NumberField value={s["memory.nudge_interval"]} min={0} max={100} onCommit={(v) => save("memory.nudge_interval", v)} />,
                  },
                  {
                    title: "Crear skills automáticamente",
                    hint: "Guarda como skill lo que aprende al terminar tareas complejas. Las ves en la pestaña Skills.",
                    control: (
                      <Switch
                        checked={s["skills.creation_nudge_interval"] > 0}
                        onCheckedChange={(v) => save("skills.creation_nudge_interval", v ? 15 : 0)}
                      />
                    ),
                  },
                  {
                    title: "Plantearse una skill cada",
                    hint: "Pasos con herramientas entre cada revisión (menos = aprende más a menudo).",
                    control: <NumberField value={s["skills.creation_nudge_interval"]} min={0} max={100} onCommit={(v) => save("skills.creation_nudge_interval", v)} />,
                  },
                ]}
              />
            )}
          </Section>

          <Section id="ui" title="Interfaz" desc="Se guarda en esta app; no reinicia nada." icon={MonitorSmartphone}>
            <SwitchList
              rows={[
                { title: "Vídeo de intro al abrir", hint: "La animación del demonio al arrancar.", control: <Switch checked={prefs.intro} onCheckedChange={(v) => setPrefs({ intro: v })} /> },
                {
                  title: "Personaje del modo voz",
                  hint: "Avatar 3D: el demonio abre la boca al hablarte y, con la cámara, te imita. Orb: la esfera de partículas.",
                  control: (
                    <AnimatedTabs layoutId="voice-visual" size="sm" value={prefs.voiceVisual} onChange={(v) => setPrefs({ voiceVisual: v as "avatar" | "orb" })} tabs={[{ id: "avatar", label: "Avatar 3D" }, { id: "orb", label: "Orb" }]} />
                  ),
                },
                {
                  title: "Responder en voz alta",
                  hint: "En la conversación por micrófono, lee la respuesta con la voz de Fish Audio (Piper si no hay red) y vuelve a escucharte. (Mantén Espacio para dictar sin enviar.)",
                  control: <Switch checked={prefs.voiceReply} onCheckedChange={(v) => setPrefs({ voiceReply: v })} />,
                },
                {
                  title: "«Oye demon»",
                  hint: "Escucha siempre el micrófono (en tu PC) y, al oír «oye demon», abre la conversación. Puedes decirlo todo seguido: «oye demon, ¿qué hora es?».",
                  control: <Switch checked={prefs.wakeWord} onCheckedChange={(v) => setPrefs({ wakeWord: v })} />,
                },
                {
                  title: "Quién responde por voz",
                  hint: "Claude Haiku (Claude Code por la terminal): rápido. Hermes: el agente local con el 35B, más lento pero sin nube.",
                  control: (
                    <AnimatedTabs layoutId="voice-brain" size="sm" value={prefs.voiceBrain} onChange={(v) => setPrefs({ voiceBrain: v as "claude" | "agent" })} tabs={[{ id: "claude", label: "Claude Haiku" }, { id: "agent", label: "Hermes" }]} />
                  ),
                },
                {
                  title: "Enter envía",
                  hint: "Si lo apagas, Enter hace salto de línea y se envía con el botón.",
                  control: <Switch checked={prefs.enterSends} onCheckedChange={(v) => setPrefs({ enterSends: v })} />,
                },
                {
                  title: "Modelo al abrir el chat",
                  control: (
                    <AnimatedTabs layoutId="mode-default" size="sm" value={prefs.mode} onChange={(v) => setPrefs({ mode: v as "agent" | "direct" })} tabs={[{ id: "agent", label: "Agente" }, { id: "direct", label: "Directo" }]} />
                  ),
                },
              ]}
            />
          </Section>

          <Section id="mobile" title="Móvil" desc="Abre este mismo chat en el móvil escaneando un QR. Solo en tu red local." icon={Smartphone}>
            <MobileAccess />
          </Section>
        </div>
      </div>
    </div>
  );
}

// Acceso desde el móvil por la wifi de casa: el servidor solo deja pasar con la clave secreta del QR.
function MobileAccess() {
  const [info, setInfo] = useState<{ enabled: boolean; urls: string[] } | null>(null);
  const [qr, setQr] = useState("");
  useEffect(() => {
    getJSON<{ enabled: boolean; urls: string[] }>("/api/lan").then(setInfo).catch(() => setInfo(null));
  }, []);
  useEffect(() => {
    if (info?.enabled && info.urls[0]) QRCode.toDataURL(info.urls[0], { margin: 1, width: 320 }).then(setQr);
    else setQr("");
  }, [info]);
  const toggle = async (enabled: boolean) => {
    try {
      setInfo(await postJSON("/api/lan", { enabled }));
    } catch (e) {
      toast.error(`No se pudo cambiar: ${(e as Error).message}`);
    }
  };
  return (
    <div className="space-y-4">
      <SwitchList
        rows={[
          {
            title: "Permitir abrir el chat desde el móvil",
            hint: "Solo en tu wifi (la misma red que el PC); nada pasa por internet. El QR lleva una clave secreta: sin ella nadie de tu red puede entrar. Desde el móvil solo se usa el chat.",
            control: <Switch checked={!!info?.enabled} onCheckedChange={toggle} />,
          },
        ]}
      />
      {info?.enabled &&
        (info.urls.length && qr ? (
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
            <img src={qr} alt="QR para abrir Demon GPT en el móvil" className="h-48 w-48 shrink-0 rounded-xl bg-white p-2" />
            <div className="space-y-2 text-sm text-neutral-400">
              <p>1. Conecta el móvil a la <b className="text-neutral-200">misma wifi</b> que el PC.</p>
              <p>2. Escanea el QR con la cámara del móvil.</p>
              <p>3. Verás este chat en vivo (lo que escribes, lo que piensa y lo que responde) y podrás escribirle desde allí.</p>
              <p className="text-xs text-neutral-600">El micrófono del móvil no va por esta vía: los navegadores solo lo permiten con https. Desde el móvil, escribe.</p>
              <code className="block break-all text-[11px] text-neutral-600">{info.urls[0].replace(/\?t=.*/, "")}</code>
            </div>
          </div>
        ) : (
          <p className="text-sm text-neutral-500">No encuentro la IP de tu red. ¿Está el PC conectado por wifi o cable?</p>
        ))}
    </div>
  );
}
