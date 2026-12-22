# Revisión de la Cola 05 (verificación de pagos + factura/contrato)

**Veredicto: CORREGIR** (corregido antes de empezar la Cola 06).

`npm run check` y las dos demos pasaban. Los fallos salieron probando casos que los tests no cubrían.

## Altos (corregidos)
1. **Pago parcial dado por total:** al aprobar un comprobante corto, la factura quedaba `paid`. La cobranza habría dejado de cobrar el saldo. Ahora los pagos se suman y queda pendiente lo que falta.
2. **Un segundo comprobante borraba al primero** en espera; su referencia se podía reutilizar en otra factura. Ahora se guardan todos y la persona dice cuál aprueba.
3. **Reenviar el mismo comprobante** (sin indicar la factura) lanzaba alerta de fraude. Ahora se reconoce como reenvío del mismo cliente.
4. **`runPending()` creaba una tarea nueva en cada corrida** para un trato sin monto.

## Medios (corregidos)
5. Se podía enviar la factura de un trato que ya no estaba ganado.
6. Un título con enlace o monto se cambiaba por "Services" sin avisar.
7. Si alguien cerraba a mano la tarea de revisión, el siguiente comprobante quedaba oculto.
8. Los webhooks de n8n no avisaban que hay que protegerlos.

## Bajos (corregidos)
9. `INV-100` coincidía con un texto que decía `INV-1001`.
10. Se podía rehacer una factura que ya tenía pagos.

## Qué falta para venderlo
- Una IA real con visión y un canal de email que mande adjuntos.
- Conectar con el banco (o su extracto): un comprobante no prueba que el dinero llegó.
- Facturación legal por país (CFDI en México).
- Adaptadores reales de CRM.
