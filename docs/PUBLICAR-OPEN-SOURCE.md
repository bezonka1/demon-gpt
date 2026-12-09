# Publicar Demon GPT en GitHub sin tus datos

Checklist para convertir el proyecto en un repositorio público limpio, **sin tus skills
personales**, chats, claves, modelos ni historial de tu máquina.

La regla de oro: **publica una copia nueva, no tu carpeta de trabajo**. Es más fácil revisar
una copia que limpiar un historial de Git.

---

## 1. Decide antes de publicar

- **Nombre.** "Demon GPT" puede confundirse con productos de OpenAI. Para un repo público,
  valora un nombre propio (por ejemplo "Demon Local") y deja claro en el README que no está
  afiliado. Si mantienes el nombre, añade el descargo legal.
- **Licencia.** El repo trae MIT como punto de partida. Si incorporas código AGPL (por
  ejemplo, barehands), ese código y sus derivados deben ir en AGPL. Los componentes de UI
  adaptados conservan la licencia de sus autores: revisa cada encabezado.
- **Marca y avatar.** El demonio 3D, la intro y el logo son contenido creativo. Decide si los
  publicas o dejas un placeholder.

---

## 2. Lo que NUNCA debe entrar al repo

### Skills personales

La pestaña **Skills** lee `~/.hermes/skills` en tiempo de ejecución. Esas skills **no forman
parte del código** y no deben copiarse al repositorio. En particular, no subas:

```
~/.hermes/skills/
~/.hermes/skills-papelera/
~/.hermes/skills/.bundled_manifest
~/.hermes/skills/.usage.json
~/.hermes/skills/.curator_ledger.jsonl
```

Tampoco copies skills sueltas dentro de `ui/`, `docs/` o `assets/` "como ejemplo". Si quieres
incluir una demo, escribe una skill genérica propia (por ejemplo `examples/skills/hello/`) y
déjala claro que es de ejemplo.

### Datos de uso

```
data/chats.json
data/workspaces.json
data/knowledge.json
data/stats.json
data/lan.json
data/lan_token
data/uploads/
data/*.session
```

El `data/knowledge.json` de ejemplo contiene respuestas personales ("soy demon gpt", tu nombre). Sustitúyelo por un archivo vacío o por un ejemplo neutro.

### Secretos y configuración local

```
.env
*.key
*.pem
~/.hermes/.env
~/.config/fishaudio/key
~/.config/demon-gpt/*
~/.claude/*
~/.ssh/*
```

Busca también tokens dentro de scripts y unidades systemd.

### Modelos y artefactos pesados

```
models/*.gguf
models/*.bin
models/piper/
static/avatar/*.glb
static/mediapipe/*.task
avatar/out/
animations/*/node_modules/
ui/node_modules/
**/target/
bin/
```

Los modelos se descargan aparte. Los binarios se compilan. El avatar se puede regenerar o
publicar como release, no como código fuente.

---

## 3. Cambios de código recomendados

`tools/export-open-source.sh` ya aplica estas neutralizaciones en la copia pública (paso 7).
Se listan aquí para que revises el resultado y para que las apliques a mano si publicas
desde tu carpeta en lugar de usar el exportador.

| Archivo | Qué cambiar | Por qué |
|---|---|---|
| `admin/hermes_admin.py` | `"builtin": name == "<tu-mcp>"` y la rama que protege ese nombre | Es el nombre de tu MCP personal. Usa un nombre neutro (`core`) o elimina el caso especial. |
| `ui/src/views/Settings.tsx` | Texto "como <tu nombre>" | Referencia personal; cámbialo por "por HTTP". |
| `server/rust/app/src/agent.rs` | `MODEL_NAME = "Demon Red 3"` | Nombre de tu modelo fine-tuneado. Usa uno genérico o una variable. |
| `server/rust/app/src/agent.rs` | `"CachyOS (Arch Linux), Hyprland"` | Describe tu escritorio. Detecta la distro o usa "Linux". |
| `server/rust/app/src/main.rs` | `const FISH_VOICE = "97614f6c..."` | Es la referencia de tu voz de Fish Audio. Léela de una variable de entorno o deja que el usuario la configure. |
| `server/rust/stt/src/main.rs` | Prompt inicial con nombres de tus proyectos y tu usuario | Jerga personal. Deja solo términos técnicos genéricos. |
| `server/rust/app/src/main.rs` | Rutas `~/Projects/demon-gpt` | Ya se pueden cambiar con `DEMON_HOME`; documenta el valor por defecto. |
| `demon-gpt-rust/demon_gpt.py` e `island_overlay.py` | Referencia legacy | Si no los publicas, bórralos del export. Si los publicas, marca que son legado. |

