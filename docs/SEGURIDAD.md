# Seguridad

Demon GPT es una herramienta local con capacidad de ejecutar comandos y controlar el
escritorio. Este documento explica el modelo de seguridad, sus límites y cómo desplegarla sin
regalar la máquina.

## 1. Modelo de confianza

La app asume **un solo usuario, en su propia máquina**. No hay cuentas, roles ni aislamiento
entre usuarios.

- El acceso local se concede a peticiones que llegan por loopback y con un `Host` permitido
  (`127.0.0.1`, `localhost`).
- Cualquier otra IP entra por la "puerta móvil": `data/lan.json` activo, token válido y cookie
  `demon_t` (`HttpOnly`, `SameSite=Strict`).
- El móvil solo puede usar una lista blanca de rutas (`LAN_PATHS`): chat, isla, estado, voz y
  poco más. `exec`, `admin`, `lan` y `browser` quedan fuera.
- Un `Host` inesperado desde loopback (proxy, DNS rebinding) también pasa por la puerta móvil.

## 2. Ejecución de comandos

`POST /api/code/exec` ejecuta shell sin autenticación. Es el punto más sensible.

- **Nunca expongas el puerto 6660 a Internet.** Ni con un proxy inverso, ni con un túnel
  público, ni con un `cloudflared` que reescriba el `Host`.
- El planificador (`agent.rs`) solo **propone** comandos. La UI los muestra y exige
  aprobación; la ejecución es una petición separada.
- Hay una lista de patrones bloqueados (`rm -rf /`, `mkfs`, `dd` a dispositivos, fork bombs,
  `chmod -R 777 /`, escritura a `/dev/sd*`). Es una red de seguridad, **no un sandbox**.
- `sudo` se transforma en `pkexec` para que el sistema pida contraseña con interfaz gráfica.
  Eso no hace que el comando sea seguro: solo evita que se cuelgue sin terminal.
- Los comandos se ejecutan con `cwd` en la carpeta personal y con timeout (60 s normal, 600 s
  para `pkexec`).

Recomendaciones:

- Usa una cuenta de usuario sin privilegios para la app.
- Revisa el comando completo antes de aprobar; sobre todo `curl | bash`, instalaciones y
  scripts que descargan binarios.
- Si no necesitas la pestaña Código, no la uses o elimínala de la UI.
- Considera ejecutar la app en una máquina virtual o contenedor si vas a probar prompts
  generados por terceros.

## 3. Red

| Superficie | Riesgo | Mitigación |
|---|---|---|
| `0.0.0.0:6660` | Acceso desde la LAN | Acceso móvil apagado por defecto + token. |
| `/api/code/exec` | RCE local | Loopback + aprobación + nunca exponer. |
| `/api/admin` | Cambios en Hermes/MCP | Solo local (no está en `LAN_PATHS`). |
| CDP `:9222` | Control del navegador | `--remote-allow-origins` restringido. |
| `/api/web/fetch` | SSRF hacia la red local | Solo lo invoca el usuario; trata las URLs como no confiables. |
| MCP remoto | Herramientas de terceros | Revisa el servidor y la clave; `.env` con `600`. |

Si usas Tailscale, el peer no es loopback: sigue pasando por la puerta móvil. Mantén el token.
No uses `tailscale funnel` (público) con esta app.

## 4. Secretos

- `~/.hermes/.env` (`API_SERVER_KEY`), `~/.config/fishaudio/key`, `data/lan_token`,
  `~/.config/demon-gpt/*`: permisos `600`.
- Las claves de MCP se guardan en `~/.hermes/.env`, no en `config.yaml`.
- No subas `data/`, `models/`, `.env`, `*.key` ni capturas con tokens al repositorio.
- Si publicas el repo, revisa el historial de Git: un secreto borrado en un commit sigue
  estando en la historia.

## 5. Skills, MCP y cadena de suministro

- Las skills son instrucciones que el agente lee y puede ejecutar. Una skill maliciosa puede
  pedir exfiltración, `curl | bash` o cambios de configuración.
- Los servidores MCP añaden herramientas con acceso a tu máquina o a servicios externos.
- Antes de instalar una skill o MCP:
  - lee el `SKILL.md` y los scripts;
  - comprueba el origen y el pin (commit/tag);
  - desconfía de instrucciones ocultas, variables de entorno y descargas;
  - revisa qué tools expone (`mcp_test`).
- La app borra skills a `~/.hermes/skills-papelera`; no hay `rm` automático.

## 6. Datos en reposo

- Chats, conocimiento, workspaces y estadísticas están en `data/*.json` sin cifrar.
- Cualquiera con acceso a tu usuario puede leerlos.
- El avatar y los modelos de MediaPipe se sirven localmente; el vídeo de la cámara no sale
  del navegador.
- Los archivos subidos van a `data/uploads/`.

Si el equipo es compartido, cifra el disco (LUKS/FileVault equivalente) y cierra la sesión.

## 7. Dependencias

- Rust: `cargo audit` y `cargo deny` son buenas prácticas antes de publicar.
- Node: `npm audit`; el lockfile va versionado.
- Modelos: verifica el origen y la licencia. Un GGUF es código ejecutable para el runtime:
  descárgalo de una fuente confiable.
- Binarios de Piper/whisper: descarga de releases oficiales y compara hashes cuando sea posible.

## 8. Checklist antes de abrir la app a otro dispositivo

- [ ] Acceso móvil activado solo cuando lo necesites.
- [ ] Token rotado si sospechas que se filtró (borra `data/lan_token` y reinicia).
- [ ] Firewall: `6660` solo desde la red de confianza.
- [ ] Sin `tailscale funnel` ni túneles públicos.
- [ ] HTTPS (Tailscale o proxy TLS) si vas a usar micrófono.
- [ ] Revisados los MCP y skills instalados.
- [ ] Copia de `data/` antes de experimentar.

## 9. Reportar una vulnerabilidad

Si publicas el proyecto, añade un `SECURITY.md` con un correo o un canal privado. No abras
issues públicas con detalles explotables. Incluye versión, sistema, pasos y impacto.

## 10. Aviso

Este software se ofrece tal cual, sin garantía. Ejecutar comandos sugeridos por un modelo
puede destruir datos, instalar malware o romper el sistema. La responsabilidad es de quien
aprueba el comando.
