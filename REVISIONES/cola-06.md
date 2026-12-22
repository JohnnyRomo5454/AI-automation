# Revisión de la Cola 06 (cobranza + horas de personal)

**Veredicto: CORREGIR** (corregido antes de empezar la Cola 07).

`npm run check` y las dos demos pasaban. Los fallos salieron probando casos que los tests no cubrían.

## Altos (corregidos)
1. **Un contacto borrado detenía toda la cobranza** y el reporte de cuentas por cobrar. Ahora falla solo esa factura y su deuda se sigue contando.
2. **Una factura con nueva fecha de vencimiento (o rehecha) no volvía a recibir recordatorios.** Ahora la secuencia empieza de nuevo.
3. **Se perdían horas en silencio:** "lunes 8h y martes 9h" guardaba solo 8 h; "8 horas y media" guardaba 8. Ahora se entienden, y si queda algo sin entender se vuelve a preguntar.

## Medios (corregidos)
4. "Sí, gracias" y 👍 no contaban como un sí.
5. Un sí podía dejar un día con más de 24 horas si el encargado había agregado horas antes.
6. "8h el 9 de enero" se guardaba con la fecha de hoy.
7. Las horas de un empleado borrado de la config desaparecían del resumen. Ahora salen aparte, sin pago, en el CSV y el PDF.

## Bajos
8. "Elm St" se tomaba por "Main St" por compartir "St" (corregido).
9. Cambiar la tarifa de un empleado también cambia los periodos pasados (documentado en el README).

## Qué falta para venderlo
- Canales reales de email y WhatsApp, y las plantillas de cobranza aprobadas por Meta.
- Textos de cobranza y reglas de horas extra revisados según el país.
- Una tabla de horas propia para CRMs grandes, y tarifas con fecha de inicio.
