# Trato ganado → factura o contrato en PDF

Cuando un trato pasa a **Ganado** en el CRM, se crea la factura o el contrato en PDF, con numeración y sus impuestos, y el correo que lo acompaña. Documentación completa en [inglés](README.md).

- **La IA resume** el alcance y redacta el correo. Los montos, impuestos y números los pone el código.
- **Las notas internas nunca llegan al cliente:** solo se imprimen las que empiezan con `Alcance:` o `Scope:`.
- **Envío:** por defecto revisa una persona; con `send: "auto"` se manda solo si no hay nada dudoso.
- **Ojo:** esto no timbra CFDI ni sustituye a su contador; las cláusulas del contrato son de ejemplo y debe revisarlas un abogado.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:deal-to-invoice
```

Los PDF quedan en `modulos/deal-to-invoice/output/demo/`. Flujo de n8n para importar: [`n8n/deal-to-invoice.json`](n8n/deal-to-invoice.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/deal-to-invoice.md) y [GoHighLevel](gohighlevel/deal-to-invoice.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

Todo se ajusta en [`config.example.json`](config.example.json): datos de su empresa, factura o contrato, prefijos, impuestos, moneda del trato, plazo, forma de pago y cláusulas.
