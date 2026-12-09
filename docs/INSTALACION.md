# Instalación

Guía para levantar Demon GPT desde cero en Linux. La referencia es Arch/CachyOS + Hyprland,
pero la mayor parte funciona en cualquier distribución con Wayland/X11.

> Demon GPT no incluye pesos de modelos ni claves. Necesitas aportar un LLM, un modelo de
> whisper y una voz de Piper (o Fish Audio).

## 1. Dependencias del sistema

### Base

```bash
# Arch / CachyOS
sudo pacman -S --needed base-devel git nodejs npm python ffmpeg \
  gtk3 gtk-layer-shell playerctl pipewire wireplumber \
  libpulse jq curl

# Debian / Ubuntu (equivalencias)
sudo apt install build-essential git nodejs npm python3 ffmpeg \
  libgtk-3-dev libgtk-layer-shell-dev playerctl pulseaudio-utils jq curl
```

Opcionales según lo que uses:

- `nvidia-smi` / CUDA para GPU NVIDIA.
- `gh` autenticado para el panel de GitHub.
- Brave o Chromium para la pestaña Navegador.
- `tailscale` para acceso móvil con HTTPS.

### Rust

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source "$HOME/.cargo/env"
rustc --version   # edition 2024 requiere una versión reciente
```

Para CUDA:

```bash
export CUDA_PATH=/opt/cuda
export PATH="$CUDA_PATH/bin:$PATH"
```

Ajusta la ruta a tu instalación de CUDA.

## 2. Estructura esperada

El exportador deja esta estructura (ver `docs/PUBLICAR-OPEN-SOURCE.md`):

```
demon-gpt/
├── server/
│   └── rust/
│       ├── app/       # demon-gpt
│       ├── island/    # demon-island + demon-hook
│       └── stt/       # demon-stt
├── ui/
├── admin/
├── avatar/
├── animations/
├── static/
├── data/
├── models/
├── finetune.py
└── tools/
```

`DEMON_HOME` debe apuntar a la raíz del proyecto (la carpeta que contiene `data/`, `models/`
y `static/`). Si no se define, se usa `~/Projects/demon-gpt`.

## 3. Interfaz

```bash
cd ui
npm install
npm run build
```

El build se escribe en `static/app/`. El servidor sirve esa carpeta.

Para desarrollo con recarga:

```bash
npm run dev
```

Vite proxya `/api`, `/static/demon` y el logo a `127.0.0.1:6660`.

## 4. Compilar los binarios

### Servidor

Modo recomendado (el modelo vive fuera):

```bash
cd server/rust/app
cargo build --release
```

Con LLM embebido (llama.cpp + CUDA):

```bash
cd server/rust/app
cargo build --release --features llm
```

Copia o enlaza el binario donde quieras:

```bash
install -m755 target/release/demon-gpt ../../../bin/demon-gpt
```

### Isla y hook

```bash
cd server/rust/island
cargo build --release
install -m755 target/release/demon-island ../../../bin/demon-island
install -m755 target/release/demon-hook   ../../../bin/demon-hook
```

### STT

```bash
cd server/rust/stt
cargo build --release
install -m755 target/release/demon-stt ../../../bin/demon-stt
```

`demon-stt` debe quedar **junto** al binario `demon-gpt` (el servidor lo busca con
`current_exe().with_file_name("demon-stt")`).

## 5. Modelos

### 5.1 LLM

Opción A (recomendada): Hermes Agent + llama-server.

- Levanta tu modelo en `llama-server` en `127.0.0.1:8090`.
- Levanta Hermes Agent en `127.0.0.1:8642`.
- La clave de Hermes se lee de `~/.hermes/.env` (`API_SERVER_KEY=...`).

Opción B: solo llama-server en `:8090` y usa el modo directo.

Opción C: feature `llm` con un GGUF local. Por defecto el código espera:

```
models/qwen2.5-coder-3b-instruct-abliterated-q4_k_m.gguf
```

Puedes cambiar la ruta en `server/rust/app/src/llm.rs` (bloque de la feature `llm`) o dejar
el archivo con ese nombre. Respeta la licencia del modelo que descargues.

> El repo no incluye el GGUF. Descárgalo de su creador original y verifica la licencia.

### 5.2 Whisper (STT)

Coloca el modelo GGML en `models/`:

```
models/ggml-large-v3-turbo-q8_0.bin
models/ggml-small.bin          # alternativa
```

El servidor usa el grande si existe. whisper.cpp/whisper-rs necesita un modelo compatible
con GGML.

### 5.3 Piper (TTS local)

```
models/piper/piper
models/piper/es_ES-davefx-medium.onnx
models/piper/es_ES-davefx-medium.onnx.json
```

Descarga el binario de Piper para Linux y una voz española. El servidor busca el primer
`.onnx` del directorio.

### 5.4 Fish Audio (opcional)

Guarda la clave en:

```
~/.config/fishaudio/key
```

Con permisos `600`. Si falla o no hay red, se usa Piper. El modelo se cambia con
`FISH_MODEL`.

### 5.5 MediaPipe (avatar)

Los modelos de cara, manos y pose van en `static/mediapipe/`:

```
face_landmarker.task
hand_landmarker.task
pose_landmarker_lite.task
```

El WASM de MediaPipe se sirve localmente. Sin estos archivos el avatar se ve, pero no
sigue la cámara.

## 6. Arrancar

```bash
export DEMON_HOME="$HOME/Projects/demon-gpt"
"$DEMON_HOME/bin/demon-gpt"
```

Abre `http://127.0.0.1:6660`.

