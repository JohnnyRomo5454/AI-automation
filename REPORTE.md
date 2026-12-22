# Reporte: Cola 08 (bot de WhatsApp con IA)

Estado: **terminada**. Revisión de la Cola 07: **CORREGIR**, ya corregida (`REVISIONES/cola-07.md`).

## Qué se hizo
- **Corrección de la Cola 07:** el agente no contaba las respuestas del cliente, recibía emails y teléfonos escritos dentro de los mensajes, podía pasarse del límite de tokens, dejaba una tarea de revisión abierta de más y su auditoría era lenta.
- **Módulo `modulos/whatsapp-ai-bot/`:** conversación por estados (saludo, necesidad, preguntas, horarios, confirmación), cambios y cancelaciones, FAQ configurable, paso a una persona y aviso de clientes que dejan de responder. En español e inglés.
- **Usa los módulos `lead-capture` y `appointments`** por sus funciones públicas, sin copiar código.
- **La IA solo elige de una lista cerrada:** nunca escribe al cliente. Con la IA apagada o caída sigue funcionando con frases fijas.
- **Webhook de WhatsApp Cloud API:** lectura del mensaje y verificación de la firma, según la documentación de Meta.
- **Demo** `demo:whatsapp-ai-bot`, también en el CI. Flujo de n8n y READMEs en inglés y español.

## Pruebas
- `npm run check` en verde en Node 22 y 20: 787 tests. Corren las 12 demos.
- El flujo se importó y ejecutó en un n8n 2.50 real, a mano y por webhook.

## Qué falló
- Nada quedó bloqueado.

## Qué queda
- La IA es falsa: la demo prueba la mecánica y los límites, no qué tan bien entiende un modelo real. Eso se ve en la Cola 13.
- `[VERIFICAR]` con una cuenta real: el formato de las respuestas con botones y de los textos de las fotos, y si los celulares de México llegan como `521…`.
- Los horarios libres solo ven las citas del CRM, no las de Google Calendar.
- Contesta cada mensaje por separado: tres mensajes cortos seguidos reciben tres respuestas.
- Falta un canal real de WhatsApp (`MessageChannel`), igual que en los otros módulos.
- El flujo de n8n es una versión reducida (lo dice el README). Su webhook debe protegerse antes de usarse.
- Un proceso a la vez.

## AVISOS PARA OTROS MÓDULOS
- **CITAS: `BookingProvider` ACEPTA `whatsapp_bot`** Y HAY UNA FUNCIÓN NUEVA, `bookingOf(appointment)`, QUE DICE DE QUÉ RESERVA VIENE UNA CITA.
- **RESPUESTA INMEDIATA: SI SE USA JUNTO CON EL BOT, PONER SUS ORÍGENES EN `rules.sources` SIN `whatsapp`,** O EL CLIENTE RECIBE DOS RESPUESTAS.
- **CAPTURA DE LEADS: CON EL BOT CONVIENE `hotLead.createTask: false`,** PORQUE EL BOT YA RESPONDE.
- **CAMBIO EN EL CORE DE IA: `classify` ACEPTA `examples`** (FRASES TÍPICAS DE CADA ETIQUETA). LOS ADAPTADORES REALES (COLA 13) DEBEN PASARLAS AL MODELO.
- **CORE:** `yesOrNo` (ANTES EN HORAS) Y `withoutContactData` (ANTES EN EL AGENTE) AHORA ESTÁN EN `src/core/messaging`. "ME" YA NO HACE QUE UN TEXTO EN INGLÉS PAREZCA ESPAÑOL.
- **NO SE USÓ `runAgent`:** EL BOT NO NECESITA UN AGENTE CON HERRAMIENTAS, SOLO CLASIFICAR. NO SE ESCRIBIÓ OTRO BUCLE.
- **AGENTE DE IA:** `read_notes` MARCA LAS RESPUESTAS DEL CLIENTE COMO `customer`.
- **CAMPO RESERVADO:** `whatsapp_bot` (lead).
