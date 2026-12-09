// Adaptado: "Animated Tabs" de @builduilabs (Framer Motion layoutId).
// Adaptado: controlado desde fuera, iconos/contadores y burbuja roja de Demon GPT.
import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { LiquidGlass } from "@/components/ui/glass-sidebar-utils/liquid-glass";

export interface Tab {
  id: string;
  label: string;
  icon?: ReactNode;
  count?: number;
}

interface AnimatedTabsProps {
  tabs: Tab[];
  value: string;
  onChange: (tabId: string) => void;
  layoutId?: string;
  className?: string;
  size?: "sm" | "md";
}

export function AnimatedTabs({ tabs, value, onChange, layoutId = "bubble", className, size = "md" }: AnimatedTabsProps) {
  return (
    // mismo cristal que la barra lateral (Glass Sidebar)
    <LiquidGlass variant="frosted" className={cn("flex gap-1 rounded-full p-1", className)} role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          aria-selected={value === tab.id}
          onClick={() => onChange(tab.id)}
          className={cn(
            "relative flex items-center gap-2 rounded-full font-medium outline-ring transition focus-visible:outline-2",
            size === "md" ? "px-4 py-1.5 text-[13px]" : "px-3 py-1 text-xs",
            value === tab.id ? "text-white" : "text-neutral-500 hover:text-neutral-300",
          )}
          style={{ WebkitTapHighlightColor: "transparent" }}
        >
          {value === tab.id && (
            <motion.span
              layoutId={layoutId}
              className="absolute inset-0 z-0 rounded-full border border-red-500/40 bg-gradient-to-b from-red-600/35 to-red-900/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_0_18px_rgba(220,38,38,0.25)]"
              transition={{ type: "spring", bounce: 0.2, duration: 0.6 }}
            />
          )}
          <span className="relative z-10 flex items-center gap-2">
            {tab.icon}
            {tab.label}
            {tab.count !== undefined && (
              <span className={cn("rounded-full px-1.5 text-[10px] tabular-nums", value === tab.id ? "bg-white/15" : "bg-white/5")}>
                {tab.count}
              </span>
            )}
          </span>
        </button>
      ))}
    </LiquidGlass>
  );
}
