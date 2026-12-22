# Reporte: Cola 09 (limpieza del CRM + reactivación de leads fríos)

Estado: **terminada**. Revisión de la Cola 08: **CORREGIR**, ya corregida (`REVISIONES/cola-08.md`).

## Qué se hizo
- **Corrección de la Cola 08:** una reserva nueva podía anunciarse como "Cambiada" si antes se había empezado a mover una cita que luego se canceló.
- **Módulo `modulos/crm-cleanup/`:** duplicados por email, teléfono y nombre parecido; teléfonos en E.164, emails y mayúsculas; sugerencias de empresa, apellido e idioma; dry-run por defecto y aplicación solo con confirmación.
- **Módulo `modulos/cold-reactivation/`:** elige leads sin actividad, excluye a quien no quiere mensajes, redacta según la objeción anterior, envía en tandas con límite diario, avisa al vendedor cuando responden y mide la tasa de respuesta.
- Demos `demo:crm-cleanup` y `demo:cold-reactivation` (también en el CI), flujos de n8n y READMEs en inglés y español.

## Pruebas
- `npm run check` en verde (Node 22): 833 tests. Corren todas las demos.

## Qué falló
- Nada quedó bloqueado.

## Qué queda
- Los dos flujos de n8n **no se importaron en un n8n real**: sus nodos de código se prueban con tests. `[VERIFICAR]` los nombres de nodos. Son versiones reducidas (lo dice cada README).
- La IA es falsa: qué tan bien lee un modelo real las notas se ve en la Cola 13.
- "Unir" duplicados no borra ni mueve tratos (la interfaz del CRM no lo permite): completa el principal, marca los otros y deja una tarea.
- Falta un canal real de email y WhatsApp, igual que en los otros módulos.
- Un proceso a la vez.

## AVISOS PARA OTROS MÓDULOS
- **CAMPO RESERVADO DE CONTACTO: `merged_into`, Y ETIQUETA `duplicate`.** UN FORMULARIO CON EL EMAIL VIEJO DE UN DUPLICADO PUEDE CAER TODAVÍA EN ÉL HASTA QUE SE BORRE EN EL CRM.
- **CAMPOS RESERVADOS DE LEAD: `reactivation_*`.**
- **SEGUIMIENTO: AHORA EXPORTA `stateFields` Y `readState`.** LA REACTIVACIÓN LOS USA PARA QUE UN LEAD QUE RESPONDIÓ NO RECIBA LA SECUENCIA.
- **CORE DE IA: HAY UNA PLANTILLA MOCK NUEVA, `reactivation`.** LOS ADAPTADORES REALES (COLA 13) DEBEN CUBRIR ESE PROPÓSITO.
- **BOT DE WHATSAPP: SE CORRIGIÓ EL AVISO DE "CAMBIADA"** DESCRITO ARRIBA.
