# Verificación de pagos por transferencia

El cliente manda la foto o el texto de una transferencia. La IA lo lee, reglas fijas lo comparan con la factura y con los pagos anteriores, y sale **aprobado**, **rechazado** o **para revisión de una persona**. Documentación completa en [inglés](README.md).

- **La IA solo lee** monto, fecha, banco, referencia y nombres. Nunca aprueba.
- **Reglas en código:** monto exacto o con tolerancia, fecha válida, referencia y archivo sin usar, cuenta de destino, nombre de quien paga y límite para aprobar solo.
- **Sospechas** (duplicado, fecha futura, cuenta equivocada): se rechaza y se avisa al vendedor y al gerente.
- **Pagos parciales:** se suman; la factura queda pagada solo al completar el total.
- **Sin configurar nada, no se aprueba nada solo.**
- **Un comprobante no prueba que el dinero llegó:** revise el banco en montos grandes.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:payment-verification
```

Flujo de n8n para importar: [`n8n/payment-verification.json`](n8n/payment-verification.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/payment-verification.md) y [GoHighLevel](gohighlevel/payment-verification.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

Todo se ajusta en [`config.example.json`](config.example.json): nombres de su cuenta, límite por moneda, tolerancia, antigüedad aceptada y si otra persona puede pagar.
