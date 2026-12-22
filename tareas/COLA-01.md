# Cola 01: Base del proyecto
**Fase 0** · Modelo: Opus 5.6 · Esfuerzo: Alto

Lee `CLAUDE.md` antes de empezar. Todo es demo: CRM mock, IA mock y datos inventados. No pidas cuentas, llaves ni pruebas.

## 0. Candado y revisión
- Si `ESTADO.md` dice `en_progreso` con otra cola, **no empieces**: avisa y termina.
- Pon `ESTADO.md` en `en_progreso` (cola 01 y la hora), haz commit y push.

No hay cola anterior: empieza directo.

## 1. Tareas
- [x] **Proyecto base**
  - `package.json` con `"type": "module"`
  - Scripts: `test`, `typecheck`, `lint`, `check` (los tres juntos) y `demo`
  - `tsconfig` estricto con `noUncheckedIndexedAccess`
  - ESLint con typescript-eslint y Vitest (tests en `tests/` y `modulos/`)
  - `.gitignore` con node_modules y `.env`
  - `.env.example` con `CRM_PROVIDER=mock`, `AI_PROVIDER=mock` y las variables vacías de cada CRM e IA
  - CI en `.github/workflows/ci.yml` que corra `npm ci`, `npm run check` y `npm run demo`
- [x] **core/crm**
  - Modelo común: Contact, Lead (status y score hot/warm/cold), Stage, Deal, Note, Task, Appointment, User y CrmEvent
  - Interfaz `CrmAdapter` con eventos `on(type | "*")` y el error `CrmNotFoundError`
  - `MockCrm` en memoria: reloj inyectable, usuarios y etapas demo, email y teléfono normalizados, devuelve copias, emite eventos y tiene `snapshot()`
  - Tests completos
- [x] **core/ai**
  - `AiAdapter` con `classify` (etiqueta, confianza y motivo), `extract`, `summarize`, `draft` (en inglés y español) y `usage` (tokens)
  - `MockAi` determinista, con reglas por palabras clave en inglés y español, personalizables
  - Tests
- [x] **core/utils**
  - Logger JSON con niveles, scopes y secretos ocultos
  - `retry` con backoff y jitter, más `isRetryableHttpError` (429, 5xx y errores de red)
  - Cola en memoria con concurrencia
  - Alertas: interfaz más canal mock
  - Tests
- [x] **Fábrica de adaptadores**: `createCrm()` y `createAi()` que leen `CRM_PROVIDER` y `AI_PROVIDER`. Por ahora solo mock; los demás lanzan "not implemented yet"
- [x] **Demo del core**: `scripts/demo-core.ts`. Entran 3 leads inventados y la demo los guarda, los califica con IA, los asigna round-robin, agrega una nota y redacta una respuesta. Con colores y un resumen con el uso de IA
- [x] **README principal** en inglés, titulado "AI Automation for CRM & Business Processes — by Johnny Romo":
  - Badge de CI
  - Catálogo de los 15 módulos con su estado
  - Diagrama de la arquitectura
  - Sección "Try it (no accounts, no keys)"
  - Sección "Hire me" con `[UPWORK_LINK]`
  - Una línea en español

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 01, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 01), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-02.md`).
