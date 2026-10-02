# RECREO® — Portfolio

Sitio portfolio de una página para Recreo, estudio creativo de vídeo. Construido con Vite (vanilla JS), GSAP (ScrollTrigger + SplitText) y Lenis.

## Comandos

```bash
npm install       # dependencias
npm run dev       # servidor de desarrollo → http://localhost:5173
npm run build     # build de producción en /dist
npm run preview   # previsualizar el build
```

## Estructura

- `index.html` — toda la estructura de la página (preloader, nav, hero, trabajo, estudio, marquee, reconocimientos, footer).
- `src/style.css` — sistema de diseño: variables, tipografía fluida con `clamp()`, grid del portfolio, temas de color.
- `src/main.js` — orquestador: Lenis + ScrollTrigger, transiciones de fondo entre secciones, reveals, parallax, marquee reactivo a la velocidad de scroll, contadores.
- `src/preloader.js` — animación de carga (letras + contador + cortina).
- `src/cursor.js` — cursor personalizado (punto + anillo, píldora «Ver» sobre proyectos).

## Assets a reemplazar

Las miniaturas de los 7 proyectos usan imágenes de **picsum.photos** como placeholder (en `index.html`, sección `#trabajo`). Sustitúyelas por fotogramas o vídeos reales (`<video muted loop playsinline>` dentro de `.card__media` funciona sin tocar el JS del parallax).

Los premios, estadísticas y nombres de proyectos son ficticios.

## Accesibilidad

Con `prefers-reduced-motion: reduce` se desactivan el preloader, el smooth scroll y todas las animaciones; los cambios de color de fondo entre secciones se aplican de forma instantánea.
