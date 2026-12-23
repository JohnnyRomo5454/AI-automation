# Revisión de la Cola 12 (Pipedrive, Zoho, Salesforce, Airtable y Google Sheets)

**Veredicto: CORREGIR.** Ya está corregido. `npm run check` y `npm run demo` corrían antes de revisar (la Cola 12 no trae demos propias).

Cómo se revisó: lectura del código que cambió, con foco en datos escritos a mano y en lo que pasa cuando una llamada falla a medias. Cada problema se reprodujo con un test antes de corregirlo.

## Problemas, por gravedad
1. **Grave: en Airtable y Sheets, un trato con la etapa vacía, mal escrita o en minúsculas contaba como cerrado** y no se podía mover de etapa. El reporte semanal y las cobranzas lo habrían contado mal.
2. **Grave: un monto con coma decimal (`1200,50`) se leía como 120050.** Ahora se entienden las dos formas de escribir dinero.
3. **Grave: copiar una fila en Sheets dejaba dos registros con el mismo ID** y los cambios a la copia caían en el original.
4. **Medio: en Salesforce, si fallaba el rol de contacto, el trato ya estaba creado pero se avisaba error.** Reintentar lo duplicaba.
5. **Medio: en Salesforce, un trato en una etapa desactivada salía como cerrado** y no se podía mover.
6. **Menor: un lead convertido en Salesforce se seguía viendo como nuevo.**

Los seis tienen test.

## Qué falta para venderlo
- Probar cada CRM con una cuenta real, empezando por la lista `[VERIFICAR]` de cada guía.
- Confirmar Salesforce entero contra su documentación: no se pudo leer (403).
- En Airtable y Sheets, texto suelto en la columna `Custom Fields` detiene la lectura con un error que nombra la fila: esa columna es solo del sistema.
- `1.200` sin decimales se lee como 1.2: un cliente que escriba miles con punto debe usar `1.200,00`.
