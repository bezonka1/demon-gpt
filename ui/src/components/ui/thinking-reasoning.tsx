// Adaptado del "Thinking Reasoning" (@kvnkld): etiqueta con brillo mientras piensa, el razonamiento
// entra frase a frase con difuminado arriba/abajo y al terminar se pliega en "Pensó durante Ns".
// Aquí con datos reales: texto en streaming + pasos de herramientas de Hermes (líneas ⟦tool⟧emoji\ttool\tlabel; el emoji del servidor se ignora: icono propio).
import { useEffect, useMemo, useRef, useState } from "react";
import { Bot, Brain, Cpu, FilePen, FileText, FolderSearch, Globe, Image, ListChecks, MousePointerClick, Puzzle, Search, Sparkles, SquareTerminal, Wrench, type LucideIcon } from "lucide-react";

const TOOL_MARK = "⟦tool⟧";
const MAX_H = 200; // crece con el contenido hasta aquí; después hace scroll
const FADE = 18;

type Item = { kind: "text"; text: string } | { kind: "tool"; tool: string; label: string };

function parse(text: string): Item[] {
  const items: Item[] = [];
  let buf: string[] = [];
  const flush = () => {
    // párrafos separados por línea en blanco
    for (const p of buf.join("\n").split(/\n\s*\n/)) if (p.trim()) items.push({ kind: "text", text: p.trim() });
    buf = [];
  };
  for (const line of text.split("\n")) {
    if (line.startsWith(TOOL_MARK)) {
      flush();
      const [, tool, label] = line.slice(TOOL_MARK.length).split("\t");
      items.push({ kind: "tool", tool: tool || "", label: label || tool || "" });
    } else buf.push(line);
  }
  flush();
  return items;
}

// icono por herramienta de Hermes (sin emojis); lo que no esté aquí: llave inglesa, o pieza si es de un MCP
const TOOL_ICONS: [RegExp, LucideIcon][] = [
  [/^terminal|shell|exec_command/, SquareTerminal],
  [/^browser|cdp/, MousePointerClick],
  [/web_search|search_web|^search/, Search],
  [/web_extract|fetch|web_read|crawl/, Globe],
  [/read_file|view_file|file_read/, FileText],
  [/write_file|patch|edit|file_write/, FilePen],
  [/list_dir|glob|find_files|grep/, FolderSearch],
  [/process/, Cpu],
  [/skill/, Sparkles],
  [/delegate|subagent/, Bot],
  [/memory|session_search/, Brain],
  [/todo/, ListChecks],
  [/image|vision/, Image],
  [/^mcp_/, Puzzle],
];
const toolIcon = (t: string) => TOOL_ICONS.find(([re]) => re.test(t))?.[1] ?? Wrench;

const TOOL_NAMES: Record<string, string> = { terminal: "Terminal", web_search: "Búsqueda web", web_extract: "Leer web", read_file: "Leer archivo", write_file: "Escribir archivo", patch: "Editar archivo", browser_exec: "Navegador", browser_cdp: "Navegador", process_manage: "Procesos", skill_view: "Skill", delegate_task: "Subagente" };
const toolName = (t: string) => TOOL_NAMES[t] ?? t.replace(/^mcp_/, "").replace(/_/g, " ");

