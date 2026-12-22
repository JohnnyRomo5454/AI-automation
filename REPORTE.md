# Reporte: Cola 05 (verificación de pagos + factura/contrato en PDF)

Estado: **terminada**. Revisión de la Cola 04: **CORREGIR**, ya corregida (`REVISIONES/cola-04.md`).

## Qué se hizo
- **Corrección de la Cola 04:** cita fantasma al llegar tarde el aviso original de una reprogramada; la IA podía intercambiar cifras en el resumen semanal; notas del equipo fuera del resumen previo.
- **Módulo `modulos/payment-verification/`:** la IA lee el comprobante (texto o imagen) y reglas en código aprueban, rechazan o mandan a una persona. Detecta duplicados, avisa si es sospechoso y deja nota y tarea en el CRM.
- **Módulo `modulos/deal-to-invoice/`:** trato ganado → factura o contrato en PDF (PDFKit, licencia MIT), numeración correlativa, impuestos y moneda, alcance y correo con IA, envío por regla o tarea para una persona.
- **Demos** `demo:payment-verification` y `demo:deal-to-invoice`, también en el CI. Flujos de n8n y READMEs en inglés y español.

## Pruebas
- `npm run check` en verde en Node 22 y 20: 520 tests. Corren las 8 demos.
- Los 2 flujos se importaron y ejecutaron en un n8n 2.50 real, con sus webhooks y el PDF.
- Los PDF se revisaron como imagen.

## Qué falló
- Nada quedó bloqueado.

## Qué queda
- **Un comprobante no prueba que el dinero llegó.** No hay conexión con el banco.
- La IA de demo no lee imágenes: lee el texto que las imágenes de ejemplo llevan dentro. Con un cliente, el adaptador de IA real debe usar un modelo con visión.
- La factura no es un CFDI ni está validada para ningún país; las cláusulas del contrato son de ejemplo.
- No hay canal real de email: `send: "auto"` necesita uno que mande adjuntos.
- Los flujos de n8n son versiones reducidas (lo dice cada README) y guardan datos en la memoria del flujo.
- Un proceso a la vez: la numeración y la detección de duplicados usan una cola en memoria.

## AVISOS PARA OTROS MÓDULOS
- **CAMBIO EN EL CORE DE IA: `ExtractRequest` AHORA ACEPTA `image`.** LOS ADAPTADORES REALES DEBEN MANDARLA A UN MODELO CON VISIÓN. EL MOCK CUENTA 1000 TOKENS POR IMAGEN.
- **CAMBIO EN MENSAJERÍA: `OutgoingMessage.attachments`.** TODO CANAL REAL DEBE MANDAR LOS ADJUNTOS O FALLAR, NUNCA IGNORARLOS.
- **CAMPOS DEL TRATO RESERVADOS:** `invoice_number`, `invoice_total`, `invoice_issued_at`, `invoice_due_at`, `invoice_sent_at`, `document_type`, `document_task`, `contract_total`, `payment_status`, `paid_at`, `paid_amount`, `payment_bank`, `payment_references`, `payment_receipts`, `payment_pending`, `payment_review_task`.
- **LA COBRANZA (COLA 06) DEBE USAR `INVOICE_FIELDS` Y `PAYMENT_FIELDS` DE `src/core/crm`:** PAGADA ES `payment_status = "paid"`; `"review"` ES UN COMPROBANTE ESPERANDO, NO SE LE DEBE COBRAR SIN MIRARLO.
- **DEPENDENCIA NUEVA:** `pdfkit` (correr `npm ci`).
