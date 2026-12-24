# Reporte semanal de ventas resumido por IA

Cada lunes el dueño recibe un correo: leads nuevos por fuente, tiempo de respuesta, conversión por etapa, tratos ganados y perdidos, vendedores y leads olvidados, con tres cosas que hacer. Documentación completa en [inglés](README.md).

- **Las cifras se cuentan en código**, no las inventa la IA. Cada moneda va por separado.
- **IA:** reescribe el resumen de 5 líneas y las 3 recomendaciones. Si una línea cambia sus cifras, o agrega un enlace o una línea, se usan los textos fijos.
- **Salida:** correo HTML y texto corto para Slack o WhatsApp.
- **Idioma:** inglés o español.

## Demo

Sin cuentas ni llaves. Guarda el correo en `modulos/weekly-report/output/`:

```bash
npm run demo:weekly-report
```

Flujo de n8n para importar: [`n8n/weekly-report.json`](n8n/weekly-report.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/weekly-report.md) y [GoHighLevel](gohighlevel/weekly-report.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

Todo se ajusta en [`config.example.json`](config.example.json): idioma, zona horaria, días del reporte, cuándo un lead está olvidado y a quién se envía.
