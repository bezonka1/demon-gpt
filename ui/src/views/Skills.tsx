import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BookOpen, Box, FileText, Loader2, RefreshCw, Search, Sparkles, Trash2, User, Wand2, X } from "lucide-react";
import { admin, type Skill } from "@/lib/api";
import { cn, timeAgo } from "@/lib/utils";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { GlowCard } from "@/components/ui/spotlight-card";
import { Switch } from "@/components/ui/switch";
import { Markdown } from "@/components/Markdown";
import { toast } from "@/components/Toast";

const ORIGIN = {
  auto: { label: "Automática", icon: Wand2, cls: "border-red-500/40 bg-red-600/15 text-red-300" },
  user: { label: "Tuya", icon: User, cls: "border-amber-500/30 bg-amber-500/10 text-amber-300" },
  bundled: { label: "De serie", icon: Box, cls: "border-neutral-700 bg-neutral-800/60 text-neutral-400" },
};
const FREQS = [
  { v: 5, label: "Muy a menudo" },
  { v: 10, label: "A menudo" },
  { v: 15, label: "Normal" },
  { v: 30, label: "Poco" },
];

export function SkillsView() {
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [interval, setIntervalVal] = useState(15);
  const [filter, setFilter] = useState("auto");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Skill | null>(null);
  const [detail, setDetail] = useState<{ content: string; files: string[] } | null>(null);

  const load = () =>
    admin<{ skills: Skill[]; auto_interval: number }>("skills_list")
      .then((r) => {
        setSkills(r.skills);
        setIntervalVal(r.auto_interval);
      })
      .catch((e) => toast.error(`No pude leer las skills: ${e.message}`));
  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!open) return setDetail(null);
    admin<{ content: string; files: string[] }>("skill_get", { path: open.path })
      .then((r) => setDetail(r))
      .catch((e) => toast.error(e.message));
  }, [open]);

  const setAuto = async (v: number) => {
    const prev = interval;
    setIntervalVal(v);
    try {
      await admin("settings_set", { settings: { "skills.creation_nudge_interval": v } });
      toast.ok(v ? "Skills automáticas activadas. Hermes se reinicia unos segundos." : "Skills automáticas desactivadas.");
    } catch (e) {
      setIntervalVal(prev);
      toast.error((e as Error).message);
    }
  };

  const counts = useMemo(() => {
    const c = { auto: 0, user: 0, bundled: 0 };
    skills?.forEach((s) => c[s.origin]++);
    return c;
  }, [skills]);

  const shown = (skills ?? []).filter(
    (s) => (filter === "all" || s.origin === filter) && (s.name + s.description + s.category).toLowerCase().includes(query.toLowerCase()),
  );

  const remove = async (s: Skill) => {
    try {
      await admin("skill_delete", { path: s.path });
      toast.ok(`"${s.name}" enviada a la papelera (~/.hermes/skills-papelera).`);
      setOpen(null);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <section className="h-full overflow-y-auto px-6 pb-10 pt-4">
      <div className="mx-auto max-w-6xl">
        {/* cabecera: aprendizaje automático */}
        <GlowCard className="mb-6 overflow-hidden p-6">
          <div className="relative z-10 flex flex-wrap items-center gap-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-red-500/30 bg-gradient-to-br from-red-600/30 to-red-950/40">
              <Sparkles className="h-6 w-6 text-red-400" />
            </div>
            <div className="min-w-64 flex-1">
              <h2 className="text-lg font-semibold text-white">Skills que aprende solo</h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-neutral-500">
                Después de cada tarea, Hermes revisa en segundo plano lo que hizo y, si le sirve para el futuro, lo guarda como skill sin que se lo pidas.
                La próxima vez que hagas algo parecido, la usa.
              </p>
            </div>
            <div className="flex items-center gap-4">
              <AnimatePresence>
                {interval > 0 && (
                  <motion.select
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 10 }}
                    value={FREQS.some((f) => f.v === interval) ? interval : 15}
                    onChange={(e) => setAuto(Number(e.target.value))}
                    className="rounded-lg border border-neutral-800 bg-black/50 px-3 py-2 text-xs text-neutral-300 outline-none focus:border-red-700"
                    title="Cada cuántos pasos con herramientas se plantea guardar una skill"
                  >
                    {FREQS.map((f) => (
                      <option key={f.v} value={f.v}>
                        {f.label} (cada {f.v} pasos)
                      </option>
                    ))}
                  </motion.select>
                )}
              </AnimatePresence>
              <label className="flex items-center gap-3 text-sm font-medium text-neutral-300">
                Crear automáticamente
                <Switch checked={interval > 0} onCheckedChange={(on) => setAuto(on ? 15 : 0)} />
              </label>
            </div>
          </div>
        </GlowCard>

        <div className="mb-5 flex flex-wrap items-center gap-3">
          <AnimatedTabs
            layoutId="skills-filter"
            size="sm"
            value={filter}
            onChange={setFilter}
            tabs={[
              { id: "auto", label: "Automáticas", count: counts.auto, icon: <Wand2 className="h-3.5 w-3.5" /> },
              { id: "user", label: "Tuyas", count: counts.user, icon: <User className="h-3.5 w-3.5" /> },
              { id: "bundled", label: "De serie", count: counts.bundled, icon: <Box className="h-3.5 w-3.5" /> },
              { id: "all", label: "Todas", count: skills?.length ?? 0 },
            ]}
          />
          <div className="ml-auto flex items-center gap-2 rounded-full border border-neutral-800 bg-black/40 px-3 py-1.5">
            <Search className="h-3.5 w-3.5 text-neutral-600" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar skill..." className="w-44 bg-transparent text-xs text-neutral-200 outline-none placeholder:text-neutral-600" />
          </div>
          <button type="button" onClick={load} title="Actualizar" className="rounded-full border border-neutral-800 p-2 text-neutral-500 transition hover:rotate-90 hover:text-white">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>

        {skills === null ? (
          <div className="flex justify-center py-20 text-neutral-600">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : shown.length === 0 ? (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-dashed border-neutral-800 px-6 py-16 text-center">
            <Wand2 className="mx-auto h-8 w-8 text-neutral-700" />
            <p className="mt-3 text-sm text-neutral-400">
              {filter === "auto" ? "Aún no hay skills automáticas." : query ? "Nada coincide con tu búsqueda." : "No hay skills aquí."}
            </p>
            {filter === "auto" && !query && (
              <p className="mx-auto mt-1 max-w-md text-xs text-neutral-600">
                Aparecerán aquí cuando Hermes termine tareas con varios pasos (instalar algo, investigar, automatizar) y decida que vale la pena recordarlas.
              </p>
            )}
          </motion.div>
        ) : (
          <motion.div layout className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-4">
            <AnimatePresence>
              {shown.map((s, i) => {
                const o = ORIGIN[s.origin];
                return (
                  <motion.div
                    key={s.path}
                    layout
                    initial={{ opacity: 0, y: 14, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={{ delay: Math.min(i * 0.025, 0.4), type: "spring", bounce: 0.2 }}
                  >
                    <GlowCard className="h-full cursor-pointer p-5 transition-transform duration-300 hover:-translate-y-1" onClick={() => setOpen(s)}>
                      <div className="relative z-10 flex h-full flex-col">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-mono text-sm font-semibold text-neutral-100">{s.name}</h3>
                          <span className={cn("flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium", o.cls)}>
                            <o.icon className="h-3 w-3" />
                            {o.label}
                          </span>
                        </div>
                        <p className="mt-2 line-clamp-3 flex-1 text-xs leading-relaxed text-neutral-500">{s.description || "Sin descripción."}</p>
                        <div className="mt-4 flex items-center gap-2 text-[10px] text-neutral-600">
                          {s.category && <span className="rounded bg-neutral-900 px-1.5 py-0.5">{s.category}</span>}
                          <span className="ml-auto">{timeAgo(s.modified)}</span>
                        </div>
                      </div>
                    </GlowCard>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </motion.div>
        )}
      </div>

      {/* panel lateral con la skill */}
      <AnimatePresence>
        {open && (
          <>
            <motion.div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(null)} />
            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", bounce: 0.12, duration: 0.5 }}
              className="fixed bottom-0 right-0 top-0 z-[71] flex w-full max-w-2xl flex-col border-l border-neutral-800 bg-[#0c0c0c] shadow-2xl"
            >
              <div className="flex items-center gap-3 border-b border-neutral-800 px-6 py-4">
                <BookOpen className="h-4 w-4 text-red-500" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-sm font-semibold text-white">{open.name}</div>
                  <div className="truncate text-[11px] text-neutral-600">~/.hermes/skills/{open.path}</div>
                </div>
                {open.origin !== "bundled" && (
                  <button type="button" onClick={() => remove(open)} className="flex items-center gap-1.5 rounded-lg border border-neutral-800 px-2.5 py-1.5 text-xs text-neutral-400 transition hover:border-red-800 hover:bg-red-950/40 hover:text-red-300">
                    <Trash2 className="h-3.5 w-3.5" /> Borrar
                  </button>
                )}
                <button type="button" onClick={() => setOpen(null)} className="rounded-lg p-1.5 text-neutral-500 hover:bg-white/5 hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-6 py-5">
                {!detail ? (
                  <Loader2 className="mx-auto mt-10 h-5 w-5 animate-spin text-neutral-600" />
                ) : (
                  <>
                    {detail.files.length > 1 && (
                      <div className="mb-4 flex flex-wrap gap-1.5">
                        {detail.files.map((f) => (
                          <span key={f} className="flex items-center gap-1 rounded-md border border-neutral-800 px-2 py-0.5 font-mono text-[10px] text-neutral-500">
                            <FileText className="h-3 w-3" /> {f}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="text-neutral-300">
                      <Markdown text={detail.content.replace(/^---\n[\s\S]*?\n---\n/, "")} />
                    </div>
                  </>
                )}
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </section>
  );
}
