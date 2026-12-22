# Cola 10: Reseñas de Google + resúmenes de llamadas y correos
**Fase 3** · Modelo: Sonnet 5.6 · Esfuerzo: Medio

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 10 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 09** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 09 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 09 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-09.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
Haz las partes en orden y cierra cada una (tests en verde y commit) antes de pasar a la siguiente.

### Parte 1: Pedido de reseñas de Google y respuesta con IA
Módulo `modulos/google-reviews/`

- Tras un trato ganado o una cita completada, pedir la reseña con el link (configurable)
- Filtro: si el cliente marca una mala experiencia, se va a atención interna primero
- Paso de IA: redactar respuestas a reseñas (positivas y negativas) para aprobación humana; nunca se publican solas
- Reseñas mock para la demo [VERIFICAR la API de Google Business Profile]

Estructura del módulo, según CLAUDE.md:
- `src/` con la lógica, que usa solo `CrmAdapter` y `AiAdapter`
- Tests `*.test.ts`, que cubren casos normales, bordes y errores
- `config.example.json`, donde la IA se apaga con `ai.enabled: false`
- `demo.ts` y el script `npm run demo:google-reviews` en package.json, sin llaves y que se vea bonito en la terminal
- `n8n/google-reviews.json`: el flujo n8n equivalente, importable [VERIFICAR nombres de nodos]
- `README.md` en inglés con: Problem, Solution, AI features, How it adapts to your process, Supported CRMs, Demo, Setup y el guion de video de 1 minuto
- `README.es.md` corto
- Actualizar la fila del módulo en la tabla del README principal: ✅ y link al README del módulo

### Parte 2: Resumen de llamadas y correos en el CRM
Módulo `modulos/conversation-summaries/`

- Entrada: transcripción de llamada o hilo de correo
- Paso de IA: resumen, próximos pasos, objeciones y fecha comprometida
- Guardar como nota y crear tareas por cada próximo paso
- Detectar el sentimiento y alertar si el cliente está molesto

Estructura del módulo, según CLAUDE.md:
- `src/` con la lógica, que usa solo `CrmAdapter` y `AiAdapter`
- Tests `*.test.ts`, que cubren casos normales, bordes y errores
- `config.example.json`, donde la IA se apaga con `ai.enabled: false`
- `demo.ts` y el script `npm run demo:conversation-summaries` en package.json, sin llaves y que se vea bonito en la terminal
- `n8n/conversation-summaries.json`: el flujo n8n equivalente, importable [VERIFICAR nombres de nodos]
- `README.md` en inglés con: Problem, Solution, AI features, How it adapts to your process, Supported CRMs, Demo, Setup y el guion de video de 1 minuto
- `README.es.md` corto
- Actualizar la fila del módulo en la tabla del README principal: ✅ y link al README del módulo

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 10, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 10), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-11.md`).
