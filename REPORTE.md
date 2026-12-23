# Reporte: Cola 14 (n8n, Make, GoHighLevel, página y material de Upwork)

Estado: **terminada**. Revisión de la Cola 13: **CORREGIR**, ya corregida (`REVISIONES/cola-13.md`). Lo más grave: con una IA real, los borradores de Claude habrían fallado y los resúmenes se cortaban en «Sr.».

## Qué se hizo
- **n8n:** los 15 flujos traen nodos de IA real **apagados**; se encienden, se pone la llave y no hay que recablear. `npm run validate:n8n` (también en CI) y `docs/n8n.md`. Reseñas ganó el paso de IA que le faltaba.
- **Make y GoHighLevel:** una guía por módulo (`modulos/<nombre>/make/` y `gohighlevel/`) y la tabla Code / n8n / Make / GHL en el README.
- **Página:** `docs/site/` en inglés y español, generada con `npm run site`; sin scripts ni archivos externos; sin fallos de accesibilidad (axe). Flujo `pages.yml`.
- **Upwork:** `venta/` con perfil, 6 servicios, portafolio, 3 propuestas, 15 guiones y filtro de ofertas.

## Pruebas
- `npm run check` en verde, validador en verde y las 16 demos corren.
- Los 15 flujos se importaron y ejecutaron en un **n8n 2.50 real**, apagados y con la IA encendida contra un servidor falso de Anthropic (incluida la API caída). Para seguimientos encendido se quitó el límite de horario en la copia de prueba.

## Qué falló o quedó sin verificar
- **Sin blueprint de Make:** no hay formato publicado contra el cual comprobarlo.
- **Disparadores de GoHighLevel** `[VERIFICAR]`: la lista oficial pide iniciar sesión. Las acciones y los módulos de Make sí salen de sus páginas oficiales.
- Las guías de Make y GHL **no se han montado** en esos productos.
- Ninguna IA ni CRM real se ha llamado. n8n 3 no se probó.

## Qué queda para Johnny
1. **Activar la página:** GitHub → Settings → Pages → Source: *GitHub Actions*, y ejecutar el flujo *Pages* desde Actions. Hasta entonces el enlace del README no abre.
2. Poner `[UPWORK_LINK]` y los videos en `scripts/lib/site.ts`, correr `npm run site` y subir.
3. Revisar los precios sugeridos de `venta/servicios.md` contra ofertas reales.

## AVISOS PARA OTROS MÓDULOS
- **CAMBIARON LOS 15 FLUJOS DE N8N:** CADA PASO DE IA LEE SUS DATOS DEL NODO ANTERIOR (`$('...')`). SI SE RENOMBRA UN NODO, HAY QUE CAMBIARLO TAMBIÉN EN ESE CÓDIGO (EL VALIDADOR LO AVISA).
- **LA CORRECCIÓN DE LA COLA 13 CAMBIÓ `src/core/ai`:** LOS ESQUEMAS YA NO ENVÍAN LÍMITES DE LARGO NI DE NÚMERO, `summarize` CORTA DISTINTO Y LOS ERRORES DE CLAUDE DICEN LA CAUSA.
- **COMANDOS NUEVOS:** `npm run validate:n8n` Y `npm run site`. CI CORRE EL PRIMERO.
