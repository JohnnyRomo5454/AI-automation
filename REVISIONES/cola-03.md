# Revisión de la Cola 03

**Veredicto: CORREGIR** → corregido en la Cola 04, antes de empezar los módulos nuevos.

`npm run check` (338 tests) y las dos demos pasaban. Los fallos salieron al probar casos sin test, y los tres se reprodujeron con un script antes de arreglarlos.

## Problemas encontrados

| Gravedad | Problema | Arreglo |
|---|---|---|
| **Alta** | Un "STOP" por email, con el mensaje anterior citado debajo, no daba de baja. Y una cita con "unsubscribe" daba de baja a quien decía que sí | `newText` quita el historial y la firma antes de leer la respuesta |
| **Alta** | Un cliente que volvía a escribir por el formulario seguía recibiendo seguimientos, y nadie se enteraba de que esperaba respuesta | La captura lo marca como respuesta del lead abierto |
| Media | `recordReply` esperaba a que terminara la corrida del seguimiento: se le escribía a quien ya había respondido | Ya no espera, y cada mensaje se vuelve a comprobar justo antes de salir |

Cada arreglo tiene su test.

## Se acepta como está
- La hora de cambio de estado sale de `lead.updatedAt`, que es aproximada.
- El historial citado se reconoce en los formatos comunes (Gmail, Outlook, `>`) en inglés y español, no en todos.

## Qué falta para venderlo
- Un canal real de email o WhatsApp.
- El link de Upwork en el README y un video de cada demo (el guion ya está).
