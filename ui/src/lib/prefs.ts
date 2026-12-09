import { useEffect, useState } from "react";

// Preferencias de la interfaz: viven en el navegador (localStorage), no en Hermes.
export type Prefs = {
  intro: boolean; // vídeo de intro al abrir
  voiceReply: boolean; // leer en voz alta las respuestas a mensajes de voz
  voiceVisual: "avatar" | "orb"; // qué se ve en el modo voz
  avatarCamera: boolean; // el avatar te imita con la cámara
  enterSends: boolean; // Enter envía (Mayús+Enter = salto de línea)
  mode: "agent" | "direct"; // modelo por defecto del chat
  effort: "low" | "medium" | "high";
  wakeWord: boolean; // "Oye demon" abre la conversación por voz
  voiceBrain: "claude" | "agent"; // quién responde por voz: Claude Code (Haiku, rápido) o el agente Hermes
};

const DEFAULTS: Prefs = { intro: true, voiceReply: true, voiceVisual: "avatar", avatarCamera: false, enterSends: true, mode: "agent", effort: "medium", voiceBrain: "claude", wakeWord: true };
const KEY = "demon-gpt-prefs";

function read(): Prefs {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") };
  } catch {
    return DEFAULTS;
  }
}

const listeners = new Set<(p: Prefs) => void>();

export function setPrefs(patch: Partial<Prefs>) {
  const next = { ...read(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  listeners.forEach((l) => l(next));
}

export function usePrefs(): [Prefs, (patch: Partial<Prefs>) => void] {
  const [prefs, set] = useState(read);
  useEffect(() => {
    listeners.add(set);
    return () => void listeners.delete(set);
  }, []);
  return [prefs, setPrefs];
}

export const initialPrefs = read;
