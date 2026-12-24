# Seguimiento automático y lead olvidado

Cada lead recibe seguimiento los días 1, 3 y 7 hasta que responde, y el equipo se entera de los que nadie está atendiendo. Documentación completa en [inglés](README.md).

- **Secuencias por estado** del lead, configurables.
- **Se detiene** si responde, cambia de estado, pide no ser contactado o tiene una cita.
- **Alerta al vendedor y al gerente** tras X horas sin actividad de una persona. Si el lead respondió y nadie contestó, es urgente.
- **IA:** personaliza con lo último que dijo el cliente. Las notas internas del equipo nunca llegan a la IA que le escribe.
- **Sin spam:** en horario de atención, máximo uno al día, y al instalarlo no dispara mensajes atrasados.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:follow-up
```

Flujo de n8n para importar: [`n8n/follow-up.json`](n8n/follow-up.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/follow-up.md) y [GoHighLevel](gohighlevel/follow-up.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

Todo se ajusta en [`config.example.json`](config.example.json): días de cada secuencia, horario, horas para considerar olvidado un lead, a quién avisar y los textos fijos.
