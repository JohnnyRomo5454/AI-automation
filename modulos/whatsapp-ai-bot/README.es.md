# Bot de WhatsApp con IA

Responde dudas, hace tus preguntas, ofrece horarios libres de verdad y agenda la visita, a cualquier hora. Cuando no debe responder, pasa la conversación a una persona. Documentación completa en [inglés](README.md).

- **Conversación por estados:** saludo, necesidad, preguntas, horarios y confirmación. Entiende "el viernes por la tarde" y luego "a las 3". En español e inglés.
- **La IA lee, nunca escribe al cliente.** Elige de una lista cerrada; las respuestas salen palabra por palabra de tu FAQ. No puede inventar precios ni descuentos.
- **Horarios reales:** tu horario menos las citas del vendedor en el CRM. Dos clientes nunca reciben la misma hora.
- **Cambiar o cancelar** la cita en el mismo chat.
- **Pasa a una persona** si la piden, si el cliente se enoja, si pregunta algo que no está en la FAQ o si el bot no entiende dos veces seguidas. El bot calla hasta que se cierra la tarea.
- **Nadie se pierde:** quien deja de responder a medias se convierte en una tarea.
- **Sin duplicar trabajo:** usa los módulos de captura de leads y de citas (con sus recordatorios).

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:whatsapp-ai-bot
```

También hay un flujo de n8n para importar: [`n8n/whatsapp-ai-bot.json`](n8n/whatsapp-ai-bot.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/whatsapp-ai-bot.md) y [GoHighLevel](gohighlevel/whatsapp-ai-bot.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

Todo se ajusta en [`config.example.json`](config.example.json): la FAQ, las preguntas, los horarios, las palabras que siempre van a una persona y todos los textos del bot. La IA se apaga con `ai.enabled: false`.

Los horarios libres solo ven las citas del CRM: lo que esté únicamente en Google Calendar no cuenta.
