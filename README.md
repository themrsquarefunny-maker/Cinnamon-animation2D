# Cinnamon-animation2D — Estudio de animación 2D

Prototipo de una aplicación de animación 2D cuadro a cuadro, inspirado en la sencillez de herramientas como ToonSquid. La interfaz se adapta a pantallas pequeñas y puede probarse como web o instalarse en Android. El motor existente utiliza JavaScript, Vite y Capacitor; la interfaz está empezando una migración gradual a React, TypeScript y Tailwind CSS.

## Probar en el navegador

```bash
npm ci
npm run dev
```

Abre la dirección que indique Vite. Para servir la versión compilada, utiliza `npm run build` y `npm run preview`.

## Estado del rediseño

La biblioteca tiene una nueva capa visual y una cabecera React en `src/components/StudioBrand.tsx`. Los menús **Exportar** y **Rig por puntos** ya son diálogos React/TypeScript montados como islas sobre el editor; el motor, la línea de tiempo y el resto de diálogos siguen usando la interfaz anterior, con ajustes compartidos en `src/studio.css`. Todavía no se han migrado todos los controles, iconos ni diálogos a React/Radix. Esta convivencia conserva los proyectos locales mientras se completa la migración: **la etapa A sigue parcial**, no es una migración completa.

La cabecera usa Lucide y Framer Motion y respeta la preferencia de movimiento reducido. Tailwind está configurado sin preflight para no alterar los estilos existentes. Ejecuta `npm run typecheck` para comprobar TypeScript.

## 0.7.0-beta.2 · avance en desarrollo

Esta versión es **beta**, no una versión estable: la validación en dispositivo físico y el APK siguen pendientes. Incluye hasta ahora:

