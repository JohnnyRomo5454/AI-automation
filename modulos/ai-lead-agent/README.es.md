# Agente de IA en el CRM

Un agente de IA que trabaja dentro del CRM: busca al lead, lee su historial, lo califica, crea la tarea y escribe la nota. Él elige los pasos; unas reglas fijas deciden qué puede hacer. Documentación completa en [inglés](README.md).

- **Cinco herramientas, con lista blanca:** buscar contacto, leer notas, cambiar el score, crear tarea y agregar nota. No puede escribir a clientes, tocar tratos ni dinero, ni borrar nada.
- **Una persona por ejecución:** no puede abrir la ficha de nadie más, aunque un cliente se lo pida en su mensaje.
- **Sin inventos:** cada score necesita una frase que alguien escribió de verdad, y las notas no pueden traer números ni enlaces que no estén en el CRM.
- **Con límites:** pasos, acciones, cambios, tokens y costo. Se detiene antes de pasarse del presupuesto.
- **Nadie queda sin atender:** si se detiene, falla o no tiene claro el score, una persona recibe una tarea.
- **Log auditable:** cada acción queda escrita y encadenada con la anterior; si alguien edita una, se nota.
- **Modo revisión:** con `mode: "review"` propone y una persona decide. La IA se apaga con `ai.enabled: false`.

## Demo

Sin cuentas ni llaves:

```bash
npm run demo:ai-lead-agent
```

También hay un flujo de n8n para importar: [`n8n/ai-lead-agent.json`](n8n/ai-lead-agent.json). Trae la IA real apagada: se encienden los dos nodos de IA y se pone la credencial de Anthropic ([docs/n8n.md](../../docs/n8n.md)). También hay guías para montarlo en [Make](make/ai-lead-agent.md) y [GoHighLevel](gohighlevel/ai-lead-agent.md) (en inglés).

## Configuración

**Para un cliente**, se enciende en su `client.json`: canales, webhooks y horario ya están conectados ([guía](../../docs/client-guide.es.md)). Estos pasos son para usar el módulo suelto.

Todo se ajusta en [`config.example.json`](config.example.json): qué significa hot para tu negocio, las herramientas, los límites, los precios de tu modelo (los del ejemplo son solo de muestra) y el idioma de las notas.
