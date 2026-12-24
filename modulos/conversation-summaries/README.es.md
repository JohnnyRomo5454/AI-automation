# Resúmenes de llamadas y correos

Una transcripción o un hilo de correo se convierte en nota, tareas y, si el cliente está molesto, alerta. Documentación completa en [inglés](README.md).

- **La IA** resume, lista próximos pasos y objeciones, y detecta el ánimo del cliente.
- **Reglas fijas** ponen la fecha ("viernes", "mañana") y el responsable de cada tarea.
- **Nada se manda al cliente:** solo notas y tareas.
- Recibe texto; no transcribe audio. Grabar llamadas suele requerir permiso.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:conversation-summaries
```

Flujo de n8n para importar (versión reducida): [`n8n/conversation-summaries.json`](n8n/conversation-summaries.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/conversation-summaries.md) y [GoHighLevel](gohighlevel/conversation-summaries.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

En [`config.example.json`](config.example.json): zona horaria, nombres de tu equipo, frases, tareas, alertas e IA (`ai.enabled: false` la apaga).
