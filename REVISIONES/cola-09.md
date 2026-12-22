# Revisión de la Cola 09 (limpieza del CRM + reactivación de leads fríos)

**Veredicto: CORREGIR** (corregido antes de empezar la Cola 10).

`npm run check` (833 tests) y las dos demos pasaban. Los fallos salieron leyendo el código.

## Altos (corregido)
1. **Unir duplicados podía pasar el permiso de WhatsApp a otro número.** La etiqueta `whatsapp_opt_in` de la copia se copiaba al contacto principal aunque tuviera otro teléfono. Ahora solo pasa si el número es el mismo.

## Medios (corregido)
2. **Una respuesta podía no avisar al vendedor** si el webhook la asignaba a otro lead de la misma persona.

## Bajos (sin cambiar)
3. Un "no, gracias" cuenta como respuesta en la tasa y genera tarea (lo decide una persona).
4. La empresa sugerida por el dominio sale mal con subdominios (`mail.empresa.com`).
5. Los flujos de n8n no se importaron en un n8n real.

## Qué falta para venderlo
- Probarlo con los datos exportados de un CRM real y un modelo real.
- Una pantalla para aprobar duplicados y sugerencias sin usar código.
