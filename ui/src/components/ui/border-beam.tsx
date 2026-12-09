// Adaptado: "Border Beam" (@appica-dev): un cometa de luz que recorre el borde. Adaptado para Demon GPT: capa
// dentro de un padre `relative` (no envoltorio, así no toca el tamaño de la caja), rojo y solo cuando `active`.
// El giro es la propiedad animable --border-beam-angle (keyframes `border-beam` en index.css).
const RING_MASK = "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)";

export function BorderBeam({ active = true, color = "#ef4444", length = 14, thickness = 1.5, speed = 3 }: { active?: boolean; color?: string; length?: number; thickness?: number; speed?: number }) {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute inset-0 z-20 rounded-[inherit] transition-opacity duration-500 motion-safe:animate-border-beam motion-reduce:hidden"
      style={{
        opacity: active ? 1 : 0,
        animationPlayState: active ? "running" : "paused",
        animationDuration: `${speed}s`,
        background: `conic-gradient(from var(--border-beam-angle), transparent, ${color} ${length}%, transparent calc(${length}% * 1.2))`,
        padding: thickness,
        WebkitMask: RING_MASK,
        WebkitMaskComposite: "xor",
        mask: RING_MASK,
        maskComposite: "exclude",
      }}
    />
  );
}

export default BorderBeam;
