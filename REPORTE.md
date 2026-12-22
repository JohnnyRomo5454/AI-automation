# Reporte: Cola 10 (reseñas de Google + resúmenes de llamadas y correos)

Estado: **terminada**. Revisión de la Cola 09: **CORREGIR**, ya corregida (`REVISIONES/cola-09.md`). Con esta cola quedan listos los 15 módulos.

## Qué se hizo
- **Corrección de la Cola 09:** unir duplicados ya no pasa el permiso de WhatsApp a otro número, y una respuesta que llega por otro lead de la misma persona sí avisa al vendedor.
- **Módulo `modulos/google-reviews/`:** pide la reseña tras un trato ganado o una cita completada, lleva las malas experiencias primero al equipo y redacta respuestas que solo se publican con aprobación.
- **Módulo `modulos/conversation-summaries/`:** resumen, próximos pasos, objeciones y fecha comprometida como nota y tareas; alerta si el cliente está molesto.
- Demos `demo:google-reviews` y `demo:conversation-summaries` (también en el CI), flujos de n8n y READMEs en inglés y español.

## Pruebas
- `npm run check` en verde (Node 22). Corren todas las demos.

## Qué falló
- Nada quedó bloqueado.

## Qué queda
- **Política de reseñas de Google:** no permite pedir reseñas solo a clientes contentos. Por eso, por defecto, el cliente molesto recibe el link cuando el equipo resuelve su problema. Demorarlo aún podría verse como filtro `[VERIFICAR]`; lo más seguro es `mode: "link_to_everyone"`.
- La API de Google Business Profile no está conectada: las reseñas son mock `[VERIFICAR]`.
- Los flujos de n8n nuevos **no se importaron en un n8n real** `[VERIFICAR]`. Son versiones reducidas.
- La IA es falsa: la calidad de resúmenes y respuestas se ve en la Cola 13.
- El módulo de resúmenes recibe texto; no transcribe audio.
- Falta un canal real de email y WhatsApp. Un proceso a la vez.

## AVISOS PARA OTROS MÓDULOS
- **CORE DE IA: TIPO DE CAMPO NUEVO `list` EN `extract` (Y `examples` EN `FieldSpec`).** LOS ADAPTADORES REALES (COLA 13) DEBEN PEDIR AL MODELO UN ELEMENTO POR LÍNEA.
- **CORE DE IA: PLANTILLAS MOCK NUEVAS `review_reply_positive` Y `review_reply_negative`;** SE EXPORTA `findItems`.
- **CAMPOS RESERVADOS DE CONTACTO: `review_*`. ETIQUETA `bad_experience`.**
- **LIMPIEZA DEL CRM: OPCIÓN NUEVA `duplicates.numberConsentTags`.**
