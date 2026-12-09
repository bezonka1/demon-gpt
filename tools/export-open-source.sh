#!/usr/bin/env bash
# Arma una copia limpia de Demon GPT lista para publicar en GitHub.
#
#   bash tools/export-open-source.sh [destino]
#
# Por defecto escribe en ../demon-gpt-opensource. No modifica el proyecto original.
# No copia: data/, models/, bin/, target/, node_modules/, skills de Hermes, secretos,
# avatar/out ni binarios compilados.
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUST_SRC="${RUST_SRC:-$HOME/Projects/demon-gpt-rust/rust}"
OUT="${1:-$SRC/../demon-gpt-opensource}"
INCLUIR_AVATAR="${INCLUIR_AVATAR:-1}"

if [ -e "$OUT" ]; then
  echo "Error: $OUT ya existe. Bórralo o indica otro destino." >&2
  exit 1
fi
if [ ! -d "$RUST_SRC/app/src" ]; then
  echo "Error: no encuentro las fuentes Rust en $RUST_SRC" >&2
  echo "Define RUST_SRC=/ruta/a/demon-gpt-rust/rust y vuelve a intentarlo." >&2
  exit 1
fi

echo "Origen UI:   $SRC"
echo "Origen Rust: $RUST_SRC"
echo "Destino:     $OUT"
echo

mkdir -p "$OUT"/{docs,server/rust,ui,admin,avatar,animations,static/app,static/demon,data,models,tools}
mkdir -p "$OUT"/docs/screenshots "$OUT"/static/mediapipe

copiar() {
  local rel="$1"
  if [ -e "$SRC/$rel" ]; then
    mkdir -p "$OUT/$(dirname "$rel")"
    rsync -a "$SRC/$rel" "$OUT/$rel"
  else
    echo "  aviso: falta $SRC/$rel"
  fi
}

echo "[1/8] Documentación y metadatos"
for f in README.md LICENSE NOTICE.md SECURITY.md CONTRIBUTING.md .gitignore; do
  copiar "$f"
done
rsync -a "$SRC/docs/" "$OUT/docs/" --exclude 'screenshots/*.png' --exclude 'screenshots/*.jpg'
if [ -d "$SRC/examples" ]; then
  mkdir -p "$OUT/examples"
  rsync -a --exclude 'node_modules/' "$SRC/examples/" "$OUT/examples/"
fi
if [ -d "$SRC/.github" ]; then
  mkdir -p "$OUT/.github"
  rsync -a "$SRC/.github/" "$OUT/.github/"
fi

echo "[2/8] Interfaz (sin node_modules)"
rsync -a \
  --exclude 'node_modules/' \
  --exclude 'dist/' \
  --exclude '.vite/' \
  "$SRC/ui/" "$OUT/ui/"

echo "[3/8] Servidor Rust"
for crate in app island stt; do
  mkdir -p "$OUT/server/rust/$crate/src"
  install -m644 "$RUST_SRC/$crate/Cargo.toml" "$OUT/server/rust/$crate/Cargo.toml"
  install -m644 "$RUST_SRC/$crate/Cargo.lock" "$OUT/server/rust/$crate/Cargo.lock"
  rsync -a --exclude 'target/' "$RUST_SRC/$crate/src/" "$OUT/server/rust/$crate/src/"
  if [ -d "$RUST_SRC/$crate/tests" ]; then
    mkdir -p "$OUT/server/rust/$crate/tests"
    rsync -a "$RUST_SRC/$crate/tests/" "$OUT/server/rust/$crate/tests/"
  fi
done
[ -f "$RUST_SRC/claude_hook.py" ] && install -m644 "$RUST_SRC/claude_hook.py" "$OUT/server/claude_hook.py"

echo "[4/8] Administración y avatar"
for f in hermes_admin.py osint_lookup.py; do
  [ -f "$SRC/admin/$f" ] && install -m644 "$SRC/admin/$f" "$OUT/admin/$f"
done

# El pipeline del avatar depende de skills privadas de Blender. En el repo público solo
# se incluye el GLB terminado y una nota; los scripts se quedan en el espacio privado.
cat > "$OUT/avatar/README.md" <<'AVATAR'
# Avatar

El demonio 3D que usa la pestaña Avatar está en `../static/avatar/demon.glb`.

El pipeline de generación (Blender + esculpido + texturas horneadas + exportación) no se
incluye en este repositorio porque depende de scripts privados de Blender. Para usar otro
avatar:

1. Exporta un GLB con esqueleto humanoide.
2. Colócalo en `static/avatar/demon.glb`.
3. Revisa los nombres de huesos en `ui/src/lib/avatarRig.ts` y ajústalos si no coinciden.

El seguimiento con cámara (cara, manos y pose) se hace en el navegador con MediaPipe; los
modelos `.task` y el WASM se descargan aparte (ver `docs/INSTALACION.md`).
AVATAR

echo "[5/8] Animaciones (solo fuentes)"
rsync -a \
  --exclude 'node_modules/' \
  --exclude '.hyperframes/' \
  --exclude '*.webm' \
  "$SRC/animations/" "$OUT/animations/"

