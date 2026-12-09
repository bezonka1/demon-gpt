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
