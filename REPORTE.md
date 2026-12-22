# Reporte: Cola 11 (adaptadores HubSpot + GoHighLevel)

Estado: **terminada**. Revisión de la Cola 10: **CORREGIR**, ya corregida (`REVISIONES/cola-10.md`).

## Qué se hizo
- **Corrección de la Cola 10:** una reseña podía reemplazar la respuesta que se publica. También se corrigieron avisos que no llegaban y mensajes a clientes "no contactar".
- **HubSpot** (`src/core/crm/adapters/hubspot.ts`): contactos, tratos, notas, tareas, reuniones (citas) y owners. Guía en `docs/adapters/hubspot.md`.
- **GoHighLevel** (`src/core/crm/adapters/gohighlevel.ts`): contactos, oportunidades, pipelines, notas, tareas, calendarios y usuarios. Guía en `docs/adapters/gohighlevel.md`.
- **Base común** (`adapters/hosted.ts`, `adapters/http.ts`): validación, eventos, límites de tasa, reintentos y leads guardados en el contacto.
- **Pruebas:** el mismo contrato corre contra el mock, HubSpot y GoHighLevel; captura de leads y resúmenes corren sin cambios sobre los tres.
- Registrados en `createCrm()`, `.env.example` y los README.

## Pruebas
- `npm run check` en verde: 944 tests (Node 22). Corren todas las demos.

## Qué falló
- Nada quedó bloqueado.

## Qué queda
- **Ningún adaptador se probó contra una cuenta real** `[VERIFICAR]`. Las respuestas de los tests están armadas según la documentación pública, no grabadas. Antes de usarlos con un cliente, revisar la lista "To check with a real account" de cada guía.
- Lo primero a comprobar en GoHighLevel: que actualizar un campo personalizado no borre los demás.
- Los cambios hechos a mano dentro del CRM no disparan eventos: hace falta un webhook o workflow del CRM.
- Un lead solo existe si entra por la automatización; un contacto creado a mano no tiene lead.
- Permisos (scopes) de HubSpot sin confirmar en la documentación `[VERIFICAR]`.

## AVISOS PARA OTROS MÓDULOS
- **CORE DE CRM: LAS REGLAS Y LOS EVENTOS DEL MOCK AHORA VIVEN EN `rules.ts` Y `events.ts`.** MISMO COMPORTAMIENTO, TESTS EN VERDE.
- **ERROR NUEVO `NotSupportedError`.** CON GOHIGHLEVEL, `google-reviews` NECESITA `GOHIGHLEVEL_INBOX_CONTACT_ID` Y LAS CITAS NECESITAN `GOHIGHLEVEL_CALENDAR_ID`.
- **`createCrm()` ACEPTA `hosted` (roles, país del teléfono, logger) PARA LOS CRM REALES.**
- **`google-reviews`: NO ENVÍA NADA A "NO CONTACTAR"; UNA QUEJA DESPUÉS DEL LINK CREA TAREA Y ALERTA.**
- **`conversation-summaries`: LAS TAREAS CON FECHA VENCEN AL CIERRE DEL NEGOCIO, NO A LAS 23:00 UTC.**
- **COLA 12:** EXTENDER `HostedCrm` Y CORRER `crmContract` (`tests/core/crm/contract.ts`) CON UN SERVIDOR FALSO.
