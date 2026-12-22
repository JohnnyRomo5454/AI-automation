# Cola 21: Adaptadores de IA: Claude, OpenAI y Gemini
**Fase 4** · Modelo: Sonnet 5.6 · Esfuerzo: Alto

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 21 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 20** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 20 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 20 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-20.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
- [ ] `ClaudeAi`, `OpenAiAi` y `GeminiAi`, que implementan `AiAdapter` con salida JSON validada por un esquema (zod) y reintento si el JSON sale mal
- [ ] Control de costo: tabla de precios configurable [VERIFICAR precios actuales], límite de costo por ejecución y `usage()` real
- [ ] Prompts en `src/core/ai/prompts/`, versionados y en inglés y español
- [ ] Tests con respuestas grabadas, **sin llaves**
- [ ] Registrar en `createAi()` y en `.env.example`, y escribir `docs/adapters/ai.md`
- [ ] Prueba de integración: una demo de módulo corre con `AI_PROVIDER=mock` y el código de los reales compila y pasa sus tests con fixtures

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 21, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 21), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-22.md`).
