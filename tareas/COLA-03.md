# Cola 03: Respuesta rápida + seguimiento automático
**Fase 1** · Modelo: Sonnet 5.6 · Esfuerzo: Alto

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 03 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 02** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 02 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 02 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-02.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
Haz las partes en orden y cierra cada una (tests en verde y commit) antes de pasar a la siguiente.

### Parte 1: Respuesta en menos de 1 minuto (email y WhatsApp)
Módulo `modulos/instant-reply/`

- Escucha `lead.created` y responde por email o WhatsApp, a través de una interfaz `MessageChannel` con canal mock
- Paso de IA: redactar la respuesta con el nombre, el servicio y el idioma del lead (inglés o español)
- Plantillas fijas de respaldo si la IA está apagada o falla
- Horario de atención configurable: fuera de horario, mensaje distinto
- Registrar el mensaje enviado como nota y medir el tiempo de respuesta
- WhatsApp: documentar que el primer mensaje requiere plantilla aprobada [VERIFICAR]

Estructura del módulo, según CLAUDE.md:
- `src/` con la lógica, que usa solo `CrmAdapter` y `AiAdapter`
- Tests `*.test.ts`, que cubren casos normales, bordes y errores
- `config.example.json`, donde la IA se apaga con `ai.enabled: false`
- `demo.ts` y el script `npm run demo:instant-reply` en package.json, sin llaves y que se vea bonito en la terminal
- `n8n/instant-reply.json`: el flujo n8n equivalente, importable [VERIFICAR nombres de nodos]
- `README.md` en inglés con: Problem, Solution, AI features, How it adapts to your process, Supported CRMs, Demo, Setup y el guion de video de 1 minuto
- `README.es.md` corto
- Actualizar la fila del módulo en la tabla del README principal: ✅ y link al README del módulo

### Parte 2: Seguimiento automático y alerta de lead olvidado
Módulo `modulos/follow-up/`

- Secuencias configurables (por ejemplo: día 1, día 3 y día 7) por estado del lead
- Se detiene si el lead responde o cambia de estado
- Alerta al vendedor y al gerente si un lead pasa X horas sin actividad (usa `alerts`)
- Paso de IA: personalizar cada mensaje de seguimiento según la conversación previa (notas)
- Ejecución tipo cron, con un reloj inyectable para tests

Estructura del módulo, según CLAUDE.md:
- `src/` con la lógica, que usa solo `CrmAdapter` y `AiAdapter`
- Tests `*.test.ts`, que cubren casos normales, bordes y errores
- `config.example.json`, donde la IA se apaga con `ai.enabled: false`
- `demo.ts` y el script `npm run demo:follow-up` en package.json, sin llaves y que se vea bonito en la terminal
- `n8n/follow-up.json`: el flujo n8n equivalente, importable [VERIFICAR nombres de nodos]
- `README.md` en inglés con: Problem, Solution, AI features, How it adapts to your process, Supported CRMs, Demo, Setup y el guion de video de 1 minuto
- `README.es.md` corto
- Actualizar la fila del módulo en la tabla del README principal: ✅ y link al README del módulo

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 03, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 03), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-04.md`).
