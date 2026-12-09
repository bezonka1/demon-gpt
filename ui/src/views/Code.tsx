import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, CornerDownLeft, ShieldCheck, Terminal, Trash2 } from "lucide-react";
import { postJSON } from "@/lib/api";
import { GlowCard } from "@/components/ui/spotlight-card";
import { Markdown } from "@/components/Markdown";

type Line =
  | { id: number; kind: "prompt"; text: string }
  | { id: number; kind: "cmd"; text: string }
  | { id: number; kind: "out" | "err" | "note"; text: string }
  | { id: number; kind: "answer"; text: string; ms?: number };

// Omit que respeta cada variante de la unión
type NewLine = Line extends infer L ? (L extends Line ? Omit<L, "id"> : never) : never;

type Exec = { stdout: string; stderr: string; exit_code: number; command?: string };
let seq = 0;
const EXAMPLES = ["instala htop", "muéstrame mis archivos de Descargas", "¿qué procesos usan más memoria?", "$ df -h"];

export function CodeView() {
  const [lines, setLines] = useState<Line[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const history = useRef<{ role: string; content: string }[]>([]);
  const past = useRef<string[]>([]);
  const pastIdx = useRef(-1);
  const scroll = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: "smooth" });
  }, [lines, busy]);

  const add = (l: NewLine) => setLines((xs) => [...xs, { ...l, id: ++seq } as Line]);
  const exec = (command: string) => postJSON<Exec>("/api/code/exec", { command });
  const showExec = (s: Exec) => {
    if (s.stdout) add({ kind: "out", text: s.stdout });
    if (s.stderr) add({ kind: "err", text: s.stderr });
    if (!s.stdout && !s.stderr) add({ kind: "note", text: "(sin salida)" });
  };

  const run = async (raw: string) => {
    raw = raw.trim();
    if (!raw || busy) return;
    past.current.push(raw);
    pastIdx.current = -1;
    setInput("");
    setBusy(true);
    const t0 = performance.now();
    try {
      if (raw.startsWith("$")) {
        // comando directo, sin modelo
        const cmd = raw.slice(1).trim();
        add({ kind: "cmd", text: cmd });
        showExec(await exec(cmd));
        return;
      }
      add({ kind: "prompt", text: raw });
      window.DemonIsland?.set("thinking", "Interpretando");
      const plan = await postJSON<{ commands: string[]; text: string }>("/api/code/agent", { prompt: raw, history: history.current.slice(-6) });
      history.current.push({ role: "user", content: raw }, { role: "assistant", content: plan.text || plan.commands.join("\n") });
      if (!plan.commands.length) {
        add({ kind: "answer", text: plan.text, ms: performance.now() - t0 });
        window.DemonIsland?.set("done", "Listo");
        return;
      }
      if (!(await window.DemonIsland?.ask(plan.commands))) {
        add({ kind: "note", text: "Cancelado: no se ejecutó nada." });
        window.DemonIsland?.set("idle", "Demon GPT");
        return;
      }
      const results: Exec[] = [];
      for (const command of plan.commands) {
        window.DemonIsland?.set("running", "Ejecutando");
        add({ kind: "cmd", text: command });
        const s = await exec(command);
        results.push({ ...s, command });
        showExec(s);
        if (s.exit_code !== 0) break;
      }
      window.DemonIsland?.set("thinking", "Resumiendo");
      const sum = await postJSON<{ text: string }>("/api/code/summary", { prompt: raw, results });
      add({ kind: "answer", text: sum.text, ms: performance.now() - t0 });
      const failed = results.some((s) => s.exit_code !== 0);
      window.DemonIsland?.set(failed ? "error" : "done", failed ? "Un comando falló" : "Listo");
    } catch (e) {
      add({ kind: "err", text: `Error: ${(e as Error).message}` });
      window.DemonIsland?.set("error", "Error");
    } finally {
      setBusy(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  };

  return (
    <section className="flex h-full flex-col items-center overflow-hidden px-6 pb-6 pt-4">
      <GlowCard className="flex h-full w-full max-w-5xl flex-col overflow-hidden !p-0">
        {/* barra de ventana */}
        <div className="relative z-10 flex items-center gap-3 border-b border-neutral-800/80 px-4 py-3">
          <div className="flex gap-1.5">
            <span className="h-3 w-3 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.6)]" />
            <span className="h-3 w-3 rounded-full bg-neutral-700" />
            <span className="h-3 w-3 rounded-full bg-neutral-800" />
          </div>
          <div className="flex flex-1 items-center justify-center gap-2 font-mono text-xs text-neutral-500">
            <Terminal className="h-3.5 w-3.5 text-red-500" /> demon@code: ~
          </div>
          <span className="hidden items-center gap-1.5 rounded-full border border-neutral-800 px-2.5 py-1 text-[10px] font-medium text-neutral-500 sm:flex">
            <ShieldCheck className="h-3 w-3 text-red-500" /> Tú apruebas cada comando
          </span>
          {lines.length > 0 && (
            <button type="button" title="Limpiar" onClick={() => setLines([])} className="rounded-md p-1.5 text-neutral-600 transition hover:bg-white/5 hover:text-neutral-300">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* salida */}
        <div ref={scroll} className="relative z-10 flex-1 overflow-y-auto bg-black/40 px-5 py-4 font-mono text-[13px]">
          {lines.length === 0 && !busy && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-center gap-5 pt-6 text-center">
              <video className="w-full max-w-md rounded-xl opacity-90" src="/static/demon/summon.webm" autoPlay muted loop playsInline />
              <div className="font-sans">
                <p className="text-sm text-neutral-300">Dime qué necesitas. Demon propone los comandos y tú los apruebas.</p>
                <p className="mt-1 text-xs text-neutral-600">
                  Empieza con <span className="rounded bg-neutral-900 px-1.5 py-0.5 font-mono text-red-400">$</span> para ejecutar un comando directo.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 font-sans">
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => run(ex)}
                    className="rounded-lg border border-neutral-800 bg-white/[0.02] px-3 py-1.5 font-mono text-xs text-neutral-400 transition hover:border-red-900 hover:text-white"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </motion.div>
          )}
          <AnimatePresence initial={false}>
            {lines.map((l) => (
              <motion.div key={l.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22 }}>
                {l.kind === "prompt" && (
                  <div className="mt-3 flex items-center gap-2 border-t border-neutral-900 pt-3 font-sans text-[13px] font-semibold text-red-400 first:mt-0 first:border-0 first:pt-0">
                    <ChevronRight className="h-4 w-4" /> {l.text}
                  </div>
                )}
                {l.kind === "cmd" && (
                  <pre className="mt-1.5 whitespace-pre-wrap break-all text-neutral-100">
                    <span className="text-red-500">$ </span>
                    {l.text}
                  </pre>
                )}
                {l.kind === "out" && <pre className="whitespace-pre-wrap break-all leading-relaxed text-neutral-400">{l.text}</pre>}
                {l.kind === "err" && <pre className="whitespace-pre-wrap break-all leading-relaxed text-red-400">{l.text}</pre>}
                {l.kind === "note" && <pre className="italic text-neutral-600">{l.text}</pre>}
                {l.kind === "answer" && (
                  <div className="my-2 rounded-xl border border-neutral-800 bg-[#111]/80 px-4 py-3 font-sans text-neutral-200">
                    <Markdown text={l.text} />
                    {l.ms !== undefined && <div className="mt-1.5 text-[10px] tabular-nums text-neutral-600">{(l.ms / 1000).toFixed(1)} s</div>}
                  </div>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
          <AnimatePresence>
            {busy && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="mt-3 flex items-center gap-2 font-sans text-xs text-neutral-500"
              >
                <span className="h-2 w-2 animate-ping rounded-full bg-red-500" />
                <span className="shimmer">Pensando…</span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* entrada */}
        <form
          className="relative z-10 flex items-center gap-3 border-t border-neutral-800/80 bg-black/30 px-4 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(input);
          }}
        >
          <span className="font-mono text-sm font-bold text-red-500">{input.startsWith("$") ? "$" : "›"}</span>
          <input
            ref={inputRef}
            value={input}
            disabled={busy}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              // flechas: historial como en una terminal
              if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
              e.preventDefault();
              const p = past.current;
              if (!p.length) return;
              const i = pastIdx.current === -1 ? p.length : pastIdx.current;
              const next = e.key === "ArrowUp" ? Math.max(0, i - 1) : Math.min(p.length, i + 1);
              pastIdx.current = next >= p.length ? -1 : next;
              setInput(next >= p.length ? "" : p[next]);
            }}
            placeholder={busy ? "Trabajando..." : "Dime qué hacer…  (↑ historial)"}
            className="flex-1 bg-transparent font-mono text-[13px] text-neutral-100 outline-none placeholder:text-neutral-600 disabled:opacity-50"
            autoFocus
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-500 disabled:opacity-30"
          >
            Enviar <CornerDownLeft className="h-3.5 w-3.5" />
          </button>
        </form>
      </GlowCard>
    </section>
  );
}
