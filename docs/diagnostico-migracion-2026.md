# Diagnóstico de migración · Cinnamon Animation 2D

**Fecha:** 2026-12-18 · **Versión analizada:** 0.7.0-beta.3 (`arena/031a72bd-cinnamon-animation2d`)

> Documento de diagnóstico. **No se ha migrado nada**: la app sigue siendo la misma base
> (motor clásico + islas React) con las reparaciones de esta ronda ya integradas.

---

## 1. Qué hay hoy (medido, no estimado)

| Pieza | Tamaño / forma |
| --- | --- |
| `app.js` (motor + UI) | 9 611 líneas, 164 declaraciones de estado en el ámbito del módulo |
| Referencias directas al DOM | 387 selectores `#id` distintos, 131 `id` estáticos en `index.html` (el resto se crean al vuelo) |
| CSS | 14 archivos encadenados (`styles.css` → `alpha065-ui.css` → `cinnamon07-ui.css`), 297 `!important` |
| React + TypeScript | 10 archivos (~1 912 líneas): `RigDialog`, `ExportMenu`, `StudioBrand`, `src/rig/*`, `src/export/*` |
| Puente entre ambos mundos | `window.CinnamonRigBridge` + eventos `CustomEvent` en `window` (`cinnamon:rig-change`, `export-action`…) |
| Pruebas | 246 aserciones de UI (`npm run test:ui`) + modelo de rig aparte + verificación manual en Chromium móvil/escritorio |
| Empaquetado | Vite 7 + Capacitor 7 (WebView Android), APK universal vía GitHub Actions |

La arquitectura real es **un motor imperativo con estado global mutable** que dibuja sobre
`<canvas>` y manipula el DOM a mano, **más islas React** montadas en huecos concretos
(`#export-menu-root`, `#point-rig-root`) que se sincronizan por eventos. TypeScript solo
cubre lo nuevo (rig, MP4, carpeta de exportación).

---

## 2. Qué se aprendió reparando (síntomas que apuntan a la arquitectura)

Los fallos corregidos en esta ronda son representativos del coste de la base actual:

1. **MP4 falso** (PNG renombrado): el exportador no comprobaba que el codificador existiera.
   Se resolvió con `getFirstEncodableVideoCodec` + validación ISO-BMFF del contenedor
   (`src/export/mp4.ts`). El problema no era React ni la falta de framework, sino la ausencia
   de una capa de servicios con contratos y pruebas.
2. **Carpeta de exportación no recordada**: no había un módulo de persistencia; el estado
   vivía en variables sueltas. `src/export/folder.ts` (IndexedDB + permisos) lo encapsula.
3. **Paneles que tapaban el lienzo en móvil**: el CSS se pisaba entre 14 archivos con
   porcentajes resueltos contra contenedores distintos (`contain: layout` en `.stage-wrap`
   hace que `position: fixed` se resuelva contra él). Cada arreglo exige descubrir qué capa
   gana; es el impuesto del CSS acumulativo.
4. **Barra superior y controles de línea de tiempo fuera de pantalla** a 390 px: reglas
   `@media (max-width:430px)` de un archivo viejo (`min-width: 83px`) anulaban el diseño
   nuevo. Se corrigió con reglas más específicas (`#exportBtn`) y una fila desplazable.
5. **Estado de herramientas que se perdía al plegar paneles**: el estado está en 164
   variables; tocar una pantalla exige saber cuáles se reinician. Ya hay guardas
   (`resetRigContext` solo al cambiar de clip), pero no hay una fuente única de verdad.

Conclusión: **la deuda no es "no usar React"**, es la falta de **fronteras**: modelo de
documento, render, persistencia, exportación y UI comparten el mismo espacio mutable.

---

## 3. Opciones evaluadas

### A. Quedarse en vanilla + modularizar (sin migración)
- Extraer `document-model`, `render-engine`, `persistence`, `export-service` como módulos ES/TS
  con contratos y pruebas; la UI sigue en `app.js` pero solo llama servicios.
