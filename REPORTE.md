# Reporte: Cola 07 (agente de IA en el CRM)

Estado: **terminada**. Revisión de la Cola 06: **CORREGIR**, ya corregida (`REVISIONES/cola-06.md`).

## Qué se hizo
- **Corrección de la Cola 06:** un contacto borrado detenía toda la cobranza; una factura con nueva fecha no recibía recordatorios; "lunes 8h y martes 9h" perdía horas; "sí, gracias" no confirmaba; horas de empleados borrados de la config.
- **Core `src/core/agent/`:** el bucle del agente con herramientas (`runAgent`, `defineTool`), lista blanca, límites y log auditable encadenado (memoria o archivo).
- **Módulo `modulos/ai-lead-agent/`:** cinco herramientas (buscar contacto, leer notas, score, tarea y nota), `qualifyLead` para leads y `ask` para preguntas del equipo, modo revisión y entrega a una persona cuando no puede terminar.
- **Demo** `demo:ai-lead-agent`, también en el CI. Flujo de n8n y READMEs en inglés y español.

## Pruebas
- `npm run check` en verde en Node 22 y 20: 678 tests. Corren las 11 demos.
- El flujo se importó y ejecutó en un n8n 2.50 real, a mano y por webhook.

## Qué falló
- Nada quedó bloqueado.

## Qué queda
- La IA es falsa: la demo prueba la mecánica y los límites, no qué tan bien califica un modelo real. Eso se ve en la Cola 13.
- Los precios por token de la config son de ejemplo: hay que poner los del modelo del cliente.
- El límite de costo es por ejecución. No hay tope diario: se pone en la cuenta del proveedor de IA.
- El log guarda datos de clientes: hay que protegerlo y decidir cuánto tiempo se conserva.
- Buscar por nombre lee todos los contactos: con un CRM grande conviene usar email o teléfono.
- El flujo de n8n es una versión reducida (lo dice el README). Su webhook debe protegerse antes de usarse.
- Un proceso a la vez.

## AVISOS PARA OTROS MÓDULOS
- **CAMBIO EN EL CORE DE IA: `AiAdapter` TIENE UN MÉTODO NUEVO, `step()`** (un turno del agente con herramientas). LOS ADAPTADORES REALES (COLA 13) DEBEN IMPLEMENTARLO, RESPETAR `maxOutputTokens` Y DEVOLVER LOS TOKENS DE CADA PASO.
- **PARA EL BOT DE WHATSAPP (COLA 08): REUSAR `runAgent`, `defineTool` Y `AuditLog`** DE `src/core/agent`, NO ESCRIBIR OTRO BUCLE.
- **LAS NOTAS QUE EMPIEZAN CON `🤖 AI agent · ` SON DEL AGENTE.** NO TIENEN AUTOR, ASÍ QUE NO CUENTAN COMO TRABAJO DEL EQUIPO.
- **CON CAPTURA DE LEADS: LLAMAR A `qualifyLead` CUANDO `capture` YA TERMINÓ,** NO EN EL EVENTO `lead.created`, O LA CAPTURA PUEDE PISAR EL SCORE.
- **CAMBIO EN COBRANZA:** SI CAMBIA EL VENCIMIENTO O EL NÚMERO DE LA FACTURA, LOS RECORDATORIOS EMPIEZAN DE NUEVO.
- **CAMBIO EN HORAS:** `PayrollSummary` TIENE `unlisted`: HORAS CONFIRMADAS DE PERSONAS QUE YA NO ESTÁN EN LA CONFIG.
- **CAMPOS RESERVADOS:** `ai_agent_seen` (lead), `collection_schedule` (trato).
