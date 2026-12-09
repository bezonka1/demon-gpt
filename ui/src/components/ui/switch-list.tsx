// Adaptado: "Switch List Card" de @sean0205 — tarjeta de ajustes con filas separadas por divisores.
// Adaptado: filas genéricas (interruptor, selector o número) con título y explicación.
import type { ReactNode } from "react";
import { Fragment } from "react";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

export type Row = { title: string; hint?: string; control: ReactNode; id?: string };

export function SwitchList({ rows, className }: { rows: Row[]; className?: string }) {
  return (
    <div className={cn("w-full overflow-hidden rounded-xl border border-border bg-black/30", className)}>
      {rows.map((row, i) => (
        <Fragment key={row.id ?? row.title}>
          {i > 0 && <Separator />}
          <div className="flex items-center justify-between gap-6 px-4 py-3.5 transition-colors hover:bg-white/[0.02]">
            <span className="min-w-0">
              <span className="block text-sm font-medium text-neutral-200">{row.title}</span>
              {row.hint && <span className="mt-0.5 block text-xs leading-relaxed text-neutral-500">{row.hint}</span>}
            </span>
            <span className="shrink-0">{row.control}</span>
          </div>
        </Fragment>
      ))}
    </div>
  );
}
