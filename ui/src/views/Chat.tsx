import { BorderBeam } from "@/components/ui/border-beam";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bot, Folder, FolderOpen, PanelLeftOpen, Paperclip, Zap } from "lucide-react";
import { postJSON } from "@/lib/api";
import { toast } from "@/components/Toast";
import { usePrefs, type Prefs } from "@/lib/prefs";
import { AnimatedMenu, type MenuItem } from "@/components/ui/animated-menu";
import { Markdown } from "@/components/Markdown";
import { AiMessageBubble } from "@/components/ui/message-bubble";
import { ChatSidebar } from "@/views/ChatSidebar";
import { ChatEmptyState } from "@/components/ui/chat-empty-state";
import { LiquidGlass } from "@/components/ui/glass-sidebar-utils/liquid-glass";
import { baseName, isFileDrag, quotePaths, readDrop, resolveDrop } from "@/lib/files";
import { ThinkingReasoning } from "@/components/ui/thinking-reasoning";
import { ParticleOrb, type VoiceOrbState } from "@/components/ui/particle-orb";
import type { AvatarState } from "@/components/Avatar3D";
import { startWake } from "@/lib/wake";

const Avatar3D = lazy(() => import("@/components/Avatar3D"));
const AVATAR_STATES: AvatarState[] = ["listening", "thinking", "speaking", "error"];

const ORB_LABEL: Partial<Record<VoiceOrbState, string>> = { listening: "Escuchando", thinking: "Pensando", speaking: "Hablando", error: "Algo falló" };
const ORB_OFF = { on: false, state: "idle" as VoiceOrbState, text: "" };

