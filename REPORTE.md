# Reporte: Cola 16 (errores de la revisión y demo en vivo)

Estado: **terminada**. Revisión de la Cola 15: **CORREGIR**, ya corregida (`REVISIONES/cola-15.md`).

## Qué se hizo
- **Pedidos de no escribir más:** se respetan «please don't text me again», «stop sending me messages», «ya no me manden mensajes» y otras formas. También en el flujo de n8n del bot de WhatsApp. La regla vive ahora en `src/core/messaging/opt-out.ts`.
- **Ofertas inventadas por la IA:** «USD 50», «Half price» e «It's free» ya no salen. Solo se aplica a lo que escribe la IA: un servicio tuyo puede llamarse «Free roof inspection».
- **Horas del personal:** se leen «12/31», «31/12/25» y «8 1/2 hours». Si «3/2» puede ser dos días, se le pregunta al trabajador.
- **Demo en vivo:** la portada de la página es una app que se puede usar, en inglés y español. Los 15 módulos pasaron a `modules/`. La dirección antigua en español lleva a la demo en español.
- **Coherencia:** `npm run site` convierte `opt-out.ts` para el navegador, así la demo y los módulos usan la misma regla.

- **Español:** se reescribieron los textos de la demo, la página de las automatizaciones y el reporte semanal, para que suenen a como habla la gente.

## Pruebas
- 1385 tests en verde y los 15 flujos de n8n válidos. Las 8 demos de los módulos tocados corren.
- La demo se recorrió en un navegador, en 8 tamaños y dos idiomas: 644 comprobaciones.

## Qué falló o quedó sin verificar
- El control de ofertas es una lista de frases: «we can do it for 50» puede pasar en respuesta inmediata y seguimiento.
- El asistente de la demo es simulado y está escrito aparte. No usa los módulos, salvo la regla de no escribir más. El README lo dice.
- No se ha probado en un celular real.
- Nada se ha conectado a una cuenta real.

## Avisos
- EL CONTROL DE BORRADORES (`draftProblem`) ES MÁS ESTRICTO: más textos de la IA pasarán a la plantilla fija en respuesta inmediata, seguimiento, reactivación, reseñas, cobranza y facturas.
- Sin dependencias nuevas. Las dos letras de la demo traen su licencia (OFL) en `docs/site/app/fonts/LICENSE.txt`.

## Qué queda para Johnny
Nada en la demo. El contacto es su WhatsApp, y para Upwork hay un enlace sin contacto (`?work`, ver `FINAL.md`, sección 1).
