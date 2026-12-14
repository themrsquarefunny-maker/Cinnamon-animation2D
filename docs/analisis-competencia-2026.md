# Cinnamon-animation2D · Análisis competitivo y backlog priorizado

**Fecha:** 14 de diciembre de 2026
**Base analizada:** Cinnamon-animation2D 0.5.0 Beta (alpha 11, rama `arena/8937c6de-cinnamon-animation2d`)
**Objetivo:** identificar qué funciones de ToonSquid, FlipaClip, ibisPaint, Rough Animator y Procreate Dreams necesita la app, y en qué orden implementarlas.

---

## 1. Resumen ejecutivo

Cinnamon ya cubre el núcleo de un estudio de animación cuadro a cuadro: clips con subcapas, keyframes de movimiento, recursos reutilizables, exposición por fotograma, FPS de 1 a 60 con preservación de tiempos, lienzo configurable, portapapeles de fotogramas y exportación MP4/PNG/JSON. Lo que falta no es "más app de dibujo", sino **cerrar el ciclo de publicación**, **mejorar la entrada con lápiz** y **permitir editar el dibujo por partes**.

### Las 10 necesidades más urgentes

| # | Necesidad | Por qué la tiene la competencia | Sin ella… |
|---|---|---|---|
| 1 | **Exportar GIF** | ToonSquid, FlipaClip y Rough Animator exportan GIF ([ToonSquid](https://toonsquid.com/handbook/export/gif/), [FlipaClip](https://apps.apple.com/us/app/flipaclip-draw-2d-animation/id1101848914), [Rough Animator](https://roughanimator.com/userguide/?ios=)); ibisPaint solo guarda vídeo | El formato natural para compartir bucles y stickers no existe |
| 2 | **Secuencia PNG/ZIP y hoja de sprites** | ToonSquid y FlipaClip la ofrecen (en FlipaClip es Plus); Rough Animator exporta secuencia PNG con transparencia | No se puede integrar en editores de vídeo ni en motores de juego |
| 3 | **Ajustes de exportación: rango, resolución, transparencia, FPS** | ToonSquid permite rango, resolución, FPS, calidad y alfa; FlipaClip incluye presets y fondo transparente | El MP4 siempre sale a resolución de proyecto y timeline completo |
| 4 | **Presión del lápiz y rechazo de palma** | ToonSquid soporta presión; FlipaClip soporta S Pen/SonarPen; ibisPaint dibuja a 120 fps con estabilizador | El trazo se siente "de dedo" en tabletas con lápiz |
| 5 | **Piel de cebolla completa** | Tinte, bucle, antes/después, saltos, opacidad inicial/final y por capa en ToonSquid, FlipaClip e ibisPaint | Las interpolaciones (inbetweens) son más lentas de alinear |
| 6 | **Modos de reproducción: bucle, ping-pong, una vez y rango** | ibisPaint los tiene explícitos; Rough Animator añade rango de reproducción | No se puede revisar un ciclo sin reproducir todo |
| 7 | **Selección (lazo/rectángulo/varita) y transformar píxeles** | ToonSquid, FlipaClip e ibisPaint tienen lazo, varita y transformación de selección | Corregir una mano o un ojo exige redibujar el fotograma |
| 8 | **Texto y bocadillos** | ToonSquid (capas de texto y fuentes), FlipaClip (texto), ibisPaint (texto con contorno y fuentes) | Los diálogos y títulos se tienen que dibujar a mano o en otra app |
| 9 | **Modos de fusión, bloqueo alfa y máscara de recorte** | ToonSquid (blend modes y masking), FlipaClip (blend, clipping, alpha lock, glow), ibisPaint (27 modos) | Sombreado y efectos requieren bocetos separados y trabajo manual |
| 10 | **Audio con forma de onda, grabación y varias pistas** | FlipaClip graba voz y mezcla pistas; Rough Animator dibuja la onda; ibisPaint añade audio a la animación | Sincronizar diálogo o música es a ciegas |

### Tres apuestas estratégicas

1. **Ser el estudio de animación gratuito, local y sin cuenta que publica en un toque.** ToonSquid es de pago y solo iPad; FlipaClip es gratuito con marca de agua y límites; ibisPaint está pensado para ilustración. Cinnamon puede ganar en "abrir, animar, exportar GIF/MP4, listo", sin cuentas ni nube.
2. **No competir en cantidad de pinceles.** ibisPaint anuncia más de 130.000 pinceles y 30.000 materiales ([App Store](https://apps.apple.com/ch/app/ibis-paint/id441179131)); igualar eso no es viable ni diferencial. La ventaja debe estar en el flujo de animación y en un puñado de pinceles excelentes con presión.
3. **Priorizar edición por partes sobre efectos espectaculares.** Lazo + texto + modos de fusión aportan más al trabajo diario que huesos, 3D o IA.

---

## 2. Radiografía de la competencia

### 2.1 ToonSquid (iPad, orientado a profesionales)

**Pilares** (Handbook oficial: [índice](https://toonsquid.com/handbook/all/)):

- **Timeline por capas de animación y dibujos**: cada capa de animación contiene dibujos con duración propia; se pueden recortar, mover, duplicar y poner en bucle. FPS de 1 a 60.
- **Escenas, clips y símbolos**: un proyecto puede tener varias escenas; los símbolos permiten reutilizar animaciones.
- **Capas de tipos**: píxel, vector, grupo, fondo, cámara, audio y vídeo; máscaras y modos de fusión.
- **Keyframes con curvas de easing**, rutas de movimiento, jerarquías y capas de transformación.
- **Onion skin avanzado**: vecinos por dibujos o por fotogramas, tinte configurable, orden delante/detrás, bucle, opacidad individual y **out-of-pegs / shift-and-trace** para desplazar temporalmente los dibujos vecinos ([Onion Skinning](https://toonsquid.com/handbook/layers/onion_skin/)).
- **Herramientas de dibujo**: selección con transformación, texto con fuentes, rutas y biblioteca de formas, pinceles con texturas, editor de pincel, shape assist, licuar, guías (cuadrícula, isométrica, perspectiva, simetría, regla), efectos (desenfoque, ajustes, pixelado, chroma key, halftone, warp, drop shadow, ruido, parallax…).
- **Exportación**: MP4/MOV con alfa (ProRes), GIF con calidad/rango/resolución, imagen, secuencia de imágenes, PSD por capas y proyecto ([Export](https://toonsquid.com/handbook/export/overview/)).
- **ToonSquid 2.0** añade grupos con transformación y bucle, keyframes por punto de control, easing por defecto y exportar solo dibujos ([novedades 2.0](https://toonsquid.com/updates/ToonSquid-2/)).

**Qué copiar:** el modelo mental "capa de animación → dibujos con duración", el onion skin completo, out-of-pegs, escenas/símbolos, easing y las opciones de exportación.
**Qué no copiar:** la complejidad de 20 tipos de capa, PSD, vectores, bones/mesh y parallax; no son necesarios para el público objetivo actual.

### 2.2 FlipaClip (móvil masivo)

**Pilares** ([App Store](https://apps.apple.com/us/app/flipaclip-draw-2d-animation/id1101848914), [Google Play](https://play.google.com/store/apps/details?id=com.vblast.flipaclip&hl=en)):

- **Dos layouts** (Classic y Studio) y un timeline único con dibujos, fotogramas, imágenes, vídeos y audio.
- **Groups/scenes**: agrupar fotogramas, estirar grupos, repetir o poner en bucle; "Draw Outside the Canvas" para guardar piezas fuera del encuadre.
- **Undo anything**: deshacer alcanza todo el proyecto, incluso fotogramas o capas borradas.
- **Capas**: 3 gratis / 10 con Plus; modos de fusión, clipping mask, alpha lock, glow y Pixel Effect.
- **Dibujo**: pinceles, lápiz, lasso, relleno, borrador, regla, espejo, texto; presión con S Pen/SonarPen.
- **Onion skin**: colores (rojo antes / verde después), bucle, frames before/after, transparencia y frame skipping ([KB](https://support.flipaclip.com/article/17-onion-skinning)).
- **Audio**: voz, música y efectos; varias pistas (6 en Android / 8 en iOS según su documentación), biblioteca de sonidos y Voice Maker.
- **Rotoscopia**: importar vídeo o fotos para calcar; Magic Cut (IA) para recortar imágenes.
- **Exportación**: MP4, GIF y secuencia PNG (Plus); fondo transparente solo en GIF y PNG; marca de agua salvo Plus.

**Qué copiar:** la simplicidad del timeline único, los grupos con bucle, dibujar fuera del lienzo, el deshacer global, la grabación de voz y el export directo.
**Qué no copiar:** IA, marca de agua, límites por suscripción y la comunidad/social.

### 2.3 ibisPaint (ilustración con animación)

**Pilares** ([About](https://ibispaint.com/about.jsp?lang=en), [guía de animación](https://admin.ibispaint.com/lecture/index.jsp?no=182)):

- **Dibujo**: más de 130.000 pinceles, 30.000 materiales, 3.000 fuentes, 86 filtros, 46 screentones y 27 modos de fusión (cifras de su ficha oficial); pinceles a 120 fps, estabilizador, herramientas vectoriales, referencia, reglas radiales y de simetría.
- **Animación sencilla pero bien resuelta**: barra de fotogramas con FPS, duración por fotograma, duplicar/eliminar/reordenar, **loop / ping-pong / one-shot**, y onion skin con modo de visualización, número de vecinos, opacidad inicial y final y color por vecino.
- **Audio** en la animación (función premium) y exportación de vídeo animado.
- **Proceso**: grabación del timelapse de dibujo, nube y comunidad.
- **Ajustes**: capas de ajuste con filtros editables, paletas múltiples, borradores y relleno envolvente, entre otros.

**Qué copiar:** la configuración de onion skin, el ping-pong, la duración por fotograma (ya existe), los filtros y ajustes, las guías de simetría, las paletas múltiples y el timelapse.
**Qué no copiar:** catálogo gigante de pinceles/materiales, manga, nube y comunidad.

### 2.4 Rough Animator y Procreate Dreams (referencias de flujo)

- **Rough Animator**: rango de reproducción, audio con **forma de onda**, importar secuencia de imágenes, shift-and-trace (onion transform), atajos personalizables y exportación GIF/PNG con transparencia ([guía](https://roughanimator.com/userguide/?ios=)).
- **Procreate Dreams**: mezcla flipbook cuadro a cuadro con keyframes, onion configurable, importación de vídeo/audio, modos de fusión, clipping/máscaras, filtros animables y easing ([App Store](https://apps.apple.com/jp/app/procreate-dreams/id1595520602?l=en-US&platform=iphone)).

**Qué copiar:** rango de reproducción, waveform, easing y la convivencia natural entre dibujo y keyframes.

---

## 3. Matriz comparativa

Leyenda: ✅ disponible · 🟡 parcial o limitado · ❌ no disponible · n/d no aplica o no verificado.

| Capacidad | Cinnamon 0.5 | ToonSquid | FlipaClip | ibisPaint |
|---|---|---|---|---|
| Timeline cuadro a cuadro | ✅ clips + subcapas | ✅ | ✅ | ✅ |
| Exposición por fotograma | ✅ 1–120 | ✅ | ✅ | ✅ |
| FPS configurable | ✅ 1–60 | ✅ 1–60 | ✅ | ✅ |
| Onion skin básico | ✅ + beta | ✅ | ✅ | ✅ |
| Onion: tinte, antes/después, bucle, saltos | 🟡 solo nº y opacidad | ✅ | ✅ | 🟡 tinte/opacidad |
| Onion por capa / delante-detrás / shift-and-trace | ❌ | ✅ | 🟡 | 🟡 |
| Reproducción bucle / ping-pong / una vez | 🟡 solo bucle beta | 🟡 | 🟡 | ✅ |
| Rango de reproducción | ❌ | 🟡 | ❌ | ❌ |
| Capas de dibujo dentro de clips | ✅ | ✅ | ✅ | ✅ |
| Modos de fusión | ❌ | ✅ | ✅ | ✅ |
| Máscara de recorte | ❌ | ✅ | ✅ | ✅ |
| Bloqueo alfa | ❌ | ✅ | ✅ | ✅ |
| Grupos/anidación de capas o escenas | 🟡 clips, sin anidar | ✅ | ✅ | ❌ |
| Cámara | ❌ | ✅ | ❌ | ❌ |
| Texto y fuentes | ❌ | ✅ | ✅ | ✅ |
| Bocadillos / líneas de cómic | ❌ | 🟡 (formas + texto) | ✅ (texto) | ✅ |
| Selección lazo / rectángulo / varita | ❌ | ✅ | ✅ lazo | ✅ |
| Transformar solo una parte del dibujo | ❌ (solo fotograma) | ✅ | ✅ | ✅ |
| Filtros / ajustes | ❌ | ✅ | 🟡 (blur/smudge) | ✅ 86 |
| Pinceles con presión | ❌ | ✅ | ✅ | ✅ |
| Texturas de pincel / editor de pincel | ❌ | ✅ | 🟡 | ✅ |
| Desenfocar / difuminar (smudge) | ❌ | ✅ | ✅ | ✅ |
| Licuar / deformar malla | ❌ | ✅ | ❌ | ✅ |
| Reglas: simetría, perspectiva, isométrica | 🟡 cuadrícula | ✅ | ✅ regla/espejo | ✅ |
| Audio importado | ✅ MP3 | ✅ | ✅ | ✅ |
| Varias pistas de audio | 🟡 una por clip | ✅ | ✅ | ✅ |
| Grabación de voz | ❌ | n/d | ✅ | 🟡 importa audio/vídeo |
| Forma de onda en timeline | ❌ | ✅ | ✅ | ✅ |
| Importar vídeo / rotoscopia | ❌ marcador beta | ✅ capa de vídeo | ✅ | ❌ |
| Exportar MP4 | ✅ (H.264) | ✅ | ✅ | ✅ |
| Exportar GIF | ❌ | ✅ | ✅ | ❌ solo vídeo |
| Exportar secuencia PNG/ZIP | ❌ | ✅ | ✅ Plus | 🟡 solo imágenes |
| Exportar PSD por capas | ❌ | ✅ | ❌ | ✅ |
| Fondo transparente | ❌ | ✅ | 🟡 GIF/PNG | ✅ |
| Ajustes de exportación (rango/resolución/FPS) | 🟡 | ✅ | ✅ | 🟡 |
| Keyframes de transformación | ✅ | ✅ | 🟡 | 🟡 |
| Curvas de easing | ❌ (lineal) | ✅ | ❌ | ❌ |
| Símbolos / recursos reutilizables | ✅ | ✅ | 🟡 grupos | ❌ |
| Escenas múltiples | ❌ | ✅ | ✅ grupos | ❌ |
| Deshacer global | 🟡 15 pasos, por capa | ✅ | ✅ "anything" | ✅ |
| Búsqueda / carpetas de proyectos | ❌ | ✅ | ✅ | ✅ |
| Copia de seguridad / importar todo | 🟡 JSON por proyecto | ✅ | 🟡 | ✅ nube |
| Timelapse del proceso | ❌ | ❌ | ❌ | ✅ |
| Nube / colaboración | ❌ | 🟡 archivos | 🟡 | ✅ |
| IA integrada | ❌ | ❌ | ✅ Magic Cut / voz | ✅ superresolución |
| Sin cuenta, sin marca de agua, gratis | ✅ | de pago | ❌ | 🟡 |

> Nota: la matriz marca lo que la app **ya tiene**, no lo que podría hacerse con trabajo extra. "🟡" indica que existe una versión mínima o una aproximación.

---

## 4. Estado real de Cinnamon 0.5.0

### Fortalezas que conviene proteger

- **Modelo de clips + subcapas + movimiento**: pocas apps gratuitas permiten agrupar subcapas y animarlas con keyframes dentro de un clip, además de mezclar clips de composición.
- **Tiempos en segundos**: cambiar FPS conserva duraciones y keyframes; el cabezal admite decimales.
- **Recursos/símbolos** dentro del proyecto y viajando en el JSON.
- **100 % local**: IndexedDB + JSON exportable, sin cuenta.
- **Lienzo configurable** de 64 a 4096 px y FPS de 1 a 60.
- **Portapapeles de fotogramas** con exposición y keyframes (alpha 11).
- **Exportación MP4 con audio**, PNG y proyecto; pruebas automatizadas del flujo principal.

### Límites y deuda técnica relevantes

| Tema | Estado actual | Riesgo si no se corrige |
|---|---|---|
| Exportación | Solo MP4 (H.264, requiere WebCodecs), PNG del fotograma actual y JSON | Sin GIF/secuencia se pierde el público que comparte bucles |
| Rango de exportación | Siempre timeline completo | Clips de prueba o escenas largas no se pueden exportar por partes |
| Resolución de exportación | Fija al tamaño del proyecto | No hay presets para TikTok/Reel/YouTube |
| Transparencia | No existe | No se puede componer sobre otros vídeos |
| Entrada | Presión ignorada; sin rechazo de palma | Mala experiencia con lápiz en tabletas |
| Onion skin | Beta con solo número y opacidad; sin tinte ni bucle; un solo ámbito | Menos útil para ciclos e inbetweens |
| Reproducción | Solo bucle/una vez global; sin ping-pong ni rango | Revisar un ciclo corto obliga a reproducir todo |
| Edición | Sin selección, texto, filtros, blend ni máscaras | Cada corrección implica redibujar |
| Audio | MP3 por clip, sin onda, sin grabación, sin volumen/mute | Sincronizar voz es a ciegas |
| Vídeo | Clip marcador beta, sin vídeo real | No hay rotoscopia |
| Historial | 15 pasos, se reinicia al cambiar de clip o capa | "Deshacer" no es confiable en proyectos grandes |
| Biblioteca | Tarjetas ordenadas por fecha, sin búsqueda ni carpetas | Difícil manejar decenas de proyectos |
| Almacenamiento | Frames como data URLs base64 en IndexedDB | Cuota y memoria frágiles con 4096 px / 2400 fotogramas |
| Exportación en hilo principal | `exportMp4` renderiza y codifica en el hilo de UI | Tirones y riesgo de bloqueo en Android |
| Límites | 2400 dibujos, 200 s de timeline, 15 pasos de undo | Correctos como protección, pero poco visibles |

---

## 5. Brechas priorizadas

Escala de impacto: 1 (bajo) a 5 (alto). Esfuerzo: S (≤1 día), M (2–4 días), L (1–2 semanas), XL (arquitectura).

| # | Necesidad | Competencia que la valida | Impacto | Esfuerzo | Riesgo | Fase |
|---|---|---|---|---|---|---|
| 1 | GIF con rango, resolución, FPS y calidad | ToonSquid, FlipaClip, Rough Animator | 5 | M | Medio (encoder) | Alpha 12 |
| 2 | Secuencia PNG/ZIP y hoja de sprites | ToonSquid, FlipaClip, Rough Animator | 5 | M | Bajo | Alpha 12 |
| 3 | Ajustes de exportación (rango, resolución, alfa, FPS) | ToonSquid, FlipaClip | 5 | M | Medio (refactor) | Alpha 12 |
| 4 | Presión y rechazo de palma | ToonSquid, FlipaClip, ibisPaint | 5 | S/M | Bajo | Alpha 12 |
| 5 | Onion completo (tinte, bucle, saltos, capas) | ToonSquid, FlipaClip, ibisPaint | 5 | S/M | Bajo | Alpha 12 |
| 6 | Modos de reproducción y rango | ibisPaint, Rough Animator | 4 | S | Bajo | Alpha 12 |
| 7 | Selección y transformación de píxeles | ToonSquid, FlipaClip, ibisPaint | 5 | L | Medio | Alpha 13 |
| 8 | Texto y bocadillos | ToonSquid, FlipaClip, ibisPaint | 5 | L | Medio | Alpha 13 |
| 9 | Modos de fusión, alpha lock, clipping | ToonSquid, FlipaClip, ibisPaint | 4 | M/L | Medio | Alpha 13 |
| 10 | Filtros y ajustes | ibisPaint, ToonSquid, Procreate Dreams | 4 | M/L | Bajo/Medio | Alpha 13 |
| 11 | Forma de onda + grabación + volumen/mute | FlipaClip, Rough Animator | 4 | M | Medio (códecs) | Alpha 13 |
| 12 | Guías de simetría/regla/perspectiva | ToonSquid, FlipaClip, ibisPaint | 4 | M | Bajo | Alpha 13 |
| 13 | Deshacer global + panel de historial | FlipaClip, ToonSquid, ibisPaint | 4 | M/L | Medio | Alpha 13 |
| 14 | Cambiar tamaño/recortar lienzo tras crear | ToonSquid (crop), ibisPaint | 4 | M | Medio | Alpha 12/13 |
| 15 | Copia de seguridad total + restaurar | ToonSquid, FlipaClip, ibisPaint | 4 | S | Bajo | Alpha 12 |
| 16 | Biblioteca: búsqueda, orden, carpetas, uso de almacenamiento | ToonSquid, FlipaClip, ibisPaint | 3 | S/M | Bajo | Alpha 12 |
| 17 | Dibujar fuera del lienzo | FlipaClip | 3 | M | Bajo/Medio | Alpha 13 |
| 18 | Grupos/escenas anidables con bucle | ToonSquid, FlipaClip | 4 | XL | Alto | Alpha 14 |
| 19 | Importar vídeo/rotoscopia | ToonSquid, FlipaClip | 4 | L/XL | Alto (códecs) | Alpha 14 |
| 20 | Curvas de easing | ToonSquid, Procreate Dreams | 3 | M | Bajo | Alpha 14 |
| 21 | Cámara con keyframes | ToonSquid | 3 | M/L | Medio | Alpha 14 |
| 22 | Timelapse del proceso | ibisPaint | 2 | M | Bajo | Alpha 14 |
| 23 | Exportar PSD por capas | ToonSquid, ibisPaint | 2 | L | Alto | Backlog |
| 24 | Nube/social/IA | FlipaClip, ibisPaint | 1 | XL | Muy alto | Descartado |

---

## 6. Roadmap propuesto

### Alpha 12 · "Publicar y dibujar con lápiz" (prioridad máxima)

Objetivo: que cualquier animación terminada se pueda compartir en el formato correcto y que dibujar con lápiz se sienta natural. Son mejoras pequeñas sobre la arquitectura actual.

#### 12.1 Exportar GIF

- **Qué:** menú "Exportar GIF" con rango (desde/hasta), resolución (escala), FPS de salida, número de bucles, calidad (colores) y transparencia binaria.
- **Cómo:** reutilizar `renderExportFrame(context, frame, includeBackground)` y `exportCompositeData`; cuantizar a 256 colores; codificar LZW en un Web Worker para no bloquear la UI; transferir `ImageBitmap` en lugar de data URLs. Se puede usar una librería pequeña (`gifenc`) o un codificador propio (~250 líneas). El GIF no soporta alfa parcial: aplicar umbral de transparencia.
- **Criterio de aceptación:** un GIF de 5 s a 12 fps y 640×360 se genera sin congelar la interfaz, respeta el rango y se reproduce en el navegador y en Android.
- **Riesgo:** el GIF es pesado en resoluciones altas; limitar por defecto a 640–720 px y avisar del tamaño estimado.

#### 12.2 Secuencia PNG/ZIP y hoja de sprites

- **Qué:** "Secuencia PNG (ZIP)" y "Hoja de sprites" con opciones de columnas, margen, fondo transparente, rango y escala.
- **Cómo:** renderizar cada fotograma con `renderExportFrame`, codificar con `canvas.toBlob('image/png')`, empaquetar con ZIP sin compresión (los PNG ya están comprimidos) o `fflate`; incluir un `metadata.json` con FPS, tamaño y duración. Para la hoja de sprites, componer en una cuadrícula y ofrecer el JSON de coordenadas.
- **Criterio de aceptación:** el ZIP se descarga/comparte correctamente en Android y contiene N imágenes numeradas; la hoja de sprites se abre en un editor externo sin recortes.
- **Riesgo:** memoria al retener todos los PNG; escribir el ZIP de forma incremental y liberar cada blob.

#### 12.3 Ajustes de exportación unificados

- **Qué:** un modal común para MP4/GIF/PNG con rango, resolución (proyecto, 1080p, 720p, 1080×1920, 1080×1080, personalizada), escala de muestreo (suave/vecino para pixel art), transparencia, audio sí/no y FPS.
- **Cómo:** extraer un objeto `exportOptions` y pasarlo a `exportMp4`; `renderExportFrame` debe aceptar un contexto de tamaño de salida y aplicar la escala. Para transparencia en vídeo, evaluar WebM VP9 con alfa (Mediabunny) y dejar claro que MP4/H.264 no admite alfa; la secuencia PNG y el GIF sí.
- **Criterio de aceptación:** exportar el mismo proyecto a 1080×1920 recortando por escala no deforma la animación; el rango excluye los clips fuera de él.
- **Riesgo:** el render actual usa W/H globales; refactorizar para aceptar dimensiones de destino sin romper la vista previa.

#### 12.4 Presión del lápiz y rechazo de palma

- **Qué:** dinámica de tamaño y/u opacidad según `PointerEvent.pressure`, opción "solo lápiz", sensibilidad y curva en los ajustes del pincel; el dedo deja de dibujar cuando se detecta un lápiz activo.
- **Cómo:** leer `pressure`, `pointerType` y `tiltX/Y` en `beginDrawing`/`pointermove`; cambiar `drawSegment` para estampar segmentos con radio variable (interpolar subdiviendo el trazo) en lugar de un `lineWidth` fijo; aplicar la misma lógica al borrador. Guardar `pressure.size`/`pressure.opacity` en `defaultBrushSettings`.
- **Criterio de aceptación:** en una tableta Android con lápiz, un trazo varía de grosor de forma continua; apoyar la palma no pinta; con el dedo sigue funcionando si se desactiva "solo lápiz".
- **Riesgo:** `pressure` vale 0.5 en muchos navegadores sin lápiz; detectar `pointerType === 'pen'` antes de activar la dinámica.

#### 12.5 Piel de cebolla completa

- **Qué:** panel propio (mantener pulsado el botón de cebolla) con: vecinos antes/después por separado, intervalo (skip), tinte anterior/siguiente y modo tinte/original, opacidad inicial y final, delante/detrás, bucle y activación por capa. Después, "shift-and-trace" (mover temporalmente un vecino como ayuda visual).
- **Cómo:** extender `betaPreferences` a `onionSettings` por proyecto; reescribir `drawOnion` para iterar por capa con `drawSublayerFrame`, aplicar tinte con `source-atop` y dibujar antes o después de la capa activa. El bucle usa índices módulo N.
- **Criterio de aceptación:** en un ciclo de 8 fotogramas, el fotograma 1 se ve como vecino del 8; el tinte y la opacidad se reflejan en la exportación previa; activar cebolla en otra capa no rompe la composición.
- **Riesgo:** rendimiento al dibujar varias capas con varios vecinos; limitar a 3 vecinos y cachear las imágenes ya decodificadas.

#### 12.6 Modos de reproducción y rango

- **Qué:** bucle, ping-pong y una vez; rango de reproducción (inicio/fin) con marcadores en la regla; respetar el rango al exportar si el usuario lo pide.
- **Cómo:** añadir `playbackMode` y `playRange` al proyecto; adaptar `playbackTick`, `togglePlayback`, `syncAudioToFrame` y `renderComposition`; dibujar el rango en `renderClipRuler`.
- **Criterio de aceptación:** un ciclo de 12 fotogramas se reproduce en ping-pong sin saltos; el rango se mantiene al cambiar de clip; el audio respeta el rango.
- **Riesgo:** la reproducción de audio actual usa `currentTime` por clip; revisar el reinicio en ping-pong.

#### 12.7 Cambiar tamaño o recortar el lienzo

- **Qué:** desde Configuración del proyecto: nuevo ancho/alto, ancla (centro, esquinas), "escalar contenido" o "recortar", con copia de seguridad automática antes de aplicar.
- **Cómo:** como `restoreData` y `drawTransformedImage` ya escalan al tamaño del proyecto, el cambio de W/H estira el contenido; para recortar sin estirar hay que volver a renderizar cada dibujo de cada subcapa en un canvas nuevo con la transformación elegida y actualizar las data URLs. Hacerlo en un solo pase con barra de progreso y backup JSON previo.
- **Criterio de aceptación:** cambiar de 16:9 a 9:16 recorta sin deformar y sin perder trazos; el proyecto se puede deshacer/restaurar desde la copia.
- **Riesgo:** proyectos con 2400 dibujos y 4096 px; limitar y avisar, o implementar recorte no destructivo (`viewport` por proyecto) en una segunda iteración.

#### 12.8 Copias de seguridad y biblioteca

- **Qué:** "Exportar todos los proyectos (ZIP)" y "Restaurar copia"; búsqueda, orden (fecha/nombre/duración) y panel de uso de almacenamiento (`navigator.storage.estimate()`), miniaturas ligeras.
- **Cómo:** serializar `{activeProjectId, projects, resourceGroups, preferences}` con las mismas claves que ya se guardan; reutilizar el importador JSON para restaurar. Las miniaturas actuales usan el PNG completo del fotograma: generar JPEG de 160×90 y guardarlas aparte.
- **Criterio de aceptación:** una copia con 10 proyectos se restaura en otro dispositivo conservando clips, recursos y paletas; la búsqueda filtra por nombre en menos de 100 ms.

---

### Alpha 13 · "Edición y composición"

Objetivo: dejar de redibujar para corregir. Son las funciones que más piden quienes vienen de FlipaClip/ibisPaint.

#### 13.1 Selección y transformación de píxeles

- **Qué:** herramienta de selección con rectángulo, lazo libre y varita mágica (tolerancia); mover, escalar, rotar, voltear, copiar/cortar/pegar, borrar, invertir, deseleccionar y suavizar borde. La selección activa limita el pincel, el relleno y los filtros.
- **Cómo:** máscara en canvas aparte (`selectionMask`); dibujar el contorno animado con marching squares o con un trazo discontinuo sobre el contorno; la transformación se aplica con `ctx.setTransform` + `drawImage`; integrar en el historial con `captureHistoryState`.
- **MVP recomendado:** rectángulo + lazo + mover/escalar/rotar + copiar/pegar; la varita y el suavizado en una segunda pasada.
- **Criterio de aceptación:** seleccionar un ojo, moverlo 10 px y deshacer vuelve exactamente al estado anterior, sin afectar al resto del dibujo.

#### 13.2 Texto y bocadillos

- **Qué:** capa/objeto de texto editable con fuente, tamaño, color, contorno, interlineado, alineación, rotación y opacidad; plantillas de bocadillo con cola y texto ajustado.
- **Cómo:** guardar los objetos de texto como metadatos de la capa fotograma (`textObjects` por índice de fotograma) y renderizarlos en `drawMain`, `renderComposition` y exportación; al editar, reconstruir el bitmap. Empaquetar 3–5 fuentes OFL (p. ej. Inter, Bangers, Comic Neue) para que funcione sin conexión.
- **Criterio de aceptación:** un título con contorno se ve igual en vista previa, PNG, GIF y MP4; se puede reabrir y cambiar el texto sin redibujar.

#### 13.3 Modos de fusión, bloqueo alfa y máscara de recorte

- **Qué:** selector de modo de fusión por capa (normal, multiplicar, trama, superponer, oscurecer, aclarar, diferencia, luminosidad…), candado alfa y "recortar a la capa inferior".
- **Cómo:** mapear a `globalCompositeOperation`; renderizar cada subcapa en un canvas auxiliar reutilizable y componer con `drawImage`; el bloqueo alfa usa `source-atop`; el recorte usa `source-in`/`source-atop` con la capa base. Añadir `blendMode`, `alphaLock` y `clippedTo` al modelo `clip/sublayer` y su normalización.
- **Criterio de aceptación:** una capa de sombra en multiplicar se ve igual en editor y MP4; el bloqueo alfa impide pintar fuera de la silueta.

#### 13.4 Filtros y ajustes

- **Qué:** brillo/contraste, tono/saturación/luminosidad, niveles, desenfoque, enfocar, posterizar, umbral, contorno, pixelar, ruido y chroma key; aplicar al fotograma actual o a la selección, con vista previa y deshacer.
- **Cómo:** operar sobre `ImageData`; desenfoque con stack blur; para 4096 px, ejecutar en worker con transferencia de `ImageData`; panel con miniaturas y sliders; guardar los ajustes aplicados como historial si se aplican de forma destructiva.
- **Criterio de aceptación:** aplicar tono/saturación a un fotograma tarda menos de 300 ms a 1280×720 y se puede deshacer.

#### 13.5 Guías de dibujo

- **Qué:** simetría vertical/horizontal/radial, regla, perspectiva de 1–2 puntos, isométrica y elipse; snapping opcional.
- **Cómo:** dibujar las guías en `canvasGrid`; para simetría, reflejar los puntos de entrada antes de `drawSegment`; para regla, proyectar el punto sobre la línea; guardar las guías por proyecto.
- **Criterio de aceptación:** con simetría activa, un trazo en un lado aparece espejado en el otro y el PNG exportado lo incluye.

#### 13.6 Audio: forma de onda, grabación y mezcla

- **Qué:** onda dibujada en el clip de audio, grabar voz desde el micrófono, varias pistas visibles, volumen/mute/solo y recorte de inicio/fin.
- **Cómo:** decodificar con `AudioContext.decodeAudioData` y calcular picos para dibujar; `MediaRecorder` + `getUserMedia` para voz (guardar Blob/DataURL); `prepareAudioTracks` ya decodifica y codifica el audio del MP4, así que la grabación puede reutilizar esa ruta si el navegador decodifica el contenedor. Añadir `volume`, `mute` a los clips de audio y aplicarlos en `syncAudioToFrame`.
- **Criterio de aceptación:** grabar 5 s de voz, ver la onda y exportar un MP4 sincronizado; silenciar una pista no afecta a las demás.
- **Riesgo:** códecs de grabación distintos en Android/iOS; guardar el MIME original y convertir si es necesario.

#### 13.7 Deshacer global

- **Qué:** historial por acciones (no por capa) con nombres ("Mover fotograma", "Aplicar filtro"), 50 pasos y panel visible; deshacer al cambiar de clip debe restaurar el clip y el fotograma correctos.
- **Cómo:** sustituir los stacks actuales por un log de acciones con instantáneas parciales de las estructuras afectadas; evitar `pushHistory(true)` que clona todos los fotogramas. Mantener un índice de contexto (clip/capa/fotograma) por entrada.
- **Criterio de aceptación:** dibujar en el clip A, cambiar al B, borrar una capa y deshacer dos veces devuelve el estado exacto del clip B sin perder A.

---

### Alpha 14 · "Animación avanzada y organización"

#### 14.1 Grupos y escenas anidables

- **Qué:** agrupar clips/capas con transformación común y bucle; escenas que agrupan varios clips y se exportan por separado o en secuencia.
- **Cómo:** nuevo nivel `sceneId`/`groupId` y transformación de grupo compuesta en `composeTransforms`; el timeline necesita indentación y colapso; la exportación recorre escenas. Es el cambio arquitectónico más grande del backlog.
- **Criterio de aceptación:** mover un grupo mueve todas sus capas y se puede poner en bucle sin duplicar dibujos.

#### 14.2 Importar vídeo y rotoscopia

- **Qué:** importar un MP4 como capa de vídeo reproducible, con audio sincronizado y opción de "extraer fotogramas" para calcar.
- **Cómo:** guardar el Blob en IndexedDB, crear un clip `video` real, dibujar el `HTMLVideoElement` en el canvas según el tiempo; durante la exportación, buscar cada fotograma (`currentTime` + `seeked`) o extraer previamente con WebCodecs. La extracción a fotogramas de referencia es la opción más robusta en Android.
- **Criterio de aceptación:** importar un clip de 3 s, calcar 12 fotogramas y exportar sin desincronización; el proyecto sigue abriendo tras cerrar la app.
- **Riesgo:** compatibilidad de códecs y peso; limitar duración y resolución, y guardar el vídeo como Blob, no base64.

#### 14.3 Curvas de easing

- **Qué:** presets (lineal, ease-in, ease-out, ease-in-out) y curva personalizada; easing independiente por propiedad; guardar el easing por defecto.
- **Cómo:** añadir `easing` a los keyframes y transformar el progreso en `interpolateKeyframes`; editor de curva con vista previa. ToonSquid 2.0 ya lo considera estándar ([novedades](https://toonsquid.com/updates/ToonSquid-2/)).

#### 14.4 Cámara

- **Qué:** capa de cámara con posición/zoom/rotación animables que afecta a la composición final y a la exportación.
- **Cómo:** transformación global aplicada en `renderComposition`/`renderExportFrame`; visualización del encuadre en el lienzo; se apoya en el sistema de keyframes existente.

#### 14.5 Timelapse

- **Qué:** grabar el proceso (una captura cada N segundos y al cambiar de fotograma) y exportarlo como MP4/GIF.
- **Cómo:** capturar el canvas compuesto a baja resolución en JPEG, limitar a un número de capturas y ofrecer exportación aparte; inspirarse en ibisPaint, que lo tiene como seña de identidad.

#### 14.6 Importar/exportar formatos profesionales

- **PSD por capas** y **secuencia PNG como entrada**: útiles para estudios, pero menores para el público móvil. Dejar en backlog hasta que existan grupos y capas robustas.

---

## 7. Lo que no conviene copiar

- **Catálogo masivo de pinceles/materiales**: 130.000 pinceles no se pueden mantener ni descubrir en móvil; mejor 10–15 pinceles con presión, textura y ajustes claros.
- **IA generativa y Magic Cut**: coste, privacidad y dependencia de red; el proyecto se define como local. Si algún día se añade, debe ser opcional y explícito.
- **Nube, cuentas y comunidad**: contradicen la propuesta "sin cuenta". Una copia ZIP y compartir archivos cubre el 90 % de la necesidad.
- **Bones, mesh, 3D y parallax**: son funciones de estudio avanzado; añadirlas antes de selección/texto desequilibraría el producto.
- **Suscripción con marca de agua**: mantener todo gratis y sin marca es una ventaja competitiva real frente a FlipaClip.

---

## 8. Arquitectura y rendimiento: lo que hay que preparar

1. **Modelo de datos versionado.** Añadir `schemaVersion` al proyecto y una migración en `normalizeProjectRecord` para `blendMode`, `alphaLock`, `clippedTo`, `textObjects`, `playbackMode`, `onionSettings`, `playRange`, `selection` y `groups`. Sin migración, cada función nueva romperá proyectos antiguos.
2. **Render por capas con canvas auxiliares.** Hoy `drawSublayerFrame` dibuja directo; para modos de fusión y máscaras hace falta un buffer por capa y composición posterior. Reutilizar buffers por tamaño para no reservar memoria en cada frame.
3. **Exportación en worker.** GIF, PNG/ZIP y filtros deben salir del hilo principal. Transferir `ImageBitmap`/`ArrayBuffer`; mantener el modal de progreso y permitir cancelar.
4. **Almacenamiento.** Migrar de data URLs base64 a Blobs en IndexedDB (o al menos WebP para fotogramas opacos), con miniaturas JPEG y una política de cuota. Base64 infla ~33 % y duplica memoria al serializar.
5. **Historial por acciones.** Sustituir los stacks de 15 pasos por un log con instantáneas parciales; sin esto, selección y filtros multiplicarán el consumo.
6. **Pruebas.** Ampliar `tests/ui-smoke.mjs` con casos de exportación (GIF/PNG), presión simulada, selección, texto y undo global; añadir comprobaciones de migración de proyectos antiguos.

---

## 9. Métricas de éxito sugeridas

- **Publicación:** porcentaje de proyectos que exportan al menos un GIF o PNG además de MP4; tiempo medio de exportación por 5 s de animación.
- **Dibujo:** uso de lápiz/presión frente a dedo; número de trazos por sesión; tiempo hasta el primer trazo.
- **Edición:** uso de selección/texto/filtros por proyecto; cantidad de deshacer por sesión (indicador de confianza).
- **Retención:** proyectos con más de 10 fotogramas; sesiones que vuelven al mismo proyecto al día siguiente.
- **Salud técnica:** exportaciones fallidas, cuota de almacenamiento, tiempo de arranque con 20 proyectos.

---

## 10. Decisiones abiertas

1. **¿La prioridad es publicar o dibujar?** La propuesta es publicar primero (GIF/secuencia/ajustes) porque es el mayor salto percibido con poco riesgo; después selección y texto.
2. **¿Solo Android o también navegador de escritorio?** La presión y el rechazo de palma importan en Android; los atajos y la selección con ratón importan en web. Conviene cubrir ambos.
3. **¿Fuentes empaquetadas o del sistema?** Empaquetar 3–5 fuentes OFL garantiza resultados consistentes sin conexión; aumenta ~200–400 KB.
4. **¿Vídeo en la alpha 14 o antes?** La rotoscopia es un diferenciador fuerte, pero implica códecs y almacenamiento; no debería adelantar a selección/texto.
5. **¿Recorte destructivo o no destructivo?** El no destructivo es más seguro pero complica coordenadas; el destructivo con copia de seguridad es más rápido de entregar.

---

## Anexo · Fuentes consultadas (14/12/2026)

- ToonSquid Handbook — interfaz, capas, onion skin, efectos, selección, texto, guías, transformación, símbolos, keyframes, exportación: <https://toonsquid.com/handbook/all/>
- ToonSquid — Onion Skinning (tinte, bucle, out-of-pegs): <https://toonsquid.com/handbook/layers/onion_skin/>
- ToonSquid — Exportación (GIF, vídeo, imágenes, secuencia, PSD, proyecto): <https://toonsquid.com/handbook/export/overview/>
- ToonSquid — GIF (rango, resolución, FPS, transparencia, dithering): <https://toonsquid.com/handbook/export/gif/>
- ToonSquid 2.0 — grupos, bucle, keyframes por punto, easing: <https://toonsquid.com/updates/ToonSquid-2/>
- FlipaClip — App Store (timeline, grupos, undo, audio, rotoscopia, IA, export): <https://apps.apple.com/us/app/flipaclip-draw-2d-animation/id1101848914>
- FlipaClip — Google Play (capas, modos, rotoscopia, audio, export): <https://play.google.com/store/apps/details?id=com.vblast.flipaclip&hl=en>
- FlipaClip Knowledge Base — Onion skin (colores, bucle, antes/después, transparencia, skip): <https://support.flipaclip.com/article/17-onion-skinning>
- ibisPaint — guía oficial de animación (barra de frames, FPS, loop/ping-pong/one-shot, onion, duración, export): <https://admin.ibispaint.com/lecture/index.jsp?no=182>
- ibisPaint — About (pinceles, materiales, filtros, texto, reglas, animación, timelapse): <https://ibispaint.com/about.jsp?lang=en>
- ibisPaint — App Store (130.000 pinceles, 30.000 materiales, 3.000 fuentes, 86 filtros, 27 modos): <https://apps.apple.com/ch/app/ibis-paint/id441179131>
- ibisPaint — comparativa de planes (audio en animación, capas de ajuste, paletas múltiples): <https://ibispaint.com/productMobile.jsp>
- Rough Animator — guía de usuario (rango de reproducción, waveform, shift-and-trace, atajos, export): <https://roughanimator.com/userguide/?ios=>
- Procreate Dreams — App Store (flipbook + keyframes, onion, máscaras, filtros, easing, importación de vídeo/audio): <https://apps.apple.com/jp/app/procreate-dreams/id1595520602?l=en-US&platform=iphone>
