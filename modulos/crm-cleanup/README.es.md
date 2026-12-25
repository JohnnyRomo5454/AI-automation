# Limpieza del CRM

Un reporte de todo lo que está mal en los contactos y una sola confirmación para arreglarlo. Documentación completa en [inglés](README.md).

- **Primero solo mira** (dry-run). No escribe nada sin `confirm: true`.
- **Duplicados** por email, teléfono y nombre parecido. Los dudosos solo se unen si se piden. "Unir" completa el contacto principal, marca los otros y deja una tarea para borrarlos.
- **Teléfonos en E.164**, emails en minúsculas y nombres bien escritos.
- **Campos vacíos** como sugerencia: empresa (la IA la lee de mensajes y notas, o sale del dominio), apellido e idioma.
- **Con tope:** cada vuelta lee a fondo 500 contactos, los que cambiaron último, y el reporte dice cuántos faltan. Un CRM grande no puede gastar tu presupuesto de IA en una mañana.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:crm-cleanup
```

Flujo de n8n para importar (versión reducida): [`n8n/crm-cleanup.json`](n8n/crm-cleanup.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/crm-cleanup.md) y [GoHighLevel](gohighlevel/crm-cleanup.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

En [`config.example.json`](config.example.json): código de país, mayúsculas, duplicados, sugerencias (`maxContacts` es el tope) e IA (`ai.enabled: false` la apaga).
