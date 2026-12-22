# Reporte: Cola 04 (citas + reporte semanal)

Estado: **terminada**. Revisión de la Cola 03: **CORREGIR**, ya corregida (`REVISIONES/cola-03.md`).

## Qué se hizo
- **Corrección de la Cola 03:** un "STOP" por email con el historial citado ahora cuenta; quien vuelve a escribir por el formulario ya no recibe seguimiento; una respuesta que entra durante una corrida detiene el envío.
- **Módulo `modulos/appointments/`:** webhooks de Cal.com y Calendly con verificación de firma, recordatorios (24 h y 1 h), no-show con tarea y mensaje para reagendar, y resumen previo con IA para el vendedor.
- **Módulo `modulos/weekly-report/`:** leads por fuente, tiempo de respuesta, conversión por etapa, ganados y perdidos, montos, vendedores y leads olvidados. Correo HTML, texto para Slack o WhatsApp, resumen de 5 líneas y 3 recomendaciones. La demo guarda el HTML en `modulos/weekly-report/output/`.
- **Demos** `demo:appointments` y `demo:weekly-report`, también en el CI. Flujos de n8n y READMEs en inglés y español.

## Pruebas
- `npm run check` en verde en Node 22 y 20: 416 tests. Corren las 6 demos.
- Los 2 flujos se importaron y ejecutaron en un n8n 2.50 real, incluidos los webhooks de citas.
- El correo del reporte se revisó con capturas en ancho de escritorio y de teléfono.

## Qué falló
- Nada quedó bloqueado.

## Qué queda
- **[VERIFICAR] con una cuenta real:** el campo `additionalNotes` de Cal.com y el cuerpo de `invitee_no_show` de Calendly.
- El CRM no guarda historial de etapas: la conversión muestra hasta dónde llegaron los leads recientes, no cuánto tardaron.
- El reporte no se manda solo por WhatsApp (necesita plantilla aprobada por Meta).
- El flujo de n8n de citas guarda sus datos en la memoria del flujo: si llegan varios webhooks al mismo tiempo puede perder uno. Es solo el CRM de demo.
- No hay canal real de email ni de WhatsApp: cada cliente implementa `MessageChannel`.
- Un proceso a la vez: las colas están en memoria.
- `[UPWORK_LINK]` en el README principal.

## AVISOS PARA OTROS MÓDULOS
- **CAMBIO EN EL CRM: `Appointment` AHORA TIENE `customFields`.** Los adaptadores reales deben guardarlo.
- **CAMBIO EN LEAD-CAPTURE: SI UNA PERSONA CONOCIDA VUELVE A ESCRIBIR, SE MARCA COMO QUE RESPONDIÓ.**
- **CAMBIO EN FOLLOW-UP: `recordReply` YA NO ESPERA EN LA COLA, Y LAS NOTAS Y TAREAS DE LOS TRATOS CUENTAN COMO ACTIVIDAD DEL EQUIPO.**
- **CAMBIO EN EL CORE:** `OutgoingMessage.html`; `DraftRequest.instructions` (los adaptadores de IA reales deben pasarlo al modelo); nuevos `whatsAppTemplate`, `teamWork`, `lastTeamActivity`, `formatDateTime`, `startOfDay` e `INSTANT_REPLY_AT_FIELD`.
- **WEBHOOKS PÚBLICOS:** verificar la firma y no repetir enlaces sin filtrarlos (ver `modulos/appointments`).
- **CAMPOS DE LA CITA RESERVADOS:** `booking_*`, `booked_at`, `attendee_*`, `reschedule_url`, `reminders_done`, `reminder_failures`, `brief_sent`, `attendance_asked`, `no_show_*`.
- **EL BOT DE WHATSAPP (COLA 08) DEBE REGISTRAR CADA MENSAJE ENTRANTE CON `recordReply`.**
