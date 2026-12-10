# Créditos y avisos de terceros

El código original de Demon GPT se publica bajo la **PolyForm Noncommercial License 1.0.0**
(uso y modificación permitidos para fines no comerciales; venta y explotación comercial no
permitidas). Ver [LICENSE](LICENSE).

Demon GPT combina ese código propio con componentes de la comunidad. Cada componente conserva
su licencia original. Este archivo resume la procedencia; revisa los encabezados de cada
archivo antes de redistribuir.

## Componentes de interfaz (adaptados)

| Componente | Autor | Archivo |
|---|---|---|
| Animated Tabs | @builduilabs | `ui/src/components/ui/animated-tabs.tsx` |
| Spotlight Card | @jahed | `ui/src/components/ui/spotlight-card.tsx` |
| Switch / Switch List Card | @sean0205 | `ui/src/components/ui/switch.tsx`, `switch-list.tsx` |
| Animated Dropdown | @Shatlyk1011 | `ui/src/components/ui/animated-menu.tsx` |
| AI Message Bubble | @elements- | `ui/src/components/ui/message-bubble.tsx` |
| Code Block / Thinking Reasoning | @kvnkld | `ui/src/components/ui/code-block.tsx`, `thinking-reasoning.tsx` |
| Glass Sidebar | @deepraj21 | `ui/src/components/ui/glass-sidebar.tsx` y `glass-sidebar-utils/` |
| Soft Blur In | @educalvolpz | `ui/src/components/ui/soft-blur-in.tsx` |
| Chat Empty State | @arihantcodes | `ui/src/components/ui/chat-empty-state.tsx` |
| Border Beam | @appica-dev | `ui/src/components/ui/border-beam.tsx` |
| Status Dot | @edwinvakayil | `ui/src/components/ui/status-dot.tsx` |
| Animated Tooltip | @dev.shejanmahamud | `ui/src/components/ui/tooltip-layer.tsx` |
| Copy Button | @motiondotdev | patrón en `code-block.tsx` |

Los encabezados originales se conservan. Si publicas el proyecto, mantén la atribución y
comprueba la licencia de cada componente en su origen.

## Dependencias principales

- [axum](https://github.com/tokio-rs/axum) — MIT
- [Tokio](https://github.com/tokio-rs/tokio) — MIT
- [llama.cpp](https://github.com/ggerganov/llama.cpp) / `llama-cpp-2` — MIT
- [whisper.cpp](https://github.com/ggerganov/whisper.cpp) / `whisper-rs` — MIT
- [GTK](https://www.gtk.org/) — LGPL
- [gtk-layer-shell](https://github.com/wmww/gtk-layer-shell) — MIT
- [React](https://react.dev/) — MIT
- [Vite](https://vitejs.dev/) — MIT
- [Tailwind CSS](https://tailwindcss.com/) — MIT
- [Three.js](https://threejs.org/) — MIT
- [MediaPipe](https://developers.google.com/mediapipe) — Apache-2.0
- [Framer Motion](https://www.framer.com/motion/) — MIT
- [Lucide](https://lucide.dev/) — ISC
- [Piper](https://github.com/rhasspy/piper) — MIT
- [Hermes Agent](https://github.com/NousResearch/hermes-agent) — licencia de su autor
- [barehands](https://github.com/jaredrhod/barehands) — AGPL (integración opcional, no incluida)

## Modelos y datos

Este repositorio no incluye pesos de modelos. Cada modelo (Qwen, Whisper, voces Piper,
MediaPipe) tiene su propia licencia y condiciones de uso. Verifica antes de redistribuir.

## Marcas

"Demon GPT" no está afiliado a OpenAI, Anthropic, Google ni a ninguna otra empresa. Los
nombres de productos mencionados pertenecen a sus titulares.
