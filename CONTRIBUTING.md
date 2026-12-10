# Contribuir

Gracias por el interés. Este es un proyecto personal, así que las contribuciones se revisan
con calma y no todas entran.

## Antes de abrir un PR

- Abre una issue para discutir cambios grandes.
- Mantén el estilo del código que ya existe (comentarios en español, nombres claros).
- No añadas dependencias nuevas sin justificarlo.
- No incluyas datos personales, chats, claves, modelos ni skills.

## Qué buscamos

- Correcciones de bugs con pasos claros para reproducir.
- Mejoras de accesibilidad y de la interfaz.
- Compatibilidad con otras distribuciones y entornos de escritorio.
- Documentación y ejemplos genéricos.
- Endurecimiento de seguridad (con cuidado: la app es potente por diseño).

## Qué evitamos

- Skills o servidores MCP personales dentro del repo.
- Código que ejecute comandos sin aprobación del usuario.
- Telemetría, analítica o llamadas a servicios no documentadas.
- Reescrituras masivas sin discusión previa.

## Comprobaciones

```bash
# Interfaz
cd ui && npm install && npm run build

# Servidor
cd server/rust/app && cargo check

# Isla
cd server/rust/island && cargo check
```

Si tocas la seguridad o la ejecución de comandos, explica el impacto en el PR.

## Licencia

Al contribuir aceptas que tu aporte se publique bajo la licencia del proyecto
(PolyForm Noncommercial 1.0.0). Es decir: cualquiera podrá usar y modificar el código para
fines no comerciales, pero nadie podrá venderlo ni explotarlo comercialmente.
