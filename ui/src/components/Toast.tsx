import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, AlertTriangle } from "lucide-react";
import { useEffect, useState } from "react";

type T = { id: number; text: string; kind: "ok" | "error" };
let push: (t: Omit<T, "id">) => void = () => {};

export const toast = {
  ok: (text: string) => push({ text, kind: "ok" }),
  error: (text: string) => push({ text, kind: "error" }),
};

export function Toaster() {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    push = (t) => {
      const id = Date.now() + Math.random();
      setItems((xs) => [...xs, { ...t, id }]);
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), t.kind === "error" ? 6000 : 3200);
    };
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-6 right-6 z-[80] flex flex-col items-end gap-2">
      <AnimatePresence>
        {items.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 16, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, x: 40, scale: 0.95 }}
            transition={{ type: "spring", bounce: 0.3, duration: 0.45 }}
            className="pointer-events-auto flex max-w-sm items-start gap-2.5 rounded-xl border border-neutral-800 bg-[#0f0f0f]/95 px-4 py-3 text-[13px] text-neutral-200 shadow-2xl backdrop-blur"
          >
            {t.kind === "ok" ? <CheckCircle2 className="mt-px h-4 w-4 shrink-0 text-green-500" /> : <AlertTriangle className="mt-px h-4 w-4 shrink-0 text-red-500" />}
            {t.text}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
