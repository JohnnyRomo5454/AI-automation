# Citas, recordatorios y no-show

Las reservas de Cal.com o Calendly entran solas al CRM, el cliente recibe recordatorios, quien no llega recibe cómo reagendar y el vendedor lee un resumen antes de la cita. Documentación completa en [inglés](README.md).

- **Recordatorios configurables** (24 h y 1 h antes), sin repetir ni mandar varios juntos.
- **No-show:** marca la cita, crea la tarea y manda el mensaje para reagendar. No se adivina: lo dice Cal.com, Calendly o el equipo.
- **IA:** resumen previo para el vendedor con las notas del contacto. Es interno; los mensajes al cliente son plantillas fijas.
- **Seguridad:** verifica la firma de los webhooks y solo repite enlaces de dominios permitidos.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:appointments
```

Flujo de n8n para importar: [`n8n/appointments.json`](n8n/appointments.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/appointments.md) y [GoHighLevel](gohighlevel/appointments.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

Todo se ajusta en [`config.example.json`](config.example.json): horas de los recordatorios, resumen, no-show, enlace para reagendar, textos y WhatsApp.