- **Regla guía estilo ibisPaint**: recta o círculo que se coloca, mueve, bloquea y oculta (tecla `G`); el trazo de pincel, borrador, difuminado y formas se ajusta de verdad a la guía, que solo se ve en el lienzo y nunca se exporta.
- **Selección estable tras alargar exposiciones**: el cabezal vuelve al fotograma correcto tras estirar, seleccionar, copiar, pegar y deshacer (arreglos con pruebas de regresión).
- **Alpha Lock real** en la capa activa: el trazo y las formas respetan la transparencia previa, el relleno no entra en píxeles transparentes y el borrador queda bloqueado con aviso.
- **Pinceles diferenciados**: lápiz, tinta, acuarela, carboncillo, marcador y pixel art con motores propios, además de los existentes (los beta siguen tras el interruptor de funciones beta).
- **Difuminar** (tecla `S`): arrastra y mezcla los píxeles bajo el trazo; la opacidad controla la fuerza.
- **Texto editable por capas de texto** (tecla `T`): la capa de texto es un tipo especial de capa (botón **Texto** en el panel de Capas) y cada una se mueve, rota, escala y edita con la herramienta Texto; intentarlo desde una capa normal muestra un aviso que explica cómo crear una. Cada capa de texto elige su modo de animación — **Frame by Frame** (fotogramas independientes) o **Modo Libre** (línea de tiempo continua estilo Alight Motion: claves en posiciones de tiempo libres, propiedades X/Y/escala/rotación/opacidad, suavizado lineal/acelerar/frenar/suave e interpolación al reproducir) — guardado por capa, sin afectar a las demás. Importación de fuentes TTF/OTF/WOFF incluida.
- **Huesos legacy conservado**: conmutador **Normal/Huesos** en la barra superior y panel con **Jerarquía**, **Capas**, **Herramientas** y **Mover**. Sus datos (`bones[]` y `layer.bind`) se conservan al cargar y siguen funcionando hasta que el usuario aplica una pose con el nuevo rig.
- **Rig por puntos (beta, pendiente de prueba física y acabado en dispositivo)**: desde la bolita se abre **Rig por puntos**, un diálogo React con herramientas de punto, conexión, selección y borrado. Admite varios puntos por capa, ramificaciones, articulaciones intermedias, roles `pivote`/`articulación`/`extremo`, punto principal de transformación y asociaciones muchos a muchos que no duplican capas. La capa activa resalta sus puntos y el panel identifica las capas de un punto seleccionado. El esqueleto se dibuja como una silueta cyan de líneas redondeadas con articulaciones rellenas, inspirada en la referencia del usuario: el halo de cada nodo reparte un segmento por capa asociada, el punto principal lleva un centro claro y solo el punto seleccionado muestra su nombre. El rig tiene su propio lienzo de edición, así que la regla no lo borra y ninguna captura PNG/MP4 ni el arte lo incluyen. **Mover/Rotar** guardan poses interpoladas; una articulación gira su descendencia alrededor del padre sin mover las ramas hermanas. El modo rígido usa una transformación global cuando es válida o regiones rígidas sin escala para ramas independientes. **Deformable** ofrece una malla triangular no destructiva dibujada desde copias auxiliares. El rig se incluye en autoguardado, deshacer y exportación de proyecto.
- **Compatibilidad aditiva del rig**: `clip.rig` es una clave nueva; no cambia `lig-projects-v1`, el formato de proyecto ni su versión. Al abrir un proyecto antiguo se crean puntos de inicio/fin a partir de `bones[]` y se adapta `bind.boneId` sin modificar ni duplicar los datos legacy. Solo al aplicar el nuevo rig se retira el vínculo 1:1 activo de esa capa para evitar una doble transformación; `bones[]` se conserva. Duplicar una capa no copia el `bind` legacy y comparte los controles del rig nuevo mediante otra asociación. Limitaciones actuales: los controles están en coordenadas de composición; las regiones rígidas independientes pueden mostrar costuras; la malla es interpolación por controles, no simulación física; no hay IK, restricciones ni pesaje por píxel. El estilo visual ya sigue la referencia adjunta; faltan la revisión en navegador/dispositivo real (jsdom no valida el acabado) y la compilación del APK.
- **Exportar sin recorte**: la causa raíz es la combinación de `overflow-x:auto`, `overflow-y:hidden` y `contain:layout style` en `.topbar`. El menú usa ahora un portal a `document.body`, posición fija y coordinación con los demás menús. La regresión falla al retirar el portal/fixed y comprueba que PNG llega al flujo legacy; PNG con malla está cubierto en jsdom. MP4 comparte el render de composición, pero su codificación y el acabado visual real todavía deben validarse en navegador/dispositivo.
- **Layout sin espacios vacíos ni recortes**: la galería desplaza su propia lista con cualquier número de filas, Configuración es deslizable en todas las pantallas, el editor encaja en el viewport (móvil y escritorio) y la barra superior y el rail de herramientas se desplazan cuando no caben, con color y ajustes siempre accesibles.
- **Pipeta**, formas (línea, rectángulo, óvalo, círculo, polígono de 6 lados) y mejoras táctiles (objetivos grandes y `touch-action` en el lienzo).

La migración gradual del editor y sus diálogos a React/TypeScript/Tailwind sigue pendiente. No debe declararse 0.7 Stable hasta compilar el APK, probar en dispositivo físico y cerrar esa migración. Se conservan el formato de proyecto y la clave de almacenamiento existentes; los proyectos antiguos se cargan mediante la adaptación aditiva descrita arriba.

**Versión alineada:** `package.json`, este README y `android/app/build.gradle` declaran `0.7.0-beta.2` (`versionCode 5`).

## Probar en Android

Cada push a `main` o a una rama `arena/**`, cada pull request hacia `main` y cada ejecución manual generan APK de depuración y de release firmadas con la **misma clave universal** mediante [`.github/workflows/build.yml`](.github/workflows/build.yml).

1. Abre la sección **Releases** del repositorio: las ejecuciones manuales y los push a `main` publican ahí los dos APK con enlace directo (`app-release.apk` y `app-debug.apk`). Es la vía recomendada para instalar desde el teléfono.
2. Alternativa: pestaña **Actions** → **Build Android APK** → último resultado exitoso → descarga **lig-android-debug-apk** o **lig-android-release-apk** y descomprime el artefacto.
3. Instala la APK en el teléfono; Android puede pedir autorización para instalar aplicaciones desde esa fuente.

Todas las compilaciones se firman con [`android/keystore/cinnamon-universal.p12`](android/keystore/README.md), así que las actualizaciones se instalan encima de la app sin desinstalarla. La primera vez que se pasa de una APK anterior (firmada con la clave efímera de GitHub Actions) hay que desinstalar una vez, porque Android no permite cambiar la firma de una app ya instalada. Los artefactos de Actions se conservan durante 14 días.