La primera vez:

1. Comprueba "Modelo activo" arriba a la derecha.
2. Configura tus servidores MCP en **Configuración → Conectores MCP**.
3. Prueba el chat y la pestaña **Código** con un comando inocuo (`date`).
4. Si quieres voz, revisa **Configuración → Interfaz** y prueba el micrófono.

## 7. Servicios systemd de usuario

Crea `~/.config/systemd/user/demon-gpt.service`:

```ini
[Unit]
Description=Demon GPT
After=network.target

[Service]
Type=simple
WorkingDirectory=%h/Projects/demon-gpt
ExecStart=%h/Projects/demon-gpt/bin/demon-gpt
Environment=DEMON_HOME=%h/Projects/demon-gpt
Restart=on-failure

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now demon-gpt.service
journalctl --user -u demon-gpt -f
```

Si usas Hermes, añade una dependencia:

```ini
[Unit]
After=hermes-gateway.service
Wants=hermes-gateway.service
```

La isla suele lanzarse desde el entorno gráfico (Hyprland) y no como servicio, porque
necesita la sesión Wayland.

## 8. Isla en Hyprland

Añade a tu configuración de Hyprland:

```conf
exec-once = ~/Projects/demon-gpt/bin/demon-island
```

La isla crea una superficie layer-shell por monitor. Si no aparece, comprueba:

```bash
echo "$WAYLAND_DISPLAY"
systemctl --user status graphical-session.target
```

## 9. Brave para la pestaña Navegador

La pestaña Navegador se conecta a un Brave con CDP en `127.0.0.1:9222`. Ejemplo de unidad:

```ini
[Unit]
Description=Brave del agente (CDP)
PartOf=graphical-session.target

[Service]
ExecStart=/opt/brave-bin/brave \
  --headless=new --disable-gpu --no-first-run \
  --remote-debugging-port=9222 \
  --remote-allow-origins=http://127.0.0.1:6660,http://localhost:6660 \
  --user-data-dir=%h/.local/share/demon-gpt-brave
Restart=on-failure

[Install]
WantedBy=graphical-session.target
```

Importante: `--remote-allow-origins` debe incluir el origen exacto de la app. Si no, el
WebSocket devuelve 403.

## 10. Acceso móvil

Por defecto está apagado. En **Configuración → Móvil**:

1. Activa el acceso.
2. La app genera un token en `data/lan_token` y un QR.
3. En la misma red, abre la URL con `?t=<token>`. La app guarda una cookie `HttpOnly`.

Requisitos de red:

- El puerto `6660` debe estar accesible (firewall).
- Si el router aísla clientes (AP isolation), usa Tailscale.

Con Tailscale:

```bash
tailscale up
tailscale serve --bg --http=80 http://127.0.0.1:6660
```

Para HTTPS (necesario para el micrófono en el móvil), activa certificados y MagicDNS en la
consola de Tailscale y usa `--https=443`.

## 11. Claude Code (opcional)

El modo Claude ejecuta `claude -p --model haiku`. Para que el notch pueda pedir permisos,
registra `claude_hook.py` como hook de Claude Code (`PermissionRequest`, `Notification`,
`Stop`, etc.) y como statusline.

El hook nunca bloquea: si algo falla, sale en silencio y la terminal decide.

## 12. Dota 2 (opcional)

Configura GSI en Dota 2 con un archivo de configuración que apunte a:

```
http://127.0.0.1:6660/api/dota/gsi
```

Incluye un `auth.token`; el servidor lo compara con el token que genera `dota_data.gsi_token()`
en `data/`. Sin token válido responde 403.

## 13. Problemas comunes

| Síntoma | Causa probable |
|---|---|
| "Desconectado" | El modelo no responde en `:8090`/`:8642`. |
| El chat no streaming | SSE bloqueado por proxy; usa localhost. |
| Voz no transcribe | Falta `demon-stt`, el modelo GGML o `ffmpeg`. |
| TTS no suena | Falta Piper o la clave de Fish; revisa logs. |
| La isla no aparece | GTK layer-shell o sesión Wayland. |
| Navegador en blanco | Brave sin CDP o `--remote-allow-origins` incorrecto. |
| Móvil 401 | Token caducado o `?t=` ausente. |
| Comando no se ejecuta | Falta aprobación o el comando está bloqueado. |

Logs:

```bash
journalctl --user -u demon-gpt -f
journalctl --user -u hermes-gateway -f
```

## 14. Nota sobre el backend Python

`server/legacy/` (si existe en tu copia) contiene el servidor Python original y la isla en
PyGObject. Se conservan como referencia para portar funciones, pero **la app de producción es
Rust**. `setup.sh` y `finetune.py` siguen siendo útiles para el modelo pequeño de pruebas y
para QLoRA.
