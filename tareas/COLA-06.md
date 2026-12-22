# Cola 06: Módulo 5: Reporte semanal al dueño, resumido por IA
**Fase 1** · Modelo: Sonnet 5.6 · Esfuerzo: Medio

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 06 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 5** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 5 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 5 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-05.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
Módulo `modulos/weekly-report/`

- Métricas: leads nuevos por fuente, tiempo de respuesta, conversión por etapa, tratos ganados y perdidos, monto, vendedores y leads olvidados
- Salida en HTML de email y en texto para WhatsApp o Slack
- Paso de IA: resumen ejecutivo de 5 líneas con 3 recomendaciones
- La demo genera datos de una semana inventada y guarda el HTML en `modulos/weekly-report/output/`

Estructura del módulo, según CLAUDE.md:
- `src/` con la lógica, que usa solo `CrmAdapter` y `AiAdapter`
- Tests `*.test.ts`, que cubren casos normales, bordes y errores
- `config.example.json`, donde la IA se apaga con `ai.enabled: false`
- `demo.ts` y el script `npm run demo:weekly-report` en package.json, sin llaves y que se vea bonito en la terminal
- `n8n/weekly-report.json`: el flujo n8n equivalente, importable [VERIFICAR nombres de nodos]
- `README.md` en inglés con: Problem, Solution, AI features, How it adapts to your process, Supported CRMs, Demo, Setup y el guion de video de 1 minuto
- `README.es.md` corto
- Actualizar la fila del módulo en la tabla del README principal: ✅ y link al README del módulo

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 06, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 06), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-07.md`).