Para compilar localmente se necesita Node.js 22, JDK 21 y Android SDK (API 35):

```bash
npm ci
npm run android:sync
cd android
./gradlew assembleDebug
```

El APK quedará en `android/app/build/outputs/apk/debug/app-debug.apk`.

## Investigación de producto

El análisis competitivo de ToonSquid, FlipaClip, ibisPaint, Rough Animator y Procreate Dreams, con la matriz de funciones y el backlog priorizado por fases, está en [`docs/analisis-competencia-2026.md`](docs/analisis-competencia-2026.md).

## Pruebas

```bash
npm run test:ui
npm run test:rig
npm run typecheck
npm run build
```

Compila la app con Vite y ejecuta las suites en Node/jsdom: modelo del rig, humo del flujo principal, regresiones existentes, integración completa del rig y arranque desde un proyecto legacy precargado. Las pruebas del rig cubren migraciones idempotentes, ramas e insertar articulaciones, asociaciones muchos a muchos, pivote/roles, transformación rígida, deshacer, poses, malla no destructiva, persistencia y exportación PNG/proyecto. jsdom verifica lógica y estructura, **no recortes visuales ni comportamiento real del lienzo en un navegador**. Las pruebas no se ejecutan dentro del APK.

## Funciones de la 0.6.5 Stable

- **Opacidad uniforme:** el trazo se dibuja opaco en un búfer temporal y la transparencia se aplica una sola vez al levantar el dedo. Ya no aparecen manchas más oscuras donde se cruzan los segmentos.
- **Formas corregidas:** el menú de formas ahora se abre con un toque y queda dentro de la pantalla, así que rectángulo y óvalo se pueden elegir y dibujar igual que la línea.
- **FPS de solo lectura:** se eliminaron las flechas para cambiar los FPS en tiempo real (causaban errores de tiempos). Los FPS se eligen al crear el proyecto y se muestran en el pie de la línea de tiempo.
- **Clip Cámara:** recorta la composición al área y al rango de tiempo de la cámara. El área se ajusta desde ⚙ del clip y también se aplica al exportar.
- **Video completo:** el clip de video ya no es beta; importa MP4/WebM/MOV, se reproduce en la composición y se incluye en el MP4 exportado.
- **Piel de cebolla fuera de beta:** varios fotogramas vecinos, opacidad y colores planos configurables para el fotograma anterior y el siguiente.
- **Importar imagen con interfaz:** al elegir una imagen se abre una vista previa para moverla, escalarla, rotarla y guardar los cambios en el fotograma.
- **Ocultar la línea de tiempo** en horizontal con el botón ▤ del lienzo, para trabajar a pantalla completa.
- **Pinceles nuevos:** caligráfico, cera, aerógrafo y técnico, disponibles sin activar funciones experimentales.
- Firma universal conservada: `versionCode 3` y `versionName 0.6.5`, sin desinstalar en las próximas actualizaciones.

## Funciones de la alpha 12 (0.6.0)

- **Tamaño y opacidad** se movieron a una barra fija justo encima de la línea de tiempo, con deslizadores más grandes y valores separados para que no se solapen ni queden fuera de alcance en el móvil. El botón de color sigue en la barra superior del lienzo.
- El selector de color **aplica el color al instante**: ya no hay que pulsar «Usar color». Cerrar con ×, tocar fuera o pulsar Escape conserva el color elegido, que también queda en «Usados recientemente».
- **Pinceles beta**: storyboard (trazo ancho para planificar planos), lápiz simulado (textura irregular) y sombreado (borde suave). Se activan en **Configuración → Funciones experimentales** y aparecen como preajustes del pincel; el estilo se guarda con el proyecto.
- El botón **Salir** vuelve a mostrar su texto en móvil.
- Al abrir un proyecto desde la biblioteca, la vista del editor vuelve arriba aunque la lista de proyectos estuviera desplazada.
- **Keystore universal** para Android: debug y release comparten firma, con `versionCode 3` y `versionName 0.6.5`. Las actualizaciones ya no obligan a desinstalar la app (solo la primera vez, al cambiar desde la firma anterior).

## Funciones de la alpha 11

