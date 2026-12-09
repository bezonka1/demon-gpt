import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BookPlus, Library, Plus, X } from "lucide-react";
import { getJSON, postJSON } from "@/lib/api";
import { GlowCard } from "@/components/ui/spotlight-card";
import { toast } from "@/components/Toast";

type Entry = { id: number; instruction: string; response: string; category: string };

export function KnowledgeView() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [q, setQ] = useState("");
  const [a, setA] = useState("");
  const [cat, setCat] = useState("general");

  const load = () => getJSON<{ entries: Entry[] }>("/api/knowledge").then((r) => setEntries(r.entries)).catch(() => {});
  useEffect(() => {
    load();
  }, []);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim() || !a.trim()) return;
    await postJSON("/api/knowledge", { instruction: q.trim(), response: a.trim(), category: cat.trim() || "general" });
    setQ("");
    setA("");
    toast.ok("Añadido a la base de conocimiento.");
    load();
  };
  const del = async (id: number) => {
    await fetch(`/api/knowledge/${id}`, { method: "DELETE" });
    setEntries((xs) => xs.filter((x) => x.id !== id));
  };

  const field = "w-full rounded-xl border border-neutral-800 bg-black/50 px-3.5 py-2.5 text-[13px] text-neutral-100 outline-none transition placeholder:text-neutral-600 focus:border-red-700 focus:shadow-[0_0_0_3px_rgba(220,38,38,0.15)]";

  return (
    <section className="h-full overflow-y-auto px-6 pb-10 pt-4">
      <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[380px_1fr]">
        <GlowCard className="h-fit p-6 lg:sticky lg:top-0">
          <form onSubmit={add} className="relative z-10 space-y-3">
            <div className="mb-1 flex items-center gap-2">
              <BookPlus className="h-4 w-4 text-red-500" />
              <h2 className="text-[15px] font-semibold text-white">Enséñale a Demon</h2>
            </div>
            <p className="text-xs text-neutral-500">Datos fijos que debe saber siempre (tu nombre, tus proyectos, cómo te gusta que responda).</p>
            <textarea className={`${field} min-h-20 resize-none`} placeholder="Pregunta o instrucción · ej: ¿Cómo me llamo?" value={q} onChange={(e) => setQ(e.target.value)} />
            <textarea className={`${field} min-h-24 resize-none`} placeholder="Respuesta · ej: Te llamas…" value={a} onChange={(e) => setA(e.target.value)} />
            <input className={field} placeholder="Categoría" value={cat} onChange={(e) => setCat(e.target.value)} />
            <motion.button whileTap={{ scale: 0.97 }} type="submit" disabled={!q.trim() || !a.trim()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-600 py-2.5 text-[13px] font-semibold text-white transition hover:bg-red-500 disabled:opacity-40">
              <Plus className="h-4 w-4" /> Añadir conocimiento
            </motion.button>
          </form>
        </GlowCard>

        <div>
          <div className="mb-4 flex items-center gap-2 text-sm text-neutral-400">
            <Library className="h-4 w-4 text-red-500" /> Base de conocimiento
            <span className="rounded-full bg-neutral-900 px-2 text-xs tabular-nums">{entries.length}</span>
          </div>
          {entries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-800 py-16 text-center text-sm text-neutral-600">Sin conocimiento todavía.</div>
          ) : (
            <div className="space-y-3">
              <AnimatePresence initial={false}>
                {entries.map((e) => (
                  <motion.div key={e.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 30, height: 0 }} className="group relative rounded-xl border border-neutral-800 bg-[#111]/80 p-4">
                    <button type="button" onClick={() => del(e.id)} className="absolute right-3 top-3 rounded-md p-1 text-neutral-700 opacity-0 transition hover:bg-red-950/50 hover:text-red-400 group-hover:opacity-100">
                      <X className="h-4 w-4" />
                    </button>
                    <div className="pr-8 text-[13px] font-semibold text-neutral-100">{e.instruction}</div>
                    <div className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-neutral-500">{e.response}</div>
                    <span className="mt-2 inline-block rounded bg-neutral-900 px-2 py-0.5 text-[10px] text-neutral-500">{e.category}</span>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
