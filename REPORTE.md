# Reporte: Cola 12 (adaptadores Pipedrive, Zoho, Salesforce y Airtable/Sheets)

Estado: **terminada**. Revisión de la Cola 11: **CORREGIR**, ya corregida (`REVISIONES/cola-11.md`).

## Qué se hizo
- **Corrección de la Cola 11:** con los CRM reales, la limpieza del CRM no veía teléfonos ni emails mal escritos. Ahora el contacto trae `asStored` (lo que de verdad hay guardado).
- **Pipedrive** (`adapters/pipedrive.ts`) y **Zoho CRM** (`adapters/zoho.ts`, OAuth con token de renovación).
- **Salesforce** (`adapters/salesforce.ts`): Contact, Lead, Opportunity, Task, Event y Note.
- **Airtable** y **Google Sheets** como CRM liviano (`adapters/tables.ts`, `airtable.ts`, `sheets.ts`). Las tablas y columnas se renombran con `CRM_TABLES_FILE`.
- Guías en `docs/adapters/`, registro en `createCrm()`, `.env.example` y READMEs.

## Pruebas
- `npm run check` en verde: 1060 tests (Node 22). `npm run demo` corre.
- Los 7 adaptadores pasan el mismo contrato que el mock.
- Además, probé las 15 demos sobre los 5 adaptadores nuevos con un arnés temporal (no está en el repo): todas corren.

## Qué falló
- Nada quedó bloqueado.
- **Salesforce: su documentación oficial no se pudo leer** (respondía 403). El adaptador está escrito según su API REST habitual y **todo en él es `[VERIFICAR]`**. Probar primero en un sandbox.

## Qué queda
- **Ningún adaptador se probó contra una cuenta real** `[VERIFICAR]`. Las respuestas de los tests están armadas a mano, no grabadas. Cada guía trae la lista de qué revisar primero.
- Los cambios hechos a mano dentro del CRM no disparan eventos: hace falta un webhook o automatización del CRM.
- Salesforce necesita campos personalizados `AA_*` antes de usarse (lista en `docs/adapters/salesforce.md`).
- Sheets: no ordenar ni borrar filas mientras corre la automatización, y un solo proceso a la vez.

## AVISOS PARA OTROS MÓDULOS
- **CAMBIÓ LA BASE COMÚN DE HUBSPOT Y GOHIGHLEVEL:** LOS LEADS GUARDADOS EN EL CONTACTO AHORA ESTÁN EN `ContactLeadsCrm` (`hosted.ts`); TAMBIÉN CAMBIARON `fields.ts` Y `http.ts`. MISMO COMPORTAMIENTO, TODOS LOS TESTS EN VERDE.
- **`Contact` TIENE UN CAMPO NUEVO OPCIONAL, `asStored`,** Y `crm-cleanup` LO USA.
- **SALESFORCE SIN MÚLTIPLES MONEDAS SOLO ACEPTA LA MONEDA DE LA ORG** (`NotSupportedError`). AFECTA A MÓDULOS CON MONTOS EN OTRA MONEDA.
- **COLA 13:** LOS ADAPTADORES DE IA PUEDEN REUSAR `adapters/http.ts` (`CrmHttp`, `RateLimiter`) Y EL PATRÓN DE `tests/fixtures`.