- La línea de tiempo permite seleccionar varios fotogramas: **Shift + clic** marca un rango completo y, en pantallas táctiles, mantener pulsado un fotograma lo suma o lo quita de la selección. Una barra sobre el pie de la línea de tiempo muestra cuántos fotogramas hay seleccionados.
- Los fotogramas seleccionados se pueden **copiar, cortar, pegar y duplicar** conservando su exposición y sus keyframes. Hay un menú **▦** junto a los controles de fotogramas para usarlo sin teclado y atajos `Ctrl/Cmd + C`, `X`, `V`, `D`, `A` y `Supr` en escritorio. Pegar inserta después del fotograma actual y la selección resultante queda lista para seguir editando; todas las operaciones se pueden deshacer.
- **Mi paleta** del selector de color ahora se puede editar desde el móvil con el botón **Editar**: al activarlo basta tocar un color para quitarlo de la paleta. En escritorio sigue funcionando el clic derecho.
- El proyecto actual se puede renombrar desde **Configuración** sin volver a la biblioteca.
- La **piel de cebolla avanzada** vuelve a mostrarse con la opacidad configurada en las funciones experimentales (antes se dibujaba casi transparente) y el fotograma base de un proyecto nuevo adopta el tamaño de lienzo elegido al crearlo.

## Funciones de la alpha 10

- Marca e icono actualizados: la aplicación abre en el **menú de proyectos** a pantalla completa, con vista previa, tamaño de lienzo y FPS de cada animación.
- **Nuevo proyecto** permite elegir nombre, tamaño de lienzo de 64 a 4096 px por lado y velocidad de 1 a 60 FPS antes de empezar a dibujar.
- El selector de color se organiza en pestañas **Elegir color / Paleta**, con una paleta propia guardada en el dispositivo.
- **Configuración** reúne las funciones experimentales opcionales (piel de cebolla de varios vecinos con opacidad y reproducción en bucle) y las acciones para cambiar de proyecto o salir.
- El panel Capas y el menú Clips refuerzan sus ajustes de subcapas, y la interfaz compacta la barra superior y el pie de la línea de tiempo en pantallas pequeñas.

## Funciones de la alpha 9

- El control **FPS** abría un ajuste con flechas de aumento/reducción y límites de 1 a 60 FPS. **Este control se retiró en 0.6.5** porque causaba errores de tiempos; ahora los FPS se eligen al crear el proyecto y solo se muestran como referencia.
- El cabezal de la composición se puede arrastrar entre fotogramas y posicionar escribiendo segundos decimales (por ejemplo, `1,25`). La escala de la regla se adapta al FPS para mantener legible el tiempo.
- ⚙ en cada clip abre sus ajustes: nombre, inicio, duración y pista; las referencias también permiten ajustar opacidad. Las subcapas se pueden duplicar y bloquear para evitar editar por accidente, además de reordenarlas y ajustar su opacidad.

## Funciones de la alpha 8

- La biblioteca **Recursos** permite guardar dibujos de una capa como símbolos reutilizables, organizarlos en grupos e insertarlos en otros fotogramas. Los recursos se guardan localmente y viajan dentro del JSON exportado del proyecto.
- Los clips de movimiento muestran sus keyframes en la línea de tiempo; el rombo y los controles de X, Y, escala y rotación permiten editarlos sin abrir el editor modal. La regla temporal admite scrubbing y saltos al inicio o al final.
- El ajuste de exposición está disponible directamente en la línea de tiempo: activa un fotograma con doble clic/toque y usa el deslizador o el tirador ↔. La selección múltiple sigue disponible mediante Shift + clic o pulsación prolongada en móvil.
- El lienzo adapta su tamaño al espacio disponible, incluido el modo horizontal en pantallas pequeñas.

## Funciones de la alpha 7

- Exportación de la composición como PNG o MP4. El MP4 renderiza la línea de tiempo completa en H.264 y agrega audio MP3 como AAC cuando el navegador admite esos códecs; en Android se abre la hoja del sistema para compartir o guardar. Los clips de referencia no se incluyen en el render. En 0.6.5 los clips de video sí se incluyen.
- Herramientas de forma con línea, rectángulo y óvalo; la herramienta **Mover frame** permite arrastrar, escalar y rotar el dibujo con controles en el lienzo (atajo **M**).
- Clips **Movimiento De keyframes** que agrupan subcapas de animación seleccionadas y animan posición, escala y rotación con interpolación; el grupo se puede mover y recortar desde la composición.
- **Estirar Frame** asigna de 1 a 120 fotogramas de exposición a cada dibujo y permite aplicar la duración a varios fotogramas seleccionados. Las duraciones se guardan por subcapa y se limitan a 2400 fotogramas.

