// Barra lateral del chat sobre Adaptado: "Glass Sidebar" (@deepraj21): panel flotante de cristal, burbuja que se
// desliza al chat abierto y modo plegado a iconos. Dentro: Nuevo chat, espacios de trabajo (carpetas con sus
// chats) y chats sueltos por fecha. Soltar una carpeta encima la añade.
import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Folder, FolderOpen, FolderPlus, MessageSquare, PanelLeftClose, Plus, SquarePen, Trash2, X } from "lucide-react";
import { toast } from "@/components/Toast";
import { GlassSidebar, GlassSidebarGroup, GlassSidebarHeader, GlassSidebarItem, GlassSidebarToggle } from "@/components/ui/glass-sidebar";
import { baseName, isFileDrag, readDrop, resolveDrop, setWorkspace } from "@/lib/files";
import { cn } from "@/lib/utils";

export type ChatMeta = { id: string; title: string; workspace: string | null; updated: number; busy: boolean };

function ago(ms: number) {
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return "ahora";
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
}

function dayGroup(ms: number) {
  const day = 86_400_000;
  const today = new Date().setHours(0, 0, 0, 0);
  if (ms >= today) return "Hoy";
  if (ms >= today - day) return "Ayer";
  if (ms >= today - 7 * day) return "Esta semana";
  return "Antes";
}

type Props = {
  chats: ChatMeta[];
  workspaces: string[];
  active: string | null;
  draftWs: string | null;
  canEdit: boolean; // desde el móvil no se añaden carpetas
  onOpen: (id: string) => void;
  onNew: (workspace: string | null) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
};

const actionBtn = "grid size-6 place-items-center rounded-md text-white/50 transition hover:bg-white/10 hover:text-white active:scale-90 [&_svg]:!size-3.5";
const rise = (i: number) => ({ initial: { opacity: 0, x: -10 }, animate: { opacity: 1, x: 0 }, transition: { type: "spring" as const, stiffness: 400, damping: 32, delay: 0.04 + i * 0.04 } });

