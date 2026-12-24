# Cobranza de facturas vencidas

Recordatorios amables antes y después del vencimiento, en el idioma del cliente, hasta que se registre el pago. Y el reporte de cuentas por cobrar por antigüedad. Documentación completa en [inglés](README.md).

- **Escalones:** 3 días antes, al vencer, +7 y +15 días, con tono creciente. El último lo revisa una persona; a los +22 se crea la tarea de llamar.
- **Se detiene solo** al registrar el pago; con pago parcial cobra solo el saldo.
- **La IA solo redacta.** Si el borrador trae otra cifra, amenazas o cargos, se usa la plantilla.
- **Ojo:** la cobranza está regulada en muchos lugares; revise textos y horarios antes de usarlo.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:collections
```

Flujo de n8n para importar: [`n8n/collections.json`](n8n/collections.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/collections.md) y [GoHighLevel](gohighlevel/collections.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

Todo se ajusta en [`config.example.json`](config.example.json): escalones y tonos, qué se manda solo, canales, horario, antigüedad del reporte y textos.
