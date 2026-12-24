# Horas y pagos de personal

El equipo manda un mensaje como "hoy trabajé 8h en la obra de Main St", confirma con un SÍ, y sale el pago de la semana con horas extra, CSV y PDF. Documentación completa en [inglés](README.md).

- **La IA solo entiende el mensaje.** Nada se paga hasta que la persona confirma.
- **Horas extra** por día, por semana o ambas, configurables.
- **Resumen** semanal, cada 14 días o quincenal (1–15 y 16–fin).
- **Alertas** de días sin reportar, jornadas muy largas y horas sin confirmar.
- **Ojo:** es pago bruto; revise las reglas de horas extra de su país o estado.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:staff-hours
```

Los archivos quedan en `modulos/staff-hours/output/`. Flujo de n8n para importar: [`n8n/staff-hours.json`](n8n/staff-hours.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/staff-hours.md) y [GoHighLevel](gohighlevel/staff-hours.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

Todo se ajusta en [`config.example.json`](config.example.json): empleados, tarifas, teléfonos, reglas de horas extra, días laborales, feriados y alertas.
