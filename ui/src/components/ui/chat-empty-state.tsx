// Adaptado: "Chat Empty State" (@arihantcodes): saludo de primera vez con título, subtítulo y sugerencias que
// entran escalonadas. Adaptado para Demon GPT: tema oscuro/rojo, logo con halo, título con "Soft Blur In"
// (@educalvolpz) letra a letra e iconos en las sugerencias.
import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import SoftBlurIn from "@/components/ui/soft-blur-in";
import { cn } from "@/lib/utils";

export interface SuggestedPrompt {
  id: string;
  label: string;
  icon?: ReactNode;
}

const EASE = [0.22, 1, 0.36, 1] as const;

export function ChatEmptyState({ title, subtitle, prompts = [], onSelectPrompt, logo, className }: { title: string; subtitle?: string; prompts?: SuggestedPrompt[]; onSelectPrompt?: (p: SuggestedPrompt) => void; logo?: string; className?: string }) {
  const reduce = useReducedMotion();
  // el título tarda ~0,9 s + 25 ms por letra: el resto entra justo detrás
  const afterTitle = 0.35 + title.length * 0.025;
  const rise = (delay: number) => (reduce ? {} : { initial: { opacity: 0, y: 8, filter: "blur(6px)" }, animate: { opacity: 1, y: 0, filter: "blur(0px)" }, transition: { duration: 0.7, delay, ease: EASE } });

  return (
    <div className={cn("flex w-full max-w-[560px] flex-col items-center text-center", className)}>
      {logo && (
        <motion.div initial={reduce ? false : { opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }} className="relative mb-5">
          {/* halo que respira detrás del logo */}
          <motion.span aria-hidden className="absolute inset-[-14px] rounded-full bg-red-600/25 blur-xl" animate={reduce ? undefined : { opacity: [0.45, 0.9, 0.45], scale: [0.92, 1.06, 0.92] }} transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }} />
          <img src={logo} alt="" className="relative size-14 rounded-2xl object-cover ring-1 ring-red-500/40 shadow-[0_8px_30px_rgba(220,38,38,0.35)]" />
        </motion.div>
      )}

      <h2 className="text-[30px] font-semibold tracking-[-0.03em] text-neutral-50">
        <SoftBlurIn delay={150}>{title}</SoftBlurIn>
      </h2>
      {subtitle && (
        <motion.p {...rise(afterTitle)} className="mt-2.5 max-w-md text-[13.5px] leading-[1.6] text-neutral-500">
          {subtitle}
        </motion.p>
      )}

      <motion.p {...rise(afterTitle + 0.1)} className="mt-3 text-[11px] font-medium tracking-[0.12em] text-neutral-600 uppercase">
        By <span className="text-red-500">Bezonka</span>
      </motion.p>

      {prompts.length > 0 && (
        <div className="mt-7 flex flex-wrap justify-center gap-2">
          {prompts.map((p, i) => (
            <motion.button
              key={p.id}
              type="button"
              onClick={() => onSelectPrompt?.(p)}
              {...rise(afterTitle + 0.12 + Math.min(i, 5) * 0.07)}
              className={cn(
                "group flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-3.5 py-2 text-[12.5px] text-neutral-400",
                "transition-[color,border-color,background-color,transform] duration-150 hover:-translate-y-0.5 active:scale-[0.96]",
                "hover:border-red-800/70 hover:bg-red-950/25 hover:text-neutral-50",
                "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-red-700/50",
              )}
            >
              {p.icon && <span className="text-red-500 transition-transform duration-200 group-hover:scale-110 [&_svg]:size-3.5">{p.icon}</span>}
              {p.label}
            </motion.button>
          ))}
        </div>
      )}
    </div>
  );
}

export default ChatEmptyState;
