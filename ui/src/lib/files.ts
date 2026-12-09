// Archivos y carpetas que se sueltan en la app. El navegador no da su ruta (solo nombre, tamaño y fecha),
// así que el servidor la busca en el disco (/api/locate): el agente trabaja con el original, junto a sus DLL.
// Si no aparece (viene de otra web, del móvil…), se sube tal cual a data/uploads y se usa esa copia.

type Dropped = { file: File | null; dir: boolean; name: string };

/** Lo soltado, leído en el mismo evento (después el navegador vacía el DataTransfer). */
export function readDrop(dt: DataTransfer): { uris: string[]; items: Dropped[] } {
  const uris = dt
    .getData("text/uri-list")
    .split(/\r?\n/)
    .filter((l) => l.startsWith("file://"))
    .map((u) => decodeURIComponent(new URL(u).pathname));
  const items = Array.from(dt.items)
    .filter((i) => i.kind === "file")
    .map((i) => {
      const entry = i.webkitGetAsEntry?.();
      const file = i.getAsFile();
      return { file, dir: !!entry?.isDirectory, name: entry?.name ?? file?.name ?? "" };
    });
  return { uris, items };
}

async function locate(d: Dropped): Promise<string[]> {
  const body = d.dir ? { name: d.name, dir: true } : { name: d.name, size: d.file?.size, mtime: d.file?.lastModified };
  const r = await fetch("/api/locate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return r.ok ? (await r.json()).paths : [];
}

export async function uploadFile(f: File): Promise<string> {
  const r = await fetch(`/api/upload?name=${encodeURIComponent(f.name)}`, { method: "POST", body: f });
  if (!r.ok) throw new Error(`${f.name}: HTTP ${r.status}`);
  return (await r.json()).path;
}

/** Rutas de lo soltado. `notes` explica lo que no salió exacto (copias, carpetas repetidas). */
export async function resolveDrop({ uris, items }: ReturnType<typeof readDrop>, onlyDirs = false) {
  if (uris.length) return { paths: uris, notes: [] as string[] };
  const paths: string[] = [];
  const notes: string[] = [];
  for (const d of items) {
    if (onlyDirs && !d.dir) {
      notes.push(`${d.name} no es una carpeta`);
      continue;
    }
    const found = await locate(d);
    if (found.length) {
      paths.push(found[0]);
      if (found.length > 1) notes.push(`Hay varias "${d.name}"; usé ${found[0]}`);
    } else if (d.dir) notes.push(`No encontré la carpeta "${d.name}": escribe su ruta`);
    else if (d.file) {
      paths.push(await uploadFile(d.file));
      notes.push(`${d.name} no está en el disco de este PC: usé una copia subida`);
    }
  }
  return { paths, notes };
}

/** Rutas listas para el mensaje: entre comillas si tienen espacios. */
export const quotePaths = (paths: string[]) => paths.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(" ");

export const isFileDrag = (e: React.DragEvent) => e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes("text/uri-list");

/** Añade o quita una carpeta de trabajo; devuelve el error del servidor en español si falla. */
export async function setWorkspace(action: "add" | "remove", path: string) {
  const r = await fetch("/api/workspaces", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, path }) });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail ?? `HTTP ${r.status}`);
}

export const baseName = (p: string) => p.replace(/\/+$/, "").split("/").pop() || p;
