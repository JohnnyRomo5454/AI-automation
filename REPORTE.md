# Reporte

## Cola 2 (Módulo 1: Captura de leads) — terminada

**Hecho**
- Revisión de la Cola 1: aprobada, con 5 correcciones (`REVISIONES/cola-1.md`).
- `modulos/captura-leads`: formulario web y Facebook Lead Ads, sin duplicados, round-robin, calificación con IA, nota y alerta.
- `core/n8n`: los flujos se escriben en TypeScript (`npm run n8n:build` genera el JSON) y un simulador los ejecuta en los tests.
- El flujo se importó y corrió también en un n8n real (2.50), sin errores.
- Se agregó `zod`, para validar la configuración con errores claros.
- 119 tests en verde.

**Falló**
- **LA CI DE GITHUB NO ARRANCA**: "an Actions budget is preventing further use". No es el código. Johnny tiene que revisar el presupuesto de Actions en su cuenta; hasta entonces el badge sale en rojo.
- La documentación de Meta no se pudo abrir desde aquí. El formato de Facebook está marcado `[VERIFICAR]`.

**Queda**
- Este trabajo está en la rama `claude/happy-tesla-4y2wdk`, no en `main`: la sesión solo tiene permiso para esa rama.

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
