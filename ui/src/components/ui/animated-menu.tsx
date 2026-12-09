// Adaptado: "Animated Dropdown" de @Shatlyk1011 (emerald-ui, MIT) — apertura con muelle,
// entrada escalonada de opciones y cierre al pulsar fuera.
// Adaptado: menú de selección (opción marcada, icono y explicación) que puede abrirse hacia arriba.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { LiquidGlass } from "@/components/ui/glass-sidebar-utils/liquid-glass";

export interface MenuItem<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon?: ReactNode;
}

interface Props<T extends string> {
  open: boolean;
  onClose: () => void;
  items: MenuItem<T>[];
  value: T;
  onSelect: (v: T) => void;
  title?: string;
  placement?: "up" | "down";
  className?: string;
  anchorRef?: React.RefObject<HTMLElement | null>; // pulsar el botón que lo abre no cuenta como "fuera"
}

export function AnimatedMenu<T extends string>({ open, onClose, items, value, onSelect, title, placement = "up", className, anchorRef }: Props<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<T | null>(null);
  const bubble = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchorRef?.current?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, anchorRef]);

  const dy = placement === "up" ? 10 : -10;
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          role="listbox"
          // no robar el foco al texto: así la barra del prompt no se pliega
          onMouseDown={(e) => e.preventDefault()}
          // sin filter: un filter en un antepasado anula el cristal (backdrop-filter) de dentro
          initial={{ opacity: 0, y: dy, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: dy, scale: 0.95 }}
          transition={{ type: "spring", bounce: 0.25, duration: 0.35 }}
          className={cn(
            "absolute z-50 min-w-60 rounded-[22px]",
            placement === "up" ? "bottom-[calc(100%+10px)] origin-bottom-left" : "top-[calc(100%+10px)] origin-top-left",
            className,
          )}
        >
          {/* mismo cristal que la barra lateral (Glass Sidebar) */}
          <LiquidGlass variant="frosted" className="rounded-[22px] p-1.5 text-(--glass-foreground)">
          {title && <div className="px-3 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">{title}</div>}
          <motion.div initial="hidden" animate="visible" variants={{ visible: { transition: { staggerChildren: 0.04 } } }} onMouseLeave={() => setHover(null)}>
            {items.map((item) => {
              const selected = item.value === value;
              const lit = (hover ?? value) === item.value; // la burbuja sigue al ratón y vuelve a la opción elegida
              return (
                <motion.button
                  key={item.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  variants={{ hidden: { opacity: 0, x: -14 }, visible: { opacity: 1, x: 0 } }}
                  onMouseEnter={() => setHover(item.value)}
                  onClick={() => onSelect(item.value)}
                  className="relative flex w-full items-center gap-3 rounded-[14px] px-2.5 py-2 text-left"
                >
                  {lit && (
                    <motion.span
                      layoutId={bubble}
                      aria-hidden
                      className={cn("absolute inset-0 rounded-[14px] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),inset_0_0_0_1px_rgba(255,255,255,0.05)]", selected ? "bg-(--glass-highlight)" : "bg-white/[0.05]")}
                      transition={{ type: "spring", stiffness: 500, damping: 38 }}
                    />
                  )}
                  {item.icon && (
                    <span
                      className={cn(
                        "relative grid size-8 shrink-0 place-items-center rounded-[10px] ring-1 transition-[background-color,color,box-shadow] duration-300",
                        selected ? "bg-gradient-to-b from-red-500/30 to-red-900/30 text-red-300 ring-red-500/40 shadow-[0_0_14px_rgba(239,68,68,0.35)]" : "bg-white/[0.04] text-neutral-500 ring-white/[0.07]",
                      )}
                    >
                      {item.icon}
                    </span>
                  )}
                  <span className="relative min-w-0 flex-1">
                    <span className={cn("block text-[13px] font-semibold transition-colors", selected ? "text-white" : "text-neutral-300")}>{item.label}</span>
                    {item.hint && <span className="block text-[11px] leading-snug text-neutral-500">{item.hint}</span>}
                  </span>
                  <span className="relative grid size-5 shrink-0 place-items-center">
                    {selected && (
                      // check que se dibuja (como el Adaptado: "Copy Button" de @motiondotdev)
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <motion.path d="M4 12l5 5L20 6" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ type: "spring", stiffness: 300, damping: 25, delay: 0.12 }} />
                      </svg>
                    )}
                  </span>
                </motion.button>
              );
            })}
          </motion.div>
          </LiquidGlass>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
