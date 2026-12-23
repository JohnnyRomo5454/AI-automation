# Revisión de la Cola 14 (n8n, Make, GoHighLevel, página y material de Upwork)

**Veredicto: CORREGIR.** Ya está corregido. `npm run check`, el validador de n8n y las 16 demos corrían antes de revisar: ninguno de estos fallos se veía ahí.

Cómo se revisó: lectura de los 15 pasos de IA y de los nodos que los siguen, simulación de respuestas de la IA buenas y malas, y simulación de lo que hará Johnny (poner su enlace y un video). Los fallos de los flujos se reprodujeron con tests antes de corregirlos: 24 de 27 casos fallaban.

## Problemas, por gravedad
1. **Grave: poner el enlace de Upwork o un video ponía el CI en rojo.** Los tests exigían que el texto `[UPWORK_LINK]` siguiera ahí. Era lo primero que iba a hacer Johnny.
2. **Grave: el bot de WhatsApp de n8n, con IA real, podía no llamar a una persona** aunque el cliente lo pidiera con esas palabras, si la IA no ponía la etiqueta. Tampoco respetaba STOP.
3. **Grave: cuatro guías de GoHighLevel y una de Make enviaban el texto de la IA al cliente sin revisarlo**, contra la regla fija del repo.
4. **Grave: el correo de factura de n8n aceptaba cualquier cosa** que trajera el número y el total: otra fecha de pago, un descuento o un enlace.
5. **Medio: en cobranza y en el reporte semanal de n8n, la IA real casi nunca se habría usado.** Se le pedía copiar un monto o unas líneas que no se le daban, y el control descartaba su texto. En el reporte, además, se aceptaban cifras intercambiadas («ganados» por «perdidos»).
6. **Medio: horas y facturas con la fecha de mañana.** Los dos flujos usaban la hora UTC: un mensaje de las 7 PM en Texas quedaba al día siguiente. La IA podía poner cualquier fecha.
7. **Medio: el asunto no se revisaba** en cobranza y reactivación («50% off» habría salido). «Feel free to reply» se tomaba como oferta y se descartaba.
8. **Menor:** el límite de costo del agente en n8n usaba un precio más bajo que el del modelo que trae puesto.

Todos menos el 8 tienen test nuevo (`tests/n8n/ai-guards.test.ts`, `tests/guides.test.ts` y `tests/site/`).

## Qué falta para venderlo
- Montar una vez una guía de Make y una de GoHighLevel en esos productos: siguen sin probarse ahí.
- Encender la IA real en un flujo con una llave, y leer lo que escribe en los dos idiomas.
- El enlace de Upwork y los videos: sin ellos, el botón principal de la página no lleva a ninguna parte.
