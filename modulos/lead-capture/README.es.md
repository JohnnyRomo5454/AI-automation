# Captura de leads

Cada lead de tu web y de Facebook entra al CRM en segundos: sin duplicados, con vendedor asignado y calificado por IA. Documentación completa en [inglés](README.md).

- **Sin duplicados:** busca por email y por teléfono, sin importar cómo estén escritos. Si la persona ya existe, completa lo que falta y agrega una nota.
- **Un teléfono compartido no es una persona:** con otro email y otro nombre, alguien de la misma familia u oficina tiene su propio contacto y recibe su propia respuesta.
- **Reparto justo:** asigna por turnos entre los vendedores activos. Quien vuelve conserva su vendedor.
- **IA:** califica el mensaje como hot, warm o cold y explica por qué. Solo califica: no escribe a clientes ni descarta leads. Se apaga con `ai.enabled: false`.
- **Leads urgentes:** un lead hot crea una tarea para su vendedor, con 15 minutos de plazo.
- **La IA nunca hace perder un lead:** el lead se guarda antes de usarla.
- **Sin forma de contacto, se rechaza:** si no hay email ni teléfono válidos, el formulario debe mostrar un error.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:lead-capture
```

También hay un flujo de n8n para importar: [`n8n/lead-capture.json`](n8n/lead-capture.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/lead-capture.md) y [GoHighLevel](gohighlevel/lead-capture.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

Todo se ajusta en [`config.example.json`](config.example.json): país de los teléfonos, quién recibe leads, qué significa hot para tu negocio, el plazo de la tarea, los nombres de los campos de tu formulario y cuántas personas se guardan a la vez (`concurrency`).
