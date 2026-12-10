<div align="center">

<p><a href="README.en.md">🇬🇧 English</a> · <b>🇪🇸 Español</b></p>

<img src="docs/assets/demon-gpt-hero.jpg" alt="Demon GPT — Tu PC. Tus modelos. Tu IA." width="100%">

<br>

# DEMON GPT

**Tu PC. Tus modelos. Tu IA.**

Asistente de IA **local-first** para Linux: chat con razonamiento visible, voz, avatar 3D,
agente que ejecuta comandos en tu PC (con aprobación), navegador controlado por CDP, OSINT,
skills y memoria, y una isla/notch que reúne música, agentes, GitHub, mercado, Dota 2,
Discord y audio.

<p>
<a href="LICENSE"><img alt="Licencia no comercial" src="https://img.shields.io/badge/LICENCIA-NO%20COMERCIAL-dc2626?style=for-the-badge&labelColor=0b0b10"></a>
<a href="https://www.rust-lang.org/"><img alt="Rust 2024" src="https://img.shields.io/badge/RUST-EDITION%202024-dc2626?style=for-the-badge&logo=rust&logoColor=white&labelColor=0b0b10"></a>
<a href="https://react.dev/"><img alt="React 19" src="https://img.shields.io/badge/REACT-19-dc2626?style=for-the-badge&logo=react&logoColor=white&labelColor=0b0b10"></a>
<a href="https://www.linux.org/"><img alt="Linux" src="https://img.shields.io/badge/LINUX-WAYLAND-dc2626?style=for-the-badge&logo=linux&logoColor=white&labelColor=0b0b10"></a>
</p>

<p>
<a href="#-seguridad-y-privacidad"><img alt="Local-first" src="https://img.shields.io/badge/LOCAL--FIRST-SIN%20TELEMETR%C3%8DA-dc2626?style=for-the-badge&labelColor=0b0b10"></a>
<a href="#-sin-censura"><img alt="Sin censura" src="https://img.shields.io/badge/SIN%20CENSURA-100%25%20LOCAL-dc2626?style=for-the-badge&labelColor=0b0b10"></a>
<a href="CONTRIBUTING.md"><img alt="PRs bienvenidas" src="https://img.shields.io/badge/PRS-BIENVENIDAS-dc2626?style=for-the-badge&logo=github&logoColor=white&labelColor=0b0b10"></a>
<a href="https://github.com/bezonka1/demon-gpt/stargazers"><img alt="Estrellas" src="https://img.shields.io/github/stars/bezonka1/demon-gpt?style=for-the-badge&color=dc2626&labelColor=0b0b10&logo=github&logoColor=white"></a>
</p>

<sub>Sin cuentas · sin nube · sin telemetría · sin censura. La app escucha en <code>http://127.0.0.1:6660</code>.</sub>

</div>

---

<table>
<tr>
<td align="center" width="25%">💻<br><b>Local-first</b><br><sub>Todo corre en tu máquina</sub></td>
<td align="center" width="25%">🎙️<br><b>Voz real</b><br><sub>STT, TTS y palabra de activación</sub></td>
<td align="center" width="25%">🧊<br><b>Avatar 3D</b><br><sub>Three.js + MediaPipe</sub></td>
<td align="center" width="25%">⚡<br><b>Agente</b><br><sub>Actúa, pero te pide permiso</sub></td>
</tr>
</table>

> 🔓 **Sin censura por diseño.** La app no incluye filtros, moderación ni listas de palabras:
> no hay una capa en la nube que bloquee respuestas. Lo que responda el modelo depende del
> GGUF que cargues; puedes usar modelos alineados o versiones sin censura.

> **Proyecto personal en evolución.** Pensado para Linux (Arch/CachyOS + Hyprland como
> entorno de referencia). No está afiliado a OpenAI ni a ninguna empresa de IA: el nombre
> es solo un guiño.

---

## 😈 Qué es

Demon GPT es una capa de interfaz y automatización sobre modelos locales. **No incluye pesos
de modelos ni claves**: tú aportas el LLM, el STT y el TTS.

