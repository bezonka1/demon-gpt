// Adaptado: "Glass Sidebar" (@deepraj21): barra flotante de cristal, burbuja de cristal que se desliza al
// elemento activo, grupos con etiqueta y modo plegado (solo iconos). Adaptado para Demon GPT: iconos lucide,
// sin radix, textos en español, acciones al pasar el ratón y punto rojo de "respondiendo".
import * as React from "react";
import { PanelLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { useActiveIndicator } from "@/components/ui/glass-sidebar-utils/use-active-indicator";
import { LiquidGlass } from "@/components/ui/glass-sidebar-utils/liquid-glass";

type SidebarContextValue = { collapsed: boolean; setCollapsed: (collapsed: boolean) => void };
const SidebarContext = React.createContext<SidebarContextValue>({ collapsed: false, setCollapsed: () => {} });
export const useGlassSidebar = () => React.useContext(SidebarContext);

export function GlassSidebar({ className, children, collapsed: collapsedProp, defaultCollapsed = false, onCollapsedChange, footer, ...props }: React.ComponentProps<"div"> & { collapsed?: boolean; defaultCollapsed?: boolean; onCollapsedChange?: (collapsed: boolean) => void; footer?: React.ReactNode }) {
  const [inner, setInner] = React.useState(defaultCollapsed);
  const collapsed = collapsedProp ?? inner;
  const setCollapsed = React.useCallback(
    (next: boolean) => {
      setInner(next);
      onCollapsedChange?.(next);
    },
    [onCollapsedChange],
  );
  const ref = React.useRef<HTMLDivElement>(null);
  const rect = useActiveIndicator(ref, '[aria-current="page"]');

  return (
    <SidebarContext.Provider value={{ collapsed, setCollapsed }}>
      <LiquidGlass
        variant="frosted"
        data-collapsed={collapsed || undefined}
        className={cn("flex h-full flex-col gap-1 overflow-hidden rounded-[26px] p-2 text-(--glass-foreground) transition-[width] duration-400 ease-[cubic-bezier(0.32,0.72,0,1)]", collapsed ? "w-[60px]" : "w-64", className)}
        {...props}
      >
        <div ref={ref} className="relative flex min-h-0 flex-1 flex-col gap-1 overflow-x-hidden overflow-y-auto [scrollbar-width:none]">
          {rect ? (
            <LiquidGlass
              aria-hidden
              shadow={false}
              bezel={10}
              tint="var(--glass-highlight)"
              className="absolute rounded-[14px] transition-[top,left,height,width] duration-400 ease-[cubic-bezier(0.34,1.25,0.64,1)]"
              style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
            />
          ) : null}
          {children}
        </div>
        {footer}
      </LiquidGlass>
    </SidebarContext.Provider>
  );
}

export function GlassSidebarHeader({ className, ...props }: React.ComponentProps<"div">) {
  const { collapsed } = useGlassSidebar();
  return <div className={cn("flex h-11 shrink-0 items-center gap-2", collapsed ? "justify-center" : "px-2", className)} {...props} />;
}

export function GlassSidebarGroup({ className, label, action, children, ...props }: React.ComponentProps<"div"> & { label?: string; action?: React.ReactNode }) {
  const { collapsed } = useGlassSidebar();
  return (
    <div role="group" aria-label={label} className={cn("flex flex-col gap-0.5 py-1", className)} {...props}>
      {label ? (
        <div className={cn("flex h-6 items-center justify-between px-3 transition-opacity", collapsed && "pointer-events-none h-0 opacity-0")}>
          <span className="truncate text-[11px] font-semibold tracking-wide uppercase opacity-45">{label}</span>
          {action}
        </div>
      ) : null}
      {children}
    </div>
  );
}

export function GlassSidebarItem({ className, icon, active, badge, live, actions, children, ...props }: React.ComponentProps<"button"> & { icon?: React.ReactNode; active?: boolean; badge?: React.ReactNode; live?: boolean; actions?: React.ReactNode }) {
  const { collapsed } = useGlassSidebar();
  return (
    <div className="group/gsi relative">
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        title={typeof children === "string" ? children : undefined}
        className={cn(
          "relative z-10 flex h-10 w-full cursor-pointer items-center gap-3 rounded-[14px] px-[11px] text-left text-[13.5px] font-medium tracking-[-0.01em] whitespace-nowrap opacity-70 transition-[opacity,background-color] outline-none hover:opacity-100 focus-visible:ring-[3px] focus-visible:ring-red-700/40 aria-[current=page]:opacity-100 [&_svg]:size-[18px] [&_svg]:shrink-0",
          !active && "hover:bg-(--glass-highlight)/50",
          collapsed && "justify-center px-0",
          className,
        )}
        {...props}
      >
        {icon}
        <span className={cn("flex-1 truncate", collapsed && "hidden", actions && "group-hover/gsi:pr-7")}>{children}</span>
        {live && <span className={cn("size-1.5 shrink-0 animate-pulse rounded-full bg-red-500", collapsed && "absolute right-2 top-2")} />}
        {badge != null && !collapsed ? <span className={cn("text-[11px] tabular-nums", typeof badge === "number" && "rounded-full bg-(--glass-highlight) px-1.5 font-semibold", actions && "group-hover/gsi:invisible")}>{badge}</span> : null}
      </button>
      {actions && !collapsed && <div className="absolute right-1.5 top-1/2 z-20 hidden -translate-y-1/2 items-center gap-0.5 group-hover/gsi:flex">{actions}</div>}
    </div>
  );
}

export function GlassSidebarToggle({ className, ...props }: React.ComponentProps<"button">) {
  const { collapsed, setCollapsed } = useGlassSidebar();
  return (
    <button
      type="button"
      aria-label={collapsed ? "Desplegar barra" : "Plegar barra"}
      title={collapsed ? "Desplegar barra" : "Plegar barra"}
      onClick={() => setCollapsed(!collapsed)}
      className={cn("relative z-10 grid size-11 shrink-0 cursor-pointer place-items-center rounded-[14px] opacity-70 transition-[opacity,background-color] outline-none hover:bg-(--glass-highlight)/50 hover:opacity-100 focus-visible:ring-[3px] focus-visible:ring-red-700/40 [&_svg]:size-[18px]", !collapsed && "-ml-2.5", className)}
      {...props}
    >
      <PanelLeft />
    </button>
  );
}