export function ChatSidebar({ chats, workspaces, active, draftWs, canEdit, onOpen, onNew, onDelete, onClose }: Props) {
  const [collapsed, setCollapsedState] = useState(() => localStorage.getItem("demon.side.mini") === "1");
  const setCollapsed = (v: boolean) => {
    setCollapsedState(v);
    localStorage.setItem("demon.side.mini", v ? "1" : "0");
  };
  const [open, setOpen] = useState<Record<string, boolean>>(() => JSON.parse(localStorage.getItem("demon.ws.open") || "{}"));
  const [adding, setAdding] = useState(false);
  const [path, setPath] = useState("");
  const [dropping, setDropping] = useState(false);
  const setFolder = (ws: string, v: boolean) => {
    const next = { ...open, [ws]: v };
    setOpen(next);
    localStorage.setItem("demon.ws.open", JSON.stringify(next));
  };

  const add = async (p: string) => {
    try {
      await setWorkspace("add", p);
      setFolder(p.replace(/\/+$/, ""), true);
      setAdding(false);
      setPath("");
    } catch (e) {
      toast.error(`${baseName(p)}: ${(e as Error).message}`);
    }
  };
  const remove = (ws: string) =>
    setWorkspace("remove", ws)
      .then(() => toast.ok(`${baseName(ws)} quitada de la lista (sus chats pasan a Chats)`))
      .catch((e) => toast.error((e as Error).message));
  const startAdding = () => {
    setCollapsed(false);
    setAdding(true);
  };

  const loose = chats.filter((c) => c.workspace === null);
  const days: string[] = [];
  for (const c of loose) if (!days.includes(dayGroup(c.updated))) days.push(dayGroup(c.updated));
  const activeWs = active ? (chats.find((c) => c.id === active)?.workspace ?? null) : draftWs;
  let n = 0; // orden de entrada escalonada

  return (
    <div
      className="relative h-full p-2 pr-0"
      onDragOver={(e) => {
        if (!canEdit || !isFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setDropping(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropping(false)}
      onDrop={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        e.stopPropagation();
        setDropping(false);
        resolveDrop(readDrop(e.dataTransfer), true).then(({ paths, notes }) => {
          paths.forEach(add);
          notes.forEach((m) => toast.error(m));
          if (!paths.length) startAdding(); // que pueda escribir la ruta
        });
      }}
    >
      <GlassSidebar collapsed={collapsed} onCollapsedChange={setCollapsed} className={cn(dropping && "ring-2 ring-red-600/70")}>
        <GlassSidebarHeader>
          <GlassSidebarToggle />
          {!collapsed && (
            <>
              <img src="/static/logo.jpg" alt="" className="size-6 rounded-full ring-1 ring-red-700/60" />
              <span className="flex-1 truncate text-[13.5px] font-semibold tracking-tight">Demon GPT</span>
              <button type="button" onClick={onClose} title="Ocultar barra" className="grid size-8 place-items-center rounded-[12px] opacity-60 transition hover:bg-white/10 hover:opacity-100">
                <PanelLeftClose className="size-4" />
              </button>
            </>
          )}
        </GlassSidebarHeader>

        <motion.div {...rise(n++)}>
          <GlassSidebarItem
            icon={<SquarePen />}
            onClick={() => onNew(draftWs)}
            className="!opacity-100 bg-gradient-to-b from-red-600/90 to-red-800/90 text-white shadow-[0_4px_18px_rgba(220,38,38,0.35),inset_0_1px_0_rgba(255,255,255,0.2)] hover:!bg-transparent hover:brightness-110"
          >
            Nuevo chat
          </GlassSidebarItem>
        </motion.div>

        <GlassSidebarGroup
          label="Espacios de trabajo"
          action={
            canEdit && (
              <button type="button" title="Añadir carpeta" onClick={() => setAdding((a) => !a)} className={actionBtn}>
                <FolderPlus />
              </button>
            )
          }
        >
          <AnimatePresence initial={false}>
            {adding && !collapsed && (
              <motion.form
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden px-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (path.trim()) add(path.trim());
                }}
              >
                <input
                  autoFocus
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
                  placeholder="~/Projects/mi-proyecto"
                  className="mb-1 h-9 w-full rounded-[12px] border border-white/10 bg-black/40 px-3 font-mono text-[12px] text-white/90 outline-none placeholder:text-white/30 focus:border-red-700/70"
                />
              </motion.form>
            )}
          </AnimatePresence>

          {workspaces.length === 0 && canEdit && !adding && (
            <motion.div {...rise(n++)}>
              <GlassSidebarItem icon={<FolderPlus />} onClick={startAdding} className="border border-dashed border-white/15">
                Añadir carpeta
              </GlassSidebarItem>
            </motion.div>
          )}

          {workspaces.map((ws) => {
            const list = chats.filter((c) => c.workspace === ws);
            const current = activeWs === ws;
            const expanded = (!!open[ws] || current) && !collapsed;
            const Icon = expanded ? FolderOpen : Folder;
            return (
              <motion.div key={ws} {...rise(n++)}>
                <GlassSidebarItem
                  icon={<Icon className={cn(current && "text-red-400")} />}
                  badge={list.length || undefined}
                  live={list.some((c) => c.busy)}
                  onClick={() => (collapsed ? (setCollapsed(false), setFolder(ws, true)) : setFolder(ws, !expanded))}
                  aria-expanded={expanded}
                  actions={
                    <>
                      <button type="button" title="Nuevo chat en esta carpeta" className={actionBtn} onClick={() => (setFolder(ws, true), onNew(ws))}>
                        <Plus />
                      </button>
                      {canEdit && (
                        <button type="button" title="Quitar de la lista (no borra nada del disco)" className={cn(actionBtn, "hover:text-red-400")} onClick={() => remove(ws)}>
                          <X />
                        </button>
                      )}
                    </>
                  }
                >
                  {baseName(ws)}
                </GlassSidebarItem>
                <AnimatePresence initial={false}>
                  {expanded && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: "spring", stiffness: 420, damping: 36 }} className="ml-[21px] overflow-hidden border-l border-white/10 pl-1.5">
                      {list.length === 0 ? (
                        <GlassSidebarItem icon={<Plus />} onClick={() => onNew(ws)} className="h-9 text-[12.5px]">
                          Empieza un chat aquí
                        </GlassSidebarItem>
                      ) : (
                        list.map((c) => (
                          <GlassSidebarItem
                            key={c.id}
                            icon={<MessageSquare className={cn(c.id === active && "text-red-400")} />}
                            active={c.id === active}
                            live={c.busy}
                            badge={c.busy ? undefined : <span className="opacity-50">{ago(c.updated)}</span>}
                            onClick={() => onOpen(c.id)}
                            className="h-9 text-[12.5px]"
                            actions={
                              !c.busy && (
                                <button type="button" title="Borrar chat" className={cn(actionBtn, "hover:text-red-400")} onClick={() => onDelete(c.id)}>
                                  <Trash2 />
                                </button>
                              )
                            }
                          >
                            {c.title}
                          </GlassSidebarItem>
                        ))
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            );
          })}
        </GlassSidebarGroup>

        {days.map((day) => (
          <GlassSidebarGroup key={day} label={day}>
            <AnimatePresence initial={true}>
              {loose
                .filter((c) => dayGroup(c.updated) === day)
                .map((c) => (
                  <motion.div key={c.id} layout {...rise(n++)} exit={{ opacity: 0, x: -14, height: 0 }}>
                    <GlassSidebarItem
                      icon={<MessageSquare className={cn(c.id === active && "text-red-400")} />}
                      active={c.id === active}
                      live={c.busy}
                      onClick={() => onOpen(c.id)}
                      actions={
                        !c.busy && (
                          <button type="button" title="Borrar chat" className={cn(actionBtn, "hover:text-red-400")} onClick={() => onDelete(c.id)}>
                            <Trash2 />
                          </button>
                        )
                      }
                    >
                      {c.title}
                    </GlassSidebarItem>
                  </motion.div>
                ))}
            </AnimatePresence>
          </GlassSidebarGroup>
        ))}
      </GlassSidebar>

      <AnimatePresence>
        {dropping && (
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            className="pointer-events-none absolute inset-3 right-1 flex flex-col items-center justify-center gap-2 rounded-[22px] border-2 border-dashed border-red-600/80 bg-red-950/50 p-3 text-center backdrop-blur-md"
          >
            <FolderPlus className="size-6 text-red-400" />
            {!collapsed && <span className="text-[13px] font-medium text-red-100">Suelta para añadir la carpeta</span>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
