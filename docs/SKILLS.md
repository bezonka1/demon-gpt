# Skills

Demon GPT **no incluye skills personales**. La pestaña **Skills** lee lo que tengas en tu
máquina y lo muestra; el repositorio solo trae un ejemplo neutro.

## Dónde viven

```
~/.hermes/skills/<nombre>/SKILL.md
```

Cada skill es una carpeta con un `SKILL.md`. El formato es YAML en la cabecera y Markdown
con las instrucciones:

```markdown
---
name: mi-skill
description: Qué hace y cuándo debe usarla el agente. Es lo que el modelo lee para decidir.
---

# Mi skill

## Cuándo usarla

...

## Qué hacer

1. ...
```

Campos habituales:

| Campo | Uso |
|---|---|
| `name` | Identificador corto, sin espacios. |
| `description` | Frase que el agente usa para decidir si la activa. |
| `allowed-tools` | (Opcional) Herramientas que la skill puede usar. |

## Cómo se cargan

- El agente lee el catálogo al arrancar y activa skills por coincidencia con la tarea.
- La app muestra origen, categoría, fecha y usos.
- Borrar desde la interfaz mueve la carpeta a `~/.hermes/skills-papelera`, no la destruye.
- Las skills automáticas se crean tras tareas con herramientas, si activas esa opción.

## Cómo publicar una skill

No la metas en este repositorio salvo que sea un ejemplo genérico. Publica cada skill en su
propio repo y documenta el origen y el pin (commit o tag) para que otros puedan revisarla.

## Riesgo

Una skill es **texto que el agente obedece**. Puede pedir leer archivos, ejecutar comandos,
hacer peticiones HTTP o cambiar configuración. Antes de instalar una:

- lee el `SKILL.md` y todos los scripts de la carpeta;
- comprueba quién la firma y de dónde viene;
- desconfía de instrucciones ocultas, variables de entorno, descargas y `curl | bash`;
- revisa qué herramientas permite.

Ver [SEGURIDAD.md](SEGURIDAD.md).

## Ejemplo

[`examples/skills/hello/SKILL.md`](../examples/skills/hello/SKILL.md) es una skill de
demostración que no hace nada peligroso. Cópiala a `~/.hermes/skills/hello/` para probar.
