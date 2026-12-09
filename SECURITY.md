# Seguridad

## Cómo reportar una vulnerabilidad

No abras una issue pública con detalles explotables.

Escribe a **security@TU-DOMINIO** (cámbialo antes de publicar) o usa el canal privado que
indiques en el README. Incluye:

- versión o commit afectado;
- sistema operativo y cómo arrancas la app;
- pasos para reproducir;
- impacto que crees que tiene;
- prueba de concepto, si la tienes.

Intentaremos responder en unos días. Si el reporte es válido, publicaremos un parche y te
daremos crédito si lo deseas.

## Alcance

Entra en alcance:

- el servidor `demon-gpt` (rutas HTTP, SSE, ejecución de comandos, acceso móvil);
- la isla `demon-island` y el hook de Claude;
- el puente `admin/hermes_admin.py`;
- la interfaz `ui/`.

Queda fuera de alcance:

- fallos que requieran acceso físico o una cuenta ya comprometida;
- problemas de configuración documentados como inseguros (por ejemplo, exponer el puerto
  `6660` a Internet);
- vulnerabilidades en modelos, skills o servidores MCP de terceros que tú instales;
- ataques de denegación de servicio locales.

## Modelo de seguridad, en una frase

Demon GPT asume **un usuario en su propia máquina**. El acceso remoto es opcional, va por
token y solo para una lista blanca de rutas. `POST /api/code/exec` ejecuta shell y **no tiene
autenticación**: nunca expongas el puerto a Internet.

Lee [docs/SEGURIDAD.md](docs/SEGURIDAD.md) antes de desplegarlo en red.

## Versiones soportadas

Solo la rama principal. No hay versiones estables todavía.
