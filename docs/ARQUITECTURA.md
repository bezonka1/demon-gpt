# Arquitectura de Demon GPT

Documento técnico para quien quiera entender, modificar o portar la app.

## 1. Visión general

Demon GPT es un monorepo con tres ejecutables y una interfaz web:

| Pieza | Lenguaje | Proceso | Puerto |
|---|---|---|---|
| `demon-gpt` | Rust (axum) | Servidor HTTP/SSE | `6660` |
| `demon-island` | Rust (GTK3 + layer-shell) | Notch/panel de escritorio | — |
| `demon-stt` | Rust (whisper-rs) | STT bajo demanda | — |
| `ui/` | TypeScript + React | Navegador | — |

La UI y la isla hablan con el mismo servidor. El servidor no contiene el modelo: delega en
backends externos o, si se compila con `--features llm`, carga un GGUF con `llama-cpp-2`.

```
UI / isla / móvil
       │
       ▼
 demon-gpt (axum) ── hub.rs ── chats + SSE
       │
       ├── agent.rs ── system prompt + planificador de comandos
       ├── llm.rs ──── Hermes :8642 / llama-server :8090 / llama.cpp local
       ├── claude.rs ─ `claude -p --model haiku` (opcional)
       ├── repeat.rs ─ anti-bucle
       ├── store.rs ── data/*.json
       └── web.rs ──── estáticos y páginas
```

## 2. Servidor (`server/rust/app`)

### `main.rs`
- Define el `App`, el estado vivo (`Live`) y el enrutado manual (`route`).
- Aplica la política de acceso:
  - loopback + `Host` permitido = acceso local completo;
  - cualquier otra IP = solo si `data/lan.json` está activo y hay token/cookie;
  - rutas permitidas en móvil: `LAN_PATHS`.
- Arranca `axum` en `0.0.0.0:<PORT>`.
- Implementa voz (TTS/STT/wake), CDP, comandos, isla, Dota, Claude y subida/localización
  de archivos.

### `hub.rs`
- Varios chats en `data/chats.json` y espacios en `data/workspaces.json`.
- Mantiene el estado en memoria y lo persiste con escritura atómica.
- Expone un bus SSE (`/api/chat/events`) con eventos:
  - `snapshot`: chats, workspaces y `busy`;
  - `add`: mensaje nuevo;
  - `delta`: texto incremental;
  - `set`: mensaje actualizado (incluye `streaming:false` al terminar);
  - `clear`.
- Cada chat tiene su propia sesión de Hermes (`data/chat.session`), de modo que el agente
  conserva y compacta el contexto.

### `agent.rs`
- Construye el system prompt con datos reales de la máquina (CPU, GPU, RAM, disco, carpetas).
- Define el planificador: pide al modelo comandos o `NONE`, valida que empiecen por un
  programa real y adapta `sudo`/`pacman`/apps.
- Contiene los ejemplos few-shot del planificador.
- `MODEL_NAME` es el nombre mostrado (por defecto "Demon GPT"); cámbialo o léelo de una
  variable de entorno si usas un modelo con otro nombre.

### `llm.rs`
- Abstracción de `Msg` y `Completion`.
- Modos:
  - `agent`: Hermes Agent (`/v1/chat/completions`, tools, contexto gestionado por Hermes).
  - `direct`: llama-server con `enable_thinking` configurable.
  - `claude`: puente a Claude Code.
- Sin la feature `llm`, el modelo vive fuera (recomendado).
- Con `llm`, carga el GGUF indicado y usa `llama-cpp-2` (CUDA opcional).
- Traduce eventos de progreso de Hermes a líneas `⟦tool⟧` que la UI pinta como pasos.

### `claude.rs`
- Ejecuta `claude -p --model haiku` en modo stream-json.
- Sesión estable por chat mediante UUID derivado y marcadores en caché.
- Herramientas permitidas: solo las de barehands (si está instalado).

### `repeat.rs`
- Detecta repeticiones de bloques al final del texto o del razonamiento.
- Corta, deja una copia y avisa al modelo; máximo dos reintentos.
- Ignora repeticiones si el usuario pidió repetir.

### `store.rs`
- Lectura/escritura de `knowledge.json` y `stats.json`.
- Escritura atómica y bloqueo para no corromper datos.

### `web.rs`
- Sirve `static/app/index.html` (build de la UI) con `Cache-Control: no-cache`.
- Sirve estáticos y la página clásica de respaldo si existe.

## 3. Isla (`server/rust/island`)

- `main.rs`: crea una ventana layer-shell por monitor, en la parte superior, con el notch.
  Se expande al hacer clic y se auto-oculta.
- `panel.rs`: panel desplegable con pestañas:
  `demon`, `music`, `agents`, `claude`, `dota`, `discord`, `audio`, `github`, `market`, `focus`.
