// Navegador del agente dentro de la app (como el de Claude): imagen en vivo del Brave del agente por CDP,
// tomar el control (ratón y teclado), barra de URL, pestañas y consola para ejecutar scripts en la página.
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Eye, Globe, Hand, Plus, RotateCw, SquareTerminal, X } from "lucide-react";
import { getJSON, postJSON } from "@/lib/api";
import { GlowCard } from "@/components/ui/spotlight-card";

type Tab = { id: string; title: string; url: string; type: string };
type Meta = { deviceWidth: number; deviceHeight: number };
type Line = { id: number; kind: "in" | "out" | "err"; text: string };
const CDP = "ws://127.0.0.1:9222/devtools/page/";
const KEYS: Record<string, number> = {
  Enter: 13, Backspace: 8, Tab: 9, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
  Delete: 46, Home: 36, End: 35, PageUp: 33, PageDown: 34,
};
let seq = 0;

// Cliente CDP mínimo: comandos con respuesta y eventos.
class Cdp {
  ws: WebSocket;
  private id = 0;
  private pend = new Map<number, (r: any) => void>();
  constructor(url: string, onEvent: (method: string, params: any) => void, onClose: () => void) {
    this.ws = new WebSocket(url);
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id) {
        this.pend.get(m.id)?.(m.error ? { __error: m.error.message } : m.result);
        this.pend.delete(m.id);
      } else if (m.method) onEvent(m.method, m.params);
    };
    this.ws.onclose = onClose;
  }
  ready() {
    return new Promise<void>((ok, fail) => {
      if (this.ws.readyState === WebSocket.OPEN) return ok();
      this.ws.onopen = () => ok();
      this.ws.onerror = () => fail(new Error("no conecta"));
    });
  }
  send(method: string, params: object = {}) {
    return new Promise<any>((ok) => {
      if (this.ws.readyState !== WebSocket.OPEN) return ok({ __error: "desconectado" });
      const id = ++this.id;
      this.pend.set(id, ok);
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    this.ws.onclose = null;
    this.ws.close();
  }
}

const mods = (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) =>
  (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0);

export function BrowserView() {
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [status, setStatus] = useState<"conectando" | "en vivo" | "desconectado" | "apagado">("conectando");
  const [url, setUrl] = useState("");
  const [editingUrl, setEditingUrl] = useState(false);
  const [control, setControl] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [script, setScript] = useState("");
  const imgRef = useRef<HTMLImageElement>(null);
  const meta = useRef<Meta | null>(null);
  const cdp = useRef<Cdp | null>(null);
  const known = useRef(new Set<string>());
  const moveRaf = useRef(0);
  const outRef = useRef<HTMLDivElement>(null);

  // pestañas del navegador del agente; si el agente abre una nueva, la seguimos
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const list = (await getJSON<Tab[]>("/api/browser/tabs")).filter((t) => t.type === "page");
        if (!alive) return;
        const fresh = known.current.size ? list.find((t) => !known.current.has(t.id)) : undefined;
        list.forEach((t) => known.current.add(t.id));
        setTabs(list);
        setActive((a) =>
          fresh ? fresh.id : a && list.some((t) => t.id === a) ? a : (list.find((t) => t.url !== "about:blank") ?? list[0])?.id ?? null,
        );
      } catch {
        if (alive) setStatus("apagado");
      }
    };
    tick();
    const iv = setInterval(tick, 1500);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, []);

  // conexión en vivo a la pestaña activa
  useEffect(() => {
    if (!active) return;
    setStatus("conectando");
    setHasFrame(false);
    const c = new Cdp(
      CDP + active,
      (method, p) => {
        if (method === "Page.screencastFrame") {
          meta.current = p.metadata;
          if (imgRef.current) imgRef.current.src = `data:image/jpeg;base64,${p.data}`;
          setHasFrame(true);
          c.send("Page.screencastFrameAck", { sessionId: p.sessionId });
        } else if (method === "Page.frameNavigated" && !p.frame.parentId) setUrl(p.frame.url);
      },
      () => setStatus("desconectado"),
    );
    cdp.current = c;
    (async () => {
      try {
        await c.ready();
        await c.send("Page.enable");
        const h = await c.send("Runtime.evaluate", { expression: "location.href", returnByValue: true });
        setUrl(h?.result?.value ?? "");
        await c.send("Page.bringToFront"); // Chromium no pinta las pestañas de fondo: sin esto no llegan fotogramas
        await c.send("Page.startScreencast", { format: "jpeg", quality: 72, maxWidth: 1600, maxHeight: 1000 });
        setStatus("en vivo");
      } catch {
        setStatus("desconectado");
      }
    })();
    return () => {
      c.send("Page.stopScreencast");
      c.close();
      cdp.current = null;
    };
  }, [active]);

  useEffect(() => {
    outRef.current?.scrollTo({ top: outRef.current.scrollHeight });
  }, [lines]);

  // coordenadas de la imagen → píxeles de la página
  const toPage = (e: { clientX: number; clientY: number }) => {
    const img = imgRef.current;
    const m = meta.current;
    if (!img || !m) return null;
    const r = img.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * m.deviceWidth, y: ((e.clientY - r.top) / r.height) * m.deviceHeight };
  };
  type Pointer = Pick<React.MouseEvent, "clientX" | "clientY" | "button" | "buttons" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;
  const mouse = (type: string, e: Pointer, extra: object = {}) => {
    if (!control) return;
    const p = toPage(e);
    if (!p) return;
    cdp.current?.send("Input.dispatchMouseEvent", {
      type, ...p, modifiers: mods(e), button: e.button === 2 ? "right" : "left", buttons: e.buttons,
      clickCount: type === "mouseMoved" ? 0 : 1, ...extra,
    });
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!control) return;
    e.preventDefault();
    e.stopPropagation(); // que no llegue al Espacio-para-dictar del chat
    const c = cdp.current;
    if (!c) return;
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) return void c.send("Input.insertText", { text: e.key });
    const vk = KEYS[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase().charCodeAt(0) : 0);
    if (!vk) return;
    const base = { key: e.key, code: e.code, windowsVirtualKeyCode: vk, modifiers: mods(e) };
    c.send("Input.dispatchKeyEvent", { type: "keyDown", ...base, ...(e.key === "Enter" ? { text: "\r" } : {}) });
    c.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  };

  const go = (raw: string) => {
    let t = raw.trim();
    if (!t) return;
    if (!/^https?:\/\//i.test(t)) t = /\s/.test(t) || !t.includes(".") ? `https://duckduckgo.com/?q=${encodeURIComponent(t)}` : `https://${t}`;
    cdp.current?.send("Page.navigate", { url: t });
    setEditingUrl(false);
  };
  const newTab = async () => {
    const t = await postJSON<Tab>("/api/browser/open", { url: "about:blank" });
    known.current.add(t.id);
    setActive(t.id);
    setEditingUrl(true);
  };
  const closeTab = (id: string) => postJSON("/api/browser/close", { id }).catch(() => {});

  const add = (kind: Line["kind"], text: string) => setLines((l) => [...l.slice(-200), { id: ++seq, kind, text }]);
  const runScript = async () => {
    const code = script.trim();
    if (!code || !cdp.current) return;
    add("in", code);
    setScript("");
    const r = await cdp.current.send("Runtime.evaluate", { expression: code, returnByValue: true, awaitPromise: true, replMode: true, userGesture: true });
    if (r?.__error) return add("err", r.__error);
    if (r.exceptionDetails) return add("err", r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    const v = r.result;
    add("out", v.value !== undefined ? (typeof v.value === "string" ? v.value : JSON.stringify(v.value, null, 2)) : v.description ?? v.type);
  };

  const dot = { "en vivo": "bg-green-500", conectando: "bg-amber-500 animate-pulse", desconectado: "bg-neutral-600", apagado: "bg-red-600" }[status];

  return (
    <section className="flex h-full flex-col items-center overflow-hidden px-6 pb-6 pt-4">
      <GlowCard className="flex h-full w-full max-w-6xl flex-col overflow-hidden !p-0">
        {/* pestañas */}
        <div className="relative z-10 flex items-center gap-2 border-b border-neutral-800/80 px-3 pt-2">
          <div className="mr-1 flex gap-1.5 pb-2">
            <span className="h-3 w-3 rounded-full bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.6)]" />
            <span className="h-3 w-3 rounded-full bg-neutral-700" />
            <span className="h-3 w-3 rounded-full bg-neutral-800" />
          </div>
          <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActive(t.id)}
                className={`group flex max-w-[200px] shrink-0 items-center gap-2 rounded-t-lg border border-b-0 px-3 py-1.5 text-xs transition ${
                  t.id === active ? "border-neutral-700 bg-[#161616] text-neutral-100" : "border-transparent text-neutral-500 hover:text-neutral-300"
                }`}
              >
                <Globe className="h-3 w-3 shrink-0 text-red-500" />
                <span className="truncate">{t.title || t.url || "Nueva pestaña"}</span>
                <X
                  className="h-3 w-3 shrink-0 opacity-0 transition hover:text-red-400 group-hover:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(t.id);
                  }}
                />
              </button>
            ))}
          </div>
          <button type="button" title="Nueva pestaña" onClick={newTab} className="mb-1.5 rounded-md p-1.5 text-neutral-500 transition hover:bg-white/5 hover:text-neutral-200">
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {/* barra de navegación */}
        <div className="relative z-10 flex items-center gap-1.5 border-b border-neutral-800/80 bg-[#121212]/80 px-3 py-2">
          {[
            { icon: ArrowLeft, title: "Atrás", fn: () => cdp.current?.send("Runtime.evaluate", { expression: "history.back()" }) },
            { icon: ArrowRight, title: "Adelante", fn: () => cdp.current?.send("Runtime.evaluate", { expression: "history.forward()" }) },
            { icon: RotateCw, title: "Recargar", fn: () => cdp.current?.send("Page.reload") },
          ].map(({ icon: I, title, fn }) => (
            <button key={title} type="button" title={title} onClick={fn} className="rounded-md p-1.5 text-neutral-500 transition hover:bg-white/5 hover:text-neutral-200">
              <I className="h-4 w-4" />
            </button>
          ))}
          <form
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-neutral-800 bg-black/40 px-3 py-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              go(url);
            }}
          >
            <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} title={status} />
            <input
              value={url}
              onFocus={(e) => {
                setEditingUrl(true);
                e.target.select();
              }}
              onBlur={() => setEditingUrl(false)}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Escribe una URL o una búsqueda…"
              autoFocus={editingUrl}
              className="min-w-0 flex-1 bg-transparent font-mono text-xs text-neutral-200 outline-none placeholder:text-neutral-600"
            />
          </form>
          <button
            type="button"
            onClick={() => setControl((c) => !c)}
            title={control ? "Volver a solo mirar" : "Usar tú el navegador (clics, scroll y teclado)"}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              control ? "border-red-700 bg-red-900/60 text-white" : "border-neutral-800 text-neutral-400 hover:border-red-900 hover:text-white"
            }`}
          >
            {control ? <Hand className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {control ? "Tienes el control" : "Tomar el control"}
          </button>
          <button
            type="button"
            title="Consola de scripts"
            onClick={() => setConsoleOpen((o) => !o)}
            className={`rounded-md p-1.5 transition hover:bg-white/5 ${consoleOpen ? "text-red-400" : "text-neutral-500 hover:text-neutral-200"}`}
          >
            <SquareTerminal className="h-4 w-4" />
          </button>
        </div>

        {/* pantalla */}
        <div
          tabIndex={0}
          onKeyDown={onKey}
          className={`relative z-10 flex min-h-0 flex-1 items-center justify-center bg-black outline-none ${control ? "ring-1 ring-inset ring-red-700/60" : ""}`}
        >
          <img
            ref={imgRef}
            alt=""
            draggable={false}
            onMouseDown={(e) => {
              (e.currentTarget.parentElement as HTMLElement).focus();
              mouse("mousePressed", e);
            }}
            onMouseUp={(e) => mouse("mouseReleased", e)}
            onMouseMove={(e) => {
              if (!control || moveRaf.current) return;
              const { clientX, clientY, button, buttons, altKey, ctrlKey, metaKey, shiftKey } = e;
              moveRaf.current = requestAnimationFrame(() => {
                moveRaf.current = 0;
                mouse("mouseMoved", { clientX, clientY, button, buttons, altKey, ctrlKey, metaKey, shiftKey });
              });
            }}
            onWheel={(e) => mouse("mouseWheel", e, { deltaX: e.deltaX, deltaY: e.deltaY })}
            onContextMenu={(e) => control && e.preventDefault()}
            className={`max-h-full max-w-full select-none ${hasFrame ? "" : "hidden"} ${control ? "cursor-default" : "cursor-not-allowed"}`}
          />
          {!hasFrame && (
            <div className="flex flex-col items-center gap-2 text-center font-sans text-sm text-neutral-500">
              <Globe className="h-8 w-8 text-red-900" />
              {status === "apagado" ? (
                <>
                  <p>El navegador del agente está apagado.</p>
                  <p className="text-xs text-neutral-600">Se enciende junto con Hermes (al abrir Demon GPT con el modelo).</p>
                </>
              ) : (
                <p className="shimmer">Conectando con el navegador del agente…</p>
              )}
            </div>
          )}
          {hasFrame && !control && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-neutral-800 bg-black/70 px-3 py-1 text-[11px] text-neutral-400 backdrop-blur">
              Mirando al agente · pulsa «Tomar el control» para usarlo tú
            </div>
          )}
        </div>

        {/* consola de scripts */}
        <AnimatePresence initial={false}>
          {consoleOpen && (
            <motion.div
              initial={{ height: 0 }}
              animate={{ height: 200 }}
              exit={{ height: 0 }}
              transition={{ duration: 0.2 }}
              className="relative z-10 flex flex-col overflow-hidden border-t border-neutral-800/80 bg-[#0c0c0c]"
            >
              <div ref={outRef} className="flex-1 overflow-y-auto px-4 py-2 font-mono text-[12px]">
                {lines.length === 0 && <p className="text-neutral-600">JavaScript en la página abierta. Ej.: document.title · [...document.links].map(a =&gt; a.href)</p>}
                {lines.map((l) => (
                  <pre
                    key={l.id}
                    className={`whitespace-pre-wrap break-all ${l.kind === "in" ? "text-red-400" : l.kind === "err" ? "text-red-500" : "text-neutral-300"}`}
                  >
                    {l.kind === "in" ? "› " : ""}
                    {l.text}
                  </pre>
                ))}
              </div>
              <form
                className="flex items-center gap-2 border-t border-neutral-900 px-4 py-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  runScript();
                }}
              >
                <span className="font-mono text-sm font-bold text-red-500">›</span>
                <input
                  value={script}
                  onChange={(e) => setScript(e.target.value)}
                  placeholder="Escribe JavaScript y pulsa Enter…"
                  className="flex-1 bg-transparent font-mono text-[12px] text-neutral-100 outline-none placeholder:text-neutral-600"
                />
              </form>
            </motion.div>
          )}
        </AnimatePresence>
      </GlowCard>
    </section>
  );
}