| Pieza | Tecnología |
|---|---|
| **Servidor** | Rust + [axum](https://github.com/tokio-rs/axum), un solo binario |
| **Interfaz** | React 19 + Vite + Tailwind CSS v4, servida por el propio servidor |
| **Isla / notch** | Rust + GTK3 + gtk-layer-shell (Wayland), siempre encima del escritorio |
| **Voz** | whisper.cpp para STT, Piper o Fish Audio para TTS, palabra de activación |
| **Modelo** | Hermes Agent + llama-server (recomendado) o llama.cpp embebido (feature `llm`) |
| **Avatar** | Three.js + MediaPipe (cara, manos y pose) para que el demonio te imite |

La idea es sencilla: un asistente que **ve tu escritorio, escucha, habla, recuerda y puede
actuar**, pero que te pide permiso antes de ejecutar algo peligroso.

---

## 🔥 Características

### 💬 Chat
- Streaming token a token con el razonamiento y las llamadas a herramientas en vivo.
- Historial compartido entre el PC y el móvil (SSE, sin `localStorage`).
- Espacios de trabajo: varios chats, cada uno con su carpeta y su sesión del agente.
- Adjuntar o arrastrar archivos; si el navegador oculta la ruta, la app la localiza o la sube.
- Modos de respuesta: agente, directo y Claude (opcional).
- Esfuerzo de razonamiento (`none`, `low`, `medium`, `high`).
- Detección de bucles de repetición y corte automático.
- Voz: dictado, conversación en bucle con VAD, palabra de activación («oye Demon»),
  respuestas habladas y orbe/avatar animado según el estado.

### 🔓 Sin censura
- **La app no filtra nada**: ni moderación, ni listas de palabras, ni bloqueo por tema.
- **No hay nube**: nada se envía a un proveedor que pueda recortar o bloquear la respuesta.
- **Tú eliges el modelo**: un GGUF alineado o una versión sin censura (abliterated/uncensored);
  el comportamiento depende del modelo que cargues, no de Demon GPT.
- **Responsabilidad**: las respuestas pueden ser incorrectas o duras. Úsalo con criterio.

### 🖥️ Código
- Pides algo en lenguaje natural y el modelo propone los comandos.
- **Nada se ejecuta hasta que lo apruebas** en la interfaz.
- Salida real de cada comando y resumen final.
- Comandos peligrosos bloqueados y `sudo` convertido a `pkexec` para pedir contraseña
  sin terminal.

### 🌐 Navegador
- Vista en vivo del Brave del agente, por CDP (`Page.startScreencast`).
- Pestañas, barra de URL, recarga y consola JavaScript.
- Puedes mirar o tomar el control (ratón y teclado) sin salir de la app.

### 🧊 Avatar
- Demonio 3D propio (GLB) con órbita, zoom y encuadre.
- Seguimiento con la cámara local: cabeza, ojos, boca, brazos y dedos.
- «Hablar con él» abre una conversación por voz con el avatar en pantalla.
- **Nada de vídeo sale de tu PC**: MediaPipe corre en el navegador.

### 🕵️ OSINT
- Catálogo de recursos públicos (buscadores, dorks, leaks, IP/BGP, dominios, emails,
  redes sociales, cripto, amenazas y CVE, etc.).
- Detección del tipo de objetivo (email, dominio, IP, usuario, teléfono, wallet…) y plan
  de búsqueda por categorías.
- Lanzamiento de consultas en el navegador; la app no automatiza ataques.
- Uso previsto: investigación autorizada, OSINT pasivo y reconocimiento propio.

### 🧠 Skills y memoria
- Lee las skills de Hermes Agent (`~/.hermes/skills`) y las muestra por origen:
  automáticas, tuyas o de serie.
- Creación automática de skills tras tareas con herramientas (configurable).
- Ver, inspeccionar y borrar (a papelera, no `rm`).
- **Este repositorio no incluye skills personales.** Se leen del entorno de cada usuario.

### 📚 Conocimiento
- Enseñas pares pregunta/respuesta que se inyectan en el system prompt.
- Base local en `data/knowledge.json`.
- `finetune.py` opcional para QLoRA con Unsloth sobre esas entradas.

### 📊 Estadísticas
- Mensajes, entradas de voz, respuestas habladas, tokens, latencia media y último uso.
- Estado de servicios y GPU.

### ⚙️ Configuración
- Estado de modelo, Hermes y app; uso de GPU.
- Conectores MCP: añadir por URL o comando, activar/desactivar, probar y borrar.
- Ajustes del agente: esfuerzo, turnos máximos, modo de aprobación, memoria y aprendizaje.
- Preferencias de interfaz y acceso móvil por QR.

### 🎛️ Isla / notch de escritorio
Panel desplegable sobre Wayland con pestañas:

| Pestaña | Qué hace |
|---|---|
| **Demon** | Animación pixel-art del personaje y estado del asistente. |
| **Música** | MPRIS/`playerctl`, carátula, progreso, volumen, shuffle y loop. |
| **Agentes** | Claude Code, Codex, Gemini CLI, OpenCode, Hermes, Cursor, Antigravity, Copilot CLI, Amp y DeepSeek Harness; modelos locales de Ollama/LM Studio. |
| **Claude** | Consumo de Claude Code, ventanas de 5 h y semanal, y **aprobación de permisos desde el notch**. |
| **Dota 2** | GSI en vivo (héroes, picks/bans, counters, objetos, tiempos). |
| **Discord** | Silenciar micrófono o ensordecer solo los flujos de voz. |
| **Audio** | Mezclador por aplicación y volumen maestro (PipeWire/PulseAudio). |
| **GitHub** | Tus PRs abiertos y los que te toca revisar (`gh`). |
| **Mercado** | BTC, ETH y SOL con variación 24 h. |
| **Foco** | Temporizador de concentración. |

---

## 🏗️ Arquitectura

```text
┌──────────────────────────────────────────────────────────────────────┐
│  Navegador (React + Vite + Tailwind)          Móvil (LAN / Tailscale)│
│  Chat · Código · Navegador · Avatar · OSINT · Skills · Configuración │
└───────────────┬──────────────────────────────────────────────────────┘
                │ HTTP + SSE
┌───────────────▼──────────────────────────────────────────────────────┐
│  demon-gpt (Rust + axum)  ·  127.0.0.1:6660                          │
│  hub.rs (chats/SSE) · agent.rs (prompt/plan) · llm.rs (backends)     │
│  claude.rs · repeat.rs (anti-bucle) · store.rs · web.rs              │
└───┬───────────────┬────────────────┬────────────────┬────────────────┘
    │               │                │                │
    ▼               ▼                ▼                ▼
Hermes Agent    llama-server     whisper.cpp      Brave (CDP)
:8642           :8090            demon-stt        :9222
(35B, tools)    (modelo directo) (STT local)      navegador del agente

┌──────────────────────────────────────────────────────────────────────┐
│  demon-island (Rust + GTK3 + layer-shell)                            │
│  notch siempre visible · panel: música, agentes, Claude, Dota, ...   │
└──────────────────────────────────────────────────────────────────────┘
```

La isla y la interfaz web comparten el mismo servidor. La isla puede abrir el chat, pedir
aprobaciones y reflejar el estado del asistente en tiempo real.

### Flujo de una petición

1. La UI envía el mensaje a `POST /api/chat/send`.
2. `hub.rs` guarda el mensaje y lo emite por SSE a todas las pantallas.
3. `agent.rs` decide si es charla o una acción; si hay acción, propone comandos.
4. Si hay comandos, la UI los muestra y espera aprobación; solo entonces se ejecutan.
5. En modo agente, `llm.rs` llama a Hermes Agent (que gestiona herramientas y contexto) y
   reenvía razonamiento, pasos y texto por SSE.
6. Al terminar, `store.rs` actualiza estadísticas y el hub persiste el chat.

---

## 🗂️ Estructura del repositorio

```text
demon-gpt/
├── server/rust/app/       Servidor HTTP, SSE, agente, LLM, Claude y anti-bucle
├── server/rust/island/    Notch y panel GTK (música, agentes, Dota, audio, GitHub…)
├── server/rust/stt/       Voz a texto con whisper.cpp
├── ui/                    Interfaz React (npm run build → static/app/)
├── admin/                 Puente a Hermes Agent: estado, servicios, MCP, skills
├── avatar/                Avatar terminado (GLB) + notas del pipeline
├── animations/            Remotion/HyperFrames para intro e invocación
├── docs/                  Instalación, arquitectura, seguridad, skills, publicación
├── tools/                 Exportador a repositorio público y utilidades
└── finetune.py            QLoRA opcional sobre la base de conocimiento
```

| Ruta | Qué hace |
|---|---|
| `server/rust/app` | Servidor HTTP, rutas, SSE, almacén, agente, LLM, Claude y anti-bucle. |
| `server/rust/island` | Notch y panel GTK; servicios de música, agentes, Claude, Dota, audio, GitHub y mercado. |
| `server/rust/stt` | Voz a texto con whisper.cpp. Binario aparte para liberar memoria al terminar. |
| `ui/` | Interfaz React. `npm run build` escribe en `static/app/`. |
| `admin/` | Puente a Hermes Agent: estado, servicios, MCP, skills y ajustes. |
| `avatar/` | Avatar terminado (GLB). El pipeline privado de Blender no se incluye; ver `avatar/README.md`. |
| `animations/` | Remotion/HyperFrames para la intro y la invocación. |
| `finetune.py` | QLoRA opcional sobre la base de conocimiento. |
| `tools/` | Exportador a repositorio público y utilidades. |

### Datos y rutas

| Ruta | Contenido |
|---|---|
| `data/chats.json` | Chats y mensajes (local). |
| `data/workspaces.json` | Carpetas de trabajo. |
| `data/knowledge.json` | Base de conocimiento. |
| `data/stats.json` | Estadísticas. |
| `data/lan.json`, `data/lan_token` | Acceso móvil (desactivado por defecto). |
| `data/uploads/` | Archivos subidos desde el navegador. |
| `models/` | LLM, whisper y Piper (no se versionan). |
| `static/app/` | Build de la UI. |
| `static/avatar/`, `static/mediapipe/` | Avatar y modelos de seguimiento. |

Variables de entorno útiles:

| Variable | Por defecto | Uso |
|---|---|---|
| `DEMON_HOME` | `~/Projects/demon-gpt` | Raíz de datos, modelos y estáticos. |
| `PORT` | `6660` | Puerto del servidor. |
| `HERMES_URL` | `http://127.0.0.1:8642` | Gateway de Hermes Agent. |
| `FISH_MODEL` | `s2.1-pro-free` | Modelo de Fish Audio. |
| `WHISPER_MODEL` | `small` | Solo en el backend Python de referencia. |

---

## 📦 Requisitos

- Linux. Referencia: Arch/CachyOS + Hyprland (la isla usa GTK layer-shell).
- GPU NVIDIA + CUDA recomendada para el LLM (no obligatoria para la UI). Para un modelo
  7-8B en 4 bits, **8 GB de VRAM** como mínimo; **12-16 GB** recomendados.
- **16 GB de RAM** como mínimo; **32 GB** recomendados.
- Rust estable (edition 2024) y Node.js 20+.
- Python 3.11+ para el puente de administración.
- `ffmpeg`, `playerctl`, `wpctl`/`pactl`, `gh`, `nvidia-smi` (según las funciones que uses).
- GTK3 + `gtk-layer-shell` para la isla.
- Brave (o Chromium) con CDP para la pestaña Navegador.
- Pesos de modelo: no incluidos. Ver [docs/INSTALACION.md](docs/INSTALACION.md).

---

## 🧮 Modelos y hardware

Demon GPT **no incluye pesos de modelos**. Un modelo es la red neuronal ya entrenada: un
archivo (normalmente `.gguf`) con miles de millones de parámetros que, dado un texto, predice
el siguiente token. El número que ves en el nombre (3B, 8B, 35B) son los parámetros: más
parámetros suelen dar más capacidad, pero también piden más memoria y van más lentos.

### ¿Qué es «súper cuantizado»?

La cuantización guarda los pesos con menos bits para que ocupen menos memoria. Un modelo
«súper cuantizado listo para 8 GB de VRAM» es un GGUF de 3-4 bits ajustado para que el modelo,
el contexto y el escritorio quepan en 8 GB. No es magia: se cambia algo de calidad por poder
ejecutarlo en una GPU pequeña.

| Cuantización | Bits por peso | Un 8B ocupa | Calidad |
|---|---:|---:|---|
| FP16 | 16 | ~16 GB | referencia |
| Q8_0 | 8 | ~8,5 GB | casi idéntica |
| Q5_K_M | 5 | ~5,7 GB | muy buena |
| **Q4_K_M** | 4 | **~4,9 GB** | **buen equilibrio** |
| IQ3 / Q3_K_M | 3 | ~3,8 GB | aceptable, se nota |
| IQ2 | 2 | ~2,7 GB | último recurso |

Un 7-8B en Q4_K_M sigue siendo útil para chat, código y herramientas. Por debajo de 3 bits
la pérdida de calidad se nota bastante.

### Mínimos y recomendados

| | Mínimo | Recomendado |
|---|---|---|
| **VRAM** | **8 GB** (7-8B Q4, contexto 4-8k) | **12-16 GB** (8B Q5/Q6 o 14B Q4) |
| **RAM** | **16 GB** | **32 GB** |
| **CPU** | 4 núcleos modernos | 8 núcleos |
| **Disco** | 10 GB libres | 30-50 GB (varios modelos) |

- **6 GB de VRAM:** 7-8B en IQ3/Q3, o Q4 con contexto corto y offload parcial. Funciona, pero
  más lento.
- **4 GB de VRAM:** solo modelos de 3B o menos; para 7-8B hay que descargar capas a la RAM y
  la velocidad cae mucho.
- **Sin GPU:** 16 GB de RAM mínimo para un 7B Q4 y 32 GB recomendados; unos pocos tokens por
  segundo.
- **Contexto:** también ocupa VRAM. Duplicar la ventana puede sumar 1-3 GB según el modelo;
  si te quedas corto, baja el contexto antes que la cuantización.
- **Modelos grandes:** el 35B del diagrama ronda los 20-22 GB en Q4. Para 8 GB usa un 7-8B.

> Cada modelo tiene su propia licencia de uso. Revisa la del GGUF que descargues antes de
> usarlo o redistribuirlo.

---

## 🚀 Inicio rápido

```bash
git clone https://github.com/bezonka1/demon-gpt.git demon-gpt
cd demon-gpt

# 1. Interfaz
cd ui && npm install && npm run build && cd ..

# 2. Servidor (sin LLM embebido: usa Hermes/llama-server)
cd server/rust/app
cargo build --release
DEMON_HOME="$PWD/../../.." ./target/release/demon-gpt

# 3. Abre http://127.0.0.1:6660
```

Para la isla:

```bash
cd server/rust/island
cargo build --release
DEMON_HOME="$PWD/../../.." ./target/release/demon-island
```

La guía completa (modelos, servicios systemd, Piper, whisper, Brave, Tailscale) está en
[docs/INSTALACION.md](docs/INSTALACION.md).

---

## 📖 Documentación

| Documento | Contenido |
|---|---|
| [docs/INSTALACION.md](docs/INSTALACION.md) | Dependencias, modelos, systemd, Brave, móvil, problemas comunes. |
| [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) | Módulos, flujo de una petición, API y decisiones de diseño. |
| [docs/SEGURIDAD.md](docs/SEGURIDAD.md) | Modelo de confianza, ejecución de comandos, secretos y checklist. |
| [docs/SKILLS.md](docs/SKILLS.md) | Formato de skills, carga, riesgos y cómo publicar una. |
| [docs/PUBLICAR-OPEN-SOURCE.md](docs/PUBLICAR-OPEN-SOURCE.md) | Cómo publicar este repo sin filtrar datos. |
| [SECURITY.md](SECURITY.md) | Cómo reportar una vulnerabilidad. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Normas para issues y pull requests. |
| [NOTICE.md](NOTICE.md) | Créditos y licencias de terceros. |

---

## 🔒 Seguridad y privacidad

Demon GPT puede ejecutar comandos y controlar aplicaciones. Eso es potente y peligroso.

- El servidor escucha en `0.0.0.0` para el móvil, pero solo deja pasar a otras IPs si activas
  el acceso móvil y presentas la clave. Sin eso, responde a loopback.
- `TrustedHost` y comprobación de `Host` evitan DNS rebinding.
- `POST /api/code/exec` **no tiene autenticación**: no expongas el puerto a Internet.
- Los comandos propuestos se muestran antes de ejecutarse. **Revisa siempre.**
- Hay una lista de comandos bloqueados, pero no es un sandbox.
- El acceso móvil usa token + cookie `HttpOnly`. Para HTTPS fuera de casa, usa Tailscale
  (o un proxy con TLS) y mantén la clave.
- **No hay telemetría.** Las únicas salidas a Internet son las funciones que actives:
  búsqueda web, fetch de URLs, GitHub (`gh`), CoinGecko, OpenDota, Fish Audio, Claude y
  los servidores MCP que configures.

Lee [docs/SEGURIDAD.md](docs/SEGURIDAD.md) antes de abrir la app a otro dispositivo.

---

## 🚫 Qué NO incluye este repositorio

Para poder publicarlo sin filtrar datos personales:

- **Skills personales** (`~/.hermes/skills`, papelera y manifiestos). Se leen del entorno local.
- **Chats, workspaces, conocimiento, estadísticas y uploads** (`data/`).
- **Tokens y claves** (`data/lan_token`, `~/.hermes/.env`, `~/.config/fishaudio/key`,
  `~/.config/demon-gpt/*`).
- **Pesos de modelo** (`models/*.gguf`, `*.bin`, binarios de Piper).
- **Scripts privados de Blender** del avatar (dependen de skills personales). En el repo
  público solo va el GLB terminado y una nota en `avatar/README.md`.
- **Avatar y animaciones generadas** si decides no publicarlos (`avatar/out`, `static/avatar`,
  `animations/*/node_modules`).
- **Binarios compilados** (`bin/`, `target/`).
- **Historial de Git personal**: se publica un repo nuevo y limpio, no el historial de tu máquina.

El script [tools/export-open-source.sh](tools/export-open-source.sh) arma una carpeta limpia
lista para `git init` y revisión. La lista de comprobación está en
[docs/PUBLICAR-OPEN-SOURCE.md](docs/PUBLICAR-OPEN-SOURCE.md).

---

## 🩸 Créditos

- Interfaz construida sobre componentes adaptados de la comunidad:
  Animated Tabs (@builduilabs), Spotlight Card (@jahed), Switch/Switch List (@sean0205),
  Animated Dropdown (@Shatlyk1011), AI Message Bubble (@elements-), Code Block y
  Thinking Reasoning (@kvnkld), Glass Sidebar (@deepraj21), Soft Blur In (@educalvolpz),
  Chat Empty State (@arihantcodes), Border Beam (@appica-dev), Status Dot (@edwinvakayil),
  Animated Tooltip (@dev.shejanmahamud), Copy Button (@motiondotdev).
- [Hermes Agent](https://github.com/NousResearch/hermes-agent) como orquestador de agentes.
- [llama.cpp](https://github.com/ggerganov/llama.cpp), [whisper.cpp](https://github.com/ggerganov/whisper.cpp),
  [Piper](https://github.com/rhasspy/piper), [Three.js](https://threejs.org/),
  [MediaPipe](https://developers.google.com/mediapipe), [Framer Motion](https://www.framer.com/motion/),
  [Lucide](https://lucide.dev/).
- [barehands](https://github.com/jaredrhod/barehands) es una integración opcional, no incluida.

Cada dependencia conserva su licencia. Revisa `NOTICE` y los encabezados de los componentes
antes de redistribuir.

---

## 📜 Licencia

[PolyForm Noncommercial 1.0.0](LICENSE). En corto:

- ✅ Puedes **usar, estudiar, modificar y compartir** el código para fines **no comerciales**.
- ✅ Puedes hacer tus propias versiones y publicarlas con la misma licencia.
- ❌ **No puedes venderlo** ni usarlo en un producto o servicio comercial.
- ❌ No puedes relicenciarlo como propietario ni quitar los avisos de copyright.

Si quieres usarlo con fines comerciales, necesitas un permiso aparte del autor.

Los componentes de terceros que incluye el proyecto (React, axum, Three.js, etc.) conservan
sus propias licencias, normalmente MIT; esta licencia solo cubre el código original de
Demon GPT. Ver [NOTICE.md](NOTICE.md).

---

## 🚧 Estado

Proyecto personal en evolución. Las interfaces y los formatos de datos pueden cambiar sin
aviso. Si algo no arranca, revisa [docs/INSTALACION.md](docs/INSTALACION.md) y los logs de
`systemctl --user status demon-gpt`.

<div align="center">
<br>
<sub><b>DEMON GPT</b> · hecho con 🩸 en Linux · sin nube, sin cuentas, sin telemetría</sub>
</div>
