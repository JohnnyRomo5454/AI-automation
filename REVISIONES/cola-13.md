# Revisión de la Cola 13 (IAs reales: Claude, OpenAI y Gemini)

**Veredicto: CORREGIR.** Ya está corregido. `npm run check` y las demos corrían antes de revisar (la Cola 13 no trae demos propias).

Cómo se revisó: lectura del código de la cola y de lo que de verdad se envía a cada API. Cada problema se reprodujo con un test antes de corregirlo.

## Problemas, por gravedad
1. **Grave: con Claude, todos los borradores habrían fallado.** El esquema pedía `minLength`, que la salida estructurada de Claude no admite. Con una llave real, cada mensaje habría salido de la plantilla sin que nadie lo notara. Las respuestas guardadas no lo podían detectar.
2. **Grave: los resúmenes se cortaban en las abreviaturas.** «El Sr. Pérez…» quedaba en «El Sr.», y ese texto entra en los mensajes de seguimiento.
3. **Medio: el error de Claude no decía qué estaba mal** (solo el código), así que el fallo 1 habría sido muy difícil de encontrar.
4. **Menor: en el agente, si un proveedor repitiera un id de llamada, el turno de un lead podía enviarse en la conversación de otro.**
5. **Menor: `</ data >` con espacios no se neutralizaba** dentro del texto del cliente.

Los cinco tienen test.

## Qué falta para venderlo
- **Llamar a cada API real una vez** con la lista `[VERIFICAR]` de `docs/adapters/ai.md`. Es lo único que detecta errores como el 1.
- Probar la redacción de los prompts con mensajes reales del cliente, en los dos idiomas.
- Para un servidor encendido todo el día, un límite de costo por día en vez de por vida del adaptador.