- `services.rs`: consultas a `playerctl`, `hyprctl`, `pactl`, `wpctl`, `gh`, `nvidia-smi`,
  CoinGecko y OpenDota. Todo con timeouts y sin bloquear la UI.
- `dota.rs`: parser de GSI (héroes, picks/bans, objetos, reloj) y datos de OpenDota.
- `vision.rs`: imagen del personaje y animaciones.
- `sprite.rs`: dibujo del demonio pixel-art y estados.
- `bin/hook.rs`: binario `demon-hook`, puente para Claude Code.

La isla lee el estado de la app por `/api/island` y la aprobación de Claude por
`/api/claude/*`. También puede lanzar el chat o el lanzador de escritorio.

## 4. STT (`server/rust/stt`)

- `demon-stt modelo.bin audio.wav` imprime el texto.
- Lee WAV PCM 16 bits mono, usa beam search 5, 16 hilos y español.
- Prompt inicial con vocabulario técnico para sesgar la transcripción.
- Se ejecuta como proceso aparte para devolver la VRAM/RAM al terminar.

## 5. Interfaz (`ui/`)

- `App.tsx`: pestañas, estado del modelo, intro y navegación por hash (`#settings`).
- `views/Chat.tsx`: chat, SSE, voz, adjuntos, razonamiento, avatar/orbe.
- `views/Code.tsx`: planificación y ejecución aprobada de comandos.
- `views/Browser.tsx`: cliente CDP mínimo (WebSocket a `:9222`).
- `views/Avatar.tsx` + `components/Avatar3D.tsx`: Three.js + MediaPipe.
- `views/Osint.tsx` + `lib/osintScan.ts`: catálogo y plan de búsqueda.
- `views/Skills.tsx`: lectura de skills vía `POST /api/admin`.
- `views/Knowledge.tsx`, `Stats.tsx`, `Settings.tsx`.
- `lib/api.ts`: cliente HTTP; `admin()` habla con el puente de Hermes.
- `lib/prefs.ts`: preferencias locales (voz, avatar, intro, etc.).
- `lib/wake.ts`: VAD y palabra de activación.
- `lib/tracking.ts` y `lib/avatarRig.ts`: seguimiento y rig del avatar.

Build:

```bash
cd ui
npm install
npm run build   # escribe en ../static/app
```

## 6. Administración (`admin/`)

`hermes_admin.py` se ejecuta con el Python del entorno de Hermes y recibe JSON por stdin.

Acciones:

| Acción | Efecto |
|---|---|
| `status` | Estado de servicios y GPU. |
| `service` | `start` / `stop` / `restart` de modelo, Hermes o app. |
| `mcp_list` | Lista servidores MCP. |
| `mcp_add` | Añade por URL o comando; la clave va a `.env`. |
| `mcp_remove` | Borra y limpia la clave. |
| `mcp_toggle` | Activa/desactiva. |
| `mcp_test` | Prueba conexión y lista herramientas. |
| `skills_list` | Skills con origen, categoría, fecha y usos. |
| `skill_get` | Contenido y archivos de una skill. |
| `skill_delete` | Mueve a `~/.hermes/skills-papelera`. |
| `settings_get/set` | Ajustes con lista blanca y validación. |
| `osint_lookup` | Consultas OSINT del catálogo. |

Cualquier cambio de configuración reinicia `hermes-gateway` sin bloquear la app.

## 7. Avatar y animaciones

El repo público incluye el avatar terminado (`static/avatar/demon.glb`) y una nota en
`avatar/README.md`. El pipeline de generación se queda fuera porque depende de scripts
privados de Blender:

- `avatar/build_avatar.py`: construye el cuerpo con Blender (SDF/esculpido, ropa, gorra).
- `avatar/texture_avatar.py`: hornea color, AO, rugosidad y normal en CPU.
- `avatar/render_avatar.py`: renders de comprobación.
- `avatar/export_avatar.py`: exporta GLB/WebP a `static/avatar/`.

Para publicar otro avatar: exporta un GLB humanoide, colócalo en `static/avatar/demon.glb`
y ajusta los nombres de huesos en `ui/src/lib/avatarRig.ts`.

Las animaciones sí se incluyen como fuentes: Remotion para la intro e HyperFrames para la
invocación, con salida a `static/demon/`. Los `.webm` generados pueden versionarse o
regenerarse con `animations/render.sh`.

El avatar es contenido creativo propio. Si no quieres publicarlo, excluye `static/avatar/`
y deja un placeholder documentado.

## 8. Integraciones externas

