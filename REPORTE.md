# Reporte: Cola 03 (respuesta rápida + seguimiento)

Estado: **terminada**. Revisión de la Cola 02: **CORREGIR**, ya corregida (`REVISIONES/cola-02.md`).

## Qué se hizo
- **Corrección de la Cola 02:** la captura ya no cambia el dueño de un contacto reasignado a mano.
- **Core nuevo `src/core/messaging/`:** interfaz `MessageChannel`, canal mock, reintentos, respuestas del lead, opt-out, reglas de WhatsApp y filtro de borradores de IA. En `utils`: horario de atención, plantillas y límite de tiempo.
- **Módulo `modulos/instant-reply/`:** respuesta por email o WhatsApp en inglés o español, mensaje distinto fuera de horario, plantilla de respaldo, nota con el tiempo de respuesta y alerta si no se pudo enviar.
- **Módulo `modulos/follow-up/`:** secuencias por estado, parada por respuesta, cambio de estado u opt-out, alerta de lead olvidado a vendedor y gerente, reloj inyectable.
- **Demos** `demo:instant-reply` y `demo:follow-up`, también en el CI. Flujos de n8n, READMEs en inglés y español.

## Pruebas
- `npm run check` en verde en Node 20 y 22: 338 tests. Las 4 demos corren.
- Los 2 flujos se importaron y ejecutaron en un n8n 2.50 real.
- Las reglas de plantillas y opt-in de WhatsApp se confirmaron en la documentación oficial de Meta (links en los README).

## Qué falló
- Nada quedó bloqueado.

## Qué queda
- No hay canal real de email ni de WhatsApp: cada cliente implementa `MessageChannel`. No estaba en la cola.
- Las respuestas del cliente deben avisarse con `recordReply`; sin eso el seguimiento no sabe que contestó.
- El seguimiento toma la hora de cambio de estado de `lead.updatedAt`, que es aproximada.
- Un proceso a la vez: las colas están en memoria.
- `[UPWORK_LINK]` en el README principal.

## AVISOS PARA OTROS MÓDULOS
- **CAMBIO EN LEAD-CAPTURE: UN DUEÑO DE CONTACTO ACTIVO YA NO SE REEMPLAZA.**
- **CAMBIO EN EL CORE: `MockAi` TIENE PLANTILLAS NUEVAS Y LAS PLANTILLAS ADMITEN BLOQUES `{{#dato}}…{{/dato}}`.**
- **TODO MENSAJE A CLIENTES DEBE PASAR POR `core/messaging`** (`deliver`, `safeValue`, `draftProblem`, `hasWhatsAppOptIn`). Aplica a las Colas 04, 06, 08, 09 y 10.
- **EL BOT DE WHATSAPP (COLA 08) DEBE REGISTRAR CADA MENSAJE ENTRANTE CON `recordReply`.**
- **CAMPOS DEL LEAD RESERVADOS:** `instant_reply*`, `follow_up_*`, `lead_replied_at`, `lead_whatsapp_at`.
- **RECORDATORIOS DE CITAS (COLA 04):** `isWithinBusinessHours` y `formatOpening` ya existen en `core/utils`.
