import { useEffect, useState } from "react";
import { animate, motion, useMotionValue, useTransform } from "framer-motion";
import { Activity, BookOpen, Clock, Cpu, MessageSquare, Mic, Volume2, ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { admin, getJSON, type Status } from "@/lib/api";
import { GlowCard } from "@/components/ui/spotlight-card";

type Stats = {
  total_messages: number;
  total_voice_inputs: number;
  total_tts_outputs: number;
  knowledge_count?: number;
  total_tokens_in?: number;
  total_tokens_out?: number;
  avg_response_ms?: number;
  last_used?: string;
};

function Counter({ to }: { to: number }) {
  const v = useMotionValue(0);
  const text = useTransform(v, (x) => Math.round(x).toLocaleString("es"));
  useEffect(() => {
    const c = animate(v, to, { duration: 1.2, ease: [0.23, 1, 0.32, 1] });
    return c.stop;
  }, [to, v]);
  return <motion.span>{text}</motion.span>;
}

export function StatsView() {
  const [s, setS] = useState<Stats | null>(null);
  const [st, setSt] = useState<Status | null>(null);
  useEffect(() => {
    getJSON<Stats>("/api/stats").then(setS).catch(() => {});
    admin<Status>("status").then(setSt).catch(() => {});
  }, []);

  const cards = s
    ? [
        { label: "Mensajes", value: s.total_messages, icon: MessageSquare, red: true },
        { label: "Entradas de voz", value: s.total_voice_inputs, icon: Mic },
        { label: "Respuestas habladas", value: s.total_tts_outputs, icon: Volume2 },
        { label: "Conocimiento", value: s.knowledge_count || 0, icon: BookOpen, red: true },
        { label: "Tokens de entrada", value: s.total_tokens_in || 0, icon: ArrowDownToLine },
        { label: "Tokens de salida", value: s.total_tokens_out || 0, icon: ArrowUpFromLine },
        { label: "Respuesta media", value: Math.round((s.avg_response_ms || 0) / 100) / 10, icon: Clock, unit: "s" },
      ]
    : [];

  return (
    <section className="h-full overflow-y-auto px-6 pb-10 pt-4">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
          {cards.map((c, i) => (
            <motion.div key={c.label} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05, type: "spring", bounce: 0.2 }}>
              <GlowCard className="p-5">
                <div className="relative z-10">
                  <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                    <c.icon className="h-3.5 w-3.5" /> {c.label}
                  </div>
                  <div className={`mt-2 text-3xl font-bold tabular-nums ${c.red ? "text-red-500" : "text-white"}`}>
                    {c.unit ? c.value.toLocaleString("es") : <Counter to={c.value} />}
                    {c.unit && <span className="ml-1 text-sm font-medium text-neutral-500">{c.unit}</span>}
                  </div>
                </div>
              </GlowCard>
            </motion.div>
          ))}
        </div>

        <GlowCard className="p-6">
          <div className="relative z-10">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
              <Cpu className="h-4 w-4 text-red-500" /> Motor
            </div>
            {[
              ["Modelo", st?.model ?? "…"],
              ["Agente", st?.agent ?? "…"],
              ["Estado del modelo", st ? (st.services.model === "active" ? "Encendido" : "Apagado") : "…"],
              ["GPU", st?.gpu.name ? `${st.gpu.name} · ${((st.gpu.used_mb ?? 0) / 1024).toFixed(1)} GB en uso` : "…"],
              ["Último uso", s?.last_used ? new Date(s.last_used).toLocaleString("es") : "—"],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between border-b border-neutral-900 py-2.5 text-[13px] last:border-0">
                <span className="text-neutral-500">{k}</span>
                <span className="text-neutral-200">{v}</span>
              </div>
            ))}
            <div className="mt-3 flex items-center gap-1.5 text-[11px] text-neutral-600">
              <Activity className="h-3 w-3" /> Las cifras cuentan desde que se instaló Demon GPT.
            </div>
          </div>
        </GlowCard>
      </div>
    </section>
  );
}
