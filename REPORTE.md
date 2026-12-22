# Reporte: Cola 06 (cobranza + horas de personal)

Estado: **terminada**. Revisión de la Cola 05: **CORREGIR**, ya corregida (`REVISIONES/cola-05.md`).

## Qué se hizo
- **Corrección de la Cola 05:** un pago parcial aprobado daba la factura por pagada; un segundo comprobante borraba al primero; un reenvío lanzaba alerta de fraude; tareas repetidas en cada corrida.
- **Módulo `modulos/collections/`:** recordatorios antes de vencer, al vencer, +7 y +15, tarea de llamada a +22, se detienen al registrar el pago, redacción con IA y reporte por antigüedad (texto y CSV).
- **Módulo `modulos/staff-hours/`:** horas por mensaje (con confirmación) o formulario, horas extra, resumen semanal, catorcenal o quincenal, CSV, PDF y alertas.
- **Demos** `demo:collections` y `demo:staff-hours`, también en el CI. Flujos de n8n y READMEs en inglés y español.

## Pruebas
- `npm run check` en verde en Node 22 y 20: 615 tests. Corren las 10 demos.
- Los 2 flujos se importaron y ejecutaron en un n8n 2.50 real; el de horas también por webhook.
- El PDF de horas se revisó como imagen.

## Qué falló
- Nada quedó bloqueado.

## Qué queda
- No hay canal real de email ni WhatsApp. Las plantillas de cobranza de WhatsApp necesitan aprobación de Meta.
- Los textos de cobranza deben revisarse según el país. El pago de horas es bruto, sin impuestos ni reglas legales por estado.
- Las horas se guardan como notas y se leen de todos los tratos: sirve para equipos chicos; con un CRM grande hace falta una tabla propia.
- Los flujos de n8n son versiones reducidas (lo dice cada README). Sus webhooks deben protegerse antes de usarse.
- Un proceso a la vez.

## AVISOS PARA OTROS MÓDULOS
- **CAMBIO EN VERIFICACIÓN DE PAGOS: LOS PAGOS AHORA SE SUMAN.** `paid_amount` ES TODO LO ACEPTADO; USAR `balanceOf(deal)` PARA SABER LO QUE FALTA. `approve` Y `reject` PIDEN LA REFERENCIA CUANDO HAY VARIOS COMPROBANTES.
- **CAMBIO EN CITAS: EL RESUMEN PREVIO YA NO LEE NOTAS DE HORAS, COBRANZA NI FACTURAS.**
- **LAS NOTAS QUE EMPIEZAN CON `⏱ Time · ` SON EL REGISTRO DE HORAS.** Los adaptadores reales deben guardar el texto completo, sin recortarlo ni darle formato.
- **CAMBIO EN EL CORE DE IA:** nuevo tipo de campo `hours` (`ExtractRequest`); los adaptadores reales deben devolver un número de horas.
- **CAMBIOS EN EL CORE:** `formatMoney`, `roundMoney`, `toCsv`, `localDate`, `daysBetween`, `hasUnknownNumber`, `invoiceTotal`, `balanceOf`.
- **CAMPOS DEL TRATO RESERVADOS:** `collection_*`, `document_amount_task`.
