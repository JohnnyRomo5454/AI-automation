# Revisión de la Cola 15 (auditoría final)

**Veredicto: CORREGIR.** Ya está corregido en la Cola 16. `npm run check` (1260 tests), las 16 demos y los 15 flujos de n8n pasaban: ninguno de estos fallos se veía ahí.

## Problemas, por gravedad
1. **Grave: no se respetaban peticiones claras de no escribir más.** «please don't text me again», «stop sending me messages» y «ya no me manden mensajes» no contaban como baja. Afectaba a seguimiento, reactivación, reseñas y el bot de WhatsApp. Ahora se leen como petición, y se distinguen de «no me mandaron la cotización» o «don't call me, text me instead».
2. **Grave: la IA podía inventar una oferta y salir al cliente.** «USD 50», «Half price» e «It's free» pasaban el control. Ahora van a la plantilla fija. «Ana is free on Tuesday» sigue pasando, y un servicio tuyo puede llamarse «Free roof inspection».
3. **Grave: horas guardadas en otro día.** «12/31 8h Main St» se entendía como hoy. Ahora se lee. «1/9» se acepta solo si una de las dos lecturas cae en los días permitidos; si no, se le pregunta al trabajador.
4. **Medio: «8 1/2 hours» se leía como 2 horas.** Salió al arreglar el anterior.
5. **Medio: la demo pública no se podía tocar.** Era una página con enlaces a GitHub.

Los cuatro primeros tienen tests: 48 fallaban antes del arreglo.

## Límite que queda
El control de ofertas es una lista de frases conocidas. Una oferta dicha de otra forma («we can do it for 50») puede pasar en respuesta inmediata y seguimiento. Con un cliente real, conviene revisar los primeros borradores a mano.
