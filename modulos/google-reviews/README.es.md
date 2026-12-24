# Reseñas de Google

Pide la reseña después de cada trabajo, lleva primero al equipo a los clientes molestos y redacta respuestas para aprobar. Documentación completa en [inglés](README.md).

- **Tras un trato ganado o una cita completada:** "¿cómo te fue?". Si va bien, el link; si va mal, tarea urgente y alerta.
- **Reglas de Google:** no permiten pedir reseñas solo a los contentos. Por eso el cliente molesto recibe el link cuando se resuelve el problema; lo más seguro es `mode: "link_to_everyone"`.
- **Respuestas:** la IA redacta; solo se publican con la aprobación de una persona.
- Las reseñas de la demo son inventadas; para leer las reales se conecta tu acceso a la API de Google Business Profile.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:google-reviews
```

Flujo de n8n para importar (versión reducida): [`n8n/google-reviews.json`](n8n/google-reviews.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/google-reviews.md) y [GoHighLevel](gohighlevel/google-reviews.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

En [`config.example.json`](config.example.json): link, contacto, modo, tiempos, canales, textos e IA (`ai.enabled: false` la apaga).
