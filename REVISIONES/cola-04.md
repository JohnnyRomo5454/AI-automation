# Revisión de la Cola 04

**Veredicto: CORREGIR** → corregido en la Cola 05, antes de empezar los módulos nuevos.

`npm run check` (416 tests) y las dos demos pasaban. Los fallos salieron al probar casos sin test, y los cuatro se reprodujeron con un script antes de arreglarlos.

## Problemas encontrados

| Gravedad | Problema | Arreglo |
|---|---|---|
| **Alta** | Tras reprogramar, un reintento tardío de la reserva original creaba una segunda cita con la hora vieja, y habría mandado sus recordatorios. Pasaba también en el flujo de n8n | La cita recuerda sus ids anteriores (`booking_previous_ids`) |
| **Alta** | La IA del reporte podía intercambiar cifras ("ganados 2, perdidos 4") y pasar el control, mientras el correo decía "verificado contra las cifras" | Cada línea debe conservar exactamente sus números, con signo y en orden. El texto del correo y el README dicen solo eso |
| Media | Una nota del equipo que empezara con "Appointment …" no salía en el resumen previo a la cita | El filtro solo aplica a notas automáticas |
| Media | Si nadie del equipo había actuado, el reporte decía "- until a person acts" | Frase propia para ese caso |

Cada arreglo tiene su test.

## Se acepta como está
- La IA puede redactar mal una frase sin cambiar cifras; se apaga con `ai.enabled: false`.
- El flujo de n8n de citas no verifica la firma de los webhooks: queda como `[VERIFICAR]` en su nota.

## Qué falta para venderlo
- Un canal real de email o WhatsApp.
- El reporte hace varias lecturas al CRM por cada lead: con miles de leads, los adaptadores reales tendrán que leer en bloque.
- El link de Upwork en el README y un video de cada demo (el guion ya está).