- **Coste:** medio-bajo · **Riesgo:** bajo · **Ganancia:** alta en estabilidad.
- **Límite:** la UI sigue siendo 9 600 líneas de DOM imperativo; las pantallas nuevas
  (editor de rig, exportación) seguirían siendo islas React conviviendo con lo demás.

### B. Reescritura completa React + TS + Tailwind ("big bang")
- **Coste:** muy alto (meses). Habría que reimplementar lienzo, timeline, capas, rig,
  exportación, undo/redo y compatibilidad de almacenamiento antes de tener paridad.
- **Riesgo:** alto. Los formatos persistidos (`lig-projects-v1`, `lig-animation-projects`,
  `clip.rig`, `bones[]`, export v1) son intocables; una reescritura los pone en peligro y
  el usuario perdería proyectos.
- **No recomendado** con la base actual y sin red de pruebas de regresión visual.

### C. Migración incremental "strangler" (recomendada)
Mantener la app funcionando y **reemplazar por dentro**, pantalla a pantalla, con el motor
extraído primero. React/TS/Tailwind se usan donde aportan (paneles, modales, estados
complejos) y el canvas sigue siendo canvas.

---

## 4. Plan recomendado (C), por fases

**Fase 0 · Red de seguridad (1–2 semanas)**
- Congelar contratos de datos: pruebas que abran proyectos legacy y comparen el JSON
  resultante (ya existe `tests/rig-legacy-load.mjs`; ampliarlo a clips, capas y keyframes).
- Pruebas de regresión visual del lienzo (captura por fotograma) en escritorio y móvil.

**Fase 1 · Extraer el motor (2–4 semanas)**
- `src/engine/document.ts` (tipos de proyecto/clip/capa/fotograma, migraciones),
  `src/engine/render.ts` (composición, rig, capas), `src/engine/history.ts` (undo/redo).
- `app.js` deja de tener estado global: consume un `store` mínimo con suscripciones.
- Criterio de salida: `app.js` baja de 9 600 a ~5 000 líneas y no queda lógica de dibujo en él.

**Fase 2 · Persistencia y exportación como servicios (1–2 semanas)**
- Unificar `localStorage` + IndexedDB en `src/storage/` con versionado explícito.
- `src/export/` ya tiene MP4 y carpeta; falta extraer PNG/proyecto y la cola de exportación.

**Fase 3 · UI por pantallas (4–8 semanas)**
- Orden sugerido por riesgo/beneficio: **Capas → Ajustes de clip → Exportación → Rig**,
  y al final timeline y barra de herramientas (las de mayor interacción con el canvas).
- Cada pantalla nueva en React + TS + Tailwind, montada sobre el mismo `store`; la vieja se
  retira cuando la nueva pasa las pruebas de paridad.
- Tailwind solo en componentes nuevos; los 14 CSS legacy se reducen a tokens y se eliminan
  por bloques (empezando por los `!important` de `alpha*`).

**Fase 4 · Limpieza**
- Retirar `app.js` cuando no quede ninguna pantalla montada desde él.
- Medir: arranque en WebView Android, memoria en móvil, tiempo de exportación.

**Esfuerzo orientativo:** 2–4 meses de una persona para paridad completa; la Fase 0–1 ya
aporta la mayor parte de la estabilidad sin tocar la UI.

---

## 5. Reglas que la migración no puede romper

- Claves y formatos persistidos: `lig-projects-v1`, `lig-animation-projects`
  (`library`, `state`), `lig-project`, export v1 `lig-animation-project`.
- `clip.rig`, `bones[]`, asociaciones punto↔capa y poses por fotograma.
- Comportamiento verificado en esta ronda: MP4 real con validación de contenedor y fallback
  de códec, carpeta de exportación recordada, paneles móviles que no tapan el lienzo,
  estado de herramientas al plegar el panel de Huesos.

## 6. Dictamen

Migrar **sí**, pero **incremental y después de extraer el motor**; no reescribir de golpe.
El mayor retorno inmediato está en las Fases 0–2 (servicios + pruebas), que se pueden hacer
sin cambiar una sola pantalla y sin riesgo para los proyectos existentes. React + TypeScript +
Tailwind son la meta razonable para la UI, no el punto de partida.
