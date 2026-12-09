// Adaptado: "Animated Tooltip" (@dev.shejanmahamud), variante "spring": entra con muelle y flecha. Adaptado como
// UNA capa global: cualquier elemento con `title` muestra este tooltip en vez del nativo, sin tocar cada botón.
// El title se pasa a data-tip (para que el navegador no pinte el suyo) y, si no hay aria-label, se copia ahí.
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

type Tip = { text: string; x: number; y: number; below: boolean };

export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cur: HTMLElement | null = null;
    const hide = () => {
      clearTimeout(timer);
      cur = null;
      setTip(null);
    };
    const over = (e: MouseEvent) => {
      const el = (e.target as Element).closest?.<HTMLElement>("[title],[data-tip]") ?? null;
      if (el && el.title) {
        el.dataset.tip = el.title; // React puede volver a poner otro title: se recoge en el siguiente hover
        if (!el.getAttribute("aria-label")) el.setAttribute("aria-label", el.title);
        el.removeAttribute("title");
      }
      if (el === cur) return;
      hide();
      if (!el?.dataset.tip) return;
      cur = el;
      timer = setTimeout(() => {
        const r = el.getBoundingClientRect();
        const below = r.top < 56; // arriba del todo no cabe: se abre hacia abajo
        // shortcut: el centro se limita a 90 px del borde; un texto muy largo podría salirse
        setTip({ text: el.dataset.tip!, x: Math.min(Math.max(r.left + r.width / 2, 90), innerWidth - 90), y: below ? r.bottom + 8 : r.top - 8, below });
      }, 350);
    };
    document.addEventListener("mouseover", over);
    document.addEventListener("mousedown", hide);
    addEventListener("scroll", hide, true);
    addEventListener("blur", hide);
    return () => {
      document.removeEventListener("mouseover", over);
      document.removeEventListener("mousedown", hide);
      removeEventListener("scroll", hide, true);
      removeEventListener("blur", hide);
    };
  }, []);

  return (
    <AnimatePresence>
      {tip && (
        <motion.div
          key={`${tip.text}${tip.x}${tip.y}`}
          role="tooltip"
          className="pointer-events-none fixed z-[100] -translate-x-1/2"
          style={{ left: tip.x, top: tip.y, translateY: tip.below ? 0 : "-100%" }}
          initial={{ opacity: 0, scale: 0.6, y: tip.below ? -6 : 6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.85, transition: { duration: 0.1 } }}
          transition={{ type: "spring", stiffness: 500, damping: 25 }}
        >
          <div className="relative max-w-xs rounded-lg border border-white/10 bg-neutral-950/95 px-2.5 py-1.5 text-[11.5px] font-medium whitespace-nowrap text-neutral-200 shadow-[0_8px_24px_rgba(0,0,0,0.5),0_0_0_1px_rgba(239,68,68,0.12)] backdrop-blur-md">
            {tip.text}
            <span className={`absolute left-1/2 size-2 -translate-x-1/2 rotate-45 border-white/10 bg-neutral-950 ${tip.below ? "-top-1 border-t border-l" : "-bottom-1 border-r border-b"}`} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default TooltipLayer;