echo "[6/8] Estáticos"
[ -f "$SRC/static/logo.jpg" ] && install -m644 "$SRC/static/logo.jpg" "$OUT/static/logo.jpg"
for f in demon.js island.js intro.webm summon.webm; do
  [ -f "$SRC/static/demon/$f" ] && install -m644 "$SRC/static/demon/$f" "$OUT/static/demon/$f"
done
if [ "$INCLUIR_AVATAR" = "1" ] && [ -f "$SRC/static/avatar/demon.glb" ]; then
  mkdir -p "$OUT/static/avatar"
  install -m644 "$SRC/static/avatar/demon.glb" "$OUT/static/avatar/demon.glb"
  echo "  avatar incluido (INCLUIR_AVATAR=0 para omitirlo)"
fi

echo "[7/8] Neutralizar referencias personales"
# Se aplica solo a la copia exportada. El proyecto original no se toca.
sed -i \
  -e 's/pub const MODEL_NAME: &str = "Demon Red 3";/pub const MODEL_NAME: \&str = "Demon GPT";/' \
  -e 's/CachyOS (Arch Linux), Hyprland/Linux/' \
  "$OUT/server/rust/app/src/agent.rs"

sed -i \
  -e 's|const FISH_VOICE: &str = "[^"]*";|// Voz de Fish Audio: define FISH_VOICE_ID con tu propia referencia.\nfn fish_voice() -> String {\n    std::env::var("FISH_VOICE_ID").unwrap_or_default()\n}|' \
  -e 's/"reference_id": FISH_VOICE/"reference_id": fish_voice()/' \
  "$OUT/server/rust/app/src/main.rs"

perl -0pi -e 's/"Hola Demon\. Bug bounty.*?Hyprland\."/"Hola Demon. Programación, terminal, Git, commit, deploy, Linux, API, modelo, audio, pull request, issue."/s' \
  "$OUT/server/rust/stt/src/main.rs"

sed -i 's/Abre el proyecto de Borrowed Land/Abre el proyecto de ejemplo/' \
  "$OUT/server/rust/app/src/main.rs"

sed -i \
  -e 's/name == "bezonka"/name == "core"/g' \
  -e 's/bezonka viene conectado de serie/core viene conectado de serie/' \
  "$OUT/admin/hermes_admin.py"

sed -i 's/Servidor MCP por HTTP, como bezonka./Servidor MCP por HTTP./' \
  "$OUT/ui/src/views/Settings.tsx"

# La UI llama "bezonka" al conjunto de componentes adaptados. En la copia pública se
# neutraliza la marca y se conserva la atribución a cada autor original.
find "$OUT/ui/src" -type f \( -name '*.tsx' -o -name '*.ts' -o -name '*.css' \) -print0 |
  xargs -0 sed -i \
    -e 's|bezonka Glass Sidebar|Glass Sidebar|g' \
    -e 's|de bezonka/shadcn|de los componentes adaptados y shadcn|g' \
    -e 's|de bezonka "|del "|g' \
    -e 's|bezonka: "|Adaptado: "|g' \
    -e 's|bezonka "|Adaptado: "|g' \
    -e 's|el bezonka |el |g' \
    -e 's|bezonka||g'

sed -i 's/comunidad \*\*bezonka\*\*/comunidad/' "$OUT/README.md"
sed -i 's/comunidad bezonka/la comunidad/' "$OUT/NOTICE.md"

echo "[8/8] Huecos y utilidades"
[ -f "$SRC/finetune.py" ] && install -m644 "$SRC/finetune.py" "$OUT/finetune.py"
for d in data models static/app static/mediapipe docs/screenshots; do
  touch "$OUT/$d/.gitkeep"
done
install -m755 "$SRC/tools/export-open-source.sh" "$OUT/tools/export-open-source.sh"

# Informe de revisión: rastros personales en el código copiado.
echo "Buscando rastros personales en el código..."
grep -RIn --exclude-dir={node_modules,target,.git} --exclude=osint_catalog.json \
  -E "bezonka|CachyOS|Borrowed Land|97614f6|/home/[a-z]|tail[0-9]{6}" \
  "$OUT/server" "$OUT/ui/src" "$OUT/admin" "$OUT/avatar" "$OUT/animations" \
  2>/dev/null | cut -c1-200 > "$OUT/REVISION-MANUAL.txt" || true
# Es un informe de trabajo, no parte del repo.
grep -qxF 'REVISION-MANUAL.txt' "$OUT/.gitignore" || echo 'REVISION-MANUAL.txt' >> "$OUT/.gitignore"

echo
echo "Listo: $OUT"
echo
if [ -s "$OUT/REVISION-MANUAL.txt" ]; then
  echo "Hay rastros que revisar antes de publicar:"
  cat "$OUT/REVISION-MANUAL.txt"
  echo
  echo "Guía: docs/PUBLICAR-OPEN-SOURCE.md"
else
  echo "No se encontraron rastros personales con el patrón básico."
  echo "Aun así, revisa docs/PUBLICAR-OPEN-SOURCE.md antes de publicar."
fi
echo
echo "Siguiente paso:"
echo "  cd \"$OUT\" && git init && git add -A && git status"
