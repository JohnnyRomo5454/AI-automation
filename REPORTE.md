# Reporte

## Cola 1 (Fase 0: Base) — terminada

**Hecho**
- Proyecto base: TypeScript estricto, ESLint con tipos, Vitest y CI en Node 20 y 22.
- `core/crm`: modelo común, `CrmAdapter`, errores, normalización de email y teléfono, y `MockCrm`.
- `core/ai`: `AiAdapter`, `MockAi` (inglés y español, entiende negaciones como "no es urgente"), detección de idioma y medición de tokens.
- `core/utils`: logger que oculta secretos, `retry`, cola, alertas, round-robin y memoria clave-valor.
- `npm run demo` y README principal con el catálogo.
- 82 tests en verde.

**Decisiones**
- Los eventos del `MockCrm` llegan después de la operación, como un webhook real. `idle()` espera a que terminen.
- `MockCrm` permite contactos duplicados, como varios CRMs reales. Evitarlos es trabajo de los módulos.
- Se agregaron `mergeContacts`, `RoundRobin` y `StateStore`, que no estaban en la cola: los módulos 1 y 12 los necesitan.

**Falló:** nada pendiente.

**Queda**
- `[UPWORK_LINK]` en el README: lo pone Johnny.
