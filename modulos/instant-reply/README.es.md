# Respuesta en menos de 1 minuto

Cada lead nuevo recibe respuesta por email o WhatsApp en segundos, en su idioma, cualquier día. Documentación completa en [inglés](README.md).

- **Rápida:** reacciona apenas se crea el lead y anota en el CRM cuánto tardó.
- **Inglés o español**, según el contacto o lo que escribió.
- **Fuera de horario**, otro mensaje que dice cuándo abren.
- **IA:** redacta con nombre, servicio e idioma. Si se apaga, falla o menciona dinero, promesas o links, sale una plantilla fija.
- **WhatsApp:** el primer mensaje usa una plantilla aprobada por Meta, y solo a quien dio su consentimiento.
- **Cuidado:** no responde a quien pidió no ser contactado, ni dos veces al mismo lead, ni repite links de un formulario.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:instant-reply
```

Flujo de n8n para importar: [`n8n/instant-reply.json`](n8n/instant-reply.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/instant-reply.md) y [GoHighLevel](gohighlevel/instant-reply.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

Todo se ajusta en [`config.example.json`](config.example.json): empresa, canales, horario, textos fijos, consentimiento de WhatsApp y reglas de envío.
