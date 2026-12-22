# Revisión de la Cola 10 (reseñas de Google + resúmenes de llamadas y correos)

**Veredicto: CORREGIR.** Ya está corregido. `npm run check` y las dos demos corrían antes de revisar.

## Problemas, por gravedad
1. **Grave: el texto de un desconocido podía publicarse como respuesta del negocio.** Una reseña que copiara `--- Draft reply ---` reemplazaba el borrador al aprobar. Ahora solo vale la última marca, que es la del sistema.
2. **Medio: una queja que llegaba después del link solo quedaba como nota.** Ahora crea la tarea urgente y la alerta, una vez.
3. **Medio: un cliente marcado "no contactar" podía recibir el link al responder.** Ya no recibe nada.
4. **Medio: un cliente con el mismo nombre de pila que alguien del equipo no contaba como cliente,** y su enojo no disparaba la alerta.
5. **Menor:** "No problem, great job" se trataba como queja.
6. **Menor:** el resultado decía `link_sent` aunque el envío fallara.
7. **Menor:** el vencimiento de las tareas salía a las 23:00 UTC y no al cierre del negocio.

Cada uno tiene su test.

## Qué falta para venderlo
- Conectar la API de Google Business Profile `[VERIFICAR]` y un canal real de email o WhatsApp.
- Probar los resúmenes con una IA real (Cola 13).
- Importar los flujos en un n8n real `[VERIFICAR]`.
