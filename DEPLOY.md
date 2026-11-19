# Publicar Recreo

La web se publica en dos mitades que salen del mismo repositorio:

| Parte | Dónde | Qué hace |
|---|---|---|
| **Web** (páginas, Works, Studio, Contact, `/cms`) | Vercel | Construye con `npm run build` y sirve `dist/` |
| **API** (contacto, catálogo, subidas del CMS) | Un host con servidor y disco, p. ej. Railway | Ejecuta `npm start` (`server/index.js`) |

El dominio apunta solo a Vercel. Vercel reenvía `/api/*` y `/uploads/*` a la API (`vercel.json`), así que el visitante siempre ve tu dominio.

## 0. Antes de subir nada

1. **Portadas de Film.** No hay que hacer nada: al arrancar, la API copia a su propio disco las portadas que aún apunten a otra web (quedan en `/uploads/covers/…`, servidas desde tu dominio) y actualiza el catálogo. En local hace lo mismo hacia `public/works/`. Las direcciones `img` de `src/data/film-works.js` solo se usan como reserva si la API no responde.
2. **Contraseña del CMS.** Ahora el CMS abre sin contraseña: cualquiera que llegue a `/cms` puede editar el catálogo. Para volver a cerrarlo, pon `ADMIN_OPEN=false` y un `ADMIN_TOKEN` en las variables del host de la API. Si la usas, elige una nueva, larga y aleatoria. No la escribas en ningún archivo del repositorio: va en `.env` en tu ordenador (ese archivo no se sube) y en las variables del host de la API.
3. El repositorio es la carpeta `recreo/` (donde está `package.json`), no la carpeta que la contiene.

## 1. GitHub

Crea un repositorio **privado** y sube la carpeta `recreo/`. Qué no se sube, por `.gitignore`: `.env`, `node_modules`, `dist`, `server/data/*.json` y `server/uploads/*`.

## 2. API (Railway u otro host con disco)

1. Nuevo proyecto desde el repositorio de GitHub. Arranque: `npm start`.
2. Añade un **volumen** (disco persistente) al servicio, montado por ejemplo en `/data`.
3. Variables de entorno del servicio:

   | Variable | Valor |
   |---|---|
   | `STORAGE_DIR` | La ruta donde montaste el volumen, p. ej. `/data` |
   | `ADMIN_OPEN` | `false` solo si quieres que el CMS pida contraseña |
   | `ADMIN_TOKEN` | La contraseña del CMS (solo cuenta con `ADMIN_OPEN=false`) |
   | `RESEND_API_KEY` | Clave de Resend (sin ella los mensajes se guardan pero no llega correo) |
   | `CONTACT_TO` | Dirección que recibe los mensajes |
   | `CONTACT_FROM` | Remitente verificado en Resend, p. ej. `Recreo <hola@tudominio.com>` |

   | `PUBLIC_ORIGIN` | Opcional. La dirección pública de la web (p. ej. `https://tudominio.com`) para las tarjetas de enlace; si no se pone, se usa la dirección desde la que llega cada petición |

   `PORT` lo pone el host; no hace falta definirlo.
4. Genera una dirección pública para el servicio y comprueba que `https://<dirección>/api/health` responde `{"ok":true,…}`.

Sin `STORAGE_DIR` la API escribe dentro del contenedor y **se pierde todo en cada despliegue**.

## 3. Web (Vercel)

1. Importa el mismo repositorio. Vercel lee `vercel.json`; no hay que tocar nada más.
2. Antes de desplegar, añade la variable de entorno:

   | Variable | Valor |
   |---|---|
   | `VITE_API_ORIGIN` | La dirección pública de la API, **sin barra final**, p. ej. `https://recreo-api.up.railway.app` |

   Se usa para dos cosas: el reenvío de `/api` y `/uploads`, y que el CMS suba los vídeos directamente a la API (no pasan por Vercel). Si cambias su valor hay que volver a desplegar.

## 4. Comprobar en la dirección provisional de Vercel

- La home y Works cargan con portadas y vídeos.
- El formulario de contacto responde y llega el correo.
- `/cms` abre (sin contraseña, o con ella si pusiste `ADMIN_OPEN=false`); subir un vídeo y guardar funciona; tras volver a desplegar la API, el vídeo sigue ahí.

## 5. Dominio

En Vercel, proyecto → Domains → añade el dominio y copia en tu proveedor los registros DNS que te indique. El certificado HTTPS es automático.

## Qué tener en cuenta

- **El catálogo de producción empieza desde `src/data/`** (los archivos de siembra). Lo que hayas editado en el CMS local vive en `server/data/works.json`, que no se sube.
- **Los cambios hechos en el CMS de producción viven en el volumen**, no en git. Conviene descargar una copia de `works.json` de vez en cuando.
- **Direcciones propias.** `/works`, `/studio`, `/studio/services`, `/contact`, `/team` y `/work/<id>` abren la misma página (última regla de `vercel.json`); cada trabajo tiene su enlace y el botón atrás funciona.
- **Tarjetas al compartir.** Al pegar un enlace en WhatsApp, LinkedIn, etc., la tarjeta la sirve la API (`/share/…`): por eso `vercel.json` manda ahí a esos robots y a las personas no. Si la API está caída, la tarjeta sale genérica.
- **Los vídeos pesan.** Vigila el tamaño del volumen según crezca el catálogo.
- **CMS bloqueado.** Tras 10 contraseñas incorrectas desde una misma dirección, esa dirección espera 15 minutos.