// Texto para leer en voz alta: sin bloques de código ni símbolos de markdown.
function speakable(md: string) {
  return md
    .replace(/```[\s\S]*?```/g, " (te dejé el código en el chat) ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_#>|~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Los mensajes viven en el servidor (chat compartido entre el PC y el móvil) y llegan por /api/chat/events.
type Chat = { id: string; title: string; workspace: string | null; updated: number; msgs: Msg[] };
type Msg = { id: number; role: "user" | "ai"; text: string; think?: string; meta?: string; mode?: Prefs["mode"] | "claude"; streaming?: boolean; voice?: boolean; error?: boolean };

const MODELS: MenuItem<Prefs["mode"]>[] = [
  { value: "agent", label: "Hermes 35B · Agente", hint: "Usa terminal, web, archivos, MCP y skills", icon: <Bot className="h-4 w-4" /> },
  { value: "direct", label: "35B directo · Rápido", hint: "Solo conversa, sin herramientas", icon: <Zap className="h-4 w-4" /> },
];
const EFFORTS: MenuItem<Prefs["effort"]>[] = [
  { value: "low", label: "Low", hint: "Responde rápido, razona poco" },
  { value: "medium", label: "Medium", hint: "Equilibrado" },
  { value: "high", label: "Max Effort", hint: "Piensa más antes de actuar; tarda más" },
];
const EFFORT_LEVEL = { low: 0, medium: 1, high: 2 };
// nivel de razonamiento como barras de señal (1-3 encendidas)
const Bars = ({ n }: { n: number }) => (
  <span className="flex h-3.5 items-end gap-[2px]">
    {[1, 2, 3].map((i) => <span key={i} className={i <= n ? "w-[3px] rounded-full bg-current" : "w-[3px] rounded-full bg-current opacity-25"} style={{ height: `${i * 33}%` }} />)}
  </span>
);

export function ChatView() {
  const [prefs, setPrefs] = usePrefs();
  // varios chats (como DeepSeek Harness), cada uno con su carpeta de trabajo y su memoria en Hermes
  const [chats, setChats] = useState<Chat[]>([]);
  const [workspaces, setWorkspaces] = useState<string[]>([]);
  const [active, setActive] = useState<string | null | undefined>(undefined); // null = chat nuevo sin enviar; undefined = sin foto aún
  const [draftWs, setDraftWs] = useState<string | null>(null); // carpeta del chat nuevo
  const remote = !["127.0.0.1", "localhost"].includes(location.hostname);
  // shortcut: el ancho se mira al dibujar, sin escuchar el redimensionado; basta para PC vs móvil
  const wide = window.innerWidth >= 900;
  const [side, setSideState] = useState(() => wide && localStorage.getItem("demon.side") !== "0");
  const setSide = (v: boolean) => {
    setSideState(v);
    if (wide) localStorage.setItem("demon.side", v ? "1" : "0");
  };
  const chat = chats.find((c) => c.id === active);
  const msgs = chat?.msgs ?? [];
  const chatWs = active ? (chat?.workspace ?? null) : draftWs;
  const updateChat = (id: string, f: (m: Msg[]) => Msg[]) => setChats((cs) => cs.map((c) => (c.id === id ? { ...c, msgs: f(c.msgs) } : c)));
  const [dropping, setDropping] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const wsBtn = useRef<HTMLButtonElement>(null);
  const [online, setOnline] = useState(true);
  const [text, setText] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [menu, setMenu] = useState<null | "model" | "effort" | "ws">(null);
  const generating = chats.some((c) => c.msgs.some((m) => m.streaming)); // una respuesta a la vez en todo el PC
  const [recording, setRecording] = useState(false);
  const [orb, setOrb] = useState<{ on: boolean; state: VoiceOrbState; text: string }>(ORB_OFF);
  const closeOrb = () => setOrb(ORB_OFF);

  const boxRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const modelBtn = useRef<HTMLButtonElement>(null);
  const effortBtn = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inBars = useRef<HTMLDivElement>(null);
  // niveles de audio para el orb: se leen una vez por frame, sin re-render
  const micLevel = useRef(0);
  const outLevel = useRef<() => number>(() => 0);
  const speaker = useRef<HTMLAudioElement | null>(null);
  const voiceWait = useRef<number | null>(null); // respuesta que esperamos para leerla en voz alta
  const voiceThink = useRef("");
  const islandState = useRef("");
  const island = (state: string, label: string) => {
    if (islandState.current === state) return; // la isla avisa al servidor en cada cambio: solo en transiciones
    islandState.current = state;
    window.DemonIsland?.set(state, label);
  };

  // Scroll: seguimos al fondo solo mientras estés en el fondo. Cualquier gesto hacia arriba suelta
  // (antes un margen de 80 px hacía que un toque corto de rueda te devolviera abajo en cada token)
  // y solo se vuelve a pegar al llegar al final. Un ResizeObserver sigue también lo que crece sin
  // mensaje nuevo (razonamiento que se abre/pliega, bloques de código).
  const pinned = useRef(true);
  const lastTop = useRef(0);
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const l = listRef.current, c = contentRef.current;
    if (!l || !c) return;
    const follow = () => {
      if (pinned.current) l.scrollTop = l.scrollHeight;
      lastTop.current = l.scrollTop;
    };
    const ro = new ResizeObserver(follow);
    ro.observe(c);
    return () => ro.disconnect();
  }, []);
  // chat en vivo desde el servidor: foto inicial y luego cada cambio (lo mismo en todas las pantallas)
  useEffect(() => {
    const es = new EventSource("/api/chat/events");
    es.onopen = () => setOnline(true);
    es.onerror = () => setOnline(false); // EventSource se reconecta solo y recibe otra foto
    es.onmessage = (e) => {
      const ev = JSON.parse(e.data);
      if (ev.type === "snapshot") {
        const list: Chat[] = ev.chats;
        setChats(list);
        setWorkspaces(ev.workspaces);
        // al abrir: el último chat usado; si te borran el que mirabas: chat nuevo
        setActive((a) => (a === undefined ? ([...list].sort((x, y) => y.updated - x.updated)[0]?.id ?? null) : a && !list.some((c) => c.id === a) ? null : a));
      } else if (ev.type === "add") {
        updateChat(ev.chat, (m) => [...m, ev.msg]);
        if (ev.msg.role === "ai") island("thinking", "Pensando");
      } else if (ev.type === "delta") {
        updateChat(ev.chat, (m) => m.map((x) => (x.id === ev.id ? { ...x, think: (x.think ?? "") + (ev.think ?? ""), text: x.text + (ev.text ?? "") } : x)));
        if (ev.text) island("running", "Respondiendo");
        if (ev.think && ev.id === voiceWait.current) {
          voiceThink.current += ev.think;
          setOrb((o) => (o.on ? { ...o, text: voiceThink.current.slice(-180) } : o)); // el orb enseña lo que va pensando
        }
      } else if (ev.type === "set") {
        updateChat(ev.chat, (m) => m.map((x) => (x.id === ev.msg.id ? ev.msg : x)));
        if (!ev.msg.streaming) live.current.finished(ev.msg); // a mitad = se recortó un bucle y sigue
      }
    };
    return () => es.close();
  }, []);

  const expand = () => {
    setExpanded(true);
    requestAnimationFrame(() => taRef.current?.focus());
  };
  // Solo se pliega si de verdad no se está usando: sin texto, sin grabar y sin menú abierto.
  const maybeCollapse = useCallback(() => {
    setTimeout(() => {
      const inside = boxRef.current?.contains(document.activeElement);
      if (!inside && !taRef.current?.value.trim() && !recording && !menu) setExpanded(false);
    }, 150);
  }, [recording, menu]);

  // Los callbacks asíncronos (fin del audio, fin de la grabación, teclado) llaman siempre a las
  // funciones del último render; si no, usarían un historial viejo.
  const live = useRef<{ send: typeof send; startRecording: typeof startRecording; stopRecording: typeof stopRecording; cancelRecording: typeof cancelRecording; finished: typeof finished; busy: boolean }>(null!);
  const talking = useRef(false); // conversación por voz abierta (micro)
  const pttDown = useRef(false); // Espacio mantenido

  const send = async (raw: string, fromVoice = false) => {
    const message = raw.trim();
    if (!message || generating) return;
    pinned.current = true;
    setText("");
    try {
      const r = await postJSON<{ id: number; chat: string }>("/api/chat/send", {
        message, mode: fromVoice && prefs.voiceBrain === "claude" ? "claude" : prefs.mode, effort: prefs.effort, voice: fromVoice,
        ...(active ? { chat: active } : { workspace: draftWs }),
      });
      setActive(r.chat);
      if (fromVoice) {
        voiceWait.current = r.id;
        voiceThink.current = "";
      }
    } catch (e) {
      const why = (e as Error).message === "HTTP 409" ? "Ya está respondiendo (quizá desde el otro dispositivo)." : `No se pudo enviar: ${(e as Error).message}`;
      setText(message); // lo escrito no se pierde
      if (fromVoice) endTalk(why);
      else toast.error(why);
    }
  };
  const stopGeneration = () => postJSON("/api/chat/stop", {}).catch(() => {});

  const openChat = (id: string) => {
    pinned.current = true;
    setActive(id);
    if (!wide) setSide(false);
  };
  const newChat = (ws: string | null) => {
    setActive(null);
    setDraftWs(ws);
    if (!wide) setSide(false);
    expand();
  };
  const deleteChat = (id: string) => postJSON("/api/chat/delete", { chat: id }).catch(() => toast.error("Ese chat está respondiendo: espera o páralo."));

  // archivos: soltados desde el gestor llegan con su ruta; si no, se suben. La ruta va a la caja de texto.
  const addPaths = (paths: string[]) => {
    if (!paths.length) return;
    setText((t) => `${t.trim() ? `${t.trimEnd()} ` : ""}${quotePaths(paths)} `);
    expand();
  };
  const attach = async (job: Promise<{ paths: string[]; notes: string[] }>) => {
    try {
      const { paths, notes } = await job;
      addPaths(paths);
      notes.forEach((n) => toast.ok(n));
    } catch (e) {
      toast.error(`No se pudo adjuntar: ${(e as Error).message}`);
    }
  };

  // una respuesta terminó (en cualquier pantalla)
  const finished = (msg: Msg) => {
    island(msg.error ? "error" : "done", msg.error ? "Error" : "Listo");
    islandState.current = "";
    if (msg.id !== voiceWait.current) return;
    voiceWait.current = null;
    if (!talking.current) return;
    if (msg.error) return endTalk("No pude responder: mira el chat.");
    // conversación: contesta en voz alta y vuelve a escuchar
    if (prefs.voiceReply && msg.text) tts(speakable(msg.text), true);
    else startRecording("talk");
  };

  // ── voz: Whisper en el servidor ──
  // "dictate" (mantener Espacio): el texto va a la caja. "talk" (micro): conversación que se repite sola.
  const voice = useRef<{ rec?: MediaRecorder; stream?: MediaStream; ctx?: AudioContext; stopLoop?: () => void; skip?: boolean }>({});

  const endTalk = (msg?: string) => {
    talking.current = false;
    if (msg) {
      setOrb({ on: true, state: "error", text: msg });
      setTimeout(closeOrb, 1800);
    } else closeOrb();
    window.DemonIsland?.set("idle", "Demon GPT");
  };

  const startRecording = async (mode: "dictate" | "talk") => {
    if (voice.current.rec) return; // ya está grabando
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      endTalk("No tengo acceso al micrófono.");
      return;
    }
    // soltaste Espacio antes de que el micro arrancara: no hay nada que grabar
    if (mode === "dictate" && !pttDown.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    if (mode === "talk") talking.current = true;
    setRecording(true);
    setOrb({ on: true, state: "listening", text: mode === "talk" ? "Te escucho… habla y haz una pausa al terminar." : "Suelta Espacio para transcribir." });
    window.DemonIsland?.set("listening", "Escuchando");
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 32;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Uint8Array(analyser.frequencyBinCount);
    // detección de voz (solo conversación): ruido de fondo los primeros 400 ms, luego corta tras 1,3 s de silencio
    const t0 = performance.now();
    let floor = 0, samples = 0, heard = false, lastVoice = t0, raf = 0;
    const draw = () => {
      analyser.getByteFrequencyData(buf);
      const lvl = Math.min(1, (buf.reduce((a, b) => a + b, 0) / buf.length / 255) * 1.8);
      micLevel.current = lvl;
      window.DemonIsland?.setLevel(lvl);
      const paint = (el: HTMLDivElement | null, max: number, min: number) => {
        if (!el) return;
        const bars = Array.from(el.children) as HTMLElement[];
        const step = Math.floor(buf.length / bars.length);
        bars.forEach((bar, i) => {
          let sum = 0;
          for (let j = 0; j < step; j++) sum += buf[i * step + j];
          bar.style.height = `${Math.max(min, (sum / step / 255) * max)}px`;
        });
      };
      paint(inBars.current, 24, 3);
      if (mode === "talk") {
        const now = performance.now();
        if (now - t0 < 400) {
          floor = (floor * samples + lvl) / ++samples;
        } else {
          if (lvl > Math.max(0.12, floor * 2 + 0.05)) {
            heard = true;
            lastVoice = now;
          }
          if (heard && now - lastVoice > 1300) return void live.current.stopRecording();
          if (!heard && now - t0 > 12000) return void (live.current.cancelRecording(), endTalk()); // nadie habla: se cierra
          if (now - t0 > 30000) return void live.current.stopRecording();
        }
      }
      raf = requestAnimationFrame(draw);
    };
    const rec = new MediaRecorder(stream, { mimeType: "audio/webm" });
    const chunks: Blob[] = [];
    const entry: typeof voice.current = { rec, stream, ctx, stopLoop: () => cancelAnimationFrame(raf) };
    rec.ondataavailable = (e) => chunks.push(e.data);
    rec.onstop = async () => {
      if (entry.skip) return;
      const form = new FormData();
      form.append("audio", new Blob(chunks, { type: "audio/webm" }), "voice.webm");
      try {
        const d = await (await fetch("/api/voice/stt", { method: "POST", body: form })).json();
        if (!d.text) {
          if (mode === "talk") endTalk(d.error ? `Error: ${d.error}` : "No te oí. Cierro la conversación.");
          else endTalk(d.error ? `Error: ${d.error}` : "No se detectó voz.");
        } else if (mode === "talk") {
          if (!talking.current) return closeOrb(); // la cerraste mientras transcribía
          setOrb({ on: true, state: "thinking", text: `“${d.text}”` });
          live.current.send(d.text, true);
        } else {
          closeOrb();
          setText((t) => (t.trim() ? `${t.trim()} ${d.text}` : d.text));
          window.DemonIsland?.set("idle", "Demon GPT");
          expand();
        }
      } catch (e) {
        endTalk(`Error: ${(e as Error).message}`);
      }
    };
    voice.current = entry;
    rec.start();
    draw();
  };

  // corta la grabación; con `transcribe` falso la descarta
  const finishRecording = (transcribe: boolean) => {
    const v = voice.current;
    if (!v.rec) return;
    voice.current = {};
    v.skip = !transcribe;
    setRecording(false);
    micLevel.current = 0;
    window.DemonIsland?.setLevel(0);
    if (transcribe) {
      setOrb({ on: true, state: "thinking", text: "Transcribiendo…" });
      window.DemonIsland?.set("thinking", "Transcribiendo");
    } else {
      closeOrb(); // descartada (toque corto de Espacio, Terminar…): no queda el orb colgado
      window.DemonIsland?.set("idle", "Demon GPT");
    }
    v.stopLoop?.();
    if (v.rec.state !== "inactive") v.rec.stop();
    v.stream?.getTracks().forEach((t) => t.stop());
    v.ctx?.close();
  };
  const stopRecording = () => finishRecording(true);
  const cancelRecording = () => finishRecording(false);

  // con `withOrb`, el orb pasa a "hablando" y se mueve con el volumen; en conversación, al acabar vuelve a escuchar
  const tts = async (t: string, withOrb = false) => {
    try {
      const r = await fetch("/api/voice/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: t }) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const url = URL.createObjectURL(await r.blob());
      const a = new Audio(url);
      speaker.current = a;
      let ctx: AudioContext | undefined;
      if (withOrb) {
        ctx = new AudioContext();
        const an = ctx.createAnalyser();
        an.fftSize = 64;
        ctx.createMediaElementSource(a).connect(an);
        an.connect(ctx.destination);
        const buf = new Uint8Array(an.frequencyBinCount);
        outLevel.current = () => {
          an.getByteFrequencyData(buf);
          return Math.min(1, (buf.reduce((x, y) => x + y, 0) / buf.length / 255) * 1.6);
        };
        setOrb({ on: true, state: "speaking", text: "" });
      }
      let finished = false;
      const done = () => {
        if (finished) return; // al terminar saltan 'pause' y 'ended'
        finished = true;
        URL.revokeObjectURL(url);
        ctx?.close();
        outLevel.current = () => 0;
        speaker.current = null;
        if (!withOrb) return;
        if (talking.current) live.current.startRecording("talk");
        else closeOrb();
      };
      a.onended = done;
      a.onpause = done;
      await a.play();
    } catch {
      if (!withOrb) return; // sin voz no pasa nada
      if (talking.current) live.current.startRecording("talk");
      else closeOrb();
    }
  };

  // terminar la conversación/dictado: corta la grabación, la generación y la voz
  const stopVoice = () => {
    talking.current = false;
    cancelRecording();
    if (voiceWait.current) stopGeneration();
    voiceWait.current = null;
    speaker.current?.pause();
    closeOrb();
    window.DemonIsland?.set("idle", "Demon GPT");
  };

  live.current = { send, startRecording, stopRecording, cancelRecording, finished, busy: generating || recording || orb.on };

  // "Oye demon": escucha siempre; al oírlo abre la conversación (con lo que dijiste detrás, si dijiste algo)
  useEffect(() => {
    if (!prefs.wakeWord) return;
    return startWake(
      (rest) => {
        if (live.current.busy) return;
        if (!rest) return void live.current.startRecording("talk");
        talking.current = true;
        setOrb({ on: true, state: "thinking", text: `“${rest}”` });
        live.current.send(rest, true);
      },
      () => live.current.busy || talking.current || !!speaker.current,
    );
  }, [prefs.wakeWord]);

  // "Hablar con él" desde la pestaña Avatar: abre la conversación por voz
  useEffect(() => {
    const talk = () => setTimeout(() => !live.current.busy && live.current.startRecording("talk"), 150);
    window.addEventListener("demon:talk", talk);
    return () => window.removeEventListener("demon:talk", talk);
  }, []);

  // Mantener Espacio = dictado. En la caja con texto, Espacio escribe un espacio normal.
  useEffect(() => {
    let pressedAt = 0;
    const editing = (el: Element | null) =>
      el instanceof HTMLInputElement || (el instanceof HTMLTextAreaElement && !!el.value.trim()) || (el as HTMLElement | null)?.isContentEditable;
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      if (pressedAt) return void e.preventDefault(); // repeticiones mientras se mantiene
      // solo con el chat a la vista (en Navegador/Code el Espacio es tuyo)
      if (e.repeat || !listRef.current?.offsetParent || editing(document.activeElement) || live.current.busy) return;
      e.preventDefault();
      pressedAt = performance.now();
      pttDown.current = true;
      live.current.startRecording("dictate");
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || !pressedAt) return;
      e.preventDefault();
      const held = performance.now() - pressedAt;
      pressedAt = 0;
      pttDown.current = false;
      if (held < 250) live.current.cancelRecording(); // un toque no es dictar
      else live.current.stopRecording();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const onAction = () => {
    if (generating) stopGeneration();
    else if (recording) stopRecording();
    else if (text.trim()) send(text);
    else startRecording("talk"); // el micro abre una conversación
  };

  const hasText = text.trim().length > 0;
  const icon = (name: "mic" | "send" | "stop") => {
    const visible = generating ? name === "stop" : recording ? name === "stop" : hasText ? name === "send" : name === "mic";
    return `icon ${visible ? "visible" : "hidden"}`;
  };
  const level = EFFORT_LEVEL[prefs.effort];
  const model = MODELS.find((m) => m.value === prefs.mode)!;
  const effort = EFFORTS.find((e) => e.value === prefs.effort)!;

  return (
    <section className="relative flex h-full">
      {/* la barra entra y sale deslizándose: en PC abre hueco, en pantallas estrechas va por encima */}
      <AnimatePresence initial={false}>
        {side &&
          (wide ? (
            <motion.div
              key="side"
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: "auto", opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ type: "spring", stiffness: 380, damping: 38 }}
              className="h-full shrink-0 overflow-hidden"
            >
          <ChatSidebar
            chats={[...chats].sort((a, b) => b.updated - a.updated).map((c) => ({ id: c.id, title: c.title, workspace: c.workspace, updated: c.updated, busy: c.msgs.some((m) => m.streaming) }))}
            workspaces={workspaces}
            active={active ?? null}
            draftWs={draftWs}
            canEdit={!remote}
            onOpen={openChat}
            onNew={newChat}
            onDelete={deleteChat}
            onClose={() => setSide(false)}
          />
            </motion.div>
          ) : (
            <motion.div key="side" className="absolute inset-0 z-40 flex" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <motion.div initial={{ x: -280 }} animate={{ x: 0 }} exit={{ x: -280 }} transition={{ type: "spring", stiffness: 380, damping: 38 }} className="h-full">
          <ChatSidebar
            chats={[...chats].sort((a, b) => b.updated - a.updated).map((c) => ({ id: c.id, title: c.title, workspace: c.workspace, updated: c.updated, busy: c.msgs.some((m) => m.streaming) }))}
            workspaces={workspaces}
            active={active ?? null}
            draftWs={draftWs}
            canEdit={!remote}
            onOpen={openChat}
            onNew={newChat}
            onDelete={deleteChat}
            onClose={() => setSide(false)}
          />
              </motion.div>
              <button type="button" aria-label="Cerrar" className="flex-1 bg-black/60" onClick={() => setSide(false)} />
            </motion.div>
          ))}
      </AnimatePresence>
      <div
        className="relative flex min-w-0 flex-1 flex-col"
        onDragOver={(e) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          setDropping(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropping(false)}
        onDrop={(e) => {
          if (!isFileDrag(e)) return;
          e.preventDefault();
          setDropping(false);
          attach(resolveDrop(readDrop(e.dataTransfer)));
        }}
      >
      {dropping && (
        <div className="pointer-events-none absolute inset-3 z-30 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-red-800/80 bg-red-950/25 backdrop-blur-sm">
          <Paperclip className="h-6 w-6 text-red-400" />
          <div className="text-sm font-medium text-red-100">Suelta para añadir la ruta al mensaje</div>
          <div className="text-xs text-red-200/60">.exe, archivos, carpetas… el agente los abre desde su ruta</div>
        </div>
      )}
      {!online && (
        <div className="absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full border border-amber-900/60 bg-amber-950/70 px-3 py-1.5 text-xs text-amber-200 backdrop-blur">
          Reconectando con el PC…
        </div>
      )}
      <div className="absolute left-4 right-6 top-3 z-20 flex items-center gap-2">
        {!side && (
          <button type="button" onClick={() => setSide(true)} title="Chats y espacios de trabajo" className="rounded-full border border-neutral-800 bg-black/40 p-2 text-neutral-400 backdrop-blur transition hover:border-red-900 hover:text-white">
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}
        {(chat || chatWs) && (
          <div className="flex min-w-0 items-center gap-1.5 truncate rounded-full border border-neutral-800/80 bg-black/40 px-3 py-1.5 text-xs text-neutral-400 backdrop-blur">
            {chatWs && <><Folder className="h-3.5 w-3.5 shrink-0 text-red-500" /><span title={chatWs}>{baseName(chatWs)}</span></>}
            {chatWs && chat && <span className="text-neutral-700">/</span>}
            {chat && <span className="truncate text-neutral-300">{chat.title}</span>}
          </div>
        )}
      </div>

      <div
        ref={listRef}
        onWheel={(e) => e.deltaY < 0 && (pinned.current = false)}
        onScroll={(e) => {
          const l = e.currentTarget;
          const atBottom = l.scrollHeight - l.scrollTop - l.clientHeight < 4;
          // subir (rueda, teclado, barra) suelta; si el contenido encoge y el navegador recoloca, seguimos en el fondo
          if (atBottom) pinned.current = true;
          else if (l.scrollTop < lastTop.current - 1) pinned.current = false;
          lastTop.current = l.scrollTop;
        }}
        className={`flex-1 overflow-y-auto px-4 pb-4 sm:px-6 pt-14`}
      >
        <div ref={contentRef} className="flex min-h-full flex-col gap-4">
        {msgs.length === 0 && (
          <ChatEmptyState
            key={active ?? "nuevo"}
            className="m-auto"
            logo="/static/logo.jpg"
            title="¿Qué hacemos hoy?"
          />
        )}

        <AnimatePresence initial={false}>
          {msgs.map((m) => (
            <motion.div
              key={m.id}
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: "spring", bounce: 0.2, duration: 0.45 }}
              className={m.role === "user" ? "max-w-[78%] self-end" : "w-full max-w-[86%] self-start"}
            >
              <AiMessageBubble
                role={m.role === "user" ? "user" : "assistant"}
                content={m.text}
                isStreaming={!!m.streaming && !!m.text}
                bubbleClassName={
                  m.role === "user"
                    ? "rounded-[20px_6px_20px_20px] bg-gradient-to-br from-red-700 to-red-900 px-[18px] py-3 text-white shadow-[0_2px_14px_rgba(220,38,38,0.18)]"
                    : `rounded-[6px_20px_20px_20px] border bg-[#121212]/90 px-[18px] py-3 text-neutral-200 ${m.error ? "border-red-900/70" : "border-neutral-800"}`
                }
                footer={
                  m.meta && (
                    <div className="px-1.5 pt-1 text-[10px] tabular-nums text-neutral-600">
                      {m.meta} · {m.mode === "direct" ? "35B directo" : m.mode === "claude" ? "Claude Haiku" : "Hermes"}
                    </div>
                  )
                }
              >
                {m.role === "user" ? undefined : (
                  <>
                    {(m.think || m.streaming) && <ThinkingReasoning text={m.think || ""} active={!!m.streaming} hasAnswer={!!m.text} />}
                    {m.text && <Markdown text={m.text} />}
                  </>
                )}
              </AiMessageBubble>
            </motion.div>
          ))}
        </AnimatePresence>
        </div>
      </div>

      {/* Esfera de voz */}
      <AnimatePresence>
        {orb.on && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className={`absolute inset-0 z-50 flex flex-col items-center gap-8 bg-[#0a0a0a]/95 backdrop-blur-xl ${prefs.voiceVisual === "avatar" ? "justify-end pb-10" : "justify-center"}`}
          >
            {prefs.voiceVisual === "avatar" ? (
              <Suspense fallback={null}>
                <Avatar3D
                  className="absolute inset-0 -z-10"
                  framing="bust"
                  state={AVATAR_STATES.includes(orb.state as AvatarState) ? (orb.state as AvatarState) : "idle"}
                  mouth={() => outLevel.current()}
                  tracking={prefs.avatarCamera}
                  onCamera={(st, e) => st === "error" && (toast.error(`Cámara: ${e}`), setPrefs({ avatarCamera: false }))}
                />
              </Suspense>
            ) : null}
            {prefs.voiceVisual === "avatar" && <div className="pointer-events-none absolute inset-x-0 bottom-0 -z-[5] h-72 bg-gradient-to-t from-black via-black/75 to-transparent" />}
            {prefs.voiceVisual === "avatar" ? null : (
            <ParticleOrb
              size={240}
              state={orb.state}
              ink="#ef4444"
              inputLevel={() => micLevel.current}
              outputLevel={() => outLevel.current()}
              label={`Voz: ${ORB_LABEL[orb.state] ?? orb.state}`}
            />
            )}
            <div className={`text-sm font-semibold tracking-wide text-neutral-300 ${orb.state === "thinking" ? "shimmer" : ""}`}>
              {ORB_LABEL[orb.state] ?? ""}
            </div>
            <div
              className={`min-h-5 max-w-md text-center ${orb.state === "thinking" && generating ? "line-clamp-3 font-mono text-[11.5px] leading-relaxed text-neutral-600" : "text-[13px] text-neutral-500"}`}
            >
              {orb.text}
            </div>
<div className="flex gap-2">
              {recording && (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="rounded-full border border-red-900 bg-red-950/60 px-8 py-3 text-[13px] font-semibold text-red-200 transition hover:scale-[1.03] hover:bg-red-900 hover:text-white"
                >
                  Listo
                </button>
              )}
              {prefs.voiceVisual === "avatar" && (
                <button
                  type="button"
                  onClick={() => setPrefs({ avatarCamera: !prefs.avatarCamera })}
                  className={`rounded-full border px-5 py-3 text-[13px] font-semibold transition hover:scale-[1.03] ${
                    prefs.avatarCamera ? "border-red-800 bg-red-950/60 text-red-200" : "border-neutral-800 bg-[#1e1e1e] text-neutral-500 hover:text-white"
                  }`}
                  title="Que te imite con la cámara"
                >
                  {prefs.avatarCamera ? "Cámara ✓" : "Cámara"}
                </button>
              )}
              <button
                type="button"
                onClick={stopVoice}
                className="rounded-full border border-neutral-800 bg-[#1e1e1e] px-8 py-3 text-[13px] font-semibold text-neutral-500 transition hover:scale-[1.03] hover:border-red-600 hover:bg-red-900 hover:text-white"
              >
                Terminar
              </button>
            </div>
            <p className="text-[11px] text-neutral-700">Micro = conversación · mantén Espacio para dictar</p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Barra del prompt: mismo diseño que antes */}
      <div className="input-wrapper">
        <div className="relative w-full max-w-[560px]">
          <AnimatedMenu
            open={menu === "ws"}
            onClose={() => setMenu(null)}
            anchorRef={wsBtn}
            title="Carpeta de trabajo"
            items={[{ value: "", label: "Sin carpeta", hint: "Chat suelto", icon: <Folder className="h-4 w-4" /> }, ...workspaces.map((w) => ({ value: w, label: baseName(w), hint: w, icon: <FolderOpen className="h-4 w-4" /> }))]}
            value={draftWs ?? ""}
            onSelect={(v) => {
              setDraftWs(v || null);
              setMenu(null);
              taRef.current?.focus();
            }}
            className="left-2"
          />
          <AnimatedMenu
            open={menu === "model"}
            onClose={() => setMenu(null)}
            anchorRef={modelBtn}
            title="Modelo"
            items={MODELS}
            value={prefs.mode}
            onSelect={(v) => {
              setPrefs({ mode: v });
              setMenu(null);
              taRef.current?.focus();
            }}
            className="left-2"
          />
          <AnimatedMenu
            open={menu === "effort"}
            onClose={() => setMenu(null)}
            anchorRef={effortBtn}
            title="Razonamiento"
            items={EFFORTS.map((e) => ({ ...e, icon: <Bars n={EFFORT_LEVEL[e.value] + 1} /> }))}
            value={prefs.effort}
            onSelect={(v) => {
              setPrefs({ effort: v });
              setMenu(null);
              taRef.current?.focus();
            }}
            className="left-36"
          />
          <LiquidGlass
            ref={boxRef}
            variant="frosted"
            className={`prompt-box mx-auto ${expanded ? "expanded" : ""} ${recording ? "recording" : ""} ${menu ? "menu-open" : ""}`}
          >
            <BorderBeam active={generating} />
            <span className="prompt-placeholder" onClick={expand}>
              Pregunta algo...
            </span>
            <textarea
              ref={taRef}
              className="prompt-textarea"
              rows={1}
              placeholder="Pregunta algo..."
              value={text}
              onFocus={() => setExpanded(true)}
              onBlur={maybeCollapse}
              onChange={(e) => {
                setText(e.target.value);
                e.target.style.height = "68px";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && prefs.enterSends) {
                  e.preventDefault();
                  send(text);
                }
                if (e.key === "Escape" && !menu) taRef.current?.blur();
              }}
            />
            <div className="prompt-actions">
              {/* onMouseDown sin foco: el texto no pierde el foco y la barra no se pliega */}
              <button type="button" className="model-btn" title="Adjuntar archivo (o arrástralo al chat)" onMouseDown={(e) => e.preventDefault()} onClick={() => fileRef.current?.click()}>
                <Paperclip className="h-3.5 w-3.5" />
              </button>
              <input
                ref={fileRef}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  // el selector de archivos tampoco da la ruta: se busca en el disco como al soltar
                  const files = Array.from(e.target.files ?? []);
                  if (files.length) attach(resolveDrop({ uris: [], items: files.map((f) => ({ file: f, dir: false, name: f.name })) }));
                  e.target.value = "";
                }}
              />
              {!active && workspaces.length > 0 && (
                <button
                  ref={wsBtn}
                  type="button"
                  className={`model-btn ${menu === "ws" ? "on" : ""}`}
                  title="Carpeta de trabajo del chat nuevo"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setMenu(menu === "ws" ? null : "ws")}
                >
                  {draftWs ? <FolderOpen className="h-3.5 w-3.5 text-red-500" /> : <Folder className="h-3.5 w-3.5" />}
                  <span className="max-w-[110px] truncate">{draftWs ? baseName(draftWs) : "Sin carpeta"}</span>
                </button>
              )}
              <button
                ref={modelBtn}
                type="button"
                className={`model-btn ${menu === "model" ? "on" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setMenu(menu === "model" ? null : "model")}
              >
                <span className={`model-dot ${prefs.mode === "direct" ? "direct" : ""}`} />
                <span>{model.label.split(" · ")[0]}</span>
              </button>
              <button
                ref={effortBtn}
                type="button"
                className={`effort-btn ${menu === "effort" ? "on" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setMenu(menu === "effort" ? null : "effort")}
              >
                <span className="effort-bars">
                  <span style={{ height: 5 }} />
                  <span style={{ height: 9, opacity: level >= 1 ? 1 : 0.3 }} />
                  <span style={{ height: 13, opacity: level >= 2 ? 1 : 0.3 }} />
                </span>
                <span>{effort.label}</span>
              </button>
            </div>
            <div ref={inBars} className={`input-audio-bars ${recording ? "active" : ""}`}>
              <span /><span /><span /><span /><span />
            </div>
            <button type="button" className="action-btn" onMouseDown={(e) => e.preventDefault()} onClick={onAction}>
              <span className={icon("mic")}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="2" width="6" height="11" rx="3" /><path d="M5 10v1a7 7 0 0014 0v-1" /><line x1="12" y1="19" x2="12" y2="22" /></svg>
              </span>
              <span className={icon("send")}>
                <svg width="12" height="12" viewBox="0 0 14 14" fill="none"><path d="M7 12V2M7 2L2.5 6.5M7 2L11.5 6.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>
              <span className={icon("stop")}>
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" fill="currentColor" /></svg>
              </span>
            </button>
          </LiquidGlass>
        </div>
      </div>
      </div>
    </section>
  );
}
