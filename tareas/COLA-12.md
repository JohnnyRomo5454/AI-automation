# Cola 12: Módulo 11: Bot de WhatsApp con IA que responde, califica y agenda
**Fase 3** · Modelo: Opus 5.6 · Esfuerzo: Alto

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 12 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 11** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 11 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 11 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-11.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
Módulo `modulos/whatsapp-ai-bot/`

- Conversación por estados: saludo, entender la necesidad, preguntas de calificación, ofrecer horarios y confirmar la cita
- Usa los módulos lead-capture y appointments por medio de sus funciones públicas, sin duplicar código
- Escalar a un humano si el cliente lo pide, si se enoja o si la IA tiene poca confianza
- Respuestas solo sobre el negocio, con una base de FAQ configurable
- La demo simula una conversación completa en la terminal

Estructura del módulo, según CLAUDE.md:
- `src/` con la lógica, que usa solo `CrmAdapter` y `AiAdapter`
- Tests `*.test.ts`, que cubren casos normales, bordes y errores
- `config.example.json`, donde la IA se apaga con `ai.enabled: false`
- `demo.ts` y el script `npm run demo:whatsapp-ai-bot` en package.json, sin llaves y que se vea bonito en la terminal
- `n8n/whatsapp-ai-bot.json`: el flujo n8n equivalente, importable [VERIFICAR nombres de nodos]
- `README.md` en inglés con: Problem, Solution, AI features, How it adapts to your process, Supported CRMs, Demo, Setup y el guion de video de 1 minuto
- `README.es.md` corto
- Actualizar la fila del módulo en la tabla del README principal: ✅ y link al README del módulo

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 12, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 12), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-13.md`).
