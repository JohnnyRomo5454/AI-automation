# Cola 12: Adaptadores Pipedrive + Zoho + Salesforce + Airtable/Sheets
**Fase 4** · Modelo: Sonnet 5.6 · Esfuerzo: Alto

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
Haz las partes en orden y cierra cada una (tests en verde y commit) antes de pasar a la siguiente.

### Parte 1: Adaptadores Pipedrive y Zoho
- [ ] Pipedrive (persons, leads, deals, stages, notes, activities)
- [ ] Zoho CRM (Contacts, Leads, Deals, Notes, Tasks; OAuth con refresh token)

Para cada adaptador:
- Implementa `CrmAdapter` completo con el mapeo al modelo común. Lo que el CRM no soporte lanza `NotSupportedError` con un mensaje claro
- Usa `retry` con `isRetryableHttpError` y respeta los límites de tasa (rate limits)
- Tests solo con **respuestas grabadas** (fixtures JSON en `tests/fixtures/<crm>/`) y `fetch` simulado: **sin cuentas ni llaves**
- Doc `docs/adapters/<crm>.md`: cómo sacar la llave, qué permisos pide y qué se mapea. Todo lo no confirmado en la doc oficial va marcado `[VERIFICAR]`
- Registrarlo en `createCrm()` y en `.env.example`
- Actualizar "Supported CRMs" en los README

### Parte 2: Adaptadores Salesforce y Airtable/Sheets
- [ ] Salesforce (Contact, Lead, Opportunity, Task, Event)
- [ ] Airtable y Google Sheets como "CRM liviano" (tablas configurables)

Para cada adaptador:
- Implementa `CrmAdapter` completo con el mapeo al modelo común. Lo que el CRM no soporte lanza `NotSupportedError` con un mensaje claro
- Usa `retry` con `isRetryableHttpError` y respeta los límites de tasa (rate limits)
- Tests solo con **respuestas grabadas** (fixtures JSON en `tests/fixtures/<crm>/`) y `fetch` simulado: **sin cuentas ni llaves**
- Doc `docs/adapters/<crm>.md`: cómo sacar la llave, qué permisos pide y qué se mapea. Todo lo no confirmado en la doc oficial va marcado `[VERIFICAR]`
- Registrarlo en `createCrm()` y en `.env.example`
- Actualizar "Supported CRMs" en los README

## 2. Cierre (obligatorio)
1. `npm run check` en verde, y las demos de esta cola funcionando.
2. Escribe `REPORTE.md`: cola 12, qué se hizo, qué falló o quedó BLOQUEADO y por qué, y los avisos EN MAYÚSCULAS si algo afecta a otros módulos.
3. Marca esta cola como hecha en `TAREAS.md` y su avance en `PLAN.md`.
4. Pon `ESTADO.md` en `libre` (última cola 12), haz commit y push.
5. Responde con un resumen de 4 líneas en español: qué hiciste, el veredicto de la revisión y lo que sigue (`tareas/COLA-13.md`).
