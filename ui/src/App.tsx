import { TooltipLayer } from "@/components/ui/tooltip-layer";
import { StatusDot } from "@/components/ui/status-dot";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BarChart3, BookOpen, Code2, Ghost, Globe, MessageSquare, Radar, Settings2, Wand2 } from "lucide-react";
import { getJSON } from "@/lib/api";
import { initialPrefs } from "@/lib/prefs";
import { AnimatedTabs } from "@/components/ui/animated-tabs";
import { Toaster } from "@/components/Toast";
import { ChatView } from "@/views/Chat";
import { CodeView } from "@/views/Code";
import { BrowserView } from "@/views/Browser";
import { AvatarView } from "@/views/Avatar";
import { OsintView } from "@/views/Osint";
import { SkillsView } from "@/views/Skills";
import { KnowledgeView } from "@/views/Knowledge";
import { StatsView } from "@/views/Stats";
import { SettingsView } from "@/views/Settings";

const TABS = [
  { id: "chat", label: "Chat", icon: <MessageSquare className="h-3.5 w-3.5" /> },
  { id: "code", label: "Code", icon: <Code2 className="h-3.5 w-3.5" /> },
  { id: "browser", label: "Navegador", icon: <Globe className="h-3.5 w-3.5" /> },
  { id: "avatar", label: "Avatar", icon: <Ghost className="h-3.5 w-3.5" /> },
  { id: "osint", label: "OSINT", icon: <Radar className="h-3.5 w-3.5" /> },
  { id: "skills", label: "Skills", icon: <Wand2 className="h-3.5 w-3.5" /> },
  { id: "knowledge", label: "Conocimiento", icon: <BookOpen className="h-3.5 w-3.5" /> },
  { id: "stats", label: "Estadísticas", icon: <BarChart3 className="h-3.5 w-3.5" /> },
  { id: "settings", label: "Configuración", icon: <Settings2 className="h-3.5 w-3.5" /> },
];

function StatusPill() {
  const [st, setSt] = useState<"on" | "loading" | "off">("loading");
  useEffect(() => {
    const check = () =>
      getJSON<{ llm_loaded: boolean }>("/api/status")
        .then((s) => setSt(s.llm_loaded ? "on" : "loading"))
        .catch(() => setSt("off"));
    check();
    const t = setInterval(check, 8000);
    return () => clearInterval(t);
  }, []);
  const label = { on: "Modelo activo", loading: "Cargando modelo", off: "Desconectado" }[st];
  return (
    <div className="flex items-center gap-1.5 rounded-full border border-neutral-800 bg-black/40 py-1.5 pr-3 pl-2 text-[11px] text-neutral-500 backdrop-blur">
      <StatusDot tone={st} />
      {label}
    </div>
  );
}

export default function App() {
  // la pestaña va en la URL (#skills, #settings…): enlace directo y recarga sin perder el sitio
  // abierto desde el móvil (otra IP): solo el chat; lo demás es del PC
  const remote = !["127.0.0.1", "localhost"].includes(location.hostname);
  const tabs = remote ? TABS.filter((t) => t.id === "chat") : TABS;
  const [tab, setTabState] = useState(() => (tabs.some((t) => `#${t.id}` === location.hash) ? location.hash.slice(1) : "chat"));
  const setTab = (id: string) => {
    setTabState(id);
    history.replaceState(null, "", `#${id}`);
  };
  // "Hablar con él" (pestaña Avatar): al chat, que abre la conversación por voz con el avatar
  useEffect(() => {
    const go = () => setTab("chat");
    window.addEventListener("demon:talk", go);
    return () => window.removeEventListener("demon:talk", go);
  }, []);

  const [splash, setSplash] = useState(() => initialPrefs().intro && !location.search.includes("nointro") && !matchMedia("(prefers-reduced-motion: reduce)").matches);

  return (
    <div className="demon-bg flex h-full flex-col">
      {/* cabecera: la isla del demonio (island.js) va fija en el centro; aquí solo su hueco */}
      <header className="relative flex h-16 shrink-0 items-center justify-end px-6">
        <StatusPill />
      </header>
      <nav className="flex shrink-0 justify-center pb-2">
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15, duration: 0.5 }}>
          {!remote && <AnimatedTabs tabs={tabs} value={tab} onChange={setTab} layoutId="main-tabs" />}
        </motion.div>
      </nav>
      <div className="mx-6 h-px shrink-0 bg-gradient-to-r from-transparent via-neutral-800 to-transparent" />

      <main className="relative min-h-0 flex-1">
        {/* chat y code se quedan montados: no se pierde lo que estaba en marcha al cambiar de pestaña */}
        <div className={tab === "chat" ? "h-full" : "hidden"}>
          <ChatView />
        </div>
        <div className={tab === "code" ? "h-full" : "hidden"}>
          <CodeView />
        </div>
        <AnimatePresence mode="wait">
          {!["chat", "code"].includes(tab) && (
            <motion.div
              key={tab}
              className="h-full"
              initial={{ opacity: 0, y: 10, filter: "blur(4px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
              transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
            >
              {tab === "browser" && <BrowserView />}
              {tab === "avatar" && <AvatarView />}
              {tab === "osint" && <OsintView />}
              {tab === "skills" && <SkillsView />}
              {tab === "knowledge" && <KnowledgeView />}
              {tab === "stats" && <StatsView />}
              {tab === "settings" && <SettingsView />}
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <Toaster />
      <TooltipLayer />
      {splash && (
        <video
          className="fixed inset-0 z-[100] h-full w-full bg-[#0a0a0a] object-cover"
          src="/static/demon/intro.webm"
          autoPlay
          muted
          playsInline
          onEnded={() => setSplash(false)}
          onError={() => setSplash(false)}
          onClick={() => setSplash(false)}
        />
      )}
    </div>
  );
}