Los comentarios del tipo `"Componente" de @autor` son **atribución**, no datos personales.
Mantenlos o conviértelos en un `NOTICE`/`CREDITS.md`.

### Búsqueda rápida de rastros personales

```bash
grep -RIn --exclude-dir={node_modules,target,.git,models,data} \
  -E "TU_NOMBRE|TU_DISTRO|/home/[a-z]|tail[0-9]{6}|[a-f0-9]{24,}|@[a-z0-9.-]+\.(com|dev|net)" .
```

Revisa cada resultado. Algunos serán atribuciones legítimas; otros, datos que no quieres
publicar.

---

## 4. Armar la carpeta pública

El script `tools/export-open-source.sh` crea una copia limpia en
`../demon-gpt-opensource`:

- copia código fuente, UI (sin `node_modules`), docs y scripts de build;
- excluye `data/`, `models/`, `bin/`, `target/`, `node_modules/`, `avatar/out`;
- crea `data/`, `models/` y `static/app/` vacíos con `.gitkeep`;
- no copia `~/.hermes` ni skills;
- no toca tu proyecto original.

```bash
cd ~/Projects/demon-gpt
bash tools/export-open-source.sh
cd ../demon-gpt-opensource
```

Revisa el resultado **antes** de `git init`.

---

## 5. Revisar secretos e historial

Si es un repo nuevo:

```bash
git init
git add -A
git status            # mira qué va a entrar
git diff --cached | grep -iE "token|secret|key|password" || true
```

Herramientas útiles:

```bash
# gitleaks (si lo tienes)
gitleaks detect --source . --verbose

# trufflehog
trufflehog filesystem . --only-verified
```

Si reutilizas un repo con historia:

- asume que **todo** lo que estuvo en un commit sigue ahí;
- usa `git filter-repo` para borrar rutas o cadenas, o mejor crea un repo nuevo;
- rota cualquier clave que haya estado en el historial.

---

## 6. `.gitignore` mínimo

El export ya incluye uno. Como referencia:

```gitignore
# datos y secretos
data/*
!data/.gitkeep
.env
*.key
*.pem

# modelos y binarios
models/*
!models/.gitkeep
bin/
**/target/
**/*.gguf
**/*.bin
**/*.onnx
**/*.glb
**/*.task

# dependencias y builds
node_modules/
static/app/*
!static/app/.gitkeep
dist/
__pycache__/
*.pyc

# sistema
.DS_Store
*.log
```

Ajusta `static/avatar` y `static/demon` si decides publicar el arte.

---

## 7. README y metadatos del repo

- Título y descripción: "Demon GPT — asistente de IA local para Linux con voz, avatar y
  control del escritorio".
- Topics: `local-llm`, `ai-assistant`, `rust`, `react`, `whisper`, `linux`, `hyprland`,
  `wayland`, `privacy`, `self-hosted`.
- Capturas: usa `docs/screenshots/` con imágenes sin datos personales (chats de ejemplo,
  rutas genéricas, sin tokens).
- Aviso de seguridad en la parte superior del README.
- Enlace a `docs/INSTALACION.md`, `docs/ARQUITECTURA.md` y `docs/SEGURIDAD.md`.
- Descargo: "No afiliado a OpenAI. Usa el nombre como homenaje".

---

## 8. Checklist final

- [ ] Repo nuevo, sin historial de la máquina.
- [ ] `~/.hermes/skills` y papelera fuera.
- [ ] `data/` vacío o con ejemplos neutros.
- [ ] Sin `lan_token`, `.env`, claves de Fish/Hermes/Claude.
- [ ] Sin `.gguf`, `.bin`, `.onnx`, `.glb`, `.task` personales.
- [ ] Sin `node_modules/`, `target/`, `bin/`, `__pycache__/`.
- [ ] Tu nombre de usuario, tu distro, tus proyectos, `FISH_VOICE` y rutas personales revisadas.
- [ ] `grep` de secretos limpio.
- [ ] README con aviso de seguridad y descargo.
- [ ] Licencia y créditos de componentes.
- [ ] `SECURITY.md` con canal de reporte.
- [ ] CI mínimo (build UI + `cargo check` + gitleaks) si quieres mantenerlo.
- [ ] Revisión manual de una segunda persona antes de hacer público el repo.

---

## 9. Después de publicar

- No aceptes PRs que añadan skills o MCP sin revisión.
- Revisa issues con prompts maliciosos: son datos no confiables.
- Mantén las dependencias y los modelos actualizados.
- Si alguien reporta una vulnerabilidad, no la discutas en público hasta tener parche.
- Rota cualquier secreto que hayas publicado por error; borrar el commit no basta.