| Integración | Cómo | Necesaria |
|---|---|---|
| Hermes Agent | HTTP `:8642` + `API_SERVER_KEY` de `~/.hermes/.env` | Recomendada |
| llama-server | HTTP `:8090` | Alternativa/directo |
| llama.cpp local | feature `llm` + GGUF | Opcional |
| Whisper | `demon-stt` + modelo GGML | Voz |
| Piper | binario + voz `.onnx` | TTS local |
| Fish Audio | clave en `~/.config/fishaudio/key` | TTS opcional |
| Brave CDP | `:9222` con `--remote-allow-origins` | Pestaña Navegador |
| Claude Code | binario `claude` + hook | Modo Claude |
| GitHub | `gh` autenticado | Panel GitHub |
| Dota 2 | GSI configurado | Panel Dota |
| Tailscale | `tailscale serve` | Móvil con HTTPS |
| barehands | repo externo + `demon_bridge.py` | Opcional |

## 9. API del servidor

Rutas principales (todas bajo `127.0.0.1:6660` salvo acceso móvil configurado):

| Método | Ruta | Uso |
|---|---|---|
| GET | `/` | UI. |
| GET | `/api/status` | Estado de modelo/servicios. |
| GET | `/api/stats` | Estadísticas. |
| GET/POST | `/api/chat` | Chat no streaming. |
| POST | `/api/chat/stream` | Chat SSE (pruebas). |
| GET | `/api/chat/events` | SSE del hub (chats, deltas, estado). |
| POST | `/api/chat/send` | Envía mensaje al hub. |
| POST | `/api/chat/stop` | Detiene la generación. |
| POST | `/api/chat/delete` | Borra un chat. |
| GET/POST | `/api/workspaces` | Lista/añade/borra espacios. |
| POST | `/api/code/agent` | Planifica comandos. |
| POST | `/api/code/exec` | Ejecuta un comando aprobado. |
| POST | `/api/code/summary` | Resume resultados. |
| POST | `/api/voice/stt` | Audio → texto. |
| POST | `/api/voice/tts` | Texto → audio. |
| POST | `/api/voice/wake` | Detecta la palabra de activación. |
| GET | `/api/knowledge` | Lista conocimiento. |
| POST | `/api/knowledge` | Añade entrada. |
| DELETE | `/api/knowledge/{id}` | Borra entrada. |
| POST | `/api/admin` | Puente a Hermes. |
| GET | `/api/browser/tabs` | Pestañas del Brave. |
| POST | `/api/browser/open\|close` | Abre/cierra pestaña. |
| GET/POST | `/api/lan` | Estado/config del acceso móvil. |
| GET | `/api/island` | Estado de la isla. |
| POST | `/api/island` | Cambia estado/etiqueta. |
| POST | `/api/island/ask` | Pide aprobación. |
| POST | `/api/island/answer` | Responde aprobación. |
| POST | `/api/dota/gsi` | Recibe GSI de Dota. |
| POST | `/api/claude/event\|ask\|answer` | Puente de Claude Code. |
| POST | `/api/web/search\|fetch` | Búsqueda/descarga web. |
| POST | `/api/upload` | Sube archivo. |
| POST | `/api/locate` | Localiza archivo soltado. |

## 10. Decisiones de diseño

- **Un solo servidor local, sin framework de auth.** La seguridad se basa en loopback +
  `Host` + token móvil. Es simple y suficiente para uso personal; no es multiusuario.
- **El modelo no vive en la app.** Así puedes cambiar de modelo, GPU o proveedor sin
  recompilar. La feature `llm` existe para quien quiera un único binario.
- **Aprobación explícita de comandos.** El planificador nunca ejecuta: solo propone.
  La ejecución es una llamada separada que pasa por la UI.
- **SSE en vez de WebSocket para el chat.** Sobrevive a recargas, funciona con proxies y
  permite reconexión trivial.
- **Datos en JSON.** Fácil de inspeccionar, copiar y depurar. No apto para miles de chats.
- **La isla es nativa.** GTK layer-shell da el efecto notch sin WebKit ni Electron.

## 11. Limitaciones conocidas

- Linux/Wayland; la isla depende de GTK3 y layer-shell.
- El planificador de comandos es heurístico: revisa siempre.
- El acceso móvil sin HTTPS no permite micrófono (limitación del navegador).
- Las skills, MCP y servicios se leen del entorno del usuario; no hay multiusuario.
- El modelo por defecto y los prompts están en español.
- El historial de Git de la máquina de desarrollo puede contener datos personales: publica
  un repo limpio.

## 12. Cómo extender

- **Nueva pestaña:** añade la vista en `ui/src/views`, regístrala en `ui/src/App.tsx` y crea
  su ruta en `main.rs`.
- **Nuevo backend de modelo:** implementa el módulo en `llm.rs` y selecciónalo por modo.
- **Nueva integración de isla:** añade el servicio en `island/src/services.rs`, la pestaña en
  `panel.rs` y el estado en `/api/island`.
- **Nuevo ajuste:** declara la clave en `admin/hermes_admin.py` (`SETTINGS`) y añádela a
  `ui/src/lib/api.ts`.
- **Nueva skill:** no la metas en el repo; déjala en `~/.hermes/skills` y documenta su origen.
