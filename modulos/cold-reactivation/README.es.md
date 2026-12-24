# Reactivación de leads fríos

Un mensaje personal a cada lead que se quedó callado, en tandas diarias. Cuando responde, el vendedor se entera. Documentación completa en [inglés](README.md).

- **Selección:** sin actividad en X días. Nunca a quien pidió no ser contactado, clientes, tratos abiertos, citas pendientes o duplicados.
- **La IA** lee el historial (precio, momento, competencia, confianza) y redacta. No cita las notas internas; si el borrador ofrece descuentos o promete algo, se usa la plantilla.
- **Tandas** con límite diario y horario de oficina. Un solo mensaje por persona.
- **Si responde:** vuelve a `contacted`, tarea urgente y aviso. Con `BAJA` no se le escribe más.
- **Métricas** de tasa de respuesta por canal y por objeción.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:cold-reactivation
```

Flujo de n8n para importar (versión reducida): [`n8n/cold-reactivation.json`](n8n/cold-reactivation.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/cold-reactivation.md) y [GoHighLevel](gohighlevel/cold-reactivation.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

En [`config.example.json`](config.example.json): días de inactividad, canales, límites, textos, respuesta a cada objeción e IA (`ai.enabled: false` la apaga). Antes de usarlo, confirme que tiene permiso para escribirles.
