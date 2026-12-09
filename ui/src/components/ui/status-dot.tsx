// Adaptado: "Status Dot" (@edwinvakayil): punto de estado con dos ondas que se expanden. Adaptado: solo tonos
// de Demon GPT (verde/ámbar/gris), sin la paleta de tema del original; keyframes `status-ripple` en index.css.
import { cn } from "@/lib/utils";

const TONES = { on: "#22c55e", loading: "#f59e0b", off: "#525252" } as const;

export function StatusDot({ tone, className }: { tone: keyof typeof TONES; className?: string }) {
  const color = TONES[tone];
  return (
    <span aria-hidden className={cn("relative inline-block size-3.5 shrink-0", className)} style={{ ["--dot" as string]: color }}>
      {tone !== "off" &&
        [0, 1.125].map((d) => <span key={d} className="status-ripple absolute top-1/2 left-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ animationDelay: `${d}s` }} />)}
      <span className="absolute top-1/2 left-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
    </span>
  );
}

export default StatusDot;
