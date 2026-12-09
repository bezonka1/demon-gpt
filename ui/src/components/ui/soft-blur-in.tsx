// Adaptado: "Soft Blur In" (@educalvolpz): cada letra entra con un desenfoque suave y subiendo, como los títulos
// de las presentaciones de Apple. Adaptado: framer-motion (mismo motor que `motion`, ya instalado).
import { motion, useInView, useReducedMotion } from "framer-motion";
import { useRef } from "react";

export interface SoftBlurInProps {
  children: string;
  className?: string;
  /** Retardo antes de empezar, en ms. */
  delay?: number;
  /** Separación entre letras, en ms. */
  stagger?: number;
  /** Animar solo al entrar en pantalla. */
  triggerOnView?: boolean;
}

const DURATION_S = 0.9;
const EASE = [0.22, 1, 0.36, 1] as const; // ease-out de Apple

export default function SoftBlurIn({ children, className = "", delay = 0, stagger = 25, triggerOnView = false }: SoftBlurInProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const play = (!triggerOnView || inView) && !reduce;

  return (
    <span aria-label={children} className={className} ref={ref}>
      {Array.from(children).map((char, i) => (
        <motion.span
          key={i}
          aria-hidden="true"
          initial={reduce ? { opacity: 1 } : { opacity: 0, y: 16, filter: "blur(12px)" }}
          animate={play ? { opacity: 1, y: 0, filter: "blur(0px)" } : undefined}
          transition={reduce ? { duration: 0 } : { duration: DURATION_S, delay: delay / 1000 + (i * stagger) / 1000, ease: EASE }}
          style={{ display: "inline-block", whiteSpace: "pre" }}
        >
          {char}
        </motion.span>
      ))}
    </span>
  );
}
