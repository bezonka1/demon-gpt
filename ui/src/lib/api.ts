// Cliente del servidor de Demon GPT (:6660). /api/admin habla con Hermes (MCP, skills, ajustes).

export async function postJSON<T = any>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function getJSON<T = any>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export type AdminReply<T> = T & { ok: boolean; error?: string };

export async function admin<T = Record<string, unknown>>(action: string, extra: Record<string, unknown> = {}) {
  const r = await postJSON<AdminReply<T>>("/api/admin", { action, ...extra });
  if (!r.ok) throw new Error(r.error || "error");
  return r;
}

export type Status = {
  services: { model: string; hermes: string; app: string };
  gpu: { name?: string; used_mb?: number; total_mb?: number; util?: number; temp?: number };
  model: string;
  agent: string;
};

export type McpServer = {
  name: string;
  url: string;
  command: string;
  args: string[];
  enabled: boolean;
  auth: boolean;
  builtin: boolean;
};

export type Skill = {
  name: string;
  description: string;
  category: string;
  path: string;
  origin: "auto" | "user" | "bundled";
  modified: number;
  uses: number;
};

export type Settings = {
  "agent.reasoning_effort": "none" | "low" | "medium" | "high";
  "agent.max_turns": number;
  "approvals.mode": "off" | "smart" | "manual";
  "memory.memory_enabled": boolean;
  "memory.nudge_interval": number;
  "skills.creation_nudge_interval": number;
};
