# Cola 09: Limpieza del CRM + reactivación de leads fríos
**Fase 3** · Modelo: Sonnet 5.6 · Esfuerzo: Medio

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 09 y la hora), haz commit y push.

Antes de empezar, revisa la **Cola 08** como crítico exigente:
1. Corre `npm run check` y solo las demos de la Cola 08 (`npm ci` solo si cambió package.json).
2. Lee **solo lo que cambió** en la Cola 08 (`git log` y `git diff` de sus commits) y su `REPORTE.md`. No releas todo el repo.
3. Escribe `REVISIONES/cola-08.md` con el veredicto APROBADA o CORREGIR, los problemas por gravedad y qué falta para venderlo.
4. **Si el veredicto es CORREGIR, arregla todo primero** y vuelve a correr `npm run check`. Recién ahí sigue con esta cola.

## 1. Tareas
Haz las partes en orden y cierra cada una (tests en verde y commit) antes de pasar a la siguiente.

### Parte 1: Limpieza del CRM con IA
Módulo `modulos/crm-cleanup/`

- Detectar duplicados por email, teléfono y nombre parecido, y proponer cómo unirlos
- Normalizar teléfonos (E.164), emails y mayúsculas de los nombres
- Paso de IA: completar campos vacíos solo cuando se puedan deducir del texto (por ejemplo la empresa por el dominio del email), marcados como sugerencia
- Modo "dry-run" por defecto: genera un reporte de cambios y solo aplica si se confirma

Estructura del módulo, según CLAUDE.md:
- `src/` con la lógica, que usa solo `CrmAdapter` y `AiAdapter`
- Tests `*.test.ts`, que cubren casos normales, bordes y errores
- `config.example.json`, donde la IA se apaga con `ai.enabled: false`
- `demo.ts` y el script `npm run demo:crm-cleanup` en package.json, sin llaves y que se vea bonito en la terminal
- `n8n/crm-cleanup.json`: el flujo n8n equivalente, importable [VERIFICAR nombres de nodos]
- `README.md` en inglés con: Problem, Solution, AI features, How it adapts to your process, Supported CRMs, Demo, Setup y el guion de video de 1 minuto
- `README.es.md` corto
- Actualizar la fila del módulo en la tabla del README principal: ✅ y link al README del módulo

### Parte 2: Reactivación de leads fríos
Módulo `modulos/cold-reactivation/`

- Seleccionar leads sin actividad en X días, excluyendo los que pidieron no ser contactados
- Paso de IA: un mensaje personalizado según el historial (notas, servicio y objeción previa)
- Envío en tandas con límite diario
- Si el lead responde, vuelve a "contacted" y se avisa al vendedor
- Métricas de tasa de respuesta

Estructura del módulo, según CLAUDE.md:
- `src/` con la lógica, que usa solo `CrmAdapter` y `AiAdapter`
- Tests `*.test.ts`, que cubren casos normales, bordes y errores
- `config.example.json`, donde la IA se apaga con `ai.enabled: false`
- `demo.ts` y el script `npm run demo:cold-reactivation` en package.json, sin llaves y que se vea bonito en la terminal
- `n8n/cold-reactivation.json`: el flujo n8n equivalente, importable [VERIFICAR nombres de nodos]
- `README.md` en inglés con: Problem, Solution, AI features, How it adapts to your process, Supported CRMs, Demo, Setup y el guion de video de 1 minuto
- `README.es.md` corto
- Actualizar la fila del módulo en la tabla del README principal: ✅ y link al README del módulo

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 09, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 09), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-10.md`).