## Funciones de la alpha 6

- Los clips de animación y Referencia admiten subcapas de dibujo independientes: cada subcapa conserva sus fotogramas, opacidad, visibilidad y orden; puedes añadir, seleccionar, reordenar, renombrar y eliminar capas sin crear clips separados.
- Las referencias se pueden crear vacías para dibujar una guía o importar desde una imagen. Siguen mostrándose translúcidas y se excluyen de la exportación PNG.
- Cada subcapa conserva keyframes de posición, escala y rotación con interpolación entre claves. La alpha 7 amplía la animación con clips de movimiento independientes que pueden agrupar varias subcapas.

## Funciones de la alpha 5

- La línea de tiempo ahora tiene un editor de composición con clips movibles, capas y superposición; al elegir una animación se abre su editor de fotogramas.
- Añade capas de Fondo con imágenes, Referencia translúcida de guía (excluida de los PNG exportados) y pistas de audio MP3 sincronizadas durante la reproducción.
- Reproducir desde la composición mezcla todos los clips animados y las pistas de audio; reproducir dentro de una animación muestra solo ese clip.
- La tolerancia de la cubeta se aplica a diferencias RGB y alfa del área contigua; al ampliar un clip se mantiene su último fotograma sin duplicar mapas de bits en memoria.

## Funciones de la alpha 4

- Herramienta de relleno por áreas conectadas que toma el color activo; mantenla presionada para ajustar la tolerancia.
- Navegación más natural del lienzo: también puedes empezar a arrastrar desde el espacio oscuro punteado que lo rodea. El movimiento, zoom y giro solo cambian la vista, nunca los píxeles del dibujo.
- Clips y capas con creación de clips de animación o marcadores de video beta; los clips de animación se pueden alargar o acortar arrastrando su borde y al extenderlos se mantiene el último fotograma.
- Los clips y la tolerancia se guardan junto con cada proyecto.

## Funciones de la alpha 3

- La app inicia en una biblioteca de proyectos a pantalla completa con tarjetas, vistas previas, creación, importación, duplicación, renombrado y eliminación.
- Engranaje dentro del editor para cambiar de proyecto o salir al menú sin perder los cambios guardados.
- Navegación del lienzo solo visual: pellizca con dos dedos para acercar/alejar y rota para girar; arrastra con el modo mano para mover. No altera el tamaño ni los píxeles de la animación. Los controles de zoom y «Ajustar» siguen disponibles.
- La vista muestra el modo de navegación y el nivel/ángulo; el modo mano separa el gesto de mover del dibujo.

## Funciones de la alpha 2

- Interfaz reacomodada en horizontal para mostrar lienzo, inspector y línea de tiempo; deshacer/rehacer permanece visible en móvil.
- Mantén presionado el pincel para abrir sus ajustes: preajustes de lápiz/tinta/marcador, punta redonda/cuadrada, tamaño, opacidad y estabilizador.
- Selector de color avanzado con cuadro de saturación/valor, tono, campo HEX, paleta rápida y colores recientes.

## Funciones heredadas de la alpha 1

- Biblioteca local de proyectos: crear, abrir, renombrar, duplicar, importar JSON y eliminar proyectos.
- Guardado automático por proyecto en IndexedDB (con respaldo compatible) y migración de los proyectos locales del primer prototipo.
- Lienzo 16:9 con ejercicio de animación de muestra; pincel, borrador, línea, rectángulo y elipse.
- Importación de imágenes locales para colocarlas centradas en el fotograma actual.
- Línea de tiempo para añadir, duplicar, seleccionar y eliminar fotogramas; reproducción, FPS y piel de cebolla.
- Selector de color, grosor, opacidad, deshacer/rehacer, cuadrícula, zoom y atajos de teclado.
- Exportación de fotogramas PNG y de proyectos JSON. En Android se abre la hoja de compartir del sistema para guardar o enviar archivos.

Los proyectos y dibujos se guardan localmente en el dispositivo; no se suben a ningún servidor.