export function ThinkingReasoning({ text, active, hasAnswer }: { text: string; active: boolean; hasAnswer: boolean }) {
  const items = useMemo(() => parse(text), [text]);
  const thinking = active && !hasAnswer; // en cuanto llega la respuesta, el razonamiento se da por terminado
  const [open, setOpen] = useState(false);
  const [fade, setFade] = useState({ top: false, bottom: false });
  const viewRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<HTMLDivElement>(null);
  const [contentH, setContentH] = useState(0);

  // cronómetro: solo para lo que se piensa en esta pantalla (en el historial no hay tiempos)
  const t0 = useRef<number | null>(thinking ? performance.now() : null);
  const [secs, setSecs] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (!thinking) {
      if (t0.current != null && secs == null) setSecs(Math.max(1, Math.round((performance.now() - t0.current) / 1000)));
      return;
    }
    t0.current ??= performance.now();
    const id = setInterval(() => setNow(performance.now()), 1000);
    return () => clearInterval(id);
  }, [thinking]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (streamRef.current) setContentH(streamRef.current.scrollHeight);
  }, [items]);

  const expanded = thinking || open;
  const capped = contentH > MAX_H;
  const viewH = Math.min(contentH, MAX_H);
  // pensando: sigue lo último solo si estás abajo; si subes con la rueda para leer, se queda donde lo dejaste
  const pinned = useRef(true);
  useEffect(() => {
    const v = viewRef.current;
    if (v && thinking && pinned.current) v.scrollTop = v.scrollHeight;
  }, [items, thinking]);
  const onScroll = () => {
    const v = viewRef.current;
    if (!v) return;
    pinned.current = v.scrollTop + v.clientHeight >= v.scrollHeight - 4;
    setFade({ top: v.scrollTop > 1, bottom: v.scrollTop + v.clientHeight < v.scrollHeight - 1 });
  };
  const showTop = thinking && pinned.current ? capped : fade.top;
  const showBottom = thinking && pinned.current ? false : fade.bottom;
  const mask = capped
    ? `linear-gradient(to bottom, transparent 0, #000 ${showTop ? FADE : 0}px, #000 calc(100% - ${showBottom ? FADE : 0}px), transparent 100%)`
    : "none";

  const tools = items.filter((i) => i.kind === "tool").length;
  const elapsed = thinking && t0.current != null ? Math.max(0, Math.round((now - t0.current) / 1000)) : null;
  if (!thinking && !items.length) return null;

  return (
    <div className="trr-root">
      <button
        type="button"
        className={`trr-header ${thinking ? "" : "trr-clickable"}`}
        aria-expanded={expanded}
        onClick={thinking ? undefined : () => {
          setOpen((o) => !o);
          requestAnimationFrame(() => viewRef.current && (viewRef.current.scrollTop = 0, onScroll()));
        }}
      >
        <span className={`trr-dot ${thinking ? "on" : ""}`} />
        {thinking ? (
          <span className="trr-label trr-shimmer">{tools ? "Trabajando…" : "Pensando…"}</span>
        ) : (
          <span className="trr-label">
            <span className="trr-verb">{secs != null ? "Pensó" : "Razonamiento"}</span>
            {secs != null && ` durante ${secs} s`}
          </span>
        )}
        {(tools > 0 || elapsed != null) && (
          <span className="trr-meta">
            {elapsed != null && `${elapsed} s`}
            {elapsed != null && tools > 0 && " · "}
            {tools > 0 && `${tools} ${tools === 1 ? "paso" : "pasos"}`}
          </span>
        )}
        {!thinking && (
          <svg className="trr-chevron" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
            <path d="m4.5 15.75 7.5-7.5 7.5 7.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>

      <div className={`trr-collapsible ${expanded ? "" : "trr-collapsed"}`}>
        <div className="trr-inner">
          <div
            ref={viewRef}
            className="trr-viewport trr-scroll"
            style={{ height: viewH ? `${viewH}px` : undefined, WebkitMaskImage: mask, maskImage: mask }}
            onScroll={onScroll}
            onWheel={(e) => e.stopPropagation()}
          >
            <div ref={streamRef} className="trr-stream">
              {items.length === 0 && <p className="trr-sentence">…</p>}
              {items.map((it, i) =>
                it.kind === "text" ? (
                  <p key={i} className="trr-sentence">{it.text}</p>
                ) : (
                  <div key={i} className={`trr-step ${thinking && i === items.length - 1 ? "running" : ""}`}>
                    <span className="trr-step-icon">{(() => { const I = toolIcon(it.tool); return <I className="size-3.5" strokeWidth={1.75} />; })()}</span>
                    <span className="trr-step-tool">{toolName(it.tool)}</span>
                    {it.label && it.label !== it.tool && <code className="trr-step-label">{it.label}</code>}
                  </div>
                ),
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ThinkingReasoning;
