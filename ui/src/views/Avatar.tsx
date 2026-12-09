// Pestaña Avatar: el demonio en 3D para interactuar. Gíralo con el ratón, activa la cámara para que
// te imite o háblale (abre la conversación por voz en el chat, con él en pantalla).
import { lazy, Suspense, useState } from "react";
import { Camera, CameraOff, Mic } from "lucide-react";
import { usePrefs } from "@/lib/prefs";
import { GlowCard } from "@/components/ui/spotlight-card";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { toast } from "@/components/Toast";
import type { Framing } from "@/components/Avatar3D";

const Avatar3D = lazy(() => import("@/components/Avatar3D"));

export function AvatarView() {
  const [prefs, setPrefs] = usePrefs();
  const [framing, setFraming] = useState<Framing>("body");
  return (
    <section className="flex h-full flex-col items-center overflow-hidden px-6 pb-6 pt-4">
      <GlowCard className="relative h-full w-full max-w-5xl overflow-hidden !p-0">
        <Suspense fallback={<div className="flex h-full items-center justify-center text-sm text-neutral-500">Invocando al demonio…</div>}>
          <Avatar3D
            className="absolute inset-0 z-0"
            tracking={prefs.avatarCamera}
            framing={framing}
            onCamera={(s, e) => {
              if (s === "error") {
                toast.error(`Cámara: ${e}`);
                setPrefs({ avatarCamera: false });
              }
            }}
          />
        </Suspense>
        <p className="pointer-events-none absolute left-4 top-3 z-10 text-[11px] text-neutral-600">Arrastra para girarlo · rueda para acercar</p>
        <div className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border border-neutral-800 bg-black/60 p-1.5 backdrop-blur">
          <button
            type="button"
            onClick={() => setPrefs({ avatarCamera: !prefs.avatarCamera })}
            className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              prefs.avatarCamera ? "bg-red-900/70 text-white" : "text-neutral-400 hover:text-white"
            }`}
            title="Con la cámara te imita en espejo: cabeza, ojos, boca, brazos y dedos (todo en tu PC)"
          >
            {prefs.avatarCamera ? <Camera className="h-3.5 w-3.5" /> : <CameraOff className="h-3.5 w-3.5" />}
            {prefs.avatarCamera ? "Te está imitando" : "Activar cámara"}
          </button>
          <AnimatedTabs layoutId="avatar-framing" size="sm" value={framing} onChange={(v) => setFraming(v as Framing)} tabs={[{ id: "body", label: "Cuerpo" }, { id: "bust", label: "Cara" }]} />
          <AnimatedTabs
            layoutId="avatar-brain"
            size="sm"
            value={prefs.voiceBrain}
            onChange={(v) => setPrefs({ voiceBrain: v as "claude" | "agent" })}
            tabs={[{ id: "claude", label: "Haiku" }, { id: "agent", label: "Hermes" }]}
          />
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("demon:talk"))}
            className="flex items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-red-500"
          >
            <Mic className="h-3.5 w-3.5" /> Hablar con él
          </button>
        </div>
      </GlowCard>
    </section>
  );
}
